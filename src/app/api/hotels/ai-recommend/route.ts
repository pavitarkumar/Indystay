import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAIHotelRecommendations } from '@/services/ai-rerank.service';

const requestSchema = z.object({
  query: z.string().trim().min(2, 'Please describe what kind of stay you are looking for').max(400),
  city: z.string().trim().max(100).optional(),
  checkIn: z.string().trim().max(30).optional(),
  checkOut: z.string().trim().max(30).optional(),
  guests: z.coerce.number().int().min(1).max(30).optional(),
  rooms: z.coerce.number().int().min(1).max(15).optional(),
  maxPricePerNight: z.coerce.number().min(0).max(500000).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const parsed = requestSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid recommendation request' },
        { status: 400 }
      );
    }

    const result = await getAIHotelRecommendations(parsed.data);

    return NextResponse.json({
      success: true,
      data: result,
    });
  } catch (error) {
    console.error('[API /hotels/ai-recommend] Error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to generate AI hotel recommendations' },
      { status: 500 }
    );
  }
}
