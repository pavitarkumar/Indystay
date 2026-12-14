import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AIProvider } from '@/lib/ai/provider';

const {
  mockHotelFind,
  mockGetAvailability,
  mockConnectToDatabase,
} = vi.hoisted(() => ({
  mockHotelFind: vi.fn(),
  mockGetAvailability: vi.fn(),
  mockConnectToDatabase: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/db/connection', () => ({
  connectToDatabase: mockConnectToDatabase,
}));

vi.mock('@/models/Hotel', () => ({
  Hotel: {
    find: mockHotelFind,
  },
}));

vi.mock('@/services/inventory.service', () => ({
  getHotelRoomTypesAvailability: mockGetAvailability,
}));

import { getAIHotelRecommendations } from '@/services/ai-rerank.service';

describe('Non-Chatbot AI Hotel Recommender Engine', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mockHotelFind.mockReturnValue({
      limit: vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue([
          {
            _id: 'hotel_1',
            name: 'Goa Palms Resort',
            slug: 'goa-palms-resort',
            city: 'Goa',
            state: 'Goa',
            locality: 'Calangute',
            propertyType: 'RESORT',
            amenities: ['Swimming Pool', 'Free Wi-Fi', 'Spa'],
            ratingAverage: 4.8,
            ratingCount: 45,
          },
          {
            _id: 'hotel_2',
            name: 'City Budget Inn',
            slug: 'city-budget-inn',
            city: 'Goa',
            state: 'Goa',
            locality: 'Panjim',
            propertyType: 'HOTEL',
            amenities: ['Free Wi-Fi'],
            ratingAverage: 3.9,
            ratingCount: 12,
          },
        ]),
      }),
    });

    mockGetAvailability.mockImplementation(async (hotelId: string) => {
      if (hotelId === 'hotel_1') {
        return [{ roomType: { maxOccupancy: 2 }, basePrice: 3600, availableRoomsCount: 3 }];
      }
      return [{ roomType: { maxOccupancy: 2 }, basePrice: 2100, availableRoomsCount: 4 }];
    });
  });

  it('extracts preferences, re-ranks verified hotels with AI, and filters out hallucinated IDs', async () => {
    let callCount = 0;
    const mockProvider: AIProvider = {
      name: 'gemini',
      model: 'gemini-3.5-flash-lite',
      complete: vi.fn().mockImplementation(async () => {
        callCount++;
        if (callCount === 1) {
          return {
            content: JSON.stringify({
              city: 'Goa',
              maxPricePerNight: 4000,
              amenities: ['Swimming Pool'],
              propertyType: 'RESORT',
              tripVibe: 'Romantic getaway',
            }),
            toolCalls: [],
            finishReason: 'stop',
            model: 'gemini-3.5-flash-lite',
            provider: 'gemini',
          };
        }
        return {
          content: JSON.stringify({
            summary: 'Top romantic resort match in Goa under ₹4,000/night.',
            rankings: [
              {
                hotelId: 'fake_hallucinated_id',
                aiMatchScore: 99,
                aiReason: 'Invented hotel',
                bestFor: 'Fake',
              },
              {
                hotelId: 'hotel_1',
                aiMatchScore: 96,
                aiReason: '4.8/5 rated Calangute resort with Swimming Pool and Spa at ₹3,600/night.',
                bestFor: 'Couples & Spa',
              },
            ],
          }),
          toolCalls: [],
          finishReason: 'stop',
          model: 'gemini-3.5-flash-lite',
          provider: 'gemini',
        };
      }),
    };

    const result = await getAIHotelRecommendations(
      { query: 'Romantic resort in Goa under ₹4000 with pool' },
      mockProvider
    );

    expect(result.aiPowered).toBe(true);
    expect(result.extractedPreferences.city).toBe('Goa');
    expect(result.hotels).toHaveLength(1);
    expect(result.hotels[0]._id).toBe('hotel_1');
    expect(result.hotels[0].aiMatchScore).toBe(96);
    expect(result.hotels[0].bestFor).toBe('Couples & Spa');
  });

  it('falls back gracefully to deterministic ranking when AI provider fails', async () => {
    const failingProvider: AIProvider = {
      name: 'gemini',
      model: 'gemini-3.5-flash-lite',
      complete: vi.fn().mockRejectedValue(new Error('Upstream 503')),
    };

    const result = await getAIHotelRecommendations(
      { query: 'Hotels in Goa under ₹4000', city: 'Goa', maxPricePerNight: 4000 },
      failingProvider
    );

    expect(result.aiPowered).toBe(false);
    expect(result.hotels.length).toBeGreaterThan(0);
    expect(result.hotels[0].aiMatchScore).toBeGreaterThan(0);
  });
});
