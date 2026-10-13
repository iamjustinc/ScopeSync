/**
 * Entry point for the Vercel Function. Local runs use index.ts (which listens on a port);
 * on Vercel the platform calls the exported Express app once per request, and the frontend
 * is served by the CDN, so no static directory is mounted here.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from './app.js';

type Handler = (req: IncomingMessage, res: ServerResponse) => void;

/** Names only: values are never logged or returned. */
function missingConfig(): string[] {
  const missing: string[] = [];
  if (!process.env.DATABASE_URL) missing.push('DATABASE_URL');
  if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) missing.push('SESSION_SECRET (at least 32 characters)');
  return missing;
}

function build(): Handler {
  const missing = missingConfig();
  if (missing.length) {
    console.error(`ScopeSync is not configured. Missing environment variables: ${missing.join(', ')}`);
    return (_req, res) => {
      res.statusCode = 503;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          error: { code: 'not_configured', message: `The server is missing required settings: ${missing.join(', ')}.` },
        }),
      );
    };
  }
  return createApp() as unknown as Handler;
}

const handler = build();
export default handler;
