<?php
require_once __DIR__ . '/../lib/record_mutations.php';

try {
    $db = db_connect();
    $request = json_decode(file_get_contents('php://input') ?: '{}', true) ?: $_POST;
    $action = (string) ($request['action'] ?? '');
    $table = resolve_table_name($db, (string) ($request['table'] ?? ''));
    if (!$table) throw new RuntimeException('Table was not found.');
    [$columns, $key] = fetch_table_columns($db, $table);
    $keyValue = $request['primaryKeyValue'] ?? null;
    if ($action === 'history') {
        $column = (string) ($request['column'] ?? '');
        if (!$key || $keyValue === null || !in_array($column, array_column($columns, 'name'), true)) throw new RuntimeException('A valid column and record key are required.');
        json_response(['ok' => true, 'history' => fetch_record_history($db, $table, $column, $keyValue)]); exit;
    }
    $result = record_transaction($db, $table, $action, (array) ($request['row'] ?? []), $keyValue);
    [$skip, $limit] = normalize_table_page((int) ($request['skip'] ?? 0), (int) ($request['limit'] ?? 500));
    if ($action === 'insert') {
        $total = fetch_table_row_count($db, $table);
        if ($total > $skip + $limit) $skip = (int) (floor(max(0, $total - 1) / $limit) * $limit);
    }
    // The write has committed. A refresh failure must never masquerade as a failed write.
    try { $payload = fetch_table_payload($db, $table, true, $skip, $limit, (string) ($request['sortColumn'] ?? ''), (string) ($request['sortDirection'] ?? 'none')); }
    catch (Throwable $refreshError) { $payload = null; $result['messages'][] = 'Record saved; reload the table: ' . $refreshError->getMessage(); }
    json_response(['ok' => true, 'table' => $table, 'payload' => $payload, 'row' => $result['row'], 'eventMessages' => $result['messages']]);
} catch (Throwable $error) { json_response(['ok' => false, 'error' => $error->getMessage()], 400); }
