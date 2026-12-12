// Browser-only fixture. No bypass or test keys in the application.
module.exports = async function mockRecaptcha(page) {
    await page.route('**/api/llm_session.php', route => route.fulfill({
        json: { ok: true, csrf: 'fixture-csrf', siteKey: 'fixture-site' }
    }));
    await page.route('https://www.google.com/recaptcha/api.js?render=fixture-site', route => route.fulfill({
        contentType: 'application/javascript',
        body: `let calls = 0;
            window.grecaptcha = {
                ready: callback => callback(),
                execute: async (key, {action}) => key + '/' + action + '/' + (++calls)
            };`
    }));
};
