<?php
require_once __DIR__ . '/attachment_store.php';

function drive_settings(string $provider): array
{
    if (!in_array($provider, ['google', 'onedrive'], true)) throw new RuntimeException('Unknown cloud drive.');
    $prefix = 'ACACIA_' . strtoupper($provider);
    $settings = ['client_id' => getenv($prefix . '_CLIENT_ID'), 'client_secret' => getenv($prefix . '_CLIENT_SECRET'),
        'redirect_uri' => getenv('ACACIA_ATTACHMENT_REDIRECT_URI')];
    if (in_array(false, $settings, true) || in_array('', $settings, true)) {
        throw new RuntimeException("Set {$prefix}_CLIENT_ID, {$prefix}_CLIENT_SECRET and ACACIA_ATTACHMENT_REDIRECT_URI on the server. See docs/attachments.md.");
    }
    return $settings;
}

function drive_token(string $provider, array $params): array
{
    $url = $provider === 'google' ? 'https://oauth2.googleapis.com/token' : 'https://login.microsoftonline.com/common/oauth2/v2.0/token';
    $result = json_decode(attachment_http($url, 'POST', ['Content-Type: application/x-www-form-urlencoded'],
        http_build_query(drive_settings($provider) + $params)), true);
    if (empty($result['access_token'])) throw new RuntimeException('Cloud authorization failed.');
    return ['access' => $result['access_token'], 'refresh' => $result['refresh_token'] ?? $params['refresh_token'] ?? '',
        'expires' => time() + (int)$result['expires_in'] - 120];
}

function drive_start(string $provider): string
{
    $params = drive_settings($provider);
    unset($params['client_secret']);
    $google = $provider === 'google';
    $state = bin2hex(random_bytes(32));
    $verifier = bin2hex(random_bytes(32));
    $_SESSION['attachment_auth'] = compact('state', 'provider', 'verifier') + ['scope' => hash('sha256', attachment_key()), 'expires' => time() + 600];
    $params += ['state' => $state, 'response_type' => 'code', 'code_challenge_method' => 'S256',
        'code_challenge' => rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '='),
        'scope' => $google ? 'https://www.googleapis.com/auth/drive' : 'offline_access Files.ReadWrite'];
    if ($google) $params += ['access_type' => 'offline', 'prompt' => 'consent'];
    $url = $google ? 'https://accounts.google.com/o/oauth2/v2/auth' : 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize';
    return $url . '?' . http_build_query($params);
}

function drive_callback(): void
{
    $auth = $_SESSION['attachment_auth'] ?? [];
    if (empty($auth['state']) || !hash_equals($auth['state'], (string)$_GET['state']) || $auth['expires'] < time()) {
        throw new RuntimeException('Authorization expired. Please reconnect.');
    }
    unset($_SESSION['attachment_auth']['state']);
    if (!empty($_GET['code'])) $_SESSION['attachment_auth']['code'] = $_GET['code'];
    header('Content-Type: text/html; charset=utf-8');
    header('Referrer-Policy: no-referrer');
    echo '<p>Return to attachment setup. You can close this window.</p><script>window.close()</script>';
}

function drive_json(string $url, array $token, string $method = 'GET', ?string $body = null, string $type = 'application/json'): array
{
    return json_decode(attachment_http($url, $method, ['Authorization: Bearer ' . $token['access'], 'Content-Type: ' . $type], $body), true, 512, JSON_THROW_ON_ERROR);
}

function drive_finish(): array
{
    $auth = $_SESSION['attachment_auth'] ?? [];
    unset($_SESSION['attachment_auth']);
    if (empty($auth['code']) || $auth['expires'] < time() || $auth['scope'] !== hash('sha256', attachment_key())) {
        throw new RuntimeException('Connection cancelled or expired.');
    }
    $provider = $auth['provider'];
    $token = drive_token($provider, ['grant_type' => 'authorization_code', 'code' => $auth['code'], 'code_verifier' => $auth['verifier']]);
    if (!$token['refresh']) throw new RuntimeException('Allow offline access and reconnect.');
    $identity = $provider === 'google'
        ? drive_json('https://www.googleapis.com/drive/v3/about?fields=user(permissionId)', $token)['user']['permissionId']
        : drive_json('https://graph.microsoft.com/v1.0/me/drive?$select=id', $token)['id'];
    if (!$identity) throw new RuntimeException('Unable to identify this drive.');
    $account = hash('sha256', $provider . ':' . $identity);
    attachment_set('account-' . $account, $token);
    return compact('provider', 'account');
}

function drive_access(array $config): array
{
    $key = 'account-' . $config['account'];
    $token = attachment_get($key);
    if ($token['expires'] <= time()) {
        $token = drive_token($config['provider'], ['grant_type' => 'refresh_token', 'refresh_token' => $token['refresh']]);
        attachment_set($key, $token);
    }
    return $token;
}

function drive_folders(array $config, string $parent): array
{
    if (!preg_match('/^[a-zA-Z0-9_!-]+$/D', $parent)) throw new RuntimeException('Invalid folder.');
    $token = drive_access($config);
    $folders = [];
    if ($config['provider'] === 'google') {
        $params = ['q' => "'$parent' in parents and trashed = false and mimeType = 'application/vnd.google-apps.folder'",
            'fields' => 'nextPageToken,files(id,name)', 'pageSize' => 1000, 'orderBy' => 'name'];
        do {
            $page = drive_json('https://www.googleapis.com/drive/v3/files?' . http_build_query($params), $token);
            foreach ($page['files'] as $folder) $folders[] = $folder;
            $params['pageToken'] = $page['nextPageToken'] ?? null;
        } while ($params['pageToken']);
    } else {
        $item = $parent === 'root' ? 'root' : 'items/' . rawurlencode($parent);
        $url = 'https://graph.microsoft.com/v1.0/me/drive/' . $item . '/children?$select=id,name,folder';
        do {
            $page = drive_json($url, $token);
            foreach ($page['value'] as $item) if (isset($item['folder'])) $folders[] = ['id' => $item['id'], 'name' => $item['name']];
            $url = $page['@odata.nextLink'] ?? '';
        } while (str_starts_with($url, 'https://graph.microsoft.com/'));
    }
    return $folders;
}

// AWS Signature Version 4. Only regional Amazon S3 endpoints are accepted.
function attachment_s3(array $auth, string $method, string $key, ?string $bytes = null, string $query = ''): string
{
    $region = $auth['region'];
    if (!preg_match('/^[a-z]{2}(-[a-z]+)+-\d+$/D', $region) || !preg_match('/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/D', $auth['bucket'])
        || !preg_match('/^[A-Z0-9]{16,128}$/D', $auth['access']) || !$auth['secret']) throw new RuntimeException('Check S3 bucket, region and credentials.');
    $host = "s3.$region.amazonaws.com";
    $path = '/' . $auth['bucket'] . '/' . str_replace('%2F', '/', rawurlencode($key));
    $date = gmdate('Ymd\THis\Z');
    $day = substr($date, 0, 8);
    $scope = "$day/$region/s3/aws4_request";
    $hash = hash('sha256', $bytes ?? '');
    $headers = ['host' => $host, 'x-amz-content-sha256' => $hash, 'x-amz-date' => $date];
    $signed = implode(';', array_keys($headers));
    $lines = [];
    foreach ($headers as $name => $value) $lines[] = "$name:$value";
    $request = "$method\n$path\n$query\n" . implode("\n", $lines) . "\n\n$signed\n$hash";
    $signingKey = 'AWS4' . $auth['secret'];
    foreach (explode('/', $scope) as $part) $signingKey = hash_hmac('sha256', $part, $signingKey, true);
    $signature = hash_hmac('sha256', "AWS4-HMAC-SHA256\n$date\n$scope\n" . hash('sha256', $request), $signingKey);
    $lines[] = "Authorization: AWS4-HMAC-SHA256 Credential={$auth['access']}/$scope, SignedHeaders=$signed, Signature=$signature";
    $lines[] = 'Content-Type: application/octet-stream';
    return attachment_http("https://$host$path" . ($query ? '?' . $query : ''), $method, $lines, $bytes);
}

function attachment_cloud_upload(array $config, string $id, string $name, string $bytes): string
{
    $name = $id . '-' . preg_replace('/[^A-Za-z0-9._ -]/', '_', substr($name, -180));
    $folder = $config['folder'];
    if ($config['provider'] === 's3') {
        $key = ($folder ? $folder . '/' : '') . $name;
        attachment_s3(attachment_get('account-' . $config['account']), 'PUT', $key, $bytes);
        return $key;
    }
    $token = drive_access($config);
    if ($config['provider'] === 'google') {
        $boundary = bin2hex(random_bytes(24));
        $metadata = json_encode(['name' => $name, 'parents' => [$folder]]);
        $body = "--$boundary\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n$metadata\r\n--$boundary\r\nContent-Type: application/octet-stream\r\n\r\n$bytes\r\n--$boundary--\r\n";
        $result = drive_json('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', $token, 'POST', $body, 'multipart/related; boundary=' . $boundary);
    } else {
        $item = $folder === 'root' ? 'root' : 'items/' . rawurlencode($folder);
        $result = drive_json('https://graph.microsoft.com/v1.0/me/drive/' . $item . ':/' . rawurlencode($name) . ':/content', $token, 'PUT', $bytes, 'application/octet-stream');
    }
    if (empty($result['id'])) throw new RuntimeException('Drive did not return a file ID.');
    return $result['id'];
}

function attachment_bytes(array $file): string
{
    if ($file['provider'] === 'server') return attachment_read('file-' . $file['id']);
    if ($file['provider'] === 's3') return attachment_s3(attachment_get('account-' . $file['account']), 'GET', $file['id']);
    $token = drive_access($file);
    $id = rawurlencode($file['id']);
    if ($file['provider'] === 'google') {
        return attachment_http("https://www.googleapis.com/drive/v3/files/$id?alt=media", 'GET', ['Authorization: Bearer ' . $token['access']]);
    }
    // Graph provides a short-lived download URL. Never forward the bearer token to it.
    $item = drive_json('https://graph.microsoft.com/v1.0/me/drive/items/' . $id, $token);
    $url = $item['@microsoft.graph.downloadUrl'] ?? '';
    if (!str_starts_with($url, 'https://')) throw new RuntimeException('OneDrive did not return a download link.');
    return attachment_http($url);
}
