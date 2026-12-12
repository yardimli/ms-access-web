const { chromium } = require(process.env.ACACIA_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');

(async () => {
    const schema = JSON.parse(execFileSync('php', [__dirname + '/relationships.php']));
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    try {
        const page = await browser.newPage();
        page.setDefaultTimeout(5000);
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        await page.goto(process.env.ACACIA_TEST_URL || 'http://127.0.0.1:8765');
        await page.click('[data-database-id="sqlite:demo"]');
        await page.waitForFunction(() => currentDatabaseName !== '');
        await page.route('**/api/relationships.php', route => route.fulfill({ json: { ok: true, ...schema } }));
        await page.click('[data-ribbon="database"]');
        await page.click('[data-command="relationships"]');
        await page.waitForSelector('.rel-card');
        assert.equal(await page.locator('.rel-card').count(), 4);
        assert.equal(await page.locator('.rel-line').count(), 3);
        await page.selectOption('[aria-label="Inspect foreign key"]', '0');
        assert.match(await page.innerText('.rel-detail'), /On delete CASCADE/);
        assert.equal(await page.locator('.rel-field.rel-selected').count(), 4);
        await page.click('[data-fit]');
        const title = page.locator('.rel-title').filter({ hasText: 'child_relationship' });
        const box = await title.boundingBox();
        const line = page.locator('.rel-line').filter({ hasText: 'child_relationship' }).first();
        const path = await line.getAttribute('d');
        await page.mouse.move(box.x + 15, box.y + 10);
        await page.mouse.down();
        await page.mouse.move(box.x + 55, box.y + 35, { steps: 5 });
        await page.mouse.up();
        assert.notEqual(await line.getAttribute('d'), path);
        await page.click('[data-arrange]');
        assert.equal(await line.getAttribute('d'), path);
        await page.click('.rel-toolbar [data-refresh]');
        await page.waitForSelector('.rel-card');
        assert.deepEqual(errors, []);
        console.log('PASS: relationships, composite and self keys, inspection, drag, fit, arrange and refresh');
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
