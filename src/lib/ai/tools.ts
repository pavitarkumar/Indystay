import { z } from 'zod';
import { AIToolDefinition } from './provider';

export const ALLOWED_AI_TOOL_NAMES = [
  'search_hotels',
  'check_hotel_availability',
  'get_hotel_details',
  'compare_hotels',
  'get_hotel_reviews',
] as const;

export type AllowedAIToolName = (typeof ALLOWED_AI_TOOL_NAMES)[number];

export const searchHotelsToolSchema = z.object({
  city: z.string().trim().max(100).optional(),
  keywords: z.string().trim().max(120).optional(),
  minPricePerNight: z.coerce.number().min(0).max(500000).optional(),
  maxPricePerNight: z.coerce.number().min(0).max(500000).optional(),
  totalBudget: z.coerce.number().min(0).max(2000000).optional(),
  nights: z.coerce.number().int().min(1).max(60).optional(),
  isApproximateBudget: z.boolean().optional(),
  isFlexibleBudget: z.boolean().optional(),
  checkIn: z.string().trim().max(30).optional(),
  checkOut: z.string().trim().max(30).optional(),
  guests: z.coerce.number().int().min(1).max(30).default(2),
  rooms: z.coerce.number().int().min(1).max(15).default(1),
  minRating: z.coerce.number().min(1).max(5).optional(),
  amenities: z.array(z.string().trim().max(60)).max(15).optional(),
  propertyType: z.enum(['HOTEL', 'RESORT', 'HOMESTAY', 'VILLA', 'BOUTIQUE', 'ALL']).optional(),
  prioritizeValue: z.boolean().optional(),
  prioritizeRating: z.boolean().optional(),
  limit: z.coerce.number().int().min(1).max(8).default(5),
});

export const checkAvailabilityToolSchema = z.object({
  hotelIdOrSlug: z.string().trim().min(1).max(120),
  checkInDate: z.string().trim().min(4).max(30),
  checkOutDate: z.string().trim().min(4).max(30),
  guests: z.coerce.number().int().min(1).max(30).default(2),
  rooms: z.coerce.number().int().min(1).max(15).default(1),
});

export const getHotelDetailsToolSchema = z.object({
  hotelIdOrSlug: z.string().trim().min(1).max(120),
  checkInDate: z.string().trim().max(30).optional(),
  checkOutDate: z.string().trim().max(30).optional(),
});

export const compareHotelsToolSchema = z.object({
  hotelIdsOrSlugs: z.array(z.string().trim().min(1).max(120)).min(2).max(4),
  checkInDate: z.string().trim().max(30).optional(),
  checkOutDate: z.string().trim().max(30).optional(),
  nights: z.coerce.number().int().min(1).max(60).optional(),
  rooms: z.coerce.number().int().min(1).max(15).default(1),
});

export const getHotelReviewsToolSchema = z.object({
  hotelIdOrSlug: z.string().trim().min(1).max(120),
  limit: z.coerce.number().int().min(1).max(15).default(8),
});

export const AI_TOOL_DEFINITIONS: AIToolDefinition[] = [
  {
    name: 'search_hotels',
    description:
      'Search approved and published IndiStay hotels by city/destination, budget (per-night or total stay), dates, guests, rooms, rating, amenities, property type, or keywords. Returns ranked hotels with real pricing, availability, and match reasons.',
    parameters: {
      type: 'object',
      properties: {
        city: { type: 'string', description: 'City, locality, or destination (e.g., Goa, Jaipur, Mumbai, Manali).' },
        keywords: { type: 'string', description: 'Optional hotel name or descriptive keywords (e.g., mountain view, heritage, beachfront).' },
        minPricePerNight: { type: 'number', description: 'Minimum price per night in INR.' },
        maxPricePerNight: { type: 'number', description: 'Maximum price per night in INR.' },
        totalBudget: { type: 'number', description: 'Total stay budget in INR (including taxes) when user specifies a total trip budget.' },
        nights: { type: 'number', description: 'Number of nights for the stay if mentioned without exact dates.' },
        isApproximateBudget: { type: 'boolean', description: 'True when user says "around ₹5000" or similar approximate budget.' },
        isFlexibleBudget: { type: 'boolean', description: 'True when user says they can spend a little more for a better hotel.' },
        checkIn: { type: 'string', description: 'Check-in date in YYYY-MM-DD format.' },
        checkOut: { type: 'string', description: 'Check-out date in YYYY-MM-DD format.' },
        guests: { type: 'number', description: 'Total number of guests (default 2).' },
        rooms: { type: 'number', description: 'Number of rooms needed (default 1).' },
        minRating: { type: 'number', description: 'Minimum guest rating from 1 to 5.' },
        amenities: {
          type: 'array',
          items: { type: 'string' },
          description: 'Requested amenities such as Swimming Pool, Free Wi-Fi, Parking, Spa, Breakfast, Gym, Mountain View.',
        },
        propertyType: {
          type: 'string',
          enum: ['HOTEL', 'RESORT', 'HOMESTAY', 'VILLA', 'BOUTIQUE', 'ALL'],
          description: 'Type of property.',
        },
        prioritizeValue: { type: 'boolean', description: 'True when user asks for best value for money.' },
        prioritizeRating: { type: 'boolean', description: 'True when user asks for highest-rated or best-reviewed hotels.' },
        limit: { type: 'number', description: 'Maximum number of hotels to return (1-8, default 5).' },
      },
    },
  },
  {
    name: 'check_hotel_availability',
    description:
      'Check real-time physical room availability and exact pricing breakdown for a specific hotel and date range.',
    parameters: {
      type: 'object',
      properties: {
        hotelIdOrSlug: { type: 'string', description: 'The hotel _id or slug from search results.' },
        checkInDate: { type: 'string', description: 'Check-in date (YYYY-MM-DD).' },
        checkOutDate: { type: 'string', description: 'Check-out date (YYYY-MM-DD).' },
        guests: { type: 'number', description: 'Number of guests.' },
        rooms: { type: 'number', description: 'Number of rooms needed.' },
      },
      required: ['hotelIdOrSlug', 'checkInDate', 'checkOutDate'],
    },
  },
  {
    name: 'get_hotel_details',
    description:
      'Get full details of a specific hotel including description, location, room types, room pricing, amenities, policies, ratings, images, and recent reviews.',
    parameters: {
      type: 'object',
      properties: {
        hotelIdOrSlug: { type: 'string', description: 'The hotel _id or slug.' },
        checkInDate: { type: 'string', description: 'Optional check-in date (YYYY-MM-DD).' },
        checkOutDate: { type: 'string', description: 'Optional check-out date (YYYY-MM-DD).' },
      },
      required: ['hotelIdOrSlug'],
    },
  },
  {
    name: 'compare_hotels',
    description:
      'Compare 2 to 4 hotels side by side on price, rating, amenities, location, room options, and value for money.',
    parameters: {
      type: 'object',
      properties: {
        hotelIdsOrSlugs: {
          type: 'array',
          items: { type: 'string' },
          description: 'Array of 2 to 4 hotel IDs or slugs to compare.',
        },
        checkInDate: { type: 'string', description: 'Optional check-in date (YYYY-MM-DD).' },
        checkOutDate: { type: 'string', description: 'Optional check-out date (YYYY-MM-DD).' },
        nights: { type: 'number', description: 'Optional number of nights.' },
        rooms: { type: 'number', description: 'Optional number of rooms.' },
      },
      required: ['hotelIdsOrSlugs'],
    },
  },
  {
    name: 'get_hotel_reviews',
    description:
      'Retrieve published customer reviews and rating summary for a specific hotel.',
    parameters: {
      type: 'object',
      properties: {
        hotelIdOrSlug: { type: 'string', description: 'The hotel _id or slug.' },
        limit: { type: 'number', description: 'Maximum reviews to return (default 8).' },
      },
      required: ['hotelIdOrSlug'],
    },
  },
];
