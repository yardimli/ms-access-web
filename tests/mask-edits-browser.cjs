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
            await postSchemaAction({ action:'createTable',name:'MaskLegacy' });
            for (const name of ['code','label']) await postSchemaAction({action:'addColumn',table:'MaskLegacy',name,type:'Short Text'});
            await postRecordAction({action:'insert',table:'MaskLegacy',row:{code:'old unmasked value',label:'Before'}});
            databasePromise=null;configureObjectMaps(await getDatabase());await loadView('design-mask-legacy');
        });
        await page.locator('[data-design-row="1"] [data-design-name]').click();
        await page.locator('[data-field-builder="input-mask"]').click();
        await page.locator('[data-mask-preset="Product Code"]').click();
        await page.locator('[data-mask-finish]').click();
        await page.waitForFunction(() => document.querySelector('[data-field-property=inputMask]').value === '>LLL-0000');
        await page.evaluate(async () => { if(!await acaciadbActiveDesignController.saveDesign({promptForConfirmation:false})) throw new Error('Mask design save rejected'); await switchTableMode('datasheet'); });
        await page.locator('tr[data-row-index="0"] td[data-column=code]').dblclick();
        assert.equal(await page.evaluate(() => closeActiveCellEditor(true)), true, 'Untouched editor rejected legacy value');
        await page.locator('tr[data-row-index="0"] td[data-column=label]').dblclick();
        await page.locator('.cell-edit-input').fill('After');
        await page.evaluate(() => { if(!closeActiveCellEditor(true)) throw new Error('Edit rejected'); });
        await page.evaluate(() => acaciadbActiveTableController.sortRecords('asc', 'label'));
        const payload = await page.evaluate(async () => (await (await fetch('api/view.php?view=table-mask-legacy', { cache: 'no-store' })).json()).view.data.tables.MaskLegacy);
        assert.equal(payload.data[0].label, 'After');
        assert.equal(payload.data[0].code, 'old unmasked value');
        const scan = await page.evaluate(() => tablePropertiesRequest({action:'test',table:'MaskLegacy'}));
        assert.deepEqual(scan.errors, [[]]);
        console.log('PASS: adding mask to legacy values, untouched cell, unrelated field save and validation scan.');
    } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
