import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AIProviderError } from '@/lib/ai/provider';
import { runHotelRecommendationAgent } from '@/services/ai-agent.service';

const messageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().trim().min(1, 'Message cannot be empty').max(1500, 'Message is too long'),
});

const recommendRequestSchema = z.object({
  messages: z
    .array(messageSchema)
    .min(1, 'At least one message is required')
    .max(20, 'Conversation history limit exceeded'),
  context: z
    .object({
      lastCriteria: z.record(z.string(), z.unknown()).optional(),
      lastRecommendations: z.array(z.record(z.string(), z.unknown())).max(10).optional(),
    })
    .optional(),
});

// Simple sliding-window rate limiter per client IP (20 requests / 60s)
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 20;
const requestLogByIp = new Map<string, number[]>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const timestamps = (requestLogByIp.get(ip) || []).filter((ts) => now - ts < RATE_WINDOW_MS);
  if (timestamps.length >= RATE_LIMIT_MAX) {
    requestLogByIp.set(ip, timestamps);
    return true;
  }
  timestamps.push(now);
  requestLogByIp.set(ip, timestamps);
  return false;
}

export async function POST(req: NextRequest) {
  try {
    const clientIp =
      req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      req.headers.get('x-real-ip') ||
      'local';

    if (isRateLimited(clientIp)) {
      return NextResponse.json(
        {
          success: false,
          code: 'RATE_LIMITED',
          error: 'Too many AI requests. Please wait a moment before trying again.',
        },
        { status: 429 }
      );
    }

    const rawText = await req.text();
    if (rawText.length > 32_000) {
      return NextResponse.json(
        { success: false, error: 'Request payload is too large' },
        { status: 413 }
      );
    }

    let body: unknown;
    try {
      body = JSON.parse(rawText);
    } catch {
      return NextResponse.json({ success: false, error: 'Invalid JSON payload' }, { status: 400 });
    }

    const parsed = recommendRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid request' },
        { status: 400 }
      );
    }

    const { messages, context } = parsed.data;
    const lastMessage = messages[messages.length - 1];
    if (lastMessage.role !== 'user') {
      return NextResponse.json(
        { success: false, error: 'The latest message must be from the user' },
        { status: 400 }
      );
    }

    const result = await runHotelRecommendationAgent(messages, context as any);

    return NextResponse.json({
      success: true,
      data: {
        reply: result.reply,
        recommendations: result.recommendations,
        comparison: result.comparison,
        context: result.updatedContext,
        toolCallsUsed: result.toolCallsUsed,
      },
    });
  } catch (error) {
    if (error instanceof AIProviderError) {
      return NextResponse.json(
        {
          success: false,
          code: error.code,
          error: error.message,
        },
        { status: error.statusCode }
      );
    }

    console.error('AI recommendation route error:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Unable to process AI recommendation right now. Please try again.',
      },
      { status: 500 }
    );
  }
}
