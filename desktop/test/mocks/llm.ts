export type LlmProvider = 'openai' | 'openrouter' | 'ollama';
export type LlmConfig = {
  provider: LlmProvider;
  apiKey: string;
  model: string;
  ollamaUrl?: string;
};

export function parseJsonContent(content: string): unknown {
  return JSON.parse(content.replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, ''));
}

export async function chatCompletion(): Promise<string> {
  return '';
}

export function assertLlmReady(): void {}
