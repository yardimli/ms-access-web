<?php
require_once __DIR__ . '/../lib/llm_security.php';

$valid = ['success' => true, 'score' => 0.5, 'action' => 'llm_chat', 'hostname' => 'app.example.org'];
$accepts = fn(array $response) => llm_recaptcha_valid($response, 'llm_chat', 'app.example.org', 0.5);
if (!$accepts($valid)) throw new RuntimeException('Threshold should be inclusive.');
foreach ([
    ['success' => false], ['score' => 0.49], ['score' => '0.9'], ['score' => 2],
    ['action' => 'llm_expression'], ['hostname' => 'other.example.org']
] as $wrong) {
    if ($accepts($wrong + $valid)) throw new RuntimeException('Invalid verification accepted.');
}
foreach (array_keys($valid) as $key) {
    if ($accepts(array_diff_key($valid, [$key => 1]))) throw new RuntimeException("Missing $key accepted.");
}
echo "PASS: reCAPTCHA score, hostname, action and required fields.\n";
