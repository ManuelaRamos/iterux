'use strict';

/*
 * Netlify Function: /.netlify/functions/chat
 * A chave e o modelo da OpenAI são lidos de variáveis de ambiente
 * (process.env.OPENAI_API_KEY e process.env.OPENAI_MODEL), definidas nas
 * configurações do site no Netlify. Nunca são expostos ao frontend.
 */

const OPENAI_URL = 'https://api.openai.com/v1/chat/completions';

function reply(statusCode, body) {
  return {
    statusCode,
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body),
  };
}

exports.handler = async event => {
  if (event.httpMethod !== 'POST') {
    return reply(405, { error: 'method_not_allowed', message: 'Use POST.' });
  }

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return reply(500, {
      error: 'missing_api_key',
      message: 'OPENAI_API_KEY is not configured on the server.',
    });
  }

  const model = process.env.OPENAI_MODEL;
  if (!model) {
    return reply(500, {
      error: 'missing_model',
      message: 'OPENAI_MODEL is not configured on the server.',
    });
  }

  let payload;
  try {
    payload = JSON.parse(event.body || '{}');
  } catch {
    return reply(400, { error: 'invalid_json', message: 'Request body must be valid JSON.' });
  }

  const messages = Array.isArray(payload.messages) ? payload.messages : null;
  if (!messages || messages.length === 0) {
    return reply(400, {
      error: 'missing_messages',
      message: 'Provide a non-empty "messages" array.',
    });
  }

  try {
    const response = await fetch(OPENAI_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model, messages }),
    });

    const data = await response.json().catch(() => null);

    if (!response.ok) {
      const detail =
        (data && data.error && data.error.message) ||
        `OpenAI request failed with status ${response.status}.`;
      return reply(response.status, { error: 'openai_error', message: detail });
    }

    const text = data && data.choices && data.choices[0] && data.choices[0].message
      ? data.choices[0].message.content
      : '';
    return reply(200, { reply: text || '' });
  } catch {
    return reply(502, {
      error: 'upstream_unreachable',
      message: 'Could not reach the OpenAI API.',
    });
  }
};
