<?php
if (PHP_SAPI !== 'cli') exit;
require_once __DIR__ . '/../lib/attachment_cloud.php';

function check_attachment(bool $ok, string $message): void
{
    if (!$ok) throw new RuntimeException($message);
}

// Exercise production request builders without contacting cloud accounts.
function attachment_http(string $url, string $method = 'GET', array $headers = [], ?string $body = null): string
{
    global $requests;
    $requests[] = [$method, $url];
    if (str_contains($url, 'amazonaws.com')) {
        check_attachment(str_contains($url, '/example-bucket/Tax%20files/abc-report.txt'), 'S3 prefix');
        check_attachment(str_contains(implode("\n", $headers), 'AWS4-HMAC-SHA256 Credential='), 'Signature');
        if ($method === 'PUT') check_attachment($body === 'test', 'S3 upload');
        return 'test';
    }
    if ($url === 'https://example.org/download') {
        check_attachment(!$headers, 'OneDrive bearer forwarded');
        return 'test';
    }
    check_attachment(in_array('Authorization: Bearer token', $headers, true), 'Missing drive auth');
    if (str_contains($url, 'alt=media')) return 'test';
    if (str_contains($url, 'uploadType=multipart')) {
        check_attachment(str_contains($body, '"parents":["folder"]') && str_contains($body, "\r\ntest\r\n"), 'Google upload');
        return '{"id":"stored"}';
    }
    if (str_contains($url, ':/content')) {
        check_attachment($method === 'PUT' && str_contains($url, '/items/folder:/abc-report.txt') && $body === 'test', 'OneDrive upload');
        return '{"id":"stored"}';
    }
    if (str_contains($url, '/items/stored')) return '{"@microsoft.graph.downloadUrl":"https://example.org/download"}';
    if (str_contains($url, '/root/children')) return '{"value":[{"id":"folder","name":"Folder","folder":{}},{"id":"file","name":"File"}]}';
    if (str_contains($url, '/drive/v3/files?')) return '{"files":[{"id":"folder","name":"Folder"}]}';
    throw new RuntimeException('Unexpected provider request');
}

$_SERVER['HTTP_X_ACACIA_USER'] = '12345678-1234-1234-1234-' . bin2hex(random_bytes(6));
foreach (['google','onedrive','s3'] as $provider) {
    $config = ['provider' => $provider, 'account' => $provider, 'folder' => $provider === 's3' ? 'Tax files' : 'folder'];
    $auth = $provider === 's3' ? ['bucket' => 'example-bucket', 'region' => 'us-east-1', 'access' => str_repeat('A', 20), 'secret' => 'test']
        : ['access' => 'token', 'expires' => time() + 600];
    attachment_set('account-' . $provider, $auth);
    if ($provider !== 's3') check_attachment(drive_folders($config, 'root') === [['id' => 'folder','name' => 'Folder']], 'Folder listing');
    $id = attachment_cloud_upload($config, 'abc', 'report.txt', 'test');
    check_attachment(attachment_bytes($config + ['id' => $id]) === 'test', 'Download');
    unlink(attachment_path('account-' . $provider));
}
rmdir(dirname(attachment_path('settings')));
echo "PASS: simulated Google Drive, Microsoft OneDrive and Amazon S3 transfers.\n";
