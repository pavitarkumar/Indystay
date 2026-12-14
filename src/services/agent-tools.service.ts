import mongoose from 'mongoose';
import { connectToDatabase } from '@/lib/db/connection';
import { Hotel, IHotel } from '@/models/Hotel';
import { Review } from '@/models/Review';
import { getHotelRoomTypesAvailability } from '@/services/inventory.service';
import { buildLocationSearchFilter, escapeRegex } from '@/lib/search/locationFilter';
import { calculateNights, normalizeDateString } from '@/utils/date';
import { calculateBookingPrice } from '@/utils/pricing';
import {
  HotelCandidate,
  RankedHotelRecommendation,
  RecommendationCriteria,
  rankHotelRecommendations,
} from '@/services/recommendation.service';
import {
  ALLOWED_AI_TOOL_NAMES,
  AllowedAIToolName,
  checkAvailabilityToolSchema,
  compareHotelsToolSchema,
  getHotelDetailsToolSchema,
  getHotelReviewsToolSchema,
  searchHotelsToolSchema,
} from '@/lib/ai/tools';

export interface VerifiedHotelSnapshot {
  _id: string;
  name: string;
  slug: string;
  city: string;
  state: string;
  locality: string;
  propertyType: string;
  amenities: string[];
  startingPrice: number;
  coverImage?: {
    url: string;
    alt?: string;
  };
  ratingAverage?: number;
  ratingCount?: number;
  isAvailable: boolean;
  matchReasons?: string[];
  missedRequirements?: string[];
  estimatedPricing?: {
    pricePerNight: number;
    numberOfNights: number;
    numberOfRooms: number;
    roomCost: number;
    taxesAndFees: number;
    totalEstimatedPrice: number;
    isEstimate: boolean;
  };
}

export interface HotelComparisonItem {
  _id: string;
  name: string;
  slug: string;
  city: string;
  locality: string;
  propertyType: string;
  startingPrice: number;
  ratingAverage: number | null;
  ratingCount: number;
  amenities: string[];
  roomOptions: Array<{
    name: string;
    basePrice: number;
    maxOccupancy: number;
    availableRoomsCount: number;
  }>;
  estimatedTotal: number | null;
  valueForMoneyScore: number;
}

export interface ToolExecutionContext {
  verifiedHotels: Map<string, VerifiedHotelSnapshot>;
  lastRecommendations: VerifiedHotelSnapshot[];
  lastComparison: HotelComparisonItem[];
  lastCriteria?: RecommendationCriteria;
}

export function createToolExecutionContext(): ToolExecutionContext {
  return {
    verifiedHotels: new Map<string, VerifiedHotelSnapshot>(),
    lastRecommendations: [],
    lastComparison: [],
  };
}

function registerVerifiedHotel(ctx: ToolExecutionContext, hotel: VerifiedHotelSnapshot) {
  ctx.verifiedHotels.set(hotel._id, hotel);
  ctx.verifiedHotels.set(hotel.slug, hotel);
}

async function findPublicHotel(hotelIdOrSlug: string): Promise<(IHotel & { _id: mongoose.Types.ObjectId }) | null> {
  await connectToDatabase();
  const trimmed = hotelIdOrSlug.trim();
  const isObjectId = mongoose.Types.ObjectId.isValid(trimmed);
  const query: Record<string, unknown> = isObjectId
    ? { _id: new mongoose.Types.ObjectId(trimmed), verificationStatus: 'APPROVED', listingStatus: 'PUBLISHED' }
    : { slug: trimmed.toLowerCase(), verificationStatus: 'APPROVED', listingStatus: 'PUBLISHED' };

  return Hotel.findOne(query).lean<IHotel & { _id: mongoose.Types.ObjectId }>();
}

function toVerifiedSnapshot(h: RankedHotelRecommendation | HotelCandidate): VerifiedHotelSnapshot {
  const ranked = h as RankedHotelRecommendation;
  return {
    _id: h._id,
    name: h.name,
    slug: h.slug,
    city: h.city,
    state: h.state,
    locality: h.locality,
    propertyType: h.propertyType,
    amenities: h.amenities || [],
    startingPrice: h.startingPrice,
    coverImage: h.coverImage,
    ratingAverage: h.ratingAverage,
    ratingCount: h.ratingCount,
    isAvailable: h.isAvailable,
    matchReasons: ranked.matchReasons,
    missedRequirements: ranked.missedRequirements,
    estimatedPricing: ranked.estimatedPricing,
  };
}

export async function executeAITool(
  toolName: string,
  rawArgs: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<Record<string, unknown>> {
  if (!ALLOWED_AI_TOOL_NAMES.includes(toolName as AllowedAIToolName)) {
    return {
      success: false,
      error: `Tool "${toolName}" is not permitted. Only read-only recommendation tools are allowed.`,
    };
  }

  switch (toolName as AllowedAIToolName) {
    case 'search_hotels':
      return handleSearchHotels(rawArgs, ctx);
    case 'check_hotel_availability':
      return handleCheckAvailability(rawArgs, ctx);
    case 'get_hotel_details':
      return handleGetHotelDetails(rawArgs, ctx);
    case 'compare_hotels':
      return handleCompareHotels(rawArgs, ctx);
    case 'get_hotel_reviews':
      return handleGetHotelReviews(rawArgs);
  }
}

async function handleSearchHotels(
  rawArgs: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<Record<string, unknown>> {
  const parsed = searchHotelsToolSchema.safeParse(rawArgs);
  if (!parsed.success) {
    return {
      success: false,
      error: `Invalid search arguments: ${parsed.error.issues[0]?.message || 'Validation failed'}`,
    };
  }

  await connectToDatabase();
  const args = parsed.data;
  const checkIn = args.checkIn ? normalizeDateString(args.checkIn) : undefined;
  const checkOut = args.checkOut ? normalizeDateString(args.checkOut) : undefined;

  if ((checkIn && !checkOut) || (!checkIn && checkOut)) {
    return {
      success: false,
      error: 'Both checkIn and checkOut dates are required together when specifying dates.',
    };
  }

  if (checkIn && checkOut && calculateNights(checkIn, checkOut) < 1) {
    return {
      success: false,
      error: 'Check-out date must be after check-in date.',
    };
  }

  const locationSearch = buildLocationSearchFilter(args.city);
  const filter: Record<string, unknown> = {
    verificationStatus: 'APPROVED',
    listingStatus: 'PUBLISHED',
    ...locationSearch.filter,
  };

  if (args.propertyType && args.propertyType !== 'ALL') {
    filter.propertyType = args.propertyType;
  }

  if (args.keywords) {
    const kwRegex = new RegExp(escapeRegex(args.keywords), 'i');
    filter.$and = [
      ...(Array.isArray(filter.$and) ? filter.$and : []),
      {
        $or: [
          { name: { $regex: kwRegex } },
          { description: { $regex: kwRegex } },
          { locality: { $regex: kwRegex } },
          { amenities: { $regex: kwRegex } },
        ],
      },
    ];
  }

  // Bounded DB fetch so we never load an unbounded collection
  const rawHotels = await Hotel.find(filter).limit(30).lean();

  const candidates: HotelCandidate[] = [];
  await Promise.all(
    rawHotels.map(async (h: any) => {
      let roomAvailability: any[] = [];
      try {
        roomAvailability = await getHotelRoomTypesAvailability(h._id, checkIn, checkOut);
      } catch {
        roomAvailability = [];
      }

      const eligibleRooms = roomAvailability.filter(
        (ra) => ra.roomType.maxOccupancy * args.rooms >= args.guests
      );

      if (eligibleRooms.length === 0 && roomAvailability.length > 0) {
        return; // Hotel cannot accommodate guest/room count
      }

      const availableRoomsCount = eligibleRooms.reduce(
        (sum, ra) => sum + (ra.availableRoomsCount || 0),
        0
      );
      const isAvailable =
        checkIn && checkOut
          ? eligibleRooms.some((ra) => ra.availableRoomsCount >= args.rooms)
          : eligibleRooms.length > 0 || roomAvailability.length === 0;

      const activePrices = (eligibleRooms.length > 0 ? eligibleRooms : roomAvailability)
        .map((ra) => ra.basePrice)
        .filter((p) => typeof p === 'number' && p >= 0);

      if (activePrices.length === 0) {
        return; // No active priced room types
      }

      const startingPrice = Math.min(...activePrices);

      candidates.push({
        _id: h._id.toString(),
        name: h.name,
        slug: h.slug,
        city: h.city,
        state: h.state,
        locality: h.locality,
        propertyType: h.propertyType,
        amenities: Array.isArray(h.amenities) ? h.amenities : [],
        startingPrice,
        coverImage: h.coverImage,
        ratingAverage: typeof h.ratingAverage === 'number' ? h.ratingAverage : undefined,
        ratingCount: typeof h.ratingCount === 'number' ? h.ratingCount : undefined,
        isAvailable,
        availableRoomsCount,
        matchingRoomTypesCount: eligibleRooms.length,
      });
    })
  );

  const criteria: RecommendationCriteria = {
    city: args.city,
    checkIn,
    checkOut,
    nights: args.nights,
    guests: args.guests,
    rooms: args.rooms,
    budget: {
      minPricePerNight: args.minPricePerNight,
      maxPricePerNight: args.maxPricePerNight,
      totalBudget: args.totalBudget,
      nights: args.nights || (checkIn && checkOut ? calculateNights(checkIn, checkOut) : undefined),
      isApproximate: args.isApproximateBudget,
      isFlexible: args.isFlexibleBudget,
    },
    amenities: args.amenities,
    minRating: args.minRating,
    propertyType: args.propertyType,
    prioritizeValue: args.prioritizeValue,
    prioritizeRating: args.prioritizeRating,
  };

  ctx.lastCriteria = criteria;

  const { exactMatches, alternatives } = rankHotelRecommendations(candidates, criteria);
  const topExact = exactMatches.slice(0, args.limit);
  const topAlternatives = topExact.length === 0 ? alternatives.slice(0, args.limit) : [];
  const combined = [...topExact, ...topAlternatives];

  const snapshots = combined.map(toVerifiedSnapshot);
  snapshots.forEach((s) => registerVerifiedHotel(ctx, s));
  ctx.lastRecommendations = snapshots;

  return {
    success: true,
    exactMatchCount: exactMatches.length,
    showingAlternatives: topExact.length === 0 && topAlternatives.length > 0,
    criteriaApplied: {
      city: args.city || null,
      checkIn: checkIn || null,
      checkOut: checkOut || null,
      guests: args.guests,
      rooms: args.rooms,
      amenities: args.amenities || [],
      maxPricePerNight: args.maxPricePerNight || null,
      totalBudget: args.totalBudget || null,
      nights: criteria.budget?.nights || null,
    },
    hotels: snapshots.map((s) => ({
      _id: s._id,
      slug: s.slug,
      name: s.name,
      city: s.city,
      locality: s.locality,
      propertyType: s.propertyType,
      startingPrice: s.startingPrice,
      ratingAverage: s.ratingAverage ?? null,
      ratingCount: s.ratingCount ?? 0,
      amenities: s.amenities,
      isAvailable: s.isAvailable,
      estimatedPricing: s.estimatedPricing,
      matchReasons: s.matchReasons,
      missedRequirements: s.missedRequirements,
    })),
  };
}

async function handleCheckAvailability(
  rawArgs: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<Record<string, unknown>> {
  const parsed = checkAvailabilityToolSchema.safeParse(rawArgs);
  if (!parsed.success) {
    return {
      success: false,
      error: `Invalid availability arguments: ${parsed.error.issues[0]?.message || 'Validation failed'}`,
    };
  }

  const args = parsed.data;
  const hotel = await findPublicHotel(args.hotelIdOrSlug);
  if (!hotel) {
    return { success: false, error: 'Hotel not found or not currently published.' };
  }

  const checkIn = normalizeDateString(args.checkInDate);
  const checkOut = normalizeDateString(args.checkOutDate);
  const nights = calculateNights(checkIn, checkOut);
  if (nights < 1) {
    return { success: false, error: 'Check-out date must be after check-in date.' };
  }

  const roomTypes = await getHotelRoomTypesAvailability(hotel._id, checkIn, checkOut);
  const eligible = roomTypes.filter(
    (rt) => rt.roomType.maxOccupancy * args.rooms >= args.guests
  );

  const options = eligible.map((rt) => {
    const pricing = calculateBookingPrice(rt.basePrice, nights, args.rooms, checkIn, false);
    return {
      roomTypeId: rt.roomType._id.toString(),
      name: rt.roomType.name,
      bedConfiguration: rt.roomType.bedConfiguration,
      maxOccupancy: rt.roomType.maxOccupancy,
      availableRoomsCount: rt.availableRoomsCount,
      canFulfillRequest: rt.availableRoomsCount >= args.rooms,
      pricePerNight: rt.basePrice,
      pricingBreakdown: {
        nights: pricing.numberOfNights,
        rooms: pricing.numberOfRooms,
        roomCost: pricing.baseTotal,
        taxesAndFees: pricing.taxesAndFees,
        totalPrice: pricing.totalPrice,
      },
    };
  });

  const prices = eligible.map((r) => r.basePrice);
  const startingPrice = prices.length > 0 ? Math.min(...prices) : 0;
  const isAvailable = options.some((o) => o.canFulfillRequest);

  if (startingPrice > 0) {
    registerVerifiedHotel(ctx, {
      _id: hotel._id.toString(),
      name: hotel.name,
      slug: hotel.slug,
      city: hotel.city,
      state: hotel.state,
      locality: hotel.locality,
      propertyType: hotel.propertyType,
      amenities: hotel.amenities || [],
      startingPrice,
      coverImage: hotel.coverImage,
      ratingAverage: hotel.ratingAverage,
      ratingCount: hotel.ratingCount,
      isAvailable,
    });
  }

  return {
    success: true,
    hotelId: hotel._id.toString(),
    hotelName: hotel.name,
    slug: hotel.slug,
    checkIn,
    checkOut,
    nights,
    guests: args.guests,
    roomsRequested: args.rooms,
    isAvailable,
    roomOptions: options,
  };
}

async function handleGetHotelDetails(
  rawArgs: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<Record<string, unknown>> {
  const parsed = getHotelDetailsToolSchema.safeParse(rawArgs);
  if (!parsed.success) {
    return {
      success: false,
      error: `Invalid hotel details arguments: ${parsed.error.issues[0]?.message || 'Validation failed'}`,
    };
  }

  const args = parsed.data;
  const hotel = await findPublicHotel(args.hotelIdOrSlug);
  if (!hotel) {
    return { success: false, error: 'Hotel not found or not currently published.' };
  }

  const checkIn = args.checkInDate ? normalizeDateString(args.checkInDate) : undefined;
  const checkOut = args.checkOutDate ? normalizeDateString(args.checkOutDate) : undefined;

  const [roomTypes, reviews] = await Promise.all([
    getHotelRoomTypesAvailability(hotel._id, checkIn, checkOut),
    Review.find({ hotelId: hotel._id, status: 'PUBLISHED' })
      .sort({ createdAt: -1 })
      .limit(5)
      .select('customerName rating title comment createdAt')
      .lean(),
  ]);

  const prices = roomTypes.map((r) => r.basePrice).filter((p) => p >= 0);
  const startingPrice = prices.length > 0 ? Math.min(...prices) : 0;
  const isAvailable = roomTypes.some((r) => r.availableRoomsCount > 0);

  registerVerifiedHotel(ctx, {
    _id: hotel._id.toString(),
    name: hotel.name,
    slug: hotel.slug,
    city: hotel.city,
    state: hotel.state,
    locality: hotel.locality,
    propertyType: hotel.propertyType,
    amenities: hotel.amenities || [],
    startingPrice,
    coverImage: hotel.coverImage,
    ratingAverage: hotel.ratingAverage,
    ratingCount: hotel.ratingCount,
    isAvailable,
  });

  return {
    success: true,
    hotel: {
      _id: hotel._id.toString(),
      name: hotel.name,
      slug: hotel.slug,
      description: hotel.description,
      address: hotel.address,
      locality: hotel.locality,
      city: hotel.city,
      state: hotel.state,
      propertyType: hotel.propertyType,
      amenities: hotel.amenities || [],
      policies: {
        checkInTime: hotel.checkInTime,
        checkOutTime: hotel.checkOutTime,
        cancellationPolicy: hotel.cancellationPolicy,
      },
      ratingAverage: hotel.ratingAverage ?? null,
      ratingCount: hotel.ratingCount ?? 0,
      startingPrice,
      roomTypes: roomTypes.map((rt) => ({
        name: rt.roomType.name,
        bedConfiguration: rt.roomType.bedConfiguration,
        maxOccupancy: rt.roomType.maxOccupancy,
        basePrice: rt.basePrice,
        amenities: rt.roomType.amenities || [],
        availableRoomsCount: rt.availableRoomsCount,
      })),
      recentReviews: reviews.map((r: any) => ({
        customerName: r.customerName,
        rating: r.rating,
        title: r.title || null,
        comment: r.comment,
      })),
    },
  };
}

async function handleCompareHotels(
  rawArgs: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<Record<string, unknown>> {
  const parsed = compareHotelsToolSchema.safeParse(rawArgs);
  if (!parsed.success) {
    return {
      success: false,
      error: `Invalid comparison arguments: ${parsed.error.issues[0]?.message || 'Validation failed'}`,
    };
  }

  const args = parsed.data;
  const checkIn = args.checkInDate ? normalizeDateString(args.checkInDate) : undefined;
  const checkOut = args.checkOutDate ? normalizeDateString(args.checkOutDate) : undefined;
  const nights =
    checkIn && checkOut
      ? Math.max(1, calculateNights(checkIn, checkOut))
      : args.nights || 1;

  const comparisons: HotelComparisonItem[] = [];

  for (const idOrSlug of args.hotelIdsOrSlugs) {
    const hotel = await findPublicHotel(idOrSlug);
    if (!hotel) continue;

    const roomTypes = await getHotelRoomTypesAvailability(hotel._id, checkIn, checkOut);
    const prices = roomTypes.map((r) => r.basePrice).filter((p) => p >= 0);
    const startingPrice = prices.length > 0 ? Math.min(...prices) : 0;
    const isAvailable = roomTypes.some((r) => r.availableRoomsCount >= args.rooms);

    const estimatedTotal =
      startingPrice > 0
        ? calculateBookingPrice(startingPrice, nights, args.rooms, checkIn, false).totalPrice
        : null;

    const rating = typeof hotel.ratingAverage === 'number' ? hotel.ratingAverage : null;
    const qualityIndex = (rating || 3.2) * 2 + Math.min(8, (hotel.amenities || []).length);
    const valueForMoneyScore =
      startingPrice > 0
        ? Number(((qualityIndex / Math.max(0.8, startingPrice / 1000)) * 10).toFixed(1))
        : 0;

    registerVerifiedHotel(ctx, {
      _id: hotel._id.toString(),
      name: hotel.name,
      slug: hotel.slug,
      city: hotel.city,
      state: hotel.state,
      locality: hotel.locality,
      propertyType: hotel.propertyType,
      amenities: hotel.amenities || [],
      startingPrice,
      coverImage: hotel.coverImage,
      ratingAverage: hotel.ratingAverage,
      ratingCount: hotel.ratingCount,
      isAvailable,
    });

    comparisons.push({
      _id: hotel._id.toString(),
      name: hotel.name,
      slug: hotel.slug,
      city: hotel.city,
      locality: hotel.locality,
      propertyType: hotel.propertyType,
      startingPrice,
      ratingAverage: rating,
      ratingCount: hotel.ratingCount || 0,
      amenities: hotel.amenities || [],
      roomOptions: roomTypes.map((rt) => ({
        name: rt.roomType.name,
        basePrice: rt.basePrice,
        maxOccupancy: rt.roomType.maxOccupancy,
        availableRoomsCount: rt.availableRoomsCount,
      })),
      estimatedTotal,
      valueForMoneyScore,
    });
  }

  if (comparisons.length < 2) {
    return {
      success: false,
      error: 'Could not find at least 2 valid published hotels to compare.',
    };
  }

  ctx.lastComparison = comparisons;

  return {
    success: true,
    nightsUsedForEstimate: nights,
    roomsUsedForEstimate: args.rooms,
    hotels: comparisons,
  };
}

async function handleGetHotelReviews(rawArgs: Record<string, unknown>): Promise<Record<string, unknown>> {
  const parsed = getHotelReviewsToolSchema.safeParse(rawArgs);
  if (!parsed.success) {
    return {
      success: false,
      error: `Invalid review query arguments: ${parsed.error.issues[0]?.message || 'Validation failed'}`,
    };
  }

  const args = parsed.data;
  const hotel = await findPublicHotel(args.hotelIdOrSlug);
  if (!hotel) {
    return { success: false, error: 'Hotel not found or not currently published.' };
  }

  const reviews = await Review.find({ hotelId: hotel._id, status: 'PUBLISHED' })
    .sort({ createdAt: -1 })
    .limit(args.limit)
    .select('customerName rating title comment createdAt')
    .lean();

  const totalCount = hotel.ratingCount || reviews.length;
  const averageRating = hotel.ratingAverage ?? null;

  return {
    success: true,
    hotelId: hotel._id.toString(),
    hotelName: hotel.name,
    averageRating,
    totalReviewCount: totalCount,
    reviews: reviews.map((r: any) => ({
      customerName: r.customerName,
      rating: r.rating,
      title: r.title || null,
      comment: r.comment,
      createdAt: r.createdAt ? new Date(r.createdAt).toISOString().split('T')[0] : null,
    })),
  };
}
