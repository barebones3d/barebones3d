interface PagesContext {
  request: Request;
  env: Record<string, any>;
  next: () => Promise<Response>;
}

const ALLOWED_ORIGINS = new Set([
  'https://barebones3d.com',
  'https://www.barebones3d.com',
  'https://barebones3d.pages.dev',
  'https://barebones3d-dzq.pages.dev',
]);

const BAD_UA_REGEX = /(?:sqlmap|nikto|nuclei|masscan|zgrab|wpscan|dirbuster|gobuster|nmap|nessus|acunetix|burpsuite|metasploit|ffuf|wfuzz|havij|commix|hydra|scrapy|semrushbot|ahrefsbot|mj12bot|dotbot|petalbot|bytespider|gptbot|ccbot)/i;
const SUSPICIOUS_PATH_REGEX = /(?:\.\.|\/\.env|wp-login|xmlrpc\.php|\/etc\/passwd|\.git\/)/i;
const MEM_RATE_MAP = new Map<string, number>();

function getClientIp(request: Request): string {
  return (
    request.headers.get('cf-connecting-ip') ||
    (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() ||
    'unknown'
  );
}

function isOriginAllowed(originHeader: string | null): boolean {
  if (!originHeader) return true;
  if (ALLOWED_ORIGINS.has(originHeader)) return true;
  try {
    const u = new URL(originHeader);
    if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') return true;
    if (u.hostname.endsWith('.barebones3d.pages.dev') || u.hostname.endsWith('.barebones3d-dzq.pages.dev')) return true;
  } catch {
    return false;
  }
  return false;
}

async function checkEdgeRateLimit(scope: string, ip: string, limit: number, windowSec: number) {
  if (ip === 'unknown') return { allowed: true, retryAfter: 0 };
  const nowSec = Math.floor(Date.now() / 1000);
  const bucket = Math.floor(nowSec / windowSec);
  const key = `${scope}:${ip}:${bucket}`;

  const mem = MEM_RATE_MAP.get(key) || 0;
  if (mem >= limit) {
    return { allowed: false, retryAfter: windowSec - (nowSec % windowSec) };
  }

  let count = mem;
  const cache = typeof caches !== 'undefined' ? (caches as any).default : null;
  const cacheUrl = `https://ratelimit.internal/${encodeURIComponent(key)}`;
  if (cache) {
    try {
      const cached = await cache.match(cacheUrl);
      if (cached) {
        const cachedCount = parseInt(await cached.text(), 10) || 0;
        if (cachedCount > count) count = cachedCount;
      }
    } catch {}
  }

  if (count >= limit) {
    MEM_RATE_MAP.set(key, count);
    return { allowed: false, retryAfter: windowSec - (nowSec % windowSec) };
  }

  const nextCount = count + 1;
  MEM_RATE_MAP.set(key, nextCount);
  if (MEM_RATE_MAP.size > 2000) {
    const firstKey = MEM_RATE_MAP.keys().next().value;
    if (firstKey) MEM_RATE_MAP.delete(firstKey);
  }

  if (cache) {
    try {
      await cache.put(
        cacheUrl,
        new Response(String(nextCount), {
          headers: { 'Cache-Control': `public, max-age=${windowSec}` }
        })
      );
    } catch {}
  }

  return { allowed: true, retryAfter: 0 };
}

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set('X-Robots-Tag', 'noindex, nofollow');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  if (!headers.has('Cache-Control')) {
    headers.set('Cache-Control', 'no-store');
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

export async function onRequest(context: PagesContext): Promise<Response> {
  const { request, next } = context;
  const url = new URL(request.url);
  const path = url.pathname;
  const ua = request.headers.get('user-agent') || '';

  if (SUSPICIOUS_PATH_REGEX.test(path)) {
    return withSecurityHeaders(new Response(JSON.stringify({ error: 'Forbidden' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' }
    }));
  }

  const isStripeWebhook = path === '/api/webhooks/stripe';
  if (!isStripeWebhook && BAD_UA_REGEX.test(ua)) {
    return withSecurityHeaders(new Response(JSON.stringify({ error: 'Access denied' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' }
    }));
  }

  const isBrowserOnlyRoute =
    path === '/api/order/presign-upload' ||
    path === '/api/checkout' ||
    path === '/api/checkout/create-session' ||
    path === '/api/pod/checkout';

  if (!isStripeWebhook && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) {
    if (!ua.trim()) {
      return withSecurityHeaders(new Response(JSON.stringify({ error: 'User-Agent required' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' }
      }));
    }

    if (isBrowserOnlyRoute) {
      const origin = request.headers.get('origin');
      if (origin && !isOriginAllowed(origin)) {
        return withSecurityHeaders(new Response(JSON.stringify({ error: 'Forbidden origin' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' }
        }));
      }
    }

    const maxBytes = path === '/api/order/presign-upload' ? 12 * 1024 * 1024 : 262144;
    const contentLen = parseInt(request.headers.get('content-length') || '0', 10);
    if (contentLen > maxBytes) {
      return withSecurityHeaders(new Response(JSON.stringify({ error: 'Payload too large' }), {
        status: 413,
        headers: { 'Content-Type': 'application/json' }
      }));
    }
  }

  if (!isStripeWebhook && request.method !== 'OPTIONS') {
    const ip = getClientIp(request);
    let scope = 'bb3d_api';
    let limit = 60;
    const windowSec = 60;
    if (path === '/api/order/presign-upload' || path.startsWith('/api/checkout') || path.startsWith('/api/pod/checkout')) {
      scope = 'bb3d_write';
      limit = 12;
    } else if (path.startsWith('/api/v1/download/') || path.includes('/download')) {
      scope = 'bb3d_dl';
      limit = 25;
    }

    const rl = await checkEdgeRateLimit(scope, ip, limit, windowSec);
    if (!rl.allowed) {
      return withSecurityHeaders(new Response(JSON.stringify({
        error: 'Rate limit exceeded. Please try again shortly.',
        retryAfterSeconds: rl.retryAfter
      }), {
        status: 429,
        headers: {
          'Content-Type': 'application/json',
          'Retry-After': String(rl.retryAfter)
        }
      }));
    }
  }

  const response = await next();
  return withSecurityHeaders(response);
}
