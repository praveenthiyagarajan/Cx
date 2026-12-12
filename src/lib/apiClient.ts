const rawApiBase =
  (typeof import.meta !== 'undefined' &&
    typeof import.meta.env !== 'undefined' &&
    typeof import.meta.env.VITE_API_BASE_URL === 'string'
    ? import.meta.env.VITE_API_BASE_URL
    : ''
  ).trim();

const normalizedApiBase = rawApiBase.replace(/\/+$/, '');

export function buildApiUrl(path: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return normalizedApiBase ? `${normalizedApiBase}${cleanPath}` : cleanPath;
}

export async function parseApiJson<T = Record<string, unknown>>(
  resp: Response,
  fallbackErrorMessage = 'The AI service could not complete this request.'
): Promise<T> {
  const rawText = await resp.text();
  const trimmed = rawText.trim();

  if (!trimmed) {
    if (!resp.ok) {
      throw new Error(`${fallbackErrorMessage} (HTTP ${resp.status})`);
    }
    return {} as T;
  }

  const looksLikeHtml =
    trimmed.startsWith('<!DOCTYPE') ||
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<HTML') ||
    trimmed.startsWith('<');

  if (looksLikeHtml) {
    throw new Error(
      'AI backend API is not active on this deployment (received HTML instead of JSON). Redeploy with Netlify Functions enabled and GEMINI_API_KEY configured.'
    );
  }

  try {
    return JSON.parse(trimmed) as T;
  } catch {
    throw new Error(
      resp.ok
        ? 'Received an unexpected non-JSON response from the AI server. Please refresh and try again.'
        : `${fallbackErrorMessage} (HTTP ${resp.status})`
    );
  }
}
