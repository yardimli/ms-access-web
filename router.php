<?php
// Start the development server with: php -S 127.0.0.1:8765 router.php
if (PHP_SAPI !== 'cli-server') {
    http_response_code(404);
    exit;
}
$path = rawurldecode(explode('?', $_SERVER['REQUEST_URI'], 2)[0]);
if (preg_match('~(?:^|[/\\\\])\.~', $path)) {
    http_response_code(404);
    exit;
}
return false;
