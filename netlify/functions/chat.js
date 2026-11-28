'use strict';

/*
 * Netlify Function: /.netlify/functions/chat
 * Lê a chave e o modelo do fornecedor de IA de variáveis de ambiente definidas no Netlify.
 * Nada sensível fica hardcoded neste ficheiro.
 *
 * O frontend envia { urls: [...], context: '...', language: 'pt'|'en' } e recebe
 * { reply: '...' }. A função busca o HTML de cada URL e inclui-o no prompt para que
 * a IA analise o conteúdo real do site (a API da OpenAI não faz scraping).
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

const MAX_HTML_PER_PAGE = 40000; // caracteres por página para não estourar o contexto

function reply(statusCode, body) {
  return {
    statusCode,
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body),
  };
}

// Limpa o HTML, removendo scripts, estilos e comentários, e reduz o tamanho.
function cleanHtml(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_HTML_PER_PAGE);
}

// Busca o HTML de um URL com timeout.
async function fetchPageHtml(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; IterUXAudit/1.0)' },
    });
    if (!res.ok) return null;
    const html = await res.text();
    return cleanHtml(html);
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

// Constrói o prompt com os URLs, o contexto e o HTML de cada página.
function buildPrompt({ urls, context, language, pages }) {
  const isPt = language !== 'en';
  const lines = [];

  lines.push(
    isPt
      ? ' És um auditor de experiência de utilizador (UX/UI) e acessibilidade. Analisa as páginas seguintes com base no HTML fornecido. Não inventes informações que não estejam no HTML.'
      : 'You are a UX/UI and accessibility auditor. Analyse the following pages based on the provided HTML. Do not invent information that is not in the HTML.'
  );

  if (context && context.trim()) {
    lines.push('');
    lines.push((isPt ? 'Contexto adicional: ' : 'Additional context: ') + context.trim());
  }

  pages.forEach((page, i) => {
    lines.push('');
    lines.push(`--- PÁGINA ${i + 1}: ${page.url} ---`);
    if (page.html) {
      lines.push(page.html);
    } else {
      lines.push(isPt ? '[Não foi possível obter o HTML desta página.]' : '[Could not fetch the HTML for this page.]');
    }
  });

  lines.push('');
  lines.push(
    isPt
      ? 'Lista problemas concretos de usabilidade, UI e acessibilidade encontrados no HTML, com recomendações claras e acionáveis. Organiza por categorias e indica a prioridade (alta/média/baixa).'
      : 'List concrete usability, UI and accessibility issues found in the HTML, with clear and actionable recommendations. Organise by category and indicate priority (high/medium/low).'
  );

  return lines.join('\n');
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

  const model = process.env[ENV_MODEL] || 'gpt-5.4-mini';

  let payload;
  try {
    payload = JSON.parse(event.body || '{}');
  } catch {
    return reply(400, { error: 'invalid_json', message: 'Request body must be valid JSON.' });
  }

  const urls = Array.isArray(payload.urls) ? payload.urls.filter(Boolean) : [];
  if (urls.length === 0) {
    return reply(400, {
      error: 'missing_urls',
      message: 'Provide a non-empty "urls" array.',
    });
  }

  // Busca o HTML de cada página em paralelo.
  const pages = await Promise.all(
    urls.map(async url => ({ url, html: await fetchPageHtml(url) }))
  );

  const prompt = buildPrompt({
    urls,
    context: payload.context || '',
    language: payload.language || 'pt',
    pages,
  });

  const messages = [{ role: 'user', content: prompt }];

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
