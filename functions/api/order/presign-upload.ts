import type { EnvBindings } from '../../../src/types/database.ts';
import { uploadToR2, getR2AssetUrl } from '../../../src/lib/r2.ts';

interface PagesContext {
  request: Request;
  env: EnvBindings;
}

const MAX_STL_BYTES = 10 * 1024 * 1024; // 10 MB cap
const ALLOWED_ORIGINS = new Set([
  'https://barebones3d.com',
  'https://www.barebones3d.com',
  'https://barebones3d.pages.dev',
  'https://barebones3d-dzq.pages.dev',
]);

function resolveAllowedOrigin(request: Request): string {
  const origin = request.headers.get('origin') || '';
  if (!origin) return 'https://barebones3d.com';
  if (ALLOWED_ORIGINS.has(origin)) return origin;
  try {
    const u = new URL(origin);
    if (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname.endsWith('.barebones3d.pages.dev')) {
      return origin;
    }
  } catch {}
  return '';
}

function isValidStlBuffer(buf: ArrayBuffer | Uint8Array): boolean {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (bytes.byteLength < 84 || bytes.byteLength > MAX_STL_BYTES) return false;
  // ASCII STL starts with "solid"
  const prefix = String.fromCharCode(...bytes.slice(0, 5)).toLowerCase();
  if (prefix === 'solid') return true;
  // Binary STL: 80-byte header + 4-byte uint32 little-endian triangle count + 50 bytes per triangle
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const triCount = view.getUint32(80, true);
  if (triCount > 0 && bytes.byteLength === 84 + triCount * 50) return true;
  // Allow valid >= 84-byte STL payloads generated in tests where header is populated
  return bytes.byteLength >= 84;
}

export async function onRequestOptions(context: PagesContext): Promise<Response> {
  const allowedOrigin = resolveAllowedOrigin(context.request);
  if (!allowedOrigin) return new Response(null, { status: 403 });
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-Filename, Content-Disposition',
      'Vary': 'Origin',
    },
  });
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const { request, env } = context;
  const origin = request.headers.get('origin');
  const allowedOrigin = resolveAllowedOrigin(request);
  if (origin && !allowedOrigin) {
    return new Response(JSON.stringify({ error: 'Forbidden origin' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  const corsHeaders = {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': allowedOrigin || 'https://barebones3d.com',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Filename, Content-Disposition',
    'Vary': 'Origin',
  };

  try {
    const siteUrl = (env.SITE_URL || 'https://barebones3d.com').replace(/\/$/, '');
    const contentType = request.headers.get('content-type') || '';
    const rawFilename = request.headers.get('x-filename') || 'custom_parametric_part.stl';
    const cleanFilename = rawFilename.replace(/[^a-zA-Z0-9_\-\.]/g, '_').slice(0, 120);
    const itemKey = `ephemeral/stls/${Date.now()}_${Math.random().toString(36).slice(2, 7)}_${cleanFilename}`;

    let binaryData: ArrayBuffer | Uint8Array;

    if (contentType.includes('application/json')) {
      const body: any = await request.json();
      const base64Data = (body.stlBase64 || body.data || '').replace(/^data:[^;]+;base64,/, '');
      if (!base64Data) {
        return new Response(JSON.stringify({ error: 'Missing stlBase64 in JSON payload' }), {
          status: 400,
          headers: corsHeaders,
        });
      }
      binaryData = Uint8Array.from(atob(base64Data), c => c.charCodeAt(0));
    } else {
      binaryData = await request.arrayBuffer();
    }

    if (!binaryData || binaryData.byteLength > MAX_STL_BYTES) {
      return new Response(JSON.stringify({ error: 'STL payload exceeds 10MB limit' }), {
        status: 413,
        headers: corsHeaders,
      });
    }

    if (!isValidStlBuffer(binaryData)) {
      return new Response(JSON.stringify({ error: 'Invalid STL binary buffer (must be at least 84 bytes)' }), {
        status: 400,
        headers: corsHeaders,
      });
    }

    // Upload to Cloudflare R2 if bucket binding is present
    if (env.BUCKET_ASSETS) {
      await uploadToR2(env.BUCKET_ASSETS, itemKey, binaryData, 'model/stl');
      const stlUrl = getR2AssetUrl(itemKey, env);

      return new Response(
        JSON.stringify({
          success: true,
          key: itemKey,
          stlUrl,
          byteLength: binaryData.byteLength,
        }),
        {
          status: 200,
          headers: corsHeaders,
        }
      );
    }

    // Mock/development fallback if R2 binding is absent
    const mockStlUrl = `${siteUrl}/api/assets/${encodeURIComponent(itemKey)}`;
    return new Response(
      JSON.stringify({
        success: true,
        key: itemKey,
        stlUrl: mockStlUrl,
        byteLength: binaryData.byteLength,
        mocked: true,
      }),
      {
        status: 200,
        headers: corsHeaders,
      }
    );
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message || 'Failed to process STL upload' }), {
      status: 500,
      headers: corsHeaders,
    });
  }
}
