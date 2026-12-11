const { chromium } = require(process.env.ACACIA_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
(async () => {
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    try {
        await page.goto(process.env.ACACIA_TEST_URL || 'http://127.0.0.1:8765');
        await page.locator('[data-database-id="sqlite:demo"]').click();
        await page.waitForFunction(() => currentDatabaseName !== '');
        await page.evaluate(async () => {
            document.documentElement.dataset.theme = 'dark';
            await loadView('table-customers'); activateRibbonTab('fields');
        });
        await page.locator('[data-command="validation"]').click();
        const measure = async selector => page.locator(selector).evaluateAll(nodes => {
            const rgb = s => (s.match(/[\d.]+/g) || []).map(Number);
            const luminance = c => c.slice(0, 3).map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
            return nodes.map(node => {
                const fg = rgb(getComputedStyle(node).color);
                let parent = node, bg;
                while (parent) { bg = rgb(getComputedStyle(parent).backgroundColor); if (bg.length === 3 || bg[3] === 1) break; parent = parent.parentElement; }
                const a = luminance(fg), b = luminance(bg || [255, 255, 255]);
                return { text: node.textContent.trim().slice(0, 65), ratio: (Math.max(a, b) + .05) / (Math.min(a, b) + .05) };
            });
        });
        const check = async selector => {
            const results = await measure(selector);
            assert.ok(results.length, 'No contrast targets: ' + selector);
            results.forEach(r => assert.ok(r.ratio >= 4.5, JSON.stringify(r)));
            return results;
        };
        const normal = await check('.validation-menu strong, .validation-menu em');
        await page.locator('.validation-menu-item').first().hover();
        await check('.validation-menu strong, .validation-menu em');
        await page.evaluate(() => { closeValidationMenu(); activateRibbonTab('home'); });
        for (const theme of ['light', 'dark']) {
            await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
            for (const key of ['font', 'more', 'selection', 'size']) {
                await page.evaluate(key => openHomeMenu(document.querySelector(`[data-home-menu="${key}"]`), key), key);
                await check('.home-menu .home-menu-item:not(:disabled):not(.disabled)');
                const first = page.locator('.home-menu .home-menu-item:not(:disabled):not(.disabled)').first();
                await first.hover();
                await check('.home-menu .home-menu-item:not(:disabled):not(.disabled)');
                await first.focus();
                await check('.home-menu .home-menu-item:not(:disabled):not(.disabled)');
                await page.evaluate(() => closeCreateMenu());
            }
        }
        await page.evaluate(() => { activateRibbonTab('fields'); openValidationMenu(document.querySelector('[data-command="validation"]')); });
        await page.locator('.validation-menu-item').first().focus();
        await check('.validation-menu strong, .validation-menu em');
        if (process.env.ACACIA_CONTRAST_SCREENSHOT) await page.screenshot({ path: process.env.ACACIA_CONTRAST_SCREENSHOT });
        await page.evaluate(() => { closeValidationMenu(); openMemoMenu(document.querySelector('[data-command="memo"]')); });
        await check('.memo-menu strong, .memo-menu em');
        // Render secondary text with its actual component classes to check inherited colors.
        await page.evaluate(() => {
            closeMemoMenu();
            const host = document.createElement('div'); host.id = 'contrast-fixtures';
            host.innerHTML = '<div class="field-properties"><div class="field-properties-title">Field Properties</div><div class="field-properties-body"><p>Field help</p></div></div><div class="property-sheet"><p>Property help</p></div><div class="file-server-tile"><small>Server description</small></div><div class="file-import-object"><small>Import details</small></div><div class="query-node"><header><small>Query type</small></header><div class="query-field-row"><small>Field type</small></div></div><div class="acaciadb-dialog"><div class="indexes-empty">No indexes</div><div class="input-mask-try"><output>Mask sample</output></div></div>';
            document.body.append(host);
            host.insertAdjacentHTML('beforeend', '<div class="record-page-controls"><label>Page size</label></div><div class="database-list-name"><small>Database type</small></div><div class="database-detail-title"><p>Database description</p></div><div class="file-scan-overlay"><small>Scanning files</small></div><div class="schema-management-dialog acaciadb-dialog"><p data-error>Invalid field</p></div><div class="file-section-title"><button>More databases</button></div>');
        });
        await check('#contrast-fixtures p, #contrast-fixtures small, #contrast-fixtures output, #contrast-fixtures .field-properties-title, #contrast-fixtures .indexes-empty');
        await check('#contrast-fixtures label, #contrast-fixtures button');
        await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; document.querySelector('#contrast-fixtures').remove(); openValidationMenu(document.querySelector('[data-command="validation"]')); });
        await check('.validation-menu strong, .validation-menu em');
        console.log('PASS: validation and memo text contrast >= 4.5:1, hover/focus, secondary-text components, light-mode regression. Minimum dark validation ratio:', Math.min(...normal.map(r => r.ratio)).toFixed(2));
    } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
