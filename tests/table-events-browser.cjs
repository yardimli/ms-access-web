const { chromium } = require(process.env.ACACIA_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
(async () => {
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    try {
        await page.goto(process.env.ACACIA_TEST_URL || 'http://127.0.0.1:8765');
        await page.locator('[data-database-id="sqlite:demo"]').click();
        await page.waitForFunction(() => currentDatabaseName !== '');
        await page.evaluate(async () => {
            await postSchemaAction({ action: 'createTable', name: 'EventTest' });
            await postSchemaAction({ action: 'addColumn', table: 'EventTest', name: 'label', type: 'Short Text' });
            databasePromise = null; configureObjectMaps(await getDatabase()); await loadView('table-event-test'); activateRibbonTab('table');
        });
        for (const event of ['before-change', 'before-delete', 'after-insert', 'after-update', 'after-delete']) assert.equal(await page.locator(`[data-command="${event}"]`).count(), 1);
        await page.locator('[data-command="before-change"]').click();
        const dialog = page.locator('.table-event-dialog');
        await dialog.locator('[name=javascript]').fill('function(c, api) { api.setField("label", "from event"); }');
        await dialog.locator('[name=enabled]').check();
        assert.equal(await dialog.locator('details').count(), 0);
        assert.equal(await dialog.locator('[name=prompt]').isVisible(), true);
        const preview = await page.evaluate(() => tableEventRequest({ action: 'test', table: 'EventTest', event: 'before-change', javascript: 'function(c, api) { api.setField("label", "from event"); }', context: { record: {} } }));
        assert.equal(preview.commands[0].type, 'setField');
        await dialog.locator('button[type=submit]').click(); await dialog.waitFor({ state: 'detached' });
        const record = await page.evaluate(async () => (await postRecordAction({ action: 'insert', table: 'EventTest', row: { label: 'original' } })).row);
        assert.equal(record.label, 'from event');
        const readResult = await page.evaluate(async id => {
            await tableEventRequest({ action: 'save', table: 'EventTest', event: 'before-delete', definition: { enabled: true, javascript: 'function(c, api) { if(api.exists({table:"EventTest",where:{ID:c.record.ID}})) api.cancel("Database read blocked delete"); }' } });
            let error = '';
            try { await postRecordAction({ action: 'delete', table: 'EventTest', primaryKeyValue: id }); } catch (e) { error = e.message; }
            const sample = await tableEventRequest({ action: 'test', table: 'EventTest', event: 'before-delete', javascript: 'function(c, api) { api.message(String(api.query({table:"EventTest",columns:["ID"]}).length)); }', context: { record: {} } });
            return { error, sample };
        }, record.ID);
        assert.match(readResult.error, /Database read blocked delete/);
        assert.equal(readResult.sample.commands[0].text, '1');
        await page.locator('[data-command="before-change"]').click();
        assert.equal(await dialog.locator('[name=enabled]').isChecked(), true);
        assert.match(await dialog.locator('[name=javascript]').inputValue(), /from event/);
        await require('./mock-recaptcha.cjs')(page);
        await page.route('**/api/expression.php', route => route.fulfill({ json: { ok: true, javascript: 'function(c, api) { api.setField("label", "AI draft"); }', notes: 'Generated test draft.' } }));
        await dialog.locator('[name=prompt]').fill('Set label to AI draft.');
        await dialog.locator('[data-generate]').click();
        await page.waitForFunction(() => document.querySelector('[data-result]').textContent.includes('Draft generated'));
        assert.match(await dialog.locator('[name=javascript]').inputValue(), /AI draft/);
        const persisted = await page.evaluate(async () => (await tableEventRequest({ action: 'get', table: 'EventTest', event: 'before-change' })).definition.javascript);
        assert.match(persisted, /from event/);
        for (const theme of ['light', 'dark']) {
            await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
            const checkbox = await dialog.locator('[name=enabled]').boundingBox();
            const label = await dialog.locator('.table-property-check span').boundingBox();
            assert.ok(Math.abs(checkbox.y + checkbox.height / 2 - label.y - label.height / 2) < 2, 'Checkbox must align with its label');
            const buttonStyle = await dialog.locator('[data-generate]').evaluate(n => ({ border: getComputedStyle(n).borderTopWidth, background: getComputedStyle(n).backgroundColor }));
            assert.notEqual(buttonStyle.border, '0px');
            assert.notEqual(buttonStyle.background, 'rgba(0, 0, 0, 0)');
            if (process.env.ACACIA_EVENT_SCREENSHOT) await page.screenshot({ path: process.env.ACACIA_EVENT_SCREENSHOT.replace('.png', `-${theme}.png`) });
        }
        await dialog.locator('[data-close]').last().click();
        await page.evaluate(async () => { await loadView('table-event-test'); renderRibbon('table'); });
        await page.locator('[data-command="after-delete"]').click();
        assert.match(await dialog.locator('.acaciadb-dialog-title').textContent(), /After Delete/);
        await dialog.locator('[data-close]').last().click();
        await page.evaluate(() => { void ExpressionBuilder.open({ tableName: 'EventTest', columns: [{ name: 'label', type: 'Short Text' }], purpose: 'validation' }); });
        const expression = page.locator('.expression-builder-dialog');
        assert.equal(await expression.locator('[data-expression-browser]').isVisible(), false);
        assert.equal(await expression.locator('[data-expression-js-input]').isVisible(), true);
        assert.equal(await expression.locator('[data-expression-natural]').isChecked(), true);
        await expression.locator('[data-expression-cancel]').last().click();
        assert.deepEqual(errors, []);
        console.log('PASS: Datasheet event ribbon, editor save/reopen, sandbox preview, server event execution, AI draft isolation.');
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
