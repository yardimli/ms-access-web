// Load Google only when a user invokes AI. Cache the script, never an action token.
let recaptchaLoader;
function loadLlmRecaptcha(siteKey) {
    if (!recaptchaLoader) {
        recaptchaLoader = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            const fail = () => {
                clearTimeout(timer);
                script.remove();
                recaptchaLoader = null;
                reject(new Error('Could not load reCAPTCHA. Check your connection and browser settings.'));
            };
            const timer = setTimeout(fail, 15000);
            script.src = 'https://www.google.com/recaptcha/api.js?render=' + encodeURIComponent(siteKey);
            script.onerror = fail;
            script.onload = () => {
                if (!window.grecaptcha?.ready) return fail();
                window.grecaptcha.ready(() => { clearTimeout(timer); resolve(window.grecaptcha); });
            };
            document.head.append(script);
        });
    }
    return recaptchaLoader;
}

async function llmRequest(endpoint, payload, signal) {
    const action = endpoint === 'chat' ? 'llm_chat' : 'llm_expression';
    const database = activeDatabaseReference;
    const body = JSON.stringify(payload);
    const session = await originalAppFetch('api/llm_session.php', {
        cache: 'no-store', mode: 'same-origin', redirect: 'error', signal
    });
    if (!session.ok) throw new Error('Could not verify the session. Reload the page and try again.');
    const { csrf, siteKey } = await session.json();
    if (!csrf || !siteKey) throw new Error('Configure RECAPTCHA_SITE_KEY and RECAPTCHA_SECRET_KEY in .env to use AI.');
    const captcha = await loadLlmRecaptcha(siteKey);
    signal?.throwIfAborted();
    let token;
    try { token = await captcha.execute(siteKey, { action }); }
    catch { throw new Error('reCAPTCHA could not verify this request. Please try again.'); }
    if (!token) throw new Error('No reCAPTCHA token received. Please try again.');
    if (database !== activeDatabaseReference) throw new Error('The active database changed. Reopen the dialog.');
    const url = endpoint === 'chat' ? 'api/chat.php' : 'api/expression.php';
    return databaseApi(url, {
        method: 'POST', mode: 'same-origin', redirect: 'error', signal, body,
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf, 'X-Recaptcha-Token': token }
    });
}
