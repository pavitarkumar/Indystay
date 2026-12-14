import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  HotelCandidate,
  rankHotelRecommendations,
  resolveEffectiveBudgetBounds,
  computeEstimatedPricing,
} from '@/services/recommendation.service';
import { AIProvider, AIProviderError, resolveAIProviderConfig } from '@/lib/ai/provider';

const {
  mockHotelFind,
  mockHotelFindOne,
  mockReviewFind,
  mockGetAvailability,
  mockConnectToDatabase,
} = vi.hoisted(() => ({
  mockHotelFind: vi.fn(),
  mockHotelFindOne: vi.fn(),
  mockReviewFind: vi.fn(),
  mockGetAvailability: vi.fn(),
  mockConnectToDatabase: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/db/connection', () => ({
  connectToDatabase: mockConnectToDatabase,
}));

vi.mock('@/models/Hotel', () => ({
  Hotel: {
    find: mockHotelFind,
    findOne: mockHotelFindOne,
  },
}));

vi.mock('@/models/Review', () => ({
  Review: {
    find: mockReviewFind,
  },
}));

vi.mock('@/services/inventory.service', () => ({
  getHotelRoomTypesAvailability: mockGetAvailability,
}));

import { executeAITool, createToolExecutionContext } from '@/services/agent-tools.service';
import { runHotelRecommendationAgent } from '@/services/ai-agent.service';

const SAMPLE_CANDIDATES: HotelCandidate[] = [
  {
    _id: '507f1f77bcf86cd799439011',
    name: 'Goa Palms Resort',
    slug: 'goa-palms-resort',
    city: 'Goa',
    state: 'Goa',
    locality: 'Calangute',
    propertyType: 'RESORT',
    amenities: ['Swimming Pool', 'Free Wi-Fi', 'Parking', 'Breakfast'],
    startingPrice: 2600,
    coverImage: { url: 'https://images.unsplash.com/photo-1566073771259-6a8506099945' },
    ratingAverage: 4.6,
    ratingCount: 24,
    isAvailable: true,
  },
  {
    _id: '507f1f77bcf86cd799439012',
    name: 'Budget Inn Goa',
    slug: 'budget-inn-goa',
    city: 'Goa',
    state: 'Goa',
    locality: 'Baga',
    propertyType: 'HOTEL',
    amenities: ['Wi-Fi'],
    startingPrice: 1800,
    ratingAverage: 3.5,
    ratingCount: 5,
    isAvailable: true,
  },
  {
    _id: '507f1f77bcf86cd799439013',
    name: 'Grand Heritage Goa',
    slug: 'grand-heritage-goa',
    city: 'Goa',
    state: 'Goa',
    locality: 'Candolim',
    propertyType: 'RESORT',
    amenities: ['Swimming Pool', 'Spa', 'Free Wi-Fi'],
    startingPrice: 6500,
    ratingAverage: 4.9,
    ratingCount: 40,
    isAvailable: true,
  },
  {
    _id: '507f1f77bcf86cd799439014',
    name: 'Sold Out Beach Villa',
    slug: 'sold-out-beach-villa',
    city: 'Goa',
    state: 'Goa',
    locality: 'Anjuna',
    propertyType: 'VILLA',
    amenities: ['Swimming Pool', 'Free Wi-Fi'],
    startingPrice: 2800,
    ratingAverage: 4.7,
    ratingCount: 15,
    isAvailable: false,
  },
  {
    _id: '507f1f77bcf86cd799439015',
    name: 'Unrated Cozy Stay',
    slug: 'unrated-cozy-stay',
    city: 'Goa',
    state: 'Goa',
    locality: 'Panjim',
    propertyType: 'HOMESTAY',
    amenities: [],
    startingPrice: 2200,
    isAvailable: true,
  },
];

describe('AI Hotel Recommendation Engine & Agent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // 1. Budget-based search & 4. Rating-based ranking (not blindly cheapest first)
  it('prioritizes within-budget hotels and balances rating/amenities over blindly picking cheapest', () => {
    const { exactMatches, alternatives } = rankHotelRecommendations(SAMPLE_CANDIDATES, {
      city: 'Goa',
      budget: { maxPricePerNight: 3000 },
      amenities: ['pool', 'wifi'],
    });

    expect(exactMatches.length).toBeGreaterThanOrEqual(1);
    expect(exactMatches[0].slug).toBe('goa-palms-resort');
    expect(exactMatches[0].withinBudget).toBe(true);

    // Over-budget ₹6500 (>40% over ₹3000) is not in exactMatches
    expect(exactMatches.some((h) => h.slug === 'grand-heritage-goa')).toBe(false);
    // Sold-out hotel is excluded when no dates? Wait: no dates specified here, so check missedRequirements
    expect(alternatives.some((h) => h.slug === 'budget-inn-goa')).toBe(true);
  });

  // 2. Destination-based search via search_hotels tool
  it('executes destination-based search against MongoDB models and returns verified snapshots', async () => {
    mockHotelFind.mockReturnValue({
      limit: vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue([
          {
            _id: '507f1f77bcf86cd799439021',
            name: 'Jaipur Haveli',
            slug: 'jaipur-haveli',
            city: 'Jaipur',
            state: 'Rajasthan',
            locality: 'Amer Road',
            propertyType: 'BOUTIQUE',
            amenities: ['Free Wi-Fi', 'Breakfast'],
            ratingAverage: 4.8,
            ratingCount: 18,
          },
        ]),
      }),
    });

    mockGetAvailability.mockResolvedValue([
      {
        roomType: { _id: 'rt1', name: 'Royal Suite', maxOccupancy: 2 },
        basePrice: 3200,
        availableRoomsCount: 3,
      },
    ]);

    const ctx = createToolExecutionContext();
    const res = await executeAITool(
      'search_hotels',
      { city: 'Jaipur', guests: 2, rooms: 1 },
      ctx
    );

    expect(res.success).toBe(true);
    const hotels = res.hotels as any[];
    expect(hotels).toHaveLength(1);
    expect(hotels[0].name).toBe('Jaipur Haveli');
    expect(hotels[0].slug).toBe('jaipur-haveli');
    expect(ctx.verifiedHotels.has('507f1f77bcf86cd799439021')).toBe(true);
  });

  // 3. Amenity filtering
  it('matches requested amenities with synonyms like pool and wifi', () => {
    const { exactMatches } = rankHotelRecommendations(SAMPLE_CANDIDATES, {
      amenities: ['swimming pool', 'wifi'],
      budget: { maxPricePerNight: 4000 },
    });

    expect(exactMatches.map((h) => h.slug)).toContain('goa-palms-resort');
    expect(exactMatches.map((h) => h.slug)).not.toContain('budget-inn-goa');
  });

  // 5. Total stay budget calculation (with 12% GST)
  it('calculates per-night budget from total stay budget including 12% GST', () => {
    const bounds = resolveEffectiveBudgetBounds(
      { totalBudget: 10000, nights: 3 },
      1
    );
    // 10000 / (3 * 1.12) = 2976
    expect(bounds.effectiveMaxPerNight).toBe(2976);

    const pricing = computeEstimatedPricing(2500, {
      checkIn: '2026-12-10',
      checkOut: '2026-12-13',
      rooms: 1,
    });
    expect(pricing.numberOfNights).toBe(3);
    expect(pricing.roomCost).toBe(7500);
    expect(pricing.taxesAndFees).toBe(900); // 12% GST
    expect(pricing.totalEstimatedPrice).toBe(8400);
    expect(pricing.isEstimate).toBe(false);
  });

  // 6. Date-based availability filtering
  it('excludes unavailable hotels when checkIn and checkOut dates are specified', () => {
    const { exactMatches, alternatives } = rankHotelRecommendations(SAMPLE_CANDIDATES, {
      checkIn: '2026-12-20',
      checkOut: '2026-12-22',
      budget: { maxPricePerNight: 3500 },
    });

    const allReturned = [...exactMatches, ...alternatives];
    expect(allReturned.some((h) => h.slug === 'sold-out-beach-villa')).toBe(false);
  });

  // 7. No hotels matching requirements -> honest alternatives with missedRequirements
  it('returns closest alternatives with clear missedRequirements when no exact match exists', () => {
    const { exactMatches, alternatives } = rankHotelRecommendations(SAMPLE_CANDIDATES, {
      budget: { maxPricePerNight: 2500 },
      amenities: ['Spa'],
    });

    expect(exactMatches).toHaveLength(0);
    expect(alternatives.length).toBeGreaterThan(0);
    expect(alternatives[0].missedRequirements.length).toBeGreaterThan(0);
  });

  // 8. Hotels with missing ratings or amenity data
  it('handles hotels with missing ratings or empty amenities without fabricating values', () => {
    const { exactMatches } = rankHotelRecommendations(
      [SAMPLE_CANDIDATES[4]],
      { budget: { maxPricePerNight: 3000 } }
    );

    expect(exactMatches).toHaveLength(1);
    expect(exactMatches[0].ratingAverage).toBeUndefined();
    expect(exactMatches[0].amenities).toEqual([]);
  });

  // 9. Follow-up messages using previous search context & 12. Preventing fabricated hotels
  it('preserves conversation context across follow-up messages and only returns verified DB hotels', async () => {
    mockHotelFind.mockReturnValue({
      limit: vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue([
          {
            _id: '507f1f77bcf86cd799439011',
            name: 'Goa Palms Resort',
            slug: 'goa-palms-resort',
            city: 'Goa',
            state: 'Goa',
            locality: 'Calangute',
            propertyType: 'RESORT',
            amenities: ['Swimming Pool', 'Free Wi-Fi'],
            ratingAverage: 4.6,
            ratingCount: 24,
          },
        ]),
      }),
    });
    mockGetAvailability.mockResolvedValue([
      {
        roomType: { _id: 'rt1', name: 'Deluxe Room', maxOccupancy: 2 },
        basePrice: 2600,
        availableRoomsCount: 4,
      },
    ]);

    let turn = 0;
    const mockProvider: AIProvider = {
      name: 'gemini',
      model: 'mock-model',
      complete: vi.fn().mockImplementation(async (req) => {
        turn++;
        if (turn === 1) {
          return {
            content: null,
            toolCalls: [
              {
                id: 'call_1',
                name: 'search_hotels',
                arguments: { city: 'Goa', maxPricePerNight: 4000 },
              },
            ],
            finishReason: 'tool_calls',
            model: 'mock-model',
            provider: 'gemini',
          };
        }
        if (turn === 3) {
          // Verify system prompt includes context on follow-up
          const sysMsg = req.messages.find((m: any) => m.role === 'system')?.content || '';
          expect(sysMsg).toContain('goa-palms-resort');
        }
        return {
          content: 'Goa Palms Resort has a rating of 4.6/5 and is ₹2,600/night.',
          toolCalls: [],
          finishReason: 'stop',
          model: 'mock-model',
          provider: 'gemini',
        };
      }),
    };

    const firstResult = await runHotelRecommendationAgent(
      [{ role: 'user', content: 'Find hotels in Goa under ₹4000' }],
      undefined,
      mockProvider
    );

    // 14. Correct hotel links & IDs
    expect(firstResult.recommendations).toHaveLength(1);
    expect(firstResult.recommendations[0]._id).toBe('507f1f77bcf86cd799439011');
    expect(firstResult.recommendations[0].slug).toBe('goa-palms-resort');

    const followUpResult = await runHotelRecommendationAgent(
      [
        { role: 'user', content: 'Find hotels in Goa under ₹4000' },
        { role: 'assistant', content: firstResult.reply },
        { role: 'user', content: 'Which one has the best rating?' },
      ],
      firstResult.updatedContext,
      mockProvider
    );

    expect(followUpResult.reply).toContain('4.6/5');
  });

  // 10. Invalid AI tool arguments
  it('rejects invalid AI tool arguments via Zod validation', async () => {
    const ctx = createToolExecutionContext();
    const res = await executeAITool(
      'search_hotels',
      { maxPricePerNight: -500, guests: 0 },
      ctx
    );
    expect(res.success).toBe(false);
    expect(String(res.error)).toContain('Invalid search arguments');
  });

  // 11. AI provider failure & missing key handling
  it('handles missing AI provider keys and provider errors gracefully', async () => {
    const origGemini = process.env.GEMINI_API_KEY;
    const origOpenai = process.env.OPENAI_API_KEY;
    const origGeneric = process.env.AI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    delete process.env.AI_API_KEY;

    expect(resolveAIProviderConfig()).toBeNull();

    process.env.GEMINI_API_KEY = origGemini;
    process.env.OPENAI_API_KEY = origOpenai;
    process.env.AI_API_KEY = origGeneric;

    const failingProvider: AIProvider = {
      name: 'openai',
      model: 'mock',
      complete: vi.fn().mockRejectedValue(
        new AIProviderError('AI provider request timed out', 'TIMEOUT', 504)
      ),
    };

    await expect(
      runHotelRecommendationAgent(
        [{ role: 'user', content: 'Find hotels in Goa' }],
        undefined,
        failingProvider
      )
    ).rejects.toThrow('AI provider request timed out');
  });

  // 13. Security restrictions on AI tools
  it('blocks unauthorized or non-read-only tool calls such as admin or booking mutations', async () => {
    const ctx = createToolExecutionContext();
    const blockedTools = ['create_booking', 'approve_hotel', 'delete_user', 'update_room_price'];

    for (const toolName of blockedTools) {
      const res = await executeAITool(toolName, { hotelId: '123' }, ctx);
      expect(res.success).toBe(false);
      expect(String(res.error)).toContain('not permitted');
    }
  });
});
