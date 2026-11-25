import { calculateBookingPrice } from '@/utils/pricing';
import { calculateNights } from '@/utils/date';

export interface BudgetPreference {
  minPricePerNight?: number;
  maxPricePerNight?: number;
  totalBudget?: number;
  nights?: number;
  isApproximate?: boolean;
  isFlexible?: boolean;
}

export interface EstimatedPricing {
  pricePerNight: number;
  numberOfNights: number;
  numberOfRooms: number;
  roomCost: number;
  taxesAndFees: number;
  totalEstimatedPrice: number;
  isEstimate: boolean;
}

export interface HotelCandidate {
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
  availableRoomsCount?: number;
  matchingRoomTypesCount?: number;
}

export interface RankedHotelRecommendation extends HotelCandidate {
  score: number;
  withinBudget: boolean;
  budgetGapPercent: number;
  matchedAmenities: string[];
  missedRequirements: string[];
  matchReasons: string[];
  estimatedPricing: EstimatedPricing;
  valueForMoneyScore: number;
}

export interface RecommendationCriteria {
  city?: string;
  checkIn?: string;
  checkOut?: string;
  nights?: number;
  guests?: number;
  rooms?: number;
  budget?: BudgetPreference;
  amenities?: string[];
  minRating?: number;
  propertyType?: string;
  prioritizeValue?: boolean;
  prioritizeRating?: boolean;
}

const AMENITY_SYNONYMS: Record<string, string[]> = {
  wifi: ['wifi', 'wi-fi', 'free wifi', 'free wi-fi', 'internet', 'high-speed wifi'],
  pool: ['pool', 'swimming pool', 'infinity pool', 'outdoor pool', 'indoor pool'],
  parking: ['parking', 'free parking', 'valet parking'],
  breakfast: ['breakfast', 'free breakfast', 'complimentary breakfast'],
  spa: ['spa', 'wellness', 'ayurvedic spa'],
  gym: ['gym', 'fitness', 'fitness center', 'fitness centre'],
  ac: ['ac', 'air conditioning', 'air-conditioned'],
  'mountain view': ['mountain view', 'himalayan view', 'valley view', 'scenic view'],
  'beach access': ['beach access', 'beachfront', 'sea view', 'ocean view'],
  restaurant: ['restaurant', 'dining', 'in-house restaurant', 'rooftop dining'],
};

function normalizeAmenityToken(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function matchesAmenity(hotelAmenities: string[], requestedAmenity: string): boolean {
  const reqNorm = normalizeAmenityToken(requestedAmenity);
  if (!reqNorm) return true;

  const synonymGroup = Object.entries(AMENITY_SYNONYMS).find(
    ([key, list]) => key === reqNorm || list.includes(reqNorm)
  );
  const candidates = (synonymGroup ? [synonymGroup[0], ...synonymGroup[1]] : [reqNorm]).map(
    normalizeAmenityToken
  );

  return hotelAmenities.some((ha) => {
    const haNorm = normalizeAmenityToken(ha);
    return candidates.some((c) => haNorm.includes(c) || c.includes(haNorm));
  });
}

/**
 * Resolves effective per-night budget bounds from per-night or total-stay budget preferences.
 * Accounts for 12% GST when converting total-stay budget to a room-rate threshold.
 */
export function resolveEffectiveBudgetBounds(
  budget?: BudgetPreference,
  rooms: number = 1
): {
  effectiveMinPerNight?: number;
  effectiveMaxPerNight?: number;
  softMaxPerNight?: number;
  resolvedNights: number;
} {
  const resolvedNights = Math.max(1, budget?.nights || 1);
  if (!budget) {
    return { resolvedNights };
  }

  let effectiveMaxPerNight = budget.maxPricePerNight;
  let effectiveMinPerNight = budget.minPricePerNight;

  if (budget.totalBudget && budget.totalBudget > 0 && !effectiveMaxPerNight) {
    // Total booking price = basePerNight * nights * rooms * 1.12 (12% GST)
    effectiveMaxPerNight = Math.floor(budget.totalBudget / (resolvedNights * Math.max(1, rooms) * 1.12));
  }

  let softMaxPerNight = effectiveMaxPerNight;
  if (effectiveMaxPerNight !== undefined) {
    if (budget.isFlexible) {
      softMaxPerNight = Math.round(effectiveMaxPerNight * 1.2);
    } else if (budget.isApproximate) {
      softMaxPerNight = Math.round(effectiveMaxPerNight * 1.15);
    }
  }

  return {
    effectiveMinPerNight,
    effectiveMaxPerNight,
    softMaxPerNight,
    resolvedNights,
  };
}

export function computeEstimatedPricing(
  pricePerNight: number,
  criteria: RecommendationCriteria
): EstimatedPricing {
  const rooms = Math.max(1, criteria.rooms || 1);
  let nights = criteria.nights || criteria.budget?.nights || 1;
  let isEstimate = true;

  if (criteria.checkIn && criteria.checkOut) {
    const calculated = calculateNights(criteria.checkIn, criteria.checkOut);
    if (calculated >= 1) {
      nights = calculated;
      isEstimate = false;
    }
  } else if (criteria.nights && criteria.nights >= 1) {
    isEstimate = true;
  }

  const calc = calculateBookingPrice(pricePerNight, nights, rooms, criteria.checkIn, false);
  return {
    pricePerNight: calc.pricePerNight,
    numberOfNights: calc.numberOfNights,
    numberOfRooms: calc.numberOfRooms,
    roomCost: calc.baseTotal,
    taxesAndFees: calc.taxesAndFees,
    totalEstimatedPrice: calc.totalPrice,
    isEstimate,
  };
}

/**
 * Ranks real hotel candidates by balancing budget fit, rating & review confidence,
 * amenity matches, and value for money. Never fabricates missing ratings or data.
 */
export function rankHotelRecommendations(
  candidates: HotelCandidate[],
  criteria: RecommendationCriteria
): {
  exactMatches: RankedHotelRecommendation[];
  alternatives: RankedHotelRecommendation[];
} {
  const rooms = Math.max(1, criteria.rooms || 1);
  const { effectiveMinPerNight, effectiveMaxPerNight, softMaxPerNight } =
    resolveEffectiveBudgetBounds(criteria.budget, rooms);

  const requestedAmenities = (criteria.amenities || []).map((a) => a.trim()).filter(Boolean);
  const hasDates = Boolean(criteria.checkIn && criteria.checkOut);

  const scored: RankedHotelRecommendation[] = candidates.map((hotel) => {
    const estimatedPricing = computeEstimatedPricing(hotel.startingPrice, criteria);
    const missedRequirements: string[] = [];
    const matchReasons: string[] = [];

    // 1. Availability check when dates are provided
    if (hasDates && !hotel.isAvailable) {
      missedRequirements.push('No rooms available for the selected dates');
    } else if (hasDates && hotel.isAvailable) {
      matchReasons.push('Available for your selected dates');
    }

    // 2. Budget fit
    let withinBudget = true;
    let budgetGapPercent = 0;
    let budgetScore = 25; // neutral baseline if no budget given

    if (effectiveMaxPerNight !== undefined && effectiveMaxPerNight > 0) {
      if (hotel.startingPrice <= effectiveMaxPerNight) {
        withinBudget = true;
        // Sweet spot: close to budget without being suspiciously bare-bones, or comfortably under
        const utilization = hotel.startingPrice / effectiveMaxPerNight;
        budgetScore = 35 - Math.abs(0.75 - utilization) * 8;
        matchReasons.push(`Within budget at ₹${hotel.startingPrice.toLocaleString('en-IN')}/night`);
      } else if (softMaxPerNight && hotel.startingPrice <= softMaxPerNight) {
        withinBudget = Boolean(criteria.budget?.isApproximate || criteria.budget?.isFlexible);
        budgetGapPercent = Math.round(((hotel.startingPrice - effectiveMaxPerNight) / effectiveMaxPerNight) * 100);
        budgetScore = withinBudget ? 24 : 14;
        if (!withinBudget) {
          missedRequirements.push(`Slightly over budget (+${budgetGapPercent}% above ₹${effectiveMaxPerNight.toLocaleString('en-IN')}/night)`);
        } else {
          matchReasons.push(`Near your flexible budget (₹${hotel.startingPrice.toLocaleString('en-IN')}/night)`);
        }
      } else {
        withinBudget = false;
        budgetGapPercent = Math.round(((hotel.startingPrice - effectiveMaxPerNight) / effectiveMaxPerNight) * 100);
        budgetScore = Math.max(0, 10 - budgetGapPercent * 0.25);
        missedRequirements.push(`Over budget by ${budgetGapPercent}% (₹${hotel.startingPrice.toLocaleString('en-IN')}/night)`);
      }
    }

    if (effectiveMinPerNight !== undefined && hotel.startingPrice < effectiveMinPerNight) {
      withinBudget = false;
      missedRequirements.push(`Below minimum price range of ₹${effectiveMinPerNight.toLocaleString('en-IN')}/night`);
      budgetScore = Math.max(0, budgetScore - 12);
    }

    // 3. Rating & review confidence (never fabricate missing ratings)
    const hasRating = typeof hotel.ratingAverage === 'number' && hotel.ratingAverage > 0;
    const ratingVal = hasRating ? hotel.ratingAverage! : 0;
    const reviewCount = typeof hotel.ratingCount === 'number' ? hotel.ratingCount : 0;
    const confidenceWeight = Math.min(1, reviewCount / 10); // ramps up to full confidence at 10+ reviews
    const effectiveRating = hasRating ? ratingVal * (0.7 + 0.3 * confidenceWeight) : 2.5;
    const ratingScore = (effectiveRating / 5) * (criteria.prioritizeRating ? 40 : 30);

    if (criteria.minRating !== undefined && (!hasRating || ratingVal < criteria.minRating)) {
      missedRequirements.push(
        hasRating
          ? `Rating ${ratingVal.toFixed(1)}/5 is below ${criteria.minRating}/5`
          : 'No verified guest rating yet'
      );
    } else if (hasRating && ratingVal >= 4.2) {
      matchReasons.push(`Highly rated (${ratingVal.toFixed(1)}/5${reviewCount > 0 ? ` across ${reviewCount} reviews` : ''})`);
    }

    // 4. Amenity matching
    const matchedAmenities = requestedAmenities.filter((req) => matchesAmenity(hotel.amenities || [], req));
    const missingAmenities = requestedAmenities.filter((req) => !matchesAmenity(hotel.amenities || [], req));

    let amenityScore = 15;
    if (requestedAmenities.length > 0) {
      const ratio = matchedAmenities.length / requestedAmenities.length;
      amenityScore = ratio * 25;
      if (matchedAmenities.length > 0) {
        matchReasons.push(`Includes ${matchedAmenities.join(', ')}`);
      }
      if (missingAmenities.length > 0) {
        missedRequirements.push(`Missing requested amenities: ${missingAmenities.join(', ')}`);
      }
    } else if ((hotel.amenities || []).length > 0) {
      amenityScore = Math.min(18, 10 + (hotel.amenities || []).length * 1.2);
    }

    // 5. Value for money (quality + amenities per ₹1000)
    const qualityIndex = (hasRating ? ratingVal : 3.2) * 2 + Math.min(8, (hotel.amenities || []).length);
    const priceInThousands = Math.max(0.8, hotel.startingPrice / 1000);
    const valueForMoneyScore = Number(((qualityIndex / priceInThousands) * 10).toFixed(1));
    const valueBonus = criteria.prioritizeValue ? Math.min(20, valueForMoneyScore * 0.4) : Math.min(10, valueForMoneyScore * 0.2);

    const totalScore = Number((budgetScore + ratingScore + amenityScore + valueBonus).toFixed(2));

    return {
      ...hotel,
      score: totalScore,
      withinBudget,
      budgetGapPercent,
      matchedAmenities,
      missedRequirements,
      matchReasons,
      estimatedPricing,
      valueForMoneyScore,
    };
  });

  // Sort highest score first
  scored.sort((a, b) => b.score - a.score);

  const exactMatches = scored.filter(
    (h) => h.missedRequirements.length === 0 && (!hasDates || h.isAvailable)
  );

  // Alternatives: exclude unavailable hotels if dates were specified, and exclude >40% over-budget if strict
  const alternatives = scored.filter(
    (h) =>
      !exactMatches.includes(h) &&
      (!hasDates || h.isAvailable) &&
      h.budgetGapPercent <= 60
  );

  return { exactMatches, alternatives };
}
