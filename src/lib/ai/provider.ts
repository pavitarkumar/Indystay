import { z } from 'zod';

export type AIProviderName = 'openai' | 'gemini';

export interface AIToolParameterSchema {
  type: 'object';
  properties: Record<string, unknown>;
  required?: string[];
}

export interface AIToolDefinition {
  name: string;
  description: string;
  parameters: AIToolParameterSchema;
}

export interface AIToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  thoughtSignature?: string;
}

export type AIMessageRole = 'system' | 'user' | 'assistant' | 'tool';

export interface AIMessage {
  role: AIMessageRole;
  content: string;
  toolCallId?: string;
  toolName?: string;
  toolCalls?: AIToolCall[];
}

export interface AICompletionRequest {
  messages: AIMessage[];
  tools?: AIToolDefinition[];
  temperature?: number;
  maxTokens?: number;
}

export interface AICompletionResponse {
  content: string | null;
  toolCalls: AIToolCall[];
  finishReason: 'stop' | 'tool_calls' | 'length' | 'error';
  model: string;
  provider: AIProviderName;
}

export interface AIProvider {
  readonly name: AIProviderName;
  readonly model: string;
  complete(request: AICompletionRequest): Promise<AICompletionResponse>;
}

export type AIErrorCode =
  | 'NOT_CONFIGURED'
  | 'RATE_LIMITED'
  | 'TIMEOUT'
  | 'UPSTREAM_ERROR'
  | 'MALFORMED_RESPONSE';

export class AIProviderError extends Error {
  constructor(
    message: string,
    public readonly code: AIErrorCode,
    public readonly statusCode: number = 500
  ) {
    super(message);
    this.name = 'AIProviderError';
  }
}

export interface AIProviderConfig {
  provider: AIProviderName;
  apiKey: string;
  model: string;
  baseUrl?: string;
  timeoutMs: number;
}

export function resolveAIProviderConfig(): AIProviderConfig | null {
  const stripQuotes = (v?: string) => v?.trim().replace(/^["']|["']$/g, '').trim();
  const explicitProvider = stripQuotes(process.env.AI_PROVIDER)?.toLowerCase();
  const geminiKey = stripQuotes(process.env.GEMINI_API_KEY);
  const openaiKey = stripQuotes(process.env.OPENAI_API_KEY);
  const genericKey = stripQuotes(process.env.AI_API_KEY);
  const timeoutMs = Math.min(Math.max(Number(process.env.AI_TIMEOUT_MS) || 25000, 3000), 60000);

  if (explicitProvider === 'gemini') {
    const apiKey = geminiKey || genericKey;
    if (!apiKey) return null;
    return {
      provider: 'gemini',
      apiKey,
      model: stripQuotes(process.env.AI_MODEL) || 'gemini-3.5-flash-lite',
      baseUrl: stripQuotes(process.env.AI_BASE_URL) || 'https://generativelanguage.googleapis.com/v1beta',
      timeoutMs,
    };
  }

  if (explicitProvider === 'openai') {
    const apiKey = openaiKey || genericKey;
    if (!apiKey) return null;
    return {
      provider: 'openai',
      apiKey,
      model: stripQuotes(process.env.AI_MODEL) || 'gpt-4o-mini',
      baseUrl: stripQuotes(process.env.AI_BASE_URL) || 'https://api.openai.com/v1',
      timeoutMs,
    };
  }

  // Auto-detect from available environment keys
  if (geminiKey) {
    return {
      provider: 'gemini',
      apiKey: geminiKey,
      model: stripQuotes(process.env.AI_MODEL) || 'gemini-3.5-flash-lite',
      baseUrl: stripQuotes(process.env.AI_BASE_URL) || 'https://generativelanguage.googleapis.com/v1beta',
      timeoutMs,
    };
  }

  const fallbackOpenAIKey = openaiKey || genericKey;
  if (fallbackOpenAIKey) {
    return {
      provider: 'openai',
      apiKey: fallbackOpenAIKey,
      model: process.env.AI_MODEL?.trim() || 'gpt-4o-mini',
      baseUrl: process.env.AI_BASE_URL?.trim() || 'https://api.openai.com/v1',
      timeoutMs,
    };
  }

  return null;
}

function safeParseJsonObject(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }
  return {};
}

class OpenAIProvider implements AIProvider {
  readonly name: AIProviderName = 'openai';
  readonly model: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(config: AIProviderConfig) {
    this.apiKey = config.apiKey;
    this.model = config.model;
    this.baseUrl = (config.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
    this.timeoutMs = config.timeoutMs;
  }

  async complete(request: AICompletionRequest): Promise<AICompletionResponse> {
    const openAIMessages = request.messages.map((msg) => {
      if (msg.role === 'tool') {
        return {
          role: 'tool',
          tool_call_id: msg.toolCallId || 'unknown',
          content: msg.content,
        };
      }
      if (msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0) {
        return {
          role: 'assistant',
          content: msg.content || null,
          tool_calls: msg.toolCalls.map((tc) => ({
            id: tc.id,
            type: 'function',
            function: {
              name: tc.name,
              arguments: JSON.stringify(tc.arguments),
            },
          })),
        };
      }
      return {
        role: msg.role,
        content: msg.content,
      };
    });

    const body: Record<string, unknown> = {
      model: this.model,
      messages: openAIMessages,
      temperature: request.temperature ?? 0.2,
      max_tokens: request.maxTokens ?? 1400,
    };

    if (request.tools && request.tools.length > 0) {
      body.tools = request.tools.map((t) => ({
        type: 'function',
        function: {
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        },
      }));
      body.tool_choice = 'auto';
    }

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
        throw new AIProviderError('AI provider request timed out', 'TIMEOUT', 504);
      }
      throw new AIProviderError('Unable to reach AI provider', 'UPSTREAM_ERROR', 502);
    }

    if (response.status === 429) {
      throw new AIProviderError('AI provider rate limit exceeded. Please try again shortly.', 'RATE_LIMITED', 429);
    }

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      console.error(`[GeminiProvider] Upstream error ${response.status}:`, errText.slice(0, 500));
      throw new AIProviderError(`AI provider returned status ${response.status}`, 'UPSTREAM_ERROR', 502);
    }

    let payload: any;
    try {
      payload = await response.json();
    } catch {
      throw new AIProviderError('Malformed JSON response from AI provider', 'MALFORMED_RESPONSE', 502);
    }

    const choice = payload?.choices?.[0];
    const message = choice?.message;
    if (!message) {
      throw new AIProviderError('AI provider returned an empty response', 'MALFORMED_RESPONSE', 502);
    }

    const rawToolCalls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
    const toolCalls: AIToolCall[] = rawToolCalls
      .filter((tc: any) => tc?.function?.name)
      .map((tc: any, idx: number) => ({
        id: String(tc.id || `call_${idx}_${Date.now()}`),
        name: String(tc.function.name),
        arguments: safeParseJsonObject(tc.function.arguments),
      }));

    return {
      content: typeof message.content === 'string' ? message.content : null,
      toolCalls,
      finishReason: toolCalls.length > 0 ? 'tool_calls' : 'stop',
      model: this.model,
      provider: 'openai',
    };
  }
}

class GeminiProvider implements AIProvider {
  readonly name: AIProviderName = 'gemini';
  readonly model: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(config: AIProviderConfig) {
    this.apiKey = config.apiKey;
    this.model = config.model;
    this.baseUrl = (config.baseUrl || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
    this.timeoutMs = config.timeoutMs;
  }

  async complete(request: AICompletionRequest): Promise<AICompletionResponse> {
    const systemParts: Array<{ text: string }> = [];
    const contents: Array<Record<string, unknown>> = [];

    for (const msg of request.messages) {
      if (msg.role === 'system') {
        systemParts.push({ text: msg.content });
        continue;
      }

      if (msg.role === 'user') {
        contents.push({
          role: 'user',
          parts: [{ text: msg.content }],
        });
        continue;
      }

      if (msg.role === 'assistant') {
        const parts: Array<Record<string, unknown>> = [];
        if (msg.content) {
          parts.push({ text: msg.content });
        }
        if (msg.toolCalls && msg.toolCalls.length > 0) {
          for (const tc of msg.toolCalls) {
            parts.push({
              functionCall: {
                name: tc.name,
                args: tc.arguments,
              },
              ...(tc.thoughtSignature ? { thoughtSignature: tc.thoughtSignature } : {}),
            });
          }
        }
        if (parts.length > 0) {
          contents.push({ role: 'model', parts });
        }
        continue;
      }

      if (msg.role === 'tool') {
        contents.push({
          role: 'user',
          parts: [
            {
              functionResponse: {
                name: msg.toolName || 'tool',
                response: {
                  result: safeParseJsonObject(msg.content),
                },
              },
            },
          ],
        });
      }
    }

    // Ensure the last message in contents is never role "model"
    while (contents.length > 0 && contents[contents.length - 1].role === 'model') {
      contents.pop();
    }
    if (contents.length === 0) {
      throw new AIProviderError('No user message available to send to Gemini.', 'MALFORMED_RESPONSE', 400);
    }

    const body: Record<string, unknown> = {
      contents,
      generationConfig: {
        temperature: request.temperature ?? 0.2,
        maxOutputTokens: request.maxTokens ?? 1400,
      },
    };

    if (systemParts.length > 0) {
      body.systemInstruction = { parts: systemParts };
    }

    if (request.tools && request.tools.length > 0) {
      body.tools = [
        {
          functionDeclarations: request.tools.map((t) => ({
            name: t.name,
            description: t.description,
            parameters: t.parameters,
          })),
        },
      ];
    }

    const url = `${this.baseUrl}/models/${encodeURIComponent(this.model)}:generateContent?key=${encodeURIComponent(this.apiKey)}`;
    const maxAttempts = 3;
    let response: Response | null = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch (err) {
        console.error(`[GeminiProvider] Network/timeout error (model=${this.model}, attempt=${attempt}):`, err);
        if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
          throw new AIProviderError('AI provider request timed out', 'TIMEOUT', 504);
        }
        throw new AIProviderError('Unable to reach AI provider', 'UPSTREAM_ERROR', 502);
      }

      if (response.status === 503 && attempt < maxAttempts) {
        const errPreview = await response.text().catch(() => '');
        console.warn(
          `[GeminiProvider] 503 Service Unavailable (model=${this.model}, attempt=${attempt}/${maxAttempts}). Retrying...`,
          errPreview.slice(0, 300)
        );
        await new Promise((resolve) => setTimeout(resolve, 800 * attempt));
        continue;
      }

      break;
    }

    if (!response) {
      throw new AIProviderError('Unable to reach AI provider', 'UPSTREAM_ERROR', 502);
    }

    if (response.status === 429) {
      const errText = await response.text().catch(() => '');
      console.error(`[GeminiProvider] Rate limited 429 (model=${this.model}):`, errText.slice(0, 500));
      throw new AIProviderError('AI provider rate limit exceeded. Please try again shortly.', 'RATE_LIMITED', 429);
    }

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      console.error(`[GeminiProvider] Upstream error ${response.status} (model=${this.model}):`, errText.slice(0, 1000));
      throw new AIProviderError(`AI provider returned status ${response.status}`, 'UPSTREAM_ERROR', 502);
    }

    let payload: any;
    try {
      payload = await response.json();
    } catch {
      throw new AIProviderError('Malformed JSON response from AI provider', 'MALFORMED_RESPONSE', 502);
    }

    const parts = payload?.candidates?.[0]?.content?.parts;
    if (!Array.isArray(parts)) {
      throw new AIProviderError('AI provider returned an empty response', 'MALFORMED_RESPONSE', 502);
    }

    const textChunks: string[] = [];
    const toolCalls: AIToolCall[] = [];

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (typeof part?.text === 'string' && part.text.trim()) {
        textChunks.push(part.text);
      }
      if (part?.functionCall?.name) {
        toolCalls.push({
          id: `gemini_call_${i}_${Date.now()}`,
          name: String(part.functionCall.name),
          arguments: safeParseJsonObject(part.functionCall.args),
          ...(typeof part.thoughtSignature === 'string'
            ? { thoughtSignature: part.thoughtSignature }
            : {}),
        });
      }
    }

    return {
      content: textChunks.length > 0 ? textChunks.join('\n') : null,
      toolCalls,
      finishReason: toolCalls.length > 0 ? 'tool_calls' : 'stop',
      model: this.model,
      provider: 'gemini',
    };
  }
}

export function createAIProvider(): AIProvider {
  const config = resolveAIProviderConfig();
  if (!config) {
    throw new AIProviderError(
      'AI provider is not configured. Set GEMINI_API_KEY or OPENAI_API_KEY (or AI_API_KEY) in your server environment.',
      'NOT_CONFIGURED',
      503
    );
  }

  return config.provider === 'gemini' ? new GeminiProvider(config) : new OpenAIProvider(config);
}

export const aiToolCallValidationSchema = z.object({
  name: z.string().min(1),
  arguments: z.record(z.string(), z.unknown()),
});
