export interface DeepSeekMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface DeepSeekJsonOptions {
  apiKey: string;
  model: 'deepseek-chat' | 'deepseek-reasoner';
  messages: DeepSeekMessage[];
  temperature?: number;
}

const DEEPSEEK_ENDPOINT = import.meta.env.DEV
  ? '/api/deepseek'
  : 'https://api.deepseek.com/chat/completions';

/**
 * Stateless DeepSeek chat-completions call with JSON object output.
 */
export async function callDeepSeekJson<T>(options: DeepSeekJsonOptions): Promise<T> {
  const { apiKey, model, messages, temperature = 0.2 } = options;

  const body: Record<string, unknown> = {
    model,
    messages,
    response_format: { type: 'json_object' },
  };

  if (model !== 'deepseek-reasoner') {
    body.temperature = temperature;
  }

  const res = await fetch(DEEPSEEK_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`DeepSeek API error (${res.status}): ${errText.slice(0, 160)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };

  const content = data.choices?.[0]?.message?.content?.trim();
  if (!content) {
    throw new Error('DeepSeek returned an empty response.');
  }

  // Strip optional markdown code fences if present
  const cleaned = content.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  return JSON.parse(cleaned) as T;
}
