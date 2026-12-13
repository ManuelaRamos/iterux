'use strict';
// Run with: node tests/send-report.test.js. No real email or Make request is made.
const assert = require('assert').strict;
const { handler } = require('../netlify/functions/send-report');

const oldWebhook = process.env.MAKE_REPORT_WEBHOOK_URL;
process.env.MAKE_REPORT_WEBHOOK_URL = 'https://hook.example.test/iterux';
const payload = {
  recipient: 'person@example.com',
  subject: 'IterUX | Relatório de Auditoria UX - example.com',
  bodyHtml: '<p>Report available.</p>',
  filename: 'iterux-example.com-2026-12-13T00-00-00-000Z.html',
  reportHtml: '<!doctype html><html><body>report</body></html>',
  reportId: 'audit-1',
};

function event(body, ip = 'test-' + Math.random()) {
  return { httpMethod: 'POST', headers: { 'x-forwarded-for': ip }, body: JSON.stringify(body) };
}
function json(result) { return JSON.parse(result.body); }

(async () => {
  let received;
  global.fetch = async (url, options) => {
    received = { url, options };
    return { ok: true, json: async () => ({ status: 'sent', messageId: 'm-1' }) };
  };

  let result = await handler(event(payload, 'relay-test'));
  assert.equal(result.statusCode, 200);
  assert.equal(json(result).status, 'sent');
  assert.equal(received.url, process.env.MAKE_REPORT_WEBHOOK_URL);
  const forwarded = JSON.parse(received.options.body);
  assert.deepEqual(forwarded, { recipient: payload.recipient, subject: payload.subject, bodyHtml: payload.bodyHtml, filename: payload.filename, reportHtml: payload.reportHtml });
  assert.equal(forwarded.reportId, undefined);

  result = await handler(event(payload, 'relay-test'));
  assert.equal(result.statusCode, 409);
  result = await handler(event({ ...payload, recipient: 'invalid' }, 'invalid-test'));
  assert.equal(result.statusCode, 400);
  result = await handler({ httpMethod: 'GET' });
  assert.equal(result.statusCode, 405);

  console.log('4 send-report tests passed');
})().finally(() => {
  if (oldWebhook === undefined) delete process.env.MAKE_REPORT_WEBHOOK_URL;
  else process.env.MAKE_REPORT_WEBHOOK_URL = oldWebhook;
});

