'use strict';
// Run with: node tests/html-input.test.js. No network or API credits are used.
const assert = require('assert').strict;
const fs = require('fs');
const vm = require('vm');
const { TextEncoder } = require('util');
const backend = fs.readFileSync(require.resolve('../netlify/functions/chat'), 'utf8');
const source = fs.readFileSync(require.resolve('../index.html'), 'utf8').match(/<script>([\s\S]*?)<\/script>/)[1];
new vm.Script(source);
const htmlProblem = vm.runInNewContext(source.slice(source.indexOf('function htmlProblem('), source.indexOf('function setHtmlMessage(')) + ';htmlProblem', { TextEncoder, CONFIG: { maxHtmlBytes: 500 * 1024 } });
const url = 'https://example.com/';
const html = '<html lang="pt"><h1>Olá</h1><img src="photo.jpg"><script>danger()</script></html>';
let passed = 0;
async function test(name, fn) { await fn(); passed++; console.log('OK ' + name); }
function app(fetch) {
  const context = { exports: {}, process: { env: { GEMINI_KEY: 'test-only', GEMINI_MODEL: 'gemini-test' } }, Buffer, URL, AbortController: class { abort() {} }, setTimeout, clearTimeout, fetch };
  vm.runInNewContext(backend, context);
  return async payload => {
    const result = await context.exports.handler({ httpMethod: 'POST', body: JSON.stringify(payload) });
    return { status: result.statusCode, data: JSON.parse(result.body) };
  };
}
const auditReport = {
  summary: 'A concise summary.',
  limitations: ['Source-only review.'],
  findings: [{
    id: 'F-001', cat: 'accessibility', level: 'high', title: 'Missing accessible name',
    desc: 'An icon-only button has no accessible name.', impact: 'The action may be unclear.',
    criterion: 'WCAG 2.2 - 4.1.2', fix: 'Add an accessible name.',
    accept: 'The button is announced with a descriptive name.', code: '<button aria-label="Search">',
    occurrences: [{ id: 'F-001-E1', url, device: 'Not assessed', state: 'source', element: 'button', validation: 'ai', evidence: '<button><svg></svg></button>' }],
  }],
};
const ai = (report = auditReport) => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(report) }] } }] }) });
const page = text => ({ ok: true, headers: { get: () => 'text/html' }, text: async () => text });
// Small DOM doubles exercise upload events without running untrusted markup.
function inputHarness() {
  const node = () => ({ value: '', dataset: {}, attributes: {}, handlers: {}, textContent: '',
    setAttribute(k,v) { this.attributes[k] = v; }, addEventListener(k,v) { this.handlers[k] = v; }, focus() { this.focused = true; } });
  const file = node(), area = node(), error = node(), status = node(), clear = node(), input = node(); input.value = url;
  const details = { open: false, querySelectorAll: () => [], querySelector: key => ({ input: file, textarea: area, button: clear })[key] };
  const row = { querySelector: key => ({ '.url-main': { append() {} }, '.html-input': details, '.html-error': error, '.html-status': status, textarea: area, input })[key] };
  const context = {
    TextEncoder, CONFIG: { maxHtmlBytes: 500 * 1024 }, document: { createElement: () => details },
    t: key => key, T: {}, $: () => node(), urlRows: () => [row], normalize: raw => ({ url: new URL(raw).href }),
  };
  vm.createContext(context);
  vm.runInContext(source.slice(source.indexOf('function htmlProblem('), source.indexOf('function form(reuse=false)')), context);
  context.attachHtmlInput(row, 'test-url');
  return { file, area, error, status, clear, input, row, context };
}
(async () => {
  await test('upload reads HTML as text and associates it with its URL', async () => {
    const h = inputHarness();
    h.file.files = [{ name: 'page.html', size: html.length, text: async () => html }];
    await h.file.handlers.change();
    assert.equal(h.area.value, html); assert.equal(h.status.textContent, 'htmlReady');
    assert.equal(h.context.collectHtml()[0].url, url);
    assert.equal(h.context.collectHtml()[0].html, html);
    assert.equal(h.row.htmlReading, false);
    h.clear.handlers.click(); assert.equal(h.area.value, ''); assert.equal(h.context.collectHtml().length, 0);
  });
  await test('invalid upload blocks submission; pasted correction clears it', async () => {
    const h = inputHarness();
    h.file.files = [{ name: 'page.pdf', size: 12, text: async () => html }];
    await h.file.handlers.change();
    assert.equal(h.error.textContent, 'htmlFileType'); assert.equal(h.context.collectHtml(), null);
    h.area.value = 'invalid'; h.area.handlers.input();
    assert.equal(h.area.attributes['aria-invalid'], 'true');
    h.area.value = html; h.area.handlers.input();
    assert.equal(h.area.attributes['aria-invalid'], 'false'); assert.equal(h.context.collectHtml().length, 1);
  });
  await test('empty files and failed reads produce errors without discarding previous content', async () => {
    const h = inputHarness(); h.area.value = html;
    h.file.files = [{ name: 'page.htm', size: 1, text: async () => { throw Error('Unreadable'); } }];
    await h.file.handlers.change(); assert.equal(h.area.value, html); assert.equal(h.error.textContent, 'htmlReadError');
    h.file.files = [{ name: 'empty.html', size: 0, text: async () => '' }];
    await h.file.handlers.change(); assert.equal(h.error.textContent, 'html_invalid'); assert.equal(h.context.collectHtml(), null);
  });
  await test('pending file read cannot overwrite a later paste', async () => {
    const h = inputHarness(); let resolve;
    h.file.files = [{ name: 'page.html', size: 12, text: () => new Promise(done => { resolve = done; }) }];
    const pending = h.file.handlers.change(); assert.equal(h.context.collectHtml(), null);
    h.area.value = '<p>New content</p>'; h.area.handlers.input(); resolve(html); await pending;
    assert.equal(h.area.value, '<p>New content</p>'); assert.equal(h.row.htmlReading, false);
  });
  await test('HTML without a corresponding URL cannot be submitted', () => {
    const h = inputHarness(); h.input.value = ''; h.area.value = html;
    assert.equal(h.context.collectHtml(), null); assert.equal(h.error.textContent, 'htmlMissingUrl');
  });
  await test('frontend validates HTML, UTF-8 byte limit and Cloudflare challenge', () => {
    assert.equal(htmlProblem(html), '');
    assert.equal(htmlProblem('plain text'), 'html_invalid');
    assert.equal(htmlProblem('<html>' + 'é'.repeat(260000) + '</html>'), 'html_size');
    assert.equal(htmlProblem('<title>Just a moment...</title>'), 'html_challenge');
    assert.equal(htmlProblem('<html><script src="/cdn-cgi/challenge-platform/a"></script></html>'), 'html_challenge');
  });
  await test('manual HTML bypasses page fetch and is cleaned before AI', async () => {
    let calls = 0;
    const run = app(async (target, options) => {
      calls++; assert(target.includes('generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent'));
      const request = JSON.parse(options.body);
      const prompt = request.contents[0].parts[0].text;
      assert(!prompt.includes('danger()'));
      assert(prompt.includes('Olá'));
      assert(request.systemInstruction.parts[0].text.includes('untrusted evidence'));
      assert.equal(request.generationConfig.responseMimeType, 'application/json');
      assert.equal(request.generationConfig.responseJsonSchema.properties.findings.type, 'array');
      return ai();
    });
    const result = await run({ urls: [url], pages: [{ url, html }] });
    assert.equal(result.status, 200); assert.equal(calls, 1);
    assert.equal(result.data.pages[0].source, 'manual');
    assert.equal(result.data.report.findings[0].id, 'F-001');
  });
  await test('mixed manual and automatic sources stay associated with URLs', async () => {
    const second = url + 'about'; const requested = [];
    const run = app(async target => { requested.push(target); return target === second ? page('<h1>About</h1>') : ai(); });
    const result = await run({ urls: [url, second], pages: [{ url, html }] });
    assert.equal(result.status, 200); assert(!requested.includes(url));
    assert.deepEqual(result.data.pages.map(p => p.source), ['manual', 'automatic']);
    assert.deepEqual(result.data.pages.map(p => p.url), [url, second]);
  });
  for (const [name, response] of [
    ['HTTP block', { ok: false }],
    ['Cloudflare with status 200', page('<title>Just a moment...</title>')],
    ['non-HTML response', { ok: true, headers: { get: () => 'application/pdf' } }],
  ]) await test(name + ' returns page error without calling AI', async () => {
    let calls = 0;
    const result = await app(async target => { calls++; assert.equal(target, url); return response; })({ urls: [url] });
    assert.equal(result.status, 422); assert.equal(calls, 1);
    assert.equal(result.data.pages[0].url, url);
  });
  await test('retry with supplied HTML resolves a blocked page', async () => {
    const run = app(async target => target === url ? { ok: false } : ai());
    assert.equal((await run({ urls: [url] })).status, 422);
    assert.equal((await run({ urls: [url], pages: [{ url, html }] })).status, 200);
  });
  for (const [name, value, error] of [
    ['empty', '', 'html_invalid'], ['plain text', 'abc', 'html_invalid'],
    ['oversized', '<html>' + 'x'.repeat(512001), 'html_size'],
    ['challenge', '<title>Just a moment...</title>', 'html_challenge'],
    ['non-string', {}, 'html_size'],
  ]) await test('rejects ' + name + ' manual input before network', async () => {
    const run = app(async () => { throw Error('Must not fetch'); });
    const result = await run({ urls: [url], pages: [{ url, html: value }] });
    assert.equal(result.status, 400); assert.equal(result.data.error, error);
  });
  await test('rejects unrelated or duplicate HTML-to-URL mappings', async () => {
    const run = app(async () => { throw Error('Must not fetch'); });
    assert.equal((await run({ urls: [url], pages: [{ url: url + 'other', html }] })).status, 400);
    assert.equal((await run({ urls: [url, url + 'other'], pages: [{ url, html }, { url, html }] })).status, 400);
  });
  await test('rejects invalid payloads and excessive request size', async () => {
    const run = app(async () => { throw Error('Must not fetch'); });
    assert.equal((await run(null)).status, 400);
    assert.equal((await run({ urls: ['file:///test'] })).status, 400);
    assert.equal((await run({ urls: [url, 'https://other.com/'] })).status, 400);
    assert.equal((await run({ urls: [url], context: {} })).status, 400);
    assert.equal((await run({ urls: [url], context: 'x'.repeat(4200000) })).status, 413);
  });
  await test('reports content truncation explicitly', async () => {
    const result = await app(async () => ai())({ urls: [url], pages: [{ url, html: '<p>' + 'x'.repeat(45000) + '</p>' }] });
    assert.equal(result.status, 200); assert.equal(result.data.pages[0].truncated, true);
  });
  await test('rejects malformed or semantically invalid structured reports', async () => {
    const malformed = await app(async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: 'not json' }] } }] }) }))({ urls: [url], pages: [{ url, html }] });
    assert.equal(malformed.status, 502); assert.equal(malformed.data.error, 'invalid_provider_response');
    const invalid = JSON.parse(JSON.stringify(auditReport));
    invalid.findings[0].occurrences[0].url = 'https://other.example/';
    const wrongUrl = await app(async () => ai(invalid))({ urls: [url], pages: [{ url, html }] });
    assert.equal(wrongUrl.status, 502); assert.equal(wrongUrl.data.error, 'invalid_provider_response');
  });
  await test('real results use the structured renderer instead of a text pre block', () => {
    assert(source.includes("if(a.engine==='ai')return realReportMarkup(a)"));
    assert(source.includes("findings:data.report.findings"));
    assert(!source.includes('function renderAiResult('));
  });
  console.log(passed + ' tests passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
