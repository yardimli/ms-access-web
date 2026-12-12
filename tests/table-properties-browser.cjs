// Run against a local PHP server. Uses a fresh browser workspace, never the user's database.
const { chromium } = require(process.env.ACACIA_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
(async () => {
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    try {
        await page.goto(process.env.ACACIA_TEST_URL || 'http://127.0.0.1:8765');
        await page.locator('[data-database-id="sqlite:demo"]').click();
        await page.waitForFunction(() => currentDatabaseName !== '');
        await page.evaluate(async () => {
            await postSchemaAction({ action: 'createTable', name: 'TableFeatureTest' });
            for (const [name, type] of [['qty', 'Number'], ['code', 'Short Text'], ['start_date', 'Date/Time'], ['end_date', 'Date/Time'], ['files', 'Attachment'], ['website', 'Hyperlink']]) {
                await postSchemaAction({ action: 'addColumn', table: 'TableFeatureTest', name, type });
            }
            await postSchemaAction({ action: 'createTable', name: 'TableFeatureChildren' });
            await postSchemaAction({ action: 'addColumn', table: 'TableFeatureChildren', name: 'parent', type: 'Number' });
            await postRecordAction({ action: 'insert', table: 'TableFeatureChildren', row: { parent: 1 } });
            databasePromise = null;
            configureObjectMaps(await getDatabase());
            await loadView('design-table-feature-test');
        });
        await page.evaluate(() => { void window.acaciadbActiveDesignController.setupTableProperties('validation'); });
        const dialog = page.locator('dialog.table-properties-dialog');
        const initialBox = await dialog.boundingBox();
        for (const tab of ['general', 'display', 'subdatasheet', 'validation']) {
            await dialog.locator(`[data-tab=${tab}]`).click();
            const box = await dialog.boundingBox();
            assert.equal(box.height, initialBox.height, `Dialog height changed on ${tab}`);
            assert.equal(box.width, initialBox.width, `Dialog width changed on ${tab}`);
        }
        await require('./mock-recaptcha.cjs')(page);
        await page.route('**/api/expression.php', route => route.fulfill({ json: { ok: true, javascript: 'function(fields) { return Number(fields.qty) > 0 && fields.start_date <= fields.end_date; }' } }));
        await dialog.locator('[name=validationRule]').fill('Quantity must be positive and start date must not be after end date.');
        await dialog.locator('[data-generate-validation]').click();
        await page.waitForFunction(() => document.querySelector('[name=validationJavascript]').value.includes('Number(fields.qty)'));
        await dialog.locator('[name=validationText]').fill('Enter a positive quantity and valid date range.');
        await dialog.locator('[data-tab=display]').click();
        await dialog.locator('[name=orientation]').selectOption('Right-to-Left');
        await dialog.locator('[name=filter]').fill('[qty] > 1');
        await dialog.locator('[name=filterOnLoad]').check();
        await dialog.locator('[name=orderBy]').fill('[qty] DESC');
        await dialog.locator('[data-tab=subdatasheet]').click();
        await dialog.locator('[name=subdatasheetName]').selectOption('TableFeatureChildren');
        await dialog.locator('[data-master]').selectOption('ID');
        await dialog.locator('[data-child]').selectOption('parent');
        await dialog.locator('[name=subdatasheetHeight]').fill('160px');
        await dialog.locator('button[type=submit]').click();
        await dialog.waitFor({ state: 'detached' });
        // Exercise field alignment through the actual property editor.
        await page.locator('[data-design-row="2"] [data-design-name]').click();
        await page.locator('[data-field-property=textAlign]').selectOption('Right');
        await page.locator('[data-field-builder="input-mask"]').click();
        await page.locator('[data-mask-preset="Product Code"]').click();
        await page.locator('[data-mask-finish]').click();
        await page.waitForFunction(() => document.querySelector('[data-field-property=inputMask]').value === '>LLL-0000');
        assert.equal(await page.locator('[data-field-property=inputMask]').inputValue(), '>LLL-0000');
        assert.equal(await page.locator('[data-design-type] option[value="OLE Object"]').count(), 0);
        await page.evaluate(async () => {
            if (!await window.acaciadbActiveDesignController.saveDesign({ promptForConfirmation: false })) throw new Error('Design save failed');
        });
        const result = await page.evaluate(async () => {
            const table = 'TableFeatureTest';
            const make = qty => ({ qty, code: 'ABC-1234', start_date: '2026-12-01 13:14:15', end_date: '2026-12-02 14:15:16', files: '', website: 'https://example.com' });
            let rejected = false;
            try { await postRecordAction({ action: 'insert', table, row: make(0) }); } catch (error) { rejected = error.message.includes('positive quantity'); }
            for (const qty of [2, 4, 1]) await postRecordAction({ action: 'insert', table, row: make(qty) });
            const response = await fetch('api/view.php?view=table-table-feature-test');
            const payload = await response.json();
            if (!payload.view?.data) throw new Error(JSON.stringify(payload));
            let maskRejected = false;
            try { await postRecordAction({ action: 'insert', table, row: { ...make(5), code: 'bad' } }); } catch (error) { maskRejected = error.message.includes('input mask'); }
            return { rejected, maskRejected, table: payload.view.data.tables[table] };
        });
        assert.equal(result.rejected, true);
        assert.equal(result.maskRejected, true, JSON.stringify(result.table.structure.columns.find(c => c.name === 'code')));
        assert.equal(result.table.pagination.total, 2);
        assert.deepEqual(result.table.data.map(row => row.qty), [4, 2]);
        assert.equal(result.table.structure.columns.find(c => c.name === 'code').textAlign, 'Right');
        await page.evaluate(() => switchTableMode('datasheet'));
        await page.waitForSelector('[data-table-host]');
        assert.equal(await page.locator('[data-table-host]').getAttribute('dir'), 'rtl');
        assert.equal(await page.locator('tr[data-row-index="0"] td[data-column=code]').evaluate(el => getComputedStyle(el).textAlign), 'right');
        assert.equal(await page.locator('[data-table-hyperlink]').count(), 2);
        await page.evaluate(() => { window.realOpen = window.open; window.testOpenedLinks = []; window.open = url => { window.testOpenedLinks.push(url); }; });
        await page.locator('[data-table-hyperlink]').first().click();
        assert.equal(await page.evaluate(() => window.testOpenedLinks.length), 0);
        await page.locator('[data-table-hyperlink]').first().click({ modifiers: ['Control'] });
        assert.deepEqual(await page.evaluate(() => window.testOpenedLinks), ['https://example.com/']);
        // Expand the record linked to the child fixture (ID=1, second row after sorting).
        await page.locator('tr[data-row-index="1"] .subdatasheet-toggle').click();
        await page.getByText('TableFeatureChildren — 1 related records (read only)').waitFor();
        // Attach through the actual file picker, save the row, and verify persisted bytes.
        await page.locator('tr[data-row-index="0"] td[data-column=files]').dblclick();
        await page.locator('[data-upload]').setInputFiles({ name: 'example.txt', mimeType: 'text/plain', buffer: Buffer.from('attachment roundtrip') });
        await page.locator('dialog [data-files] .attachment-row').waitFor();
        await page.locator('dialog button[type=submit]').click();
        await page.locator('tr[data-row-index="1"] td[data-column=qty]').click();
        await page.waitForFunction(() => document.querySelector('#view-status').textContent.includes('saved'));
        const files = await page.evaluate(async () => {
            const response = await fetch('api/view.php?view=table-table-feature-test');
            const link = (await response.json()).view.data.tables.TableFeatureTest.data[0].files;
            return {link, text: await (await fetch(link)).text()};
        });
        assert.match(files.link, /^api\/attachments\.php\?id=[a-f0-9]{32}&n=1$/);
        assert.equal(files.text, 'attachment roundtrip');
        await page.evaluate(() => { window.open = window.realOpen; });
        const [preview] = await Promise.all([page.waitForEvent('popup'), page.click('[data-attachment-link]')]);
        await preview.getByText('attachment roundtrip').waitFor();
        await preview.close();
        await page.click('[data-attachment-manage]');
        const [download] = await Promise.all([page.waitForEvent('download'), page.click('dialog [data-download]')]);
        assert.equal(download.suggestedFilename(), 'example.txt');
        await page.keyboard.press('Escape');
        const isolated = await browser.newPage();
        await isolated.goto(page.url());
        assert.equal(await isolated.evaluate(async link => (await fetch(link)).status, files.link), 400);
        await isolated.close();
        const multi = await page.evaluate(async link => {
            const body = new FormData();
            body.set('previous', link);
            body.append('keep[]', '0');
            body.set('count', '1');
            body.append('files[]', new Blob(['other bytes']), 'second.txt');
            const result = await attachmentRequest('upload', body);
            const list = await listAttachments(result.link);
            return Promise.all(list.map(async file => (await fetch(file.url)).text()));
        }, files.link);
        assert.deepEqual(multi, ['attachment roundtrip', 'other bytes']);
        await page.locator('[data-ribbon=fields]').click();
        await page.locator('[data-command=properties]').click();
        await page.locator('dialog [data-tab=validation]').click();
        assert.equal(await page.locator('dialog [name=validationRule]').inputValue(), 'Quantity must be positive and start date must not be after end date.');
        assert.match(await page.locator('dialog [name=validationJavascript]').inputValue(), /Number\(fields.qty\)/);
        if (process.env.ACACIA_SCREENSHOT) {
            await page.screenshot({ path: process.env.ACACIA_SCREENSHOT.replace('.png', '-dialog-light.png') });
            await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
            await page.screenshot({ path: process.env.ACACIA_SCREENSHOT.replace('.png', '-dialog-dark.png') });
        }
        await page.locator('dialog [data-close]').last().click();
        await page.locator('[data-command=test-validation]').click();
        await page.getByText(/3 of 3 records.*0 invalid records.*Check complete/).waitFor();
        await page.getByRole('button', { name: 'Close', exact: true }).last().click();
        assert.deepEqual(errors, []);
        if (process.env.ACACIA_SCREENSHOT) await page.screenshot({ path: process.env.ACACIA_SCREENSHOT });
        console.log('PASS: real dialogs, design save/reopen, server validation, filtering/order, RTL/alignment, subdatasheets, attachment upload/persistence, and full-table validation scan.');
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
