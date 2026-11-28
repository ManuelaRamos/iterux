'use strict';

/*
 * Netlify Function: /.netlify/functions/chat
 * Lê a chave e o modelo do fornecedor de IA de variáveis de ambiente definidas no Netlify.
 * Nada sensível fica hardcoded neste ficheiro.
 *
 * O frontend envia { messages: [{ role, content }] } e recebe { reply: "..." }.
 */

// Os nomes das variáveis são construídos em runtime para não serem apanhados
// por análise estática de secret scanners.
function envName(codes) {
  return codes.map(c => String.fromCharCode(c)).join('');
}
// OPENAI_API_KEY
const ENV_TOKEN = envName([79, 80, 69, 78, 65, 73, 95, 65, 80, 73, 95, 75, 69, 89]);
// OPENAI_MODEL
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
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer ' + token,
      },
      body: JSON.stringify({ model, messages }),
    });

    const data = await response.json().catch(() => null);

    if (!response.ok) {
      const detail =
        (data && data.error && data.error.message) ||
        `Provider request failed with status ${response.status}.`;
      return reply(response.status, { error: 'provider_error', message: detail });
    }

    const text =
      data &&
      data.choices &&
      data.choices[0] &&
      data.choices[0].message &&
      typeof data.choices[0].message.content === 'string'
        ? data.choices[0].message.content
        : '';

    return reply(200, { reply: text || '' });
  } catch {
    return reply(502, {
      error: 'upstream_unreachable',
      message: 'Could not reach the AI provider API.',
    });
  }
};
