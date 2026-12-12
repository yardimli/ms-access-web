<?php
require_once __DIR__ . '/../lib/acaciadb_data.php';
require_once __DIR__ . '/../lib/relationships.php';

try {
    json_response(['ok' => true] + relationship_schema(db_connect()));
} catch (Throwable $error) {
    json_response(['ok' => false, 'error' => $error->getMessage()], 500);
}
