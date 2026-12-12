<?php
require_once __DIR__ . '/../lib/datasheet_search.php';
try {
    $request = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
    $db = db_connect();
    $table = resolve_table_name($db, (string) ($request['table'] ?? ''));
    if (!$table) throw new RuntimeException('Table was not found.');
    $action = $request['action'] ?? 'find';
    if (!in_array($action, ['find', 'replace', 'replaceAll'], true)) throw new RuntimeException('Unknown search action.');
    $matches = datasheet_matches($db, $table, $request, $action === 'replaceAll');
    $count = $action === 'find' ? 0 : datasheet_replace($db, $table, $matches);
    json_response(['ok'=>true, 'match'=>$matches[0] ?? null, 'count'=>$count]);
} catch (Throwable $error) { json_response(['ok'=>false,'error'=>$error->getMessage()],400); }
