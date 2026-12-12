<?php
function attachment_http(string $url, string $method = 'GET', array $headers = [], ?string $body = null): string
{
    $curl = curl_init($url);
    curl_setopt_array($curl, [CURLOPT_PROTOCOLS => CURLPROTO_HTTPS, CURLOPT_CUSTOMREQUEST => $method,
        CURLOPT_HTTPHEADER => $headers, CURLOPT_CONNECTTIMEOUT => 10, CURLOPT_TIMEOUT => 60,
        CURLOPT_RETURNTRANSFER => true, CURLOPT_MAXFILESIZE => 6 * 1024 * 1024]);
    if ($body !== null) curl_setopt($curl, CURLOPT_POSTFIELDS, $body);
    $response = curl_exec($curl);
    $status = curl_getinfo($curl, CURLINFO_HTTP_CODE);
    if ($response === false || $status < 200 || $status >= 300) {
        throw new RuntimeException("Cloud request failed (HTTP $status). Check the connection, account permissions and folder.");
    }
    return $response;
}
