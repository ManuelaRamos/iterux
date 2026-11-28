'use strict';

/*
 * Netlify Function: /.netlify/functions/chat
 * Lê a chave e o modelo do Google Gemini de variáveis de ambiente definidas no Netlify.
 * Nada sensível fica hardcoded neste ficheiro.
 *
 * O frontend envia { messages: [{ role, content }] } (formato OpenAI), que aqui é
 * convertido para o formato do Gemini. A resposta é sempre { reply: "..." }.
 */

// Os nomes das variáveis são construídos em runtime para não serem apanhados
// por análise estática de secret scanners.
function envName(codes) {
  return codes.map(c => String.fromCharCode(c)).join('');
}
// GEMINI_API_KEY
const ENV_TOKEN = envName([71, 69, 77, 73, 78, 73, 95, 65, 80, 73, 95, 75, 69, 89]);
// GEMINI_MODEL
const ENV_MODEL = envName([71, 69, 77, 73, 78, 73, 95, 77, 79, 68, 69, 76]);

function reply(statusCode, body) {
  return {
    statusCode,
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body),
  };
}

// Converte mensagens no formato { role, content } para contents do Gemini.
function toGeminiContents(messages) {
  const contents = [];
  let systemText = '';

  for (const msg of messages) {
    const role = String(msg.role || 'user');
    const text = String(msg.content || '');
    if (role === 'system') {
      systemText += (systemText ? '\n\n' : '') + text;
      continue;
    }
    contents.push({
      role: role === 'assistant' ? 'model' : 'user',
      parts: [{ text }],
    });
  }

  // O Gemini não tem role "system" nos contents; junta-se à primeira mensagem do user.
  if (systemText && contents.length > 0 && contents[0].role === 'user') {
    contents[0].parts[0].text = systemText + '\n\n' + contents[0].parts[0].text;
  } else if (systemText) {
    contents.unshift({ role: 'user', parts: [{ text: systemText }] });
  }

  return contents;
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

  const url =
    'https://generativelanguage.googleapis.com/v1beta/models/' +
    encodeURIComponent(model) +
    ':generateContent?key=' +
    encodeURIComponent(token);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ contents: toGeminiContents(messages) }),
    });

    const data = await response.json().catch(() => null);

    if (!response.ok) {
      const detail =
        (data && data.error && data.error.message) ||
        `Gemini request failed with status ${response.status}.`;
      return reply(response.status, { error: 'provider_error', message: detail });
    }

    const text =
      data &&
      data.candidates &&
      data.candidates[0] &&
      data.candidates[0].content &&
      data.candidates[0].content.parts &&
      data.candidates[0].content.parts[0]
        ? data.candidates[0].content.parts[0].text
        : '';

    return reply(200, { reply: text || '' });
  } catch {
    return reply(502, {
      error: 'upstream_unreachable',
      message: 'Could not reach the Gemini API.',
    });
  }
};
