<?php
require_once __DIR__ . '/../lib/acaciadb_data.php';
require_once __DIR__ . '/../lib/record_mutations.php';

try {
    $request = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
    $db = db_connect();
    $table = resolve_table_name($db, (string) ($request['table'] ?? ''));
    if (!$table) throw new RuntimeException('Table was not found.');
    [$columns, $key] = fetch_table_columns($db, $table);
    $action = $request['action'] ?? 'describe';
    $metadata = fetch_table_metadata($db, $table);
    if ($action === 'format') {
        $patch = $request['format'] ?? [];
        if (!is_array($patch) || !$patch) throw new RuntimeException('No formatting changes supplied.');
        foreach ($patch as $name => $value) {
            $valid = match ($name) {
                'font' => is_string($value) && preg_match('/^[\p{L}\p{N} ()_-]{1,80}$/u', $value),
                'size' => is_int($value) && $value >= 6 && $value <= 96,
                'bold', 'italic', 'underline' => is_bool($value),
                'color', 'fill', 'alternateFill', 'gridColor' => is_string($value) && ($value === '' || preg_match('/^#[0-9a-f]{6}$/i', $value)),
                'gridlines' => in_array($value, ['both', 'horizontal', 'vertical', 'none'], true),
                'hiddenColumns', 'frozenColumns' => is_array($value) && array_is_list($value) && count(array_filter($value,'is_string')) === count($value) && count($value) <= count($columns) - ($name === 'hiddenColumns' ? 1 : 0) && count(array_unique($value, SORT_REGULAR)) === count($value) && !array_diff($value, array_column($columns, 'name')),
                'rowHeight' => is_int($value) && $value >= 20 && $value <= 200,
                'columnWidths' => is_array($value) && !array_diff(array_keys($value), array_column($columns, 'name')) && count(array_filter($value, fn ($width) => !is_int($width) || $width < 40 || $width > 1000)) === 0,
                'textAlign' => in_array($value, ['General', 'Left', 'Center', 'Right'], true),
                default => false
            };
            if (!$valid) throw new RuntimeException('Invalid formatting property: ' . $name);
        }
        if (isset($patch['textAlign'])) {
            $field = (string) ($request['field'] ?? '');
            if (!in_array($field, array_column($columns, 'name'), true)) throw new RuntimeException('Field was not found.');
            $metadata['columns'][$field]['textAlign'] = $patch['textAlign'];
            unset($patch['textAlign']);
        }
        $metadata['datasheetFormatting'] = array_replace($metadata['datasheetFormatting'] ?? [], $patch);
        $metadata['datasheetFormatting']['frozenColumns'] = array_values(array_diff($metadata['datasheetFormatting']['frozenColumns'] ?? [], $metadata['datasheetFormatting']['hiddenColumns'] ?? []));
        save_table_metadata($db, $table, $metadata);
        json_response(['ok' => true, 'structure' => fetch_table_payload($db, $table, false)['structure']]); exit;
    }
    $properties = $request['properties'] ?? ($metadata['tableProperties'] ?? []);
    if (!is_array($properties)) throw new RuntimeException('Invalid table properties.');
    if ($action === 'describe') {
        $tables = [];
        foreach (fetch_table_names($db) as $name) $tables[$name] = array_column(fetch_table_columns($db, $name)[0], 'name');
        json_response(['ok' => true, 'tables' => $tables]); exit;
    }
    if ($action === 'validate' || $action === 'save') {
        if ($action === 'validate' && isset($request['columns']) && is_array($request['columns'])) $columns = $request['columns'];
        $properties = validate_table_properties($db, $table, $properties, $columns);
        if ($action === 'save') { $metadata['tableProperties'] = $properties; save_table_metadata($db, $table, $metadata); }
        json_response(['ok' => true, 'properties' => $properties]); exit;
    }
    if ($action === 'test') {
        validate_table_properties($db, $table, $properties, $columns);
        $skip = max(0, (int) ($request['skip'] ?? 0));
        $rows = fetch_table_rows($db, $table, $key, $skip, 20);
        $errors = [];
        foreach ($rows as $index => $row) {
            $messages = [];
            try { enforce_javascript_table_rule($properties, $row); }
            catch (Throwable $e) { $messages[] = $e->getMessage(); }
            try { event_field_expressions($columns, $row, 'validation'); }
            catch (Throwable $e) { $messages[] = $e->getMessage(); }
            // Input masks govern new/changed field values, not previously stored records.
            $errors[$index] = $messages;
        }
        json_response(['ok' => true, 'rows' => $rows, 'columns' => $columns, 'errors' => $errors, 'total' => fetch_table_row_count($db, $table), 'key' => $key]); exit;
    }
    if ($action === 'subdatasheet') {
        // The configured relation is authoritative; clients cannot inject a WHERE clause.
        $config = table_subdatasheet_config($db, $table, $metadata['tableProperties'] ?? []);
        if (!$config) throw new RuntimeException('No subdatasheet is configured.');
        [$childColumns, $childKey] = fetch_table_columns($db, $config['table']);
        $where = [];
        foreach ($config['master'] as $i => $master) {
            $value = $request['values'][$master] ?? null;
            $where[] = $value === null ? '0=1' : db_identifier($config['child'][$i]) . " = '" . $db->real_escape_string((string) $value) . "'";
        }
        $whereSql = ' WHERE ' . implode(' AND ', $where);
        $skip = max(0, (int) ($request['skip'] ?? 0));
        $rows = fetch_table_rows($db, $config['table'], $childKey, $skip, 100, '', 'none', $whereSql);
        json_response(['ok' => true, 'table' => $config['table'], 'columns' => $childColumns, 'rows' => $rows, 'skip' => $skip, 'total' => fetch_table_row_count($db, $config['table'], $whereSql)]); exit;
    }
    throw new RuntimeException('Unknown table property action.');
} catch (Throwable $e) { json_response(['ok' => false, 'error' => $e->getMessage()], 400); }
