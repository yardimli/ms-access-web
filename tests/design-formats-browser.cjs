const { chromium } = require(process.env.ACACIA_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
(async () => {
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    const page = await browser.newPage();
    try {
        await page.goto(process.env.ACACIA_TEST_URL || 'http://127.0.0.1:8765');
        await page.locator('[data-database-id="sqlite:demo"]').click();
        await page.waitForFunction(() => currentDatabaseName !== '');
        await page.evaluate(async () => {
            await postSchemaAction({ action: 'createTable', name: 'FormatTest' });
            for (const [name, type] of [['amount', 'Currency'], ['date', 'Date/Time'], ['active', 'Yes/No'], ['label', 'Short Text']]) await postSchemaAction({ action: 'addColumn', table: 'FormatTest', name, type });
            databasePromise = null; configureObjectMaps(await getDatabase()); await loadView('design-format-test');
        });
        const selectField = i => page.locator(`[data-design-row="${i}"] [data-design-name]`).click();
        await selectField(1);
        const format = page.locator('[data-field-property=acaciadbFormat]');
        assert.equal(await page.locator('[data-field-property=mysqlType]').evaluate(n => n.readOnly), true);
        assert.deepEqual(await format.locator('option').evaluateAll(nodes => nodes.map(n => n.value)), ['General Number', 'Currency', 'Euro', 'Fixed', 'Standard', 'Percent', 'Scientific']);
        assert.match(await format.locator('option[value=Currency]').textContent(), /3,456.79/);
        await format.selectOption('Euro');
        await selectField(2);
        assert.deepEqual(await format.locator('option').evaluateAll(nodes => nodes.map(n => n.value)), ['General Date', 'Long Date', 'Medium Date', 'Short Date', 'Long Time', 'Medium Time', 'Short Time']);
        await format.selectOption('Short Date');
        await selectField(3);
        assert.deepEqual(await format.locator('option').evaluateAll(nodes => nodes.map(n => n.value)), ['True/False', 'Yes/No', 'On/Off']);
        await selectField(4);
        assert.equal(await format.count(), 0);
        await page.locator('[data-design-row="4"] [data-design-type]').selectOption('Number');
        assert.equal(await format.inputValue(), 'General Number');
        assert.match(await page.locator('[data-field-property=mysqlType]').inputValue(), /INT/);
        await page.evaluate(async () => { if (!await acaciadbActiveDesignController.saveDesign({ promptForConfirmation: false })) throw new Error('Save failed'); await loadView('table-format-test'); await loadView('design-format-test'); });
        await selectField(1); assert.equal(await format.inputValue(), 'Euro');
        await selectField(2); assert.equal(await format.inputValue(), 'Short Date');
        console.log('PASS: type-specific format options/examples, read-only SQL type, Data Type changes and saved formats.');
    } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
