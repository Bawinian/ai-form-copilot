export interface DeepSeekMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface DeepSeekJsonOptions {
  apiKey: string;
  model: 'deepseek-chat' | 'deepseek-reasoner';
  messages: DeepSeekMessage[];
  temperature?: number;
  maxTokens?: number;
}

export interface AiUsageStats {
  calls: number;
  promptTokens: number;
  completionTokens: number;
  cacheHitTokens: number;
  cacheMissTokens: number;
}

import { PROXY_API_SENTINEL } from './vault';

const USAGE_STORAGE_KEY = 'formbuddy_ai_usage_v1';

export const RAPIDFILL_API_ORIGIN = 'https://rapidfill.pages.dev';

function resolveDeepSeekEndpoint(): string {
  if (typeof window !== 'undefined' && /^(chrome|moz|edge)-extension:/i.test(window.location.protocol)) {
    return `${RAPIDFILL_API_ORIGIN}/api/deepseek`;
  }
  return '/api/deepseek';
}

export function getAiUsageStats(): AiUsageStats {
  try {
    const raw = localStorage.getItem(USAGE_STORAGE_KEY);
    if (!raw) {
      return { calls: 0, promptTokens: 0, completionTokens: 0, cacheHitTokens: 0, cacheMissTokens: 0 };
    }
    const parsed = JSON.parse(raw) as Partial<AiUsageStats>;
    return {
      calls: parsed.calls ?? 0,
      promptTokens: parsed.promptTokens ?? 0,
      completionTokens: parsed.completionTokens ?? 0,
      cacheHitTokens: parsed.cacheHitTokens ?? 0,
      cacheMissTokens: parsed.cacheMissTokens ?? 0,
    };
  } catch {
    return { calls: 0, promptTokens: 0, completionTokens: 0, cacheHitTokens: 0, cacheMissTokens: 0 };
  }
}

function recordAiUsage(usage?: {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_cache_hit_tokens?: number;
  prompt_cache_miss_tokens?: number;
}): void {
  if (!usage) return;
  try {
    const prev = getAiUsageStats();
    const next: AiUsageStats = {
      calls: prev.calls + 1,
      promptTokens: prev.promptTokens + (usage.prompt_tokens ?? 0),
      completionTokens: prev.completionTokens + (usage.completion_tokens ?? 0),
      cacheHitTokens: prev.cacheHitTokens + (usage.prompt_cache_hit_tokens ?? 0),
      cacheMissTokens: prev.cacheMissTokens + (usage.prompt_cache_miss_tokens ?? 0),
    };
    localStorage.setItem(USAGE_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Stateless DeepSeek chat-completions call with JSON object output and token budget cap.
 */
export async function callDeepSeekJson<T>(options: DeepSeekJsonOptions): Promise<T> {
  const { apiKey, model, messages, temperature = 0.2, maxTokens = 320 } = options;

  const body: Record<string, unknown> = {
    model,
    messages,
    response_format: { type: 'json_object' },
    max_tokens: maxTokens,
  };

  if (model !== 'deepseek-reasoner') {
    body.temperature = temperature;
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey && apiKey !== PROXY_API_SENTINEL) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const res = await fetch(resolveDeepSeekEndpoint(), {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`DeepSeek API error (${res.status}): ${errText.slice(0, 160)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      prompt_cache_hit_tokens?: number;
      prompt_cache_miss_tokens?: number;
    };
  };

  recordAiUsage(data.usage);

  const content = data.choices?.[0]?.message?.content?.trim();
  if (!content) {
    throw new Error('DeepSeek returned an empty response.');
  }

  // Strip optional markdown code fences if present
  const cleaned = content.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  return JSON.parse(cleaned) as T;
}
