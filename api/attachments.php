<?php
require_once __DIR__ . '/../lib/attachment_http.php';
require_once __DIR__ . '/../lib/attachment_cloud.php';

header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
try {
    acaciadb_start_session();
    if (isset($_GET['state'])) {
        drive_callback();
        exit;
    }
    $scope = hash('sha256', attachment_key());
    $action = $_POST['action'] ?? 'read';
    $provider = (string)($_POST['provider'] ?? '');
    $config = attachment_config();
    if (!server_attachments_allowed() && (
        ($action === 'setup' && $provider === 'server') ||
        ($action === 'upload' && !$config['provider'] && !empty($_FILES['files']))
    )) {
        json_response(['ok' => false, 'error' => 'Server uploads are disabled. Choose cloud storage first.'], 403);
        exit;
    }
    $pending = $_SESSION['attachment_drive'][$scope] ?? null;
    $selected = $pending && $pending['provider'] === $provider ? $pending : $config;
    $result = [];
    switch ($action) {
        case 'read':
            if (!isset($_GET['id'])) break;
            $files = attachment_manifest('api/attachments.php?id=' . $_GET['id'] . '&n=' . ($_GET['n'] ?? ''));
            if (isset($_GET['list'])) {
                $result['files'] = array_map(fn($file) => array_intersect_key($file, array_flip(['name','size','provider'])), $files);
                break;
            }
            $file = $files[$_GET['file'] ?? 0] ?? throw new RuntimeException('File unavailable.');
            $bytes = attachment_bytes($file);
            $mime = (new finfo(FILEINFO_MIME_TYPE))->buffer($bytes);
            $inline = !isset($_GET['download']) && in_array($mime, ['image/jpeg','image/png','image/gif','image/webp','application/pdf','text/plain'], true);
            header('Content-Type: ' . ($inline ? $mime : 'application/octet-stream'));
            header("Content-Disposition: " . ($inline ? 'inline' : 'attachment') . "; filename*=UTF-8''" . rawurlencode($file['name']));
            echo $bytes;
            exit;
        case 'connect':
            $result['url'] = drive_start($provider);
            break;
        case 'finish':
            $_SESSION['attachment_drive'][$scope] = drive_finish();
            break;
        case 'folders':
        case 'setup':
            $folder = (string)($_POST['folder'] ?? '');
            if (in_array($provider, ['google','onedrive'], true)) {
                if ($selected['provider'] !== $provider) throw new RuntimeException('Connect your drive first.');
                $folders = drive_folders($selected, $folder);
                if ($action === 'folders') {
                    $result['folders'] = $folders;
                    break;
                }
                $config = ['provider' => $provider, 'account' => $selected['account'], 'folder' => $folder, 'path' => substr($_POST['path'] ?? '/', 0, 1024)];
            } elseif ($provider === 's3' && $action === 'setup') {
                $folder = trim($folder, '/ ');
                if (strlen($folder) > 700 || preg_match('~(?:^|/)\.{1,2}(?:/|$)|[\x00-\x1f\\\\]~', $folder)) throw new RuntimeException('Invalid S3 folder prefix.');
                $auth = array_map('trim', array_intersect_key($_POST, array_flip(['region','bucket','access','secret'])));
                if (count($auth) !== 4) throw new RuntimeException('Enter your bucket, region and keys.');
                $account = hash('sha256', 's3:' . $auth['bucket']);
                attachment_s3($auth, 'GET', '', null, 'list-type=2&max-keys=1&prefix=' . rawurlencode($folder ? $folder . '/' : ''));
                attachment_set('account-' . $account, $auth);
                $config = compact('provider', 'account', 'folder') + ['bucket' => $auth['bucket'], 'region' => $auth['region']];
            } elseif ($provider === 'server' && $action === 'setup') {
                $config = ['provider' => 'server', 'folder' => 'uploads'];
            } else throw new RuntimeException('Choose a storage provider.');
            attachment_set('settings', $config);
            unset($_SESSION['attachment_drive'][$scope]);
            break;
        case 'upload':
            $previous = empty($_POST['previous']) ? [] : attachment_manifest($_POST['previous']);
            $existing = [];
            foreach ($_POST['keep'] ?? [] as $index) {
                $existing[] = $previous[$index] ?? throw new RuntimeException('Invalid existing attachment.');
            }
            $new = [];
            $uploads = $_FILES['files'] ?? [];
            if (count($uploads['name'] ?? []) !== (int)($_POST['count'] ?? -1)) throw new RuntimeException('Upload incomplete. Check PHP upload limits.');
            foreach ($uploads['name'] ?? [] as $i => $name) {
                $tmp = $uploads['tmp_name'][$i];
                if ($uploads['error'][$i] !== UPLOAD_ERR_OK || !is_uploaded_file($tmp) || filesize($tmp) > 5242880) throw new RuntimeException('Upload failed. Check file size and server limits.');
                $bytes = file_get_contents($tmp);
                if ($bytes === false) throw new RuntimeException('Cannot read uploaded file.');
                $new[] = [$name, $bytes];
            }
            $result['link'] = attachment_save($existing, $new);
            break;
        default:
            throw new RuntimeException('Unknown attachment action.');
    }
    $result['config'] = array_intersect_key($config, array_flip(['provider','folder','path','bucket','region']));
    $result['config']['serverAllowed'] = server_attachments_allowed();
    json_response(['ok' => true] + $result);
} catch (Throwable $error) {
    json_response(['ok' => false, 'error' => $error->getMessage()], 400);
}
