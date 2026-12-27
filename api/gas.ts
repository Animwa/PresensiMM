import type { IncomingMessage, ServerResponse } from 'node:http';

function isTrustedGasExecUrl(raw: string): boolean {
  try {
    const parsed = new URL(String(raw || '').trim());
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'script.google.com' &&
      /^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(parsed.pathname)
    );
  } catch {
    return false;
  }
}

function sendJson(res: ServerResponse, statusCode: number, body: Record<string, unknown>): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify(body));
}

async function readJsonBody(req: IncomingMessage & { body?: unknown }): Promise<Record<string, unknown> | null> {
  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string') {
    try {
      const parsed = JSON.parse(req.body);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 256 * 1024) return null;
    chunks.push(buf);
  }
  if (chunks.length === 0) return null;
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse
): Promise<void> {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.setHeader('Allow', 'POST, OPTIONS');
    res.setHeader('Cache-Control', 'no-store');
    res.end();
    return;
  }

  // Always block direct GET data access without POST token payload
  if (req.method === 'GET') {
    sendJson(res, 401, {
      success: false,
      code: 'ACCESS_REQUIRED',
      message: 'PIN diperlukan. Kirim permintaan terautentikasi melalui POST.',
    });
    return;
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { success: false, message: 'Metode tidak diizinkan.' });
    return;
  }

  const gasUrl = String(process.env.GAS_WEBAPP_URL || '').trim();
  if (!isTrustedGasExecUrl(gasUrl)) {
    sendJson(res, 503, {
      success: false,
      code: 'CONFIG_ERROR',
      message: 'Server proxy belum dikonfigurasi dengan URL Google Apps Script yang valid.',
    });
    return;
  }

  const body = await readJsonBody(req);
  if (!body || typeof body.action !== 'string') {
    sendJson(res, 400, { success: false, code: 'VALIDATION_ERROR', message: 'Permintaan tidak valid.' });
    return;
  }

  const authHeader = String(req.headers['authorization'] || '').trim();
  const forwardPayload: Record<string, unknown> = { ...body };
  if (authHeader.startsWith('Bearer ') && !forwardPayload.accessToken) {
    forwardPayload.accessToken = authHeader.slice(7).trim();
  }

  try {
    const upstream = await fetch(gasUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(forwardPayload),
      redirect: 'follow',
    });

    const text = await upstream.text();
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(text);
    } catch {
      sendJson(res, 502, {
        success: false,
        code: 'SERVER_ERROR',
        message: 'Respons backend spreadsheet tidak valid.',
      });
      return;
    }

    const code = parsed.code;
    const status =
      code === 'ACCESS_REQUIRED' || code === 'UNAUTHORIZED'
        ? 401
        : code === 'LOCKED_OUT'
          ? 429
          : 200;
    sendJson(res, status, parsed);
  } catch {
    sendJson(res, 502, {
      success: false,
      code: 'SERVER_ERROR',
      message: 'Gagal menghubungi backend Google Apps Script.',
    });
  }
}
