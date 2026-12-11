const { chromium } = require(process.env.ACACIA_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
(async () => {
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    const page = await browser.newPage();
    try {
        await page.goto(process.env.ACACIA_TEST_URL || 'http://127.0.0.1:8765');
        async function setup(column, value = '') {
            await page.evaluate(({ column, value }) => {
                window.testMask?.destroy(); document.querySelector('#mask-test')?.remove();
                const input = document.createElement('input'); input.id = 'mask-test'; input.type = 'text'; input.value = value;
                document.body.append(input); window.testMask = attachInputMaskEditor(input, column); input.focus(); input.select();
            }, { column, value });
        }
        const input = page.locator('#mask-test');
        const phone = { inputMask: '(000) 000-0000' };
        await setup(phone);
        assert.equal(await input.inputValue(), '(___) ___-____');
        await input.pressSequentially('206');
        assert.equal(await input.inputValue(), '(206) ___-____');
        assert.equal(await page.evaluate(() => { try { testMask.value(); return false; } catch { return true; } }), true);
        await input.pressSequentially('a5551212');
        assert.equal(await input.inputValue(), '(206) 555-1212');
        assert.equal(await page.evaluate(() => testMask.value()), '(206) 555-1212');
        await input.press('Control+A'); await input.press('Backspace');
        assert.equal(await page.evaluate(() => testMask.value()), '');
        assert.equal(await input.inputValue(), '(___) ___-____');
        await input.fill('(425) 555-0100');
        assert.equal(await page.evaluate(() => testMask.value()), '(425) 555-0100');
        await input.evaluate(el => el.setSelectionRange(1, 4));
        await input.pressSequentially('206');
        assert.equal(await input.inputValue(), '(206) 555-0100');
        await setup({ inputMask: '>LLL-0000' });
        await input.pressSequentially('abc1234');
        assert.equal(await page.evaluate(() => testMask.value()), 'ABC-1234');
        await setup({ inputMask: '(999) 000-0000', inputMaskPlaceholder: '#' });
        assert.equal(await input.inputValue(), '(###) ###-####');
        await input.pressSequentially('2065551212');
        assert.equal(await page.evaluate(() => testMask.value()), '(206) 555-1212');
        await setup(phone, 'legacy phone ext. 9');
        assert.equal(await input.inputValue(), 'legacy phone ext. 9');
        assert.equal(await page.evaluate(() => testMask.value()), 'legacy phone ext. 9');
        await input.pressSequentially('2065551212');
        assert.equal(await page.evaluate(() => testMask.value()), '(206) 555-1212');
        await setup({ ...phone, inputMaskStoreSymbols: false }, '2065551212');
        assert.equal(await input.inputValue(), '(206) 555-1212');
        assert.equal(await page.evaluate(() => testMask.value()), '2065551212');
        await setup({ inputMask: '00/00/0000', type: 'Date/Time' }, '2026-12-11 12:30:00');
        assert.equal(await input.inputValue(), '12/11/2026');
        assert.equal(await page.evaluate(() => testMask.value()), '2026-12-11 12:30:00');
        await page.evaluate(() => { void AcaciaDBInputMaskWizard.open({ mask: '(000) 000-0000' }); });
        const trial = page.locator('[data-mask-try]');
        assert.equal(await trial.inputValue(), '(___) ___-____');
        await trial.fill('2065551212');
        assert.equal(await trial.inputValue(), '(206) 555-1212');
        await page.locator('[data-mask-pattern]').fill('>LLL-0000');
        await trial.fill('abc1234');
        assert.equal(await trial.inputValue(), 'ABC-1234');
        await page.locator('[data-mask-cancel]').first().click();
        console.log('PASS: visible slots, literals, typing, invalid characters, incomplete values, clearing, pasted text, case conversion, optional slots, legacy preservation and raw storage.');
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
