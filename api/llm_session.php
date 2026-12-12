<?php
require_once __DIR__ . '/../lib/llm_security.php';

header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    header('Allow: GET');
    llm_reject(405, 'GET required.');
}

json_response([
    'ok' => true,
    'csrf' => llm_session_token(),
    'siteKey' => env_value('RECAPTCHA_SECRET_KEY') ? env_value('RECAPTCHA_SITE_KEY') : null,
]);
