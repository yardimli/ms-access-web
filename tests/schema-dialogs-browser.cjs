const { chromium } = require(process.env.ACACIA_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');

(async () => {
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 850 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(4500);
    try {
        await page.goto(process.env.ACACIA_TEST_URL || 'http://127.0.0.1:8765');
        await page.click('[data-database-id="sqlite:demo"]');
        await page.waitForFunction(() => currentDatabaseName !== '');
        await page.evaluate(async () => {
            for (const name of ['TestParent', 'TestChild']) await postSchemaAction({ action: 'createTable', name });
            const table = 'TestChild';
            await postSchemaAction({ action: 'addColumn', table, name: 'parent_id', type: 'Number' });
            for (let i = 1; i <= 7; i++) await postSchemaAction({ action: 'saveIndex', table,
                name: 'idx_' + i, type: 'INDEX', columns: [{ name: 'parent_id' }] });
            databasePromise = null;
            configureObjectMaps(await getDatabase());
            await loadView('design-test-child');
        });
        const dialog = page.locator('.schema-management-dialog');
        const list = dialog.locator('[name=existing]');
        const open = async command => {
            await page.click('.home-ribbon [data-command="' + command + '"]');
            await dialog.waitFor();
        };
        const save = async () => {
            await dialog.locator('[type=submit]').click();
            await dialog.waitFor({ state: 'detached' }).catch(async err => {
                throw new Error(await dialog.innerText() + err.message);
            });
        };
        await open('index');
        assert.equal(await list.getAttribute('size'), '6');
        assert.equal(await list.locator('option').count(), 8);
        assert.ok(await list.evaluate(s => s.scrollHeight > s.clientHeight && Math.abs(s.clientHeight / s.options[0].offsetHeight - 6) < 0.3));
        await list.selectOption('idx_1');
        assert.equal(await dialog.locator('[name=name]').inputValue(), 'idx_1');
        await dialog.locator('[data-new]').click();
        assert.equal(await list.inputValue(), '');
        await dialog.locator('[name=name]').fill('extra_index');
        await save();
        await page.evaluate(() => document.documentElement.dataset.theme = 'dark');
        await open('foreign-keys');
        assert.equal(await list.getAttribute('size'), '6');
        await dialog.locator('[data-new]').click();
        await dialog.locator('[name=name]').fill('fk_parent');
        await dialog.locator('[data-part-name]').selectOption('parent_id');
        const target = dialog.locator('[name=referenceTable]');
        const ref = dialog.locator('select[data-part-reference]');
        await target.selectOption('TestChild');
        await ref.selectOption('parent_id');
        await target.selectOption('TestParent');
        assert.equal(await ref.inputValue(), '');
        assert.equal(await ref.locator('option[value=parent_id]').count(), 0);
        await ref.selectOption({ index: 1 });
        await dialog.locator('[name=onDelete]').selectOption('CASCADE');
        await save();
        await open('foreign-keys');
        assert.equal(await list.inputValue(), 'fk_parent');
        assert.equal(await target.inputValue(), 'TestParent');
        assert.equal(await dialog.locator('[name=onDelete]').inputValue(), 'CASCADE');
        await dialog.locator('[name=onUpdate]').selectOption('SET NULL');
        await save();
        await open('foreign-keys');
        assert.equal(await dialog.locator('[name=onUpdate]').inputValue(), 'SET NULL');
        assert.deepEqual(errors, []);
        console.log('PASS: index list, new index, table-specific field dropdowns and saved foreign keys.');
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
