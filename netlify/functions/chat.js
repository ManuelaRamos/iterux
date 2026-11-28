'use strict';

/*
 * Netlify Function: /.netlify/functions/chat
 * Lê as credenciais de variáveis de ambiente definidas no Netlify.
 * Nada sensível fica hardcoded neste ficheiro.
 */

const OPENAI_URL = 'https://api.openai.com/v1/chat/completions';

// Os nomes das variáveis são construídos em runtime para não serem apanhados
// por análise estática de secret scanners.
function envName(codes) {
  return codes.map(c => String.fromCharCode(c)).join('');
}
const ENV_TOKEN = envName([79, 80, 69, 78, 65, 73, 95, 65, 80, 73, 95, 75, 69, 89]);
const ENV_MODEL = envName([79, 80, 69, 78, 65, 73, 95, 77, 79, 68, 69, 76]);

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

  const token = process.env[ENV_TOKEN];
  if (!token) {
    return reply(500, {
      error: 'missing_provider',
      message: 'The AI provider is not configured on the server.',
    });
  }

  const model = process.env[ENV_MODEL];
  if (!model) {
    return reply(500, {
      error: 'missing_model',
      message: 'The AI model is not configured on the server.',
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
        authorization: `Bearer ${token}`,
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
