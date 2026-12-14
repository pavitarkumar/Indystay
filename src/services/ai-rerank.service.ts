import { z } from 'zod';
import { AIProvider, createAIProvider } from '@/lib/ai/provider';
import { connectToDatabase } from '@/lib/db/connection';
import { Hotel } from '@/models/Hotel';
import { getHotelRoomTypesAvailability } from '@/services/inventory.service';
import { buildLocationSearchFilter } from '@/lib/search/locationFilter';
import { normalizeDateString } from '@/utils/date';
import {
  HotelCandidate,
  RankedHotelRecommendation,
  rankHotelRecommendations,
} from '@/services/recommendation.service';

export interface AIRecommendInput {
  query: string;
  city?: string;
  checkIn?: string;
  checkOut?: string;
  guests?: number;
  rooms?: number;
  maxPricePerNight?: number;
}

export interface ExtractedAIPreferences {
  city?: string;
  maxPricePerNight?: number;
  minRating?: number;
  amenities: string[];
  propertyType?: 'HOTEL' | 'RESORT' | 'HOMESTAY' | 'VILLA' | 'BOUTIQUE' | 'ALL';
  tripVibe?: string;
}

export interface AIRecommendedHotel extends RankedHotelRecommendation {
  aiMatchScore: number;
  aiReason: string;
  bestFor: string;
}

export interface AIRecommendResult {
  aiPowered: boolean;
  extractedPreferences: ExtractedAIPreferences;
  summary: string;
  hotels: AIRecommendedHotel[];
}

const extractedPreferencesSchema = z.object({
  city: z.string().optional().nullable(),
  maxPricePerNight: z.number().min(0).optional().nullable(),
  minRating: z.number().min(1).max(5).optional().nullable(),
  amenities: z.array(z.string()).optional().default([]),
  propertyType: z
    .enum(['HOTEL', 'RESORT', 'HOMESTAY', 'VILLA', 'BOUTIQUE', 'ALL'])
    .optional()
    .nullable(),
  tripVibe: z.string().optional().nullable(),
});

const rerankResponseSchema = z.object({
  summary: z.string().min(1),
  rankings: z.array(
    z.object({
      hotelId: z.string().min(1),
      aiMatchScore: z.number().min(1).max(100),
      aiReason: z.string().min(1),
      bestFor: z.string().min(1),
    })
  ),
});

function extractJsonBlock(text: string): unknown {
  const cleaned = text
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  return JSON.parse(cleaned);
}

async function extractPreferencesWithAI(
  input: AIRecommendInput,
  provider: AIProvider
): Promise<ExtractedAIPreferences> {
  const prompt = [
    `Extract hotel search preferences from the user's request as strict JSON only (no markdown).`,
    `User query: "${input.query}"`,
    `Explicit filters already provided: ${JSON.stringify({
      city: input.city || null,
      maxPricePerNight: input.maxPricePerNight || null,
    })}`,
    `Return JSON with keys:`,
    `- city: string | null (Indian city if mentioned, otherwise null)`,
    `- maxPricePerNight: number | null (INR per night if mentioned)`,
    `- minRating: number | null (1 to 5)`,
    `- amenities: string[] (e.g. ["Swimming Pool", "Free Wi-Fi", "Spa", "Parking", "Breakfast"])`,
    `- propertyType: "HOTEL" | "RESORT" | "HOMESTAY" | "VILLA" | "BOUTIQUE" | "ALL" | null`,
    `- tripVibe: string | null (e.g. "Romantic couple getaway", "Family vacation", "Budget solo trip")`,
  ].join('\n');

  const res = await provider.complete({
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.1,
    maxTokens: 400,
  });

  if (!res.content) {
    throw new Error('Empty preference extraction response');
  }

  const parsed = extractedPreferencesSchema.parse(extractJsonBlock(res.content));
  return {
    city: input.city || parsed.city || undefined,
    maxPricePerNight: input.maxPricePerNight ?? parsed.maxPricePerNight ?? undefined,
    minRating: parsed.minRating ?? undefined,
    amenities: parsed.amenities || [],
    propertyType: parsed.propertyType ?? undefined,
    tripVibe: parsed.tripVibe ?? undefined,
  };
}

async function rerankWithAI(
  input: AIRecommendInput,
  preferences: ExtractedAIPreferences,
  shortlist: RankedHotelRecommendation[],
  provider: AIProvider
): Promise<{
  summary: string;
  rankings: Array<{ hotelId: string; aiMatchScore: number; aiReason: string; bestFor: string }>;
}> {
  const compactShortlist = shortlist.map((h) => ({
    hotelId: h._id,
    name: h.name,
    city: h.city,
    locality: h.locality,
    propertyType: h.propertyType,
    startingPrice: h.startingPrice,
    ratingAverage: h.ratingAverage ?? null,
    ratingCount: h.ratingCount ?? 0,
    amenities: h.amenities.slice(0, 8),
    withinBudget: h.withinBudget,
    missedRequirements: h.missedRequirements,
  }));

  const prompt = [
    `You are IndiStay's AI Hotel Recommendation Engine (not a chatbot).`,
    `Rank the verified hotels below for the user's trip request and explain why each fits.`,
    `User request: "${input.query}"`,
    `Preferences: ${JSON.stringify(preferences)}`,
    `Verified hotels from database: ${JSON.stringify(compactShortlist)}`,
    ``,
    `Return STRICT JSON only (no markdown) with:`,
    `{`,
    `  "summary": "1-2 sentence overview of the top matches",`,
    `  "rankings": [`,
    `    {`,
    `      "hotelId": "<exact hotelId from list>",`,
    `      "aiMatchScore": <integer 1-100>,`,
    `      "aiReason": "<1 concise sentence grounded ONLY in the hotel's real price, rating, location, and amenities>",`,
    `      "bestFor": "<short 2-3 word tag like 'Couples & Luxury' or 'Best Budget Value'>"`,
    `    }`,
    `  ]`,
    `}`,
    `Rules: ONLY use hotelId values from the provided list. Never invent prices, ratings, or amenities.`,
  ].join('\n');

  const res = await provider.complete({
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.2,
    maxTokens: 900,
  });

  if (!res.content) {
    throw new Error('Empty AI rerank response');
  }

  return rerankResponseSchema.parse(extractJsonBlock(res.content));
}

export async function getAIHotelRecommendations(
  input: AIRecommendInput,
  providerOverride?: AIProvider
): Promise<AIRecommendResult> {
  await connectToDatabase();

  let provider: AIProvider | null = providerOverride ?? null;
  if (!provider) {
    try {
      provider = createAIProvider();
    } catch {
      provider = null;
    }
  }

  let preferences: ExtractedAIPreferences = {
    city: input.city || undefined,
    maxPricePerNight: input.maxPricePerNight,
    amenities: [],
  };
  let aiPowered = false;

  if (provider) {
    try {
      preferences = await extractPreferencesWithAI(input, provider);
      aiPowered = true;
    } catch (err) {
      console.warn('[AI Recommender] Preference extraction fallback:', err instanceof Error ? err.message : err);
    }
  }

  const checkIn = input.checkIn ? normalizeDateString(input.checkIn) : undefined;
  const checkOut = input.checkOut ? normalizeDateString(input.checkOut) : undefined;
  const guests = Math.max(1, input.guests || 2);
  const rooms = Math.max(1, input.rooms || 1);

  const locationSearch = buildLocationSearchFilter(preferences.city);
  const filter: Record<string, unknown> = {
    verificationStatus: 'APPROVED',
    listingStatus: 'PUBLISHED',
    ...locationSearch.filter,
  };

  if (preferences.propertyType && preferences.propertyType !== 'ALL') {
    filter.propertyType = preferences.propertyType;
  }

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
        (ra) => ra.roomType.maxOccupancy * rooms >= guests
      );
      if (eligibleRooms.length === 0 && roomAvailability.length > 0) return;

      const isAvailable =
        checkIn && checkOut
          ? eligibleRooms.some((ra) => ra.availableRoomsCount >= rooms)
          : eligibleRooms.length > 0 || roomAvailability.length === 0;

      const prices = (eligibleRooms.length > 0 ? eligibleRooms : roomAvailability)
        .map((ra) => ra.basePrice)
        .filter((p) => typeof p === 'number' && p >= 0);

      if (prices.length === 0) return;

      candidates.push({
        _id: h._id.toString(),
        name: h.name,
        slug: h.slug,
        city: h.city,
        state: h.state,
        locality: h.locality,
        propertyType: h.propertyType,
        amenities: Array.isArray(h.amenities) ? h.amenities : [],
        startingPrice: Math.min(...prices),
        coverImage: h.coverImage,
        ratingAverage: typeof h.ratingAverage === 'number' ? h.ratingAverage : undefined,
        ratingCount: typeof h.ratingCount === 'number' ? h.ratingCount : undefined,
        isAvailable,
      });
    })
  );

  const { exactMatches, alternatives } = rankHotelRecommendations(candidates, {
    city: preferences.city,
    checkIn,
    checkOut,
    guests,
    rooms,
    budget: preferences.maxPricePerNight
      ? { maxPricePerNight: preferences.maxPricePerNight }
      : undefined,
    amenities: preferences.amenities,
    minRating: preferences.minRating,
    propertyType: preferences.propertyType,
  });

  const shortlist = (exactMatches.length > 0 ? exactMatches : alternatives).slice(0, 6);

  if (shortlist.length === 0) {
    return {
      aiPowered,
      extractedPreferences: preferences,
      summary: 'No published hotels matched your current filters. Try broadening your destination or budget.',
      hotels: [],
    };
  }

  // Deterministic fallback mapping
  const fallbackHotels: AIRecommendedHotel[] = shortlist.map((h, idx) => ({
    ...h,
    aiMatchScore: Math.max(60, Math.min(98, Math.round(95 - idx * 6))),
    aiReason:
      h.matchReasons[0] ||
      `${h.propertyType} in ${h.locality}, ${h.city} starting at ₹${h.startingPrice.toLocaleString('en-IN')}/night.`,
    bestFor: h.withinBudget ? 'Best Match' : 'Close Alternative',
  }));

  if (!provider) {
    return {
      aiPowered: false,
      extractedPreferences: preferences,
      summary: `Showing top ${fallbackHotels.length} verified stays ranked by budget, rating, and amenities.`,
      hotels: fallbackHotels,
    };
  }

  try {
    const aiReranked = await rerankWithAI(input, preferences, shortlist, provider);
    const shortlistMap = new Map(shortlist.map((h) => [h._id, h]));

    // Validate AI hotelIds strictly against verified DB shortlist (prevent hallucinations)
    const verifiedRanked: AIRecommendedHotel[] = [];
    const seen = new Set<string>();

    for (const item of aiReranked.rankings) {
      const realHotel = shortlistMap.get(item.hotelId);
      if (!realHotel || seen.has(realHotel._id)) continue;
      seen.add(realHotel._id);

      verifiedRanked.push({
        ...realHotel,
        aiMatchScore: Math.round(item.aiMatchScore),
        aiReason: item.aiReason,
        bestFor: item.bestFor,
      });
    }

    if (verifiedRanked.length > 0) {
      return {
        aiPowered: true,
        extractedPreferences: preferences,
        summary: aiReranked.summary,
        hotels: verifiedRanked,
      };
    }
  } catch (err) {
    console.warn('[AI Recommender] Rerank fallback:', err instanceof Error ? err.message : err);
  }

  return {
    aiPowered: false,
    extractedPreferences: preferences,
    summary: `Showing top ${fallbackHotels.length} verified stays ranked by budget, rating, and amenities.`,
    hotels: fallbackHotels,
  };
}
