import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { AIProviderError } from '../../src/lib/ai/provider';
import { runHotelRecommendationAgent } from '../../src/services/ai-agent.service';
import { connectBackendDatabase } from '../db';

export const aiRouter = Router();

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

// POST /api/ai/recommend
aiRouter.post('/recommend', async (req: Request, res: Response) => {
  try {
    const clientIp = req.ip || 'local';
    if (isRateLimited(clientIp)) {
      return res.status(429).json({
        success: false,
        code: 'RATE_LIMITED',
        error: 'Too many AI requests. Please wait a moment before trying again.',
      });
    }

    const parsed = recommendRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.issues[0]?.message || 'Invalid request',
      });
    }

    const { messages, context } = parsed.data;
    const lastMessage = messages[messages.length - 1];
    if (lastMessage.role !== 'user') {
      return res.status(400).json({
        success: false,
        error: 'The latest message must be from the user',
      });
    }

    await connectBackendDatabase();
    const result = await runHotelRecommendationAgent(messages, context as any);

    return res.json({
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
      console.error(`[AI Express Route] AIProviderError (${error.code}): ${error.message}`);
      return res.status(error.statusCode).json({
        success: false,
        code: error.code,
        error: error.message,
      });
    }

    console.error('[AI Express Route] Unexpected error:', error);
    return res.status(500).json({
      success: false,
      error: 'Unable to process AI recommendation right now. Please try again.',
    });
  }
});
