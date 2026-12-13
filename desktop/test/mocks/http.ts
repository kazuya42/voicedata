export async function fetchWithRetry(): Promise<any> {
  return { ok: true, status: 200, json: async () => ({}) };
}

export function parseApiError(): Error {
  return new Error('API Error');
}
