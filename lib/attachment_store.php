<?php
require_once __DIR__ . '/db.php';

// The browser workspace is the existing access boundary. Never put its identifier in a link.
function attachment_key(): string
{
    $scope = active_database_name();
    if (str_starts_with($scope, 'mysql:')) {
        $db = mysql_browser_settings();
        $scope .= json_encode([$db['host'], $db['port'], $db['username']]);
    }
    return hash_hkdf('sha256', browser_workspace_key(), 32, 'acacia-attachments-v1:' . $scope);
}

function attachment_path(string $id): string
{
    if (!preg_match('/^[a-z0-9-]{1,100}$/D', $id)) throw new RuntimeException('Invalid attachment ID.');
    $dir = dirname(__DIR__) . '/uploads/' . hash('sha256', attachment_key());
    return $dir . '/' . $id . '.bin';
}

function attachment_write(string $id, string $bytes): void
{
    $path = attachment_path($id);
    $dir = dirname($path);
    if (!is_dir($dir) && !mkdir($dir, 0700, true) && !is_dir($dir)) throw new RuntimeException('Cannot create uploads folder.');
    $iv = random_bytes(12);
    $cipher = openssl_encrypt($bytes, 'aes-256-gcm', attachment_key(), OPENSSL_RAW_DATA, $iv, $tag, $id);
    if ($cipher === false) throw new RuntimeException('Cannot protect attachment.');
    $tmp = $path . '.' . bin2hex(random_bytes(8));
    $payload = $iv . $tag . $cipher;
    if (file_put_contents($tmp, $payload, LOCK_EX) !== strlen($payload) || !rename($tmp, $path)) {
        if (is_file($tmp)) unlink($tmp);
        throw new RuntimeException('Cannot save attachment. Check uploads folder permissions.');
    }
}

function attachment_read(string $id): string
{
    $path = attachment_path($id);
    if (!is_file($path)) throw new RuntimeException('Attachment unavailable in this database workspace.');
    $data = file_get_contents($path);
    $plain = openssl_decrypt(substr($data, 28), 'aes-256-gcm', attachment_key(), OPENSSL_RAW_DATA, substr($data, 0, 12), substr($data, 12, 16), $id);
    if ($plain === false) throw new RuntimeException('Attachment verification failed.');
    return $plain;
}

function attachment_set(string $id, array $data): void
{
    attachment_write($id, json_encode($data, JSON_THROW_ON_ERROR));
}

function attachment_get(string $id): array
{
    return json_decode(attachment_read($id), true, 512, JSON_THROW_ON_ERROR);
}

function server_attachments_allowed(): bool
{
    return filter_var(env_value('ALLOW_SERVER_ATTACHMENTS', 'true'), FILTER_VALIDATE_BOOLEAN);
}

function attachment_config(): array
{
    $config = is_file(attachment_path('settings')) ? attachment_get('settings') : ['provider' => 'server', 'folder' => 'uploads'];
    if ($config['provider'] === 'server' && !server_attachments_allowed()) return ['provider' => '', 'folder' => ''];
    return $config;
}

function attachment_manifest(string $link): array
{
    if (!preg_match('~^api/attachments\.php\?id=([0-9a-f]{32})&n=([1-9]|1[0-9]|20)$~D', $link, $match)) {
        throw new RuntimeException('Use the Attachments dialog to upload files.');
    }
    $files = attachment_get('list-' . $match[1]);
    if (count($files) !== (int)$match[2]) throw new RuntimeException('Invalid file list.');
    return $files;
}

function attachment_save(array $existing, array $new): string
{
    if (count($existing) + count($new) > 20) throw new RuntimeException('Choose up to 20 files.');
    $total = array_sum(array_column($existing, 'size'));
    foreach ($new as [$name, $bytes]) {
        if (!$name || strlen($name) > 255 || preg_match('/[\x00-\x1f\/\\\\]/', $name)) throw new RuntimeException('Invalid filename.');
        $total += strlen($bytes);
        if (strlen($bytes) > 5 * 1024 * 1024 || $total > 10 * 1024 * 1024) throw new RuntimeException('Maximum 5 MB per file and 10 MB per field.');
    }
    $config = attachment_config();
    if ($new && !$config['provider']) throw new RuntimeException('Server uploads are disabled. Choose cloud storage first.');
    foreach ($new as [$name, $bytes]) {
        $id = bin2hex(random_bytes(16));
        $file = ['name' => $name, 'size' => strlen($bytes), 'provider' => $config['provider']];
        if ($config['provider'] === 'server') {
            attachment_write('file-' . $id, $bytes);
            $file['id'] = $id;
        } else {
            $file['account'] = $config['account'];
            $file['id'] = attachment_cloud_upload($config, $id, $name, $bytes);
        }
        $existing[] = $file;
    }
    if (!$existing) return '';
    $id = bin2hex(random_bytes(16));
    attachment_set('list-' . $id, $existing);
    return 'api/attachments.php?id=' . $id . '&n=' . count($existing);
}
