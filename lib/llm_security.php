<?php
require_once __DIR__ . '/db.php';

function llm_session_token(): string
{
    acaciadb_start_session();
    if (session_status() !== PHP_SESSION_ACTIVE) throw new RuntimeException('Session unavailable.');
    $token = $_SESSION['llm_csrf'] ??= bin2hex(random_bytes(32));
    // Release the session before contacting Google or the model.
    session_write_close();
    return $token;
}

function llm_reject(int $status, string $message): void
{
    json_response(['ok' => false, 'error' => $message], $status);
    exit;
}

function llm_recaptcha_valid(array $result, string $action, string $hostname, float $threshold): bool
{
    $score = $result['score'] ?? null;
    return ($result['success'] ?? null) === true
        && ($result['action'] ?? null) === $action
        && $hostname !== '' && is_string($result['hostname'] ?? null)
        && strcasecmp($result['hostname'], $hostname) === 0
        && (is_float($score) || is_int($score)) && $score >= $threshold && $score <= 1;
}

function llm_verify_recaptcha(string $secret, string $token): array
{
    $curl = curl_init('https://www.google.com/recaptcha/api/siteverify');
    curl_setopt_array($curl, [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => http_build_query(['secret' => $secret, 'response' => $token]),
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 4,
        CURLOPT_TIMEOUT => 10,
    ]);
    $body = curl_exec($curl);
    if ($body === false || curl_getinfo($curl, CURLINFO_HTTP_CODE) !== 200) {
        throw new RuntimeException('Verification service unavailable.');
    }
    return json_decode($body, true, 16, JSON_THROW_ON_ERROR);
}

function require_llm_security(string $action): void
{
    header('Cache-Control: no-store');
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        header('Allow: POST');
        llm_reject(405, 'POST required.');
    }
    $csrf = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    if ($csrf === '' || !hash_equals(llm_session_token(), $csrf)) {
        llm_reject(403, 'Session verification failed. Reload the page and try again.');
    }
    $secret = env_value('RECAPTCHA_SECRET_KEY');
    $threshold = filter_var(env_value('RECAPTCHA_MIN_SCORE', '0.5'), FILTER_VALIDATE_FLOAT);
    if (!$secret || !env_value('RECAPTCHA_SITE_KEY') || $threshold === false || $threshold < 0 || $threshold > 1) {
        llm_reject(503, 'Check the reCAPTCHA keys and minimum score in .env.');
    }
    $token = trim($_SERVER['HTTP_X_RECAPTCHA_TOKEN'] ?? '');
    if ($token === '') llm_reject(403, 'A reCAPTCHA token is required.');
    $hostname = env_value('RECAPTCHA_HOSTNAME') ?: parse_url('https://' . ($_SERVER['HTTP_HOST'] ?? ''), PHP_URL_HOST);
    try {
        $result = llm_verify_recaptcha($secret, $token);
    } catch (Throwable $error) {
        llm_reject(503, 'Could not contact reCAPTCHA. Try again later.');
    }
    if (!llm_recaptcha_valid($result, $action, (string)$hostname, $threshold)) {
        llm_reject(403, 'reCAPTCHA verification failed. Please try again.');
    }
}
