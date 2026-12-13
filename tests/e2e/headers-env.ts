/**
 * Where the header suite finds its two local origins. Read by playwright.headers.config.ts (which
 * passes the same values to scripts/serve-with-headers.ts) and by the specs.
 * Fixed ports, overridable when several checkouts run on one machine.
 */
export const HOST = '127.0.0.1';
export const APP_PORT = Number(process.env.AXIS_HEADERS_PORT) || 4328;
export const EMBED_PORT = Number(process.env.AXIS_EMBED_PORT) || 4338;
/** AXIS served with exactly the headers of vercel.json. */
export const APP_ORIGIN = `http://${HOST}:${APP_PORT}`;
/** Another origin: AXIS with no security headers, and the pages that embed AXIS in an iframe. */
export const EMBED_ORIGIN = `http://${HOST}:${EMBED_PORT}`;
