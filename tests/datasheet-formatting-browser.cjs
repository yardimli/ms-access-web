const { chromium } = require(process.env.ACACIA_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
(async () => {
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    try {
        await page.goto(process.env.ACACIA_TEST_URL || 'http://127.0.0.1:8765');
        await page.locator('[data-database-id="sqlite:demo"]').click();
        await page.waitForFunction(() => currentDatabaseName !== '');
        await page.evaluate(async () => {
            await postSchemaAction({action:'createTable', name:'FormatTest'});
            for (const [name,type] of [['title','Short Text'],['notes','HTML Text']]) await postSchemaAction({action:'addColumn',table:'FormatTest',name,type});
            await postRecordAction({action:'insert',table:'FormatTest',row:{title:'First',notes:'Hello world'}});
            await postRecordAction({action:'insert',table:'FormatTest',row:{title:'Second',notes:'Other'}});
            databasePromise=null; configureObjectMaps(await getDatabase()); await loadView('table-format-test'); activateRibbonTab('home');
        });
        await page.locator('[data-column="title"]').filter({hasText:'First'}).click();
        await page.locator('.home-text-group [data-command=bold]').click();
        await page.evaluate(() => formattingQueue);
        await page.locator('.home-text-group [data-command=align-center]').click();
        await page.evaluate(() => formattingQueue);
        await page.locator('[data-home-menu=font]').click();
        await page.locator('[data-home-value=Arial]').click(); await page.evaluate(() => formattingQueue);
        await page.evaluate(() => saveDatasheetFormatting({size:18,color:'#123456',fill:'#fff0cc',gridlines:'none'}));
        const cell = page.locator('tr[data-row-index="1"] td[data-column=title]');
        const appearance = await cell.evaluate(el => { const s=getComputedStyle(el); return {font:s.fontFamily,size:s.fontSize,weight:s.fontWeight,align:s.textAlign,color:s.color,fill:s.backgroundColor}; });
        assert.ok(appearance.font.includes('Arial')); assert.equal(appearance.size,'24px'); assert.equal(appearance.weight,'700'); assert.equal(appearance.align,'center');
        assert.equal(appearance.color,'rgb(18, 52, 86)'); assert.equal(appearance.fill,'rgb(255, 240, 204)');
        const metadata = await page.evaluate(async () => (await (await fetch('api/view.php?view=table-format-test')).json()).view.data.tables.FormatTest.structure);
        assert.equal(metadata.datasheetFormatting.font,'Arial');
        assert.equal(metadata.columns.find(c=>c.name==='title').textAlign,'Center');
        assert.notEqual(metadata.columns.find(c=>c.name==='notes').textAlign,'Center');
        await page.locator('tr[data-row-index="0"] td[data-column=notes]').click();
        await page.locator('[data-command=edit-html]').click();
        const editor = page.locator('.html-editor-dialog .html-text-editor'); await editor.waitFor();
        assert.ok((await editor.boundingBox()).height > 300, 'Editor should fill the dialog');
        await editor.evaluate(el => { el.focus(); const r=document.createRange(); r.selectNodeContents(el); const s=getSelection(); s.removeAllRanges(); s.addRange(r); el.dispatchEvent(new MouseEvent('mouseup',{bubbles:true})); });
        await page.locator('[data-html-command=bold]').click();
        await page.locator('[data-html-command=insertUnorderedList]').click();
        await page.locator('[data-html-font]').selectOption('Georgia');
        await page.locator('[data-html-size]').selectOption('18');
        await page.locator('[data-html-command=justifyCenter]').click();
        await page.locator('[data-html-color=foreColor]').fill('#ff0000');
        await page.locator('[data-html-color=foreColor]').dispatchEvent('change');
        if (process.env.ACACIA_FORMATTING_SCREENSHOT) {
            await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
            await page.screenshot({ path: process.env.ACACIA_FORMATTING_SCREENSHOT });
        }
        await page.locator('[data-html-save]').click();
        await page.evaluate(() => acaciadbActiveTableController.sortRecords('asc','title'));
        const html = await page.evaluate(async () => (await (await fetch('api/view.php?view=table-format-test')).json()).view.data.tables.FormatTest.data.find(r=>r.title==='First').notes);
        assert.match(html, /<ul>/); assert.match(html, /bold|<b>/);
        assert.match(html, /Georgia/); assert.match(html, /18pt/); assert.match(html, /center/); assert.match(html, /rgb\(255, 0, 0\)/);
        await page.evaluate(async () => { await loadView('table-customers'); });
        await page.evaluate(async () => { await loadView('table-format-test'); activateRibbonTab('home'); });
        assert.equal(await page.locator('[data-home-menu=font] span').textContent(),'Arial');
        await page.locator('tr[data-row-index="0"] td[data-column=notes]').click();
        await page.locator('[data-command=edit-html]').click();
        await editor.fill('Discard this'); await page.locator('[data-html-cancel]').last().click();
        assert.ok(!(await page.locator('tr[data-row-index="0"] td[data-column=notes]').textContent()).includes('Discard this'));
        const invalid = await page.evaluate(async () => {
            try { await tablePropertiesRequest({ action:'format',table:'FormatTest',format:{font:'url(evil);'}}); return false; } catch { return true; }
        });
        assert.equal(invalid,true);
        assert.equal(await page.locator('.home-text-group [data-command=bullets]').count(),0);
        const safe = await page.evaluate(() => sanitizeHtmlText('<span onclick="bad()" style="color:red;background-image:url(https://evil);position:fixed">Text</span><script>bad()</script>'));
        assert.ok(!/onclick|background-image|position:|<script/.test(safe)); assert.ok(safe.includes('color: red'));
        assert.deepEqual(errors,[]);
        console.log('PASS: table formatting, column alignment, metadata persistence, ribbon state, HTML dialog list/bold save and sanitizer.');
    } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
