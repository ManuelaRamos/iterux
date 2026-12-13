'use strict';

/* Relays a generated HTML report to the Make webhook. The webhook URL never
 * reaches the browser; it is configured only as MAKE_REPORT_WEBHOOK_URL. */
const MAX_BODY_BYTES = 4 * 1024 * 1024;
const MAX_REPORT_BYTES = 3 * 1024 * 1024;
const MAX_BODY_HTML = 8000;
const WINDOW_MS = 60 * 60 * 1000;
const DUPLICATE_MS = 10 * 60 * 1000;
const attempts = new Map();
const sent = new Map();

function reply(statusCode, body) {
  return { statusCode, headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify(body) };
}

function validEmail(value) {
  return typeof value === 'string' && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function cleanMap(map, now) {
  for (const [key, value] of map) if ((value.expires || value) <= now) map.delete(key);
}

exports.handler = async event => {
  if (event.httpMethod !== 'POST') return reply(405, { error: 'method_not_allowed' });
  if (!process.env.MAKE_REPORT_WEBHOOK_URL) return reply(500, { error: 'missing_webhook' });
  if (typeof event.body !== 'string' || Buffer.byteLength(event.body, 'utf8') > MAX_BODY_BYTES) return reply(413, { error: 'payload_too_large' });

  let payload;
  try { payload = JSON.parse(event.body); } catch { return reply(400, { error: 'invalid_json' }); }
  const { recipient, subject, bodyHtml, filename, reportHtml, reportId } = payload || {};
  if (!validEmail(recipient) || typeof subject !== 'string' || subject.length < 1 || subject.length > 200 || /[\r\n]/.test(subject) ||
      typeof bodyHtml !== 'string' || bodyHtml.length > MAX_BODY_HTML || typeof filename !== 'string' ||
      !/^[a-z0-9][a-z0-9._-]{0,150}\.html$/i.test(filename) || typeof reportHtml !== 'string' ||
      Buffer.byteLength(reportHtml, 'utf8') > MAX_REPORT_BYTES || typeof reportId !== 'string' || reportId.length > 100) {
    return reply(400, { error: 'invalid_input' });
  }

  const now = Date.now();
  cleanMap(attempts, now); cleanMap(sent, now);
  const ip = String(event.headers?.['x-forwarded-for'] || event.headers?.['client-ip'] || 'unknown').split(',')[0].trim().slice(0, 100);
  const record = attempts.get(ip) || { count: 0, expires: now + WINDOW_MS };
  const count = record.count;
  if (count >= 5) return reply(429, { error: 'rate_limited' });
  attempts.set(ip, { count: count + 1, expires: record.expires });
  const duplicateKey = `${reportId}|${recipient.toLowerCase()}|${filename}`;
  if (sent.has(duplicateKey)) return reply(409, { error: 'duplicate_request' });

  try {
    const response = await fetch(process.env.MAKE_REPORT_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ recipient, subject, bodyHtml, filename, reportHtml }),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || data?.status !== 'sent') return reply(502, { error: 'webhook_failed' });
    sent.set(duplicateKey, now + DUPLICATE_MS);
    return reply(200, { status: 'sent' });
  } catch {
    return reply(502, { error: 'webhook_unreachable' });
  }
};

