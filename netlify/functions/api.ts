import serverless from 'serverless-http';
import { createApp } from '../../server.ts';

const app = createApp();
const serverlessHandler = serverless(app);

export interface NetlifyFunctionEvent {
  httpMethod?: string;
  path?: string;
  rawUrl?: string;
  headers?: Record<string, string | undefined>;
  queryStringParameters?: Record<string, string | undefined> | null;
  body?: string | null;
  isBase64Encoded?: boolean;
  [key: string]: unknown;
}

export function normalizeNetlifyApiPath(rawPath?: string): string {
  const path = typeof rawPath === 'string' ? rawPath.trim() : '';
  if (!path) return '/api/health';

  if (path.startsWith('/.netlify/functions/api')) {
    const remainder = path.slice('/.netlify/functions/api'.length);
    if (!remainder || remainder === '/') return '/api/health';
    if (remainder === '/api' || remainder.startsWith('/api/')) {
      return remainder;
    }
    return `/api${remainder.startsWith('/') ? remainder : `/${remainder}`}`;
  }

  if (path === '/api' || path.startsWith('/api/')) {
    return path;
  }

  return `/api${path.startsWith('/') ? path : `/${path}`}`;
}

export const handler = async (
  event: NetlifyFunctionEvent,
  context: Record<string, unknown> = {}
) => {
  const normalizedPath = normalizeNetlifyApiPath(event.path);
  return serverlessHandler(
    {
      ...event,
      path: normalizedPath,
    },
    context
  );
};
