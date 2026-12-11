const { chromium } = require(process.env.ACACIA_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
global.window = {};
require('../assets/expression-functions.js');
const guide = fs.readFileSync(path.join(__dirname, '../docs/expression-migration.md'), 'utf8');
for (const name of window.AcaciaDBExpressionFunctions.names) assert.ok(guide.includes('`' + window.AcaciaDBExpressionFunctions.signature(name) + '`'), 'Missing legacy function: ' + name);
(async () => {
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    try {
        await page.goto(process.env.ACACIA_TEST_URL || 'http://127.0.0.1:8765');
        await page.locator('[data-database-id="sqlite:demo"]').click();
        await page.waitForFunction(() => currentDatabaseName !== '');
        const checkHelp = async parent => {
            await parent.locator('[data-script-help]').click();
            const help = page.locator('.expression-help-dialog');
            await help.locator('h1').waitFor();
            assert.match(await help.locator('article').textContent(), /Complete legacy function catalog/);
            const section = await help.locator('[data-help-jump] option').filter({ hasText: /^Financial$/ }).getAttribute('value');
            await help.locator('[data-help-jump]').selectOption(section);
            assert.ok(await help.locator('article').evaluate(n => n.scrollTop) > 0);
            assert.equal(await help.locator('a[download]').getAttribute('href'), 'docs/expression-migration.md');
            if (process.env.ACACIA_HELP_SCREENSHOT) await page.screenshot({ path: process.env.ACACIA_HELP_SCREENSHOT });
            await help.locator('[data-help-close]').last().click();
            assert.equal(await parent.isVisible(), true);
        };
        await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; void showTableEventDialog({ table: 'customers', event: 'before-change' }); });
        let parent = page.locator('.table-event-dialog');
        await parent.locator('[name=prompt]').fill('Keep this unsaved draft');
        await checkHelp(parent);
        assert.equal(await parent.locator('[name=prompt]').inputValue(), 'Keep this unsaved draft');
        await page.keyboard.press('Escape');
        await page.evaluate(() => { void showTablePropertiesDialog({ table: 'customers', columns: [], tab: 'validation' }); });
        parent = page.locator('.table-properties-setup');
        await checkHelp(parent); await page.keyboard.press('Escape');
        for (const purpose of ['validation', 'default', 'calculated']) {
            await page.evaluate(purpose => { void ExpressionBuilder.open({ tableName: 'customers', purpose, columns: [] }); }, purpose);
            parent = page.locator('.expression-builder-dialog');
            await checkHelp(parent); await parent.locator('[data-expression-cancel]').last().click(); await parent.waitFor({ state: 'detached' });
        }
        assert.deepEqual(errors, []);
        console.log('PASS: complete 111-function catalog, Help from events/table validation/field validation/defaults/calculations, section navigation and draft preservation.');
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
