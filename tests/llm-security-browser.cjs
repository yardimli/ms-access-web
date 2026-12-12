const { chromium } = require(process.env.ACACIA_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const mockRecaptcha = require('./mock-recaptcha.cjs');

(async () => {
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    try {
        const page = await browser.newPage();
        await page.goto(process.env.ACACIA_TEST_URL || 'http://127.0.0.1:8765');
        const url = path => new URL('api/' + path + '.php', page.url()).href;
        const api = page.context().request;
        const bootstrap = await api.get(url('llm_session'));
        assert.match(bootstrap.headers()['cache-control'], /no-store/);
        const session = await bootstrap.json();
        assert.match(session.csrf, /^[a-f0-9]{64}$/);
        assert.deepEqual(Object.keys(session).sort(), ['csrf', 'ok', 'siteKey']);
        const other = await browser.newContext();
        const otherSession = await (await other.request.get(url('llm_session'))).json();
        assert.notEqual(session.csrf, otherSession.csrf);
        for (const endpoint of ['chat', 'expression']) {
            assert.equal((await api.get(url(endpoint))).status(), 405);
            assert.equal((await api.post(url(endpoint), { data: {} })).status(), 403);
            const headers = { 'X-CSRF-Token': session.csrf };
            assert.equal((await other.request.post(url(endpoint), { headers, data: {} })).status(), 403);
            const incomplete = await api.post(url(endpoint), { headers, data: {} });
            assert.equal(incomplete.status(), session.siteKey ? 403 : 503);
            assert.match((await incomplete.json()).error, /reCAPTCHA/);
        }
        await other.close();
        await mockRecaptcha(page);
        const requests = [];
        await page.route(/\/api\/(chat|expression)\.php$/, route => {
            requests.push(route.request().headers());
            return route.fulfill({ json: { ok: true } });
        });
        await page.evaluate(async () => {
            await llmRequest('chat', { messages: [] });
            await llmRequest('expression', { purpose: 'table-event' });
            await llmRequest('expression', { purpose: 'validation' });
        });
        assert.deepEqual(requests.map(h => h['x-recaptcha-token']), [
            'fixture-site/llm_chat/1', 'fixture-site/llm_expression/2', 'fixture-site/llm_expression/3'
        ]);
        assert.ok(requests.every(h => h['x-csrf-token'] === 'fixture-csrf'));
        console.log('PASS: session isolation, POST enforcement, missing credentials, fresh action tokens.');
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
