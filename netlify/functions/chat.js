'use strict';

const crypto = require('crypto');
const { connectBlobs, createJob, hashToken } = require('./job-store');

const MAX_INPUT_BYTES = 500 * 1024;
const MAX_BODY_BYTES = 3 * 1024 * 1024;
const ENV_TOKEN = 'GEMINI_KEY';

function reply(statusCode, body) {
  return {
    statusCode,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
    body: JSON.stringify(body),
  };
}

function htmlError(html) {
  if (typeof html !== 'string' || Buffer.byteLength(html, 'utf8') > MAX_INPUT_BYTES) return 'html_size';
  if (!/<[a-z][\w:-]*(?:\s[^<>]*|\s*\/?)>/i.test(html)) return 'html_invalid';
  if (/\/cdn-cgi\/challenge-platform\/|\b_cf_chl_opt\b|<title[^>]*>\s*(?:Just a moment|Attention Required!\s*\|\s*Cloudflare)/i.test(html)) return 'html_challenge';
  return null;
}

function validatePayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { status: 400, error: 'invalid_json' };
  }

  const urls = Array.isArray(payload.urls) ? payload.urls : [];
  if (urls.length === 0 || urls.length > 5 || new Set(urls).size !== urls.length) {
    return { status: 400, error: 'missing_urls' };
  }

  try {
    const parsed = urls.map(value => {
      if (typeof value !== 'string') throw new Error();
      const url = new URL(value);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
          !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname)) throw new Error();
      return url;
    });
    if (new Set(parsed.map(url => url.hostname.replace(/^www\./, ''))).size !== 1) throw new Error();
  } catch {
    return { status: 400, error: 'invalid_urls' };
  }

  if ((payload.context !== undefined &&
       (typeof payload.context !== 'string' || payload.context.length > 2000)) ||
      (payload.language !== undefined && !['pt', 'en'].includes(payload.language))) {
    return { status: 400, error: 'invalid_input' };
  }

  const supplied = payload.pages === undefined ? [] : payload.pages;
  if (!Array.isArray(supplied) || supplied.length > urls.length) {
    return { status: 400, error: 'invalid_pages' };
  }

  const manual = new Set();
  for (const page of supplied) {
    if (!page || typeof page.url !== 'string' || !urls.includes(page.url) || manual.has(page.url)) {
      return { status: 400, error: 'invalid_pages' };
    }
    const error = htmlError(page.html);
    if (error) return { status: 400, error, pages: [{ url: page.url, error }] };
    manual.add(page.url);
  }

  return {
    value: {
      urls,
      pages: supplied,
      context: payload.context || '',
      language: payload.language || 'pt',
    },
  };
}

exports.handler = async event => {
  if (event.httpMethod !== 'POST') {
    return reply(405, { error: 'method_not_allowed', message: 'Use POST.' });
  }
  if (!process.env[ENV_TOKEN]) {
    return reply(500, {
      error: 'missing_provider',
      message: 'The AI provider is not configured on the server.',
    });
  }
  if (typeof event.body !== 'string' || Buffer.byteLength(event.body, 'utf8') > MAX_BODY_BYTES) {
    return reply(413, { error: 'payload_too_large' });
  }

  let payload;
  try {
    payload = JSON.parse(event.body || '{}');
  } catch {
    return reply(400, { error: 'invalid_json', message: 'Request body must be valid JSON.' });
  }

  const validated = validatePayload(payload);
  if (validated.error) {
    return reply(validated.status, {
      error: validated.error,
      pages: validated.pages,
    });
  }

  const id = crypto.randomUUID();
  const token = crypto.randomBytes(32).toString('base64url');
  const now = new Date();
  const job = {
    id,
    tokenHash: hashToken(token),
    status: 'queued',
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString(),
    progress: {
      percent: 2,
      phase: 'queued',
      stage: 'A preparar a auditoria',
      stageEn: 'Preparing the audit',
      currentUrl: validated.value.urls[0],
      device: '—',
      processed: 0,
      total: validated.value.urls.length,
    },
  };

  try {
    await connectBlobs(event);
    await createJob(job, validated.value);
  } catch (error) {
    console.error('create_job_failed', error?.name, error?.message);
    return reply(500, {
      error: 'job_storage_error',
      message: 'Could not create the audit job.',
    });
  }

  return reply(202, {
    jobId: id,
    jobToken: token,
    backgroundEndpoint: '/.netlify/functions/audit-background',
    statusEndpoint: '/.netlify/functions/audit-status',
  });
};
