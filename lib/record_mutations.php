<?php

require_once __DIR__ . '/acaciadb_data.php';
require_once __DIR__ . '/table_events.php';

function normalize_record_value(mixed $value, array $column): mixed
{
    $type = $column['type'] ?? 'Short Text';
    if ($type === 'Attachment') {
        $link = normalize_attachments($value);
        if ($link === '' && !empty($column['required'])) throw new RuntimeException(($column['label'] ?? $column['name']) . ' requires an attachment.');
        return $link;
    }
    $value = enforce_input_mask($value, $column);
    $text = !empty($column['inputMask']) ? (string) ($value ?? '') : trim((string) ($value ?? ''));

    if ($text === '' || $text === '(New)') {
        if ($value !== null && $text === '' && !empty($column['allowZeroLength'])
            && in_array($type, ['Short Text', 'Long Text', 'HTML Text', 'Rich Text', 'Hyperlink'], true)) {
            return '';
        }
        if (!empty($column['required']) && $type !== 'AutoNumber') {
            throw new RuntimeException(($column['label'] ?? $column['name']) . ' is required.');
        }

        return null;
    }

    if ($type === 'Yes/No') {
        return in_array(strtolower($text), ['1', 'true', 'yes', 'on'], true) ? '1' : '0';
    }

    if (preg_match('/^(DECIMAL|NUMERIC|FLOAT|DOUBLE)\b/i', (string) ($column['mysqlType'] ?? $column['actualMysqlType'] ?? ''))) {
        $cleaned = str_replace(['$', ','], '', $text);
        if (!is_numeric($cleaned)) throw new RuntimeException(($column['label'] ?? $column['name']) . ' must contain a valid number.');
        return $cleaned;
    }

    if (in_array($type, ['AutoNumber', 'Number', 'Large Number', 'Currency'], true)) {
        $cleaned = str_replace(['$', ','], '', $text);
        if (!is_numeric($cleaned)) {
            throw new RuntimeException(($column['label'] ?? $column['name']) . ' must contain a valid number.');
        }

        return $type === 'Currency' ? number_format((float) $cleaned, 2, '.', '') : (string) ((int) $cleaned);
    }

    if (in_array($type, ['Date/Time', 'Date & Time'], true)) {
        if (($column['inputMask'] ?? '') === '00/00/0000' && preg_match('/^\d{2}\/\d{2}\/\d{4}$/', $text)) {
            $format = str_contains($column['inputMaskName'] ?? '', 'DD/MM') ? 'd/m/Y' : 'm/d/Y';
            $date = DateTimeImmutable::createFromFormat('!' . $format, $text);
            if (!$date || $date->format($format) !== $text) throw new RuntimeException('Enter a valid calendar date.');
            $text = $date->format('Y-m-d');
        }
        if (preg_match('/^TIME\b/i', $column['mysqlType'] ?? '')) {
            if (!preg_match('/^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(\.\d{1,6})?)?$/', $text)) throw new RuntimeException('Enter a valid time (HH:MM:SS).');
            return strlen($text) === 5 ? $text . ':00' : $text;
        }
        if (!preg_match('/^(\d{4})-(\d{2})-(\d{2})(?:[ T]([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(\.\d{1,6})?)?)?$/', $text, $date)
            || !checkdate((int) $date[2], (int) $date[3], (int) $date[1])) throw new RuntimeException('Enter a valid calendar date and time.');
        $day = $date[1] . '-' . $date[2] . '-' . $date[3];
        if (strtoupper($column['mysqlType'] ?? '') === 'DATE') return $day;
        return $day . ' ' . ($date[4] ?? '00') . ':' . ($date[5] ?? '00') . ':' . ($date[6] ?? '00') . ($date[7] ?? '');
    }

    return $text;
}

function sql_literal(mysqli|SQLiteConnection $db, mixed $value): string
{
    if ($value === null) {
        return 'NULL';
    }

    return "'" . $db->real_escape_string((string) $value) . "'";
}

function record_history_entry(mysqli|SQLiteConnection $db, string $tableName, string $columnName, mixed $primaryKeyValue, mixed $value): void
{
    ensure_column_history_storage($db);
    $stmt = $db->prepare(
        'INSERT INTO acaciadb_column_history (table_name, column_name, primary_key_value, value_text)
         VALUES (?, ?, ?, ?)'
    );
    $primaryKeyText = (string) $primaryKeyValue;
    $valueText = $value === null ? '' : (string) $value;
    $stmt->bind_param('ssss', $tableName, $columnName, $primaryKeyText, $valueText);
    $stmt->execute();
}

function fetch_record_history(mysqli|SQLiteConnection $db, string $tableName, string $columnName, mixed $primaryKeyValue): array
{
    ensure_column_history_storage($db);
    $stmt = $db->prepare(
        'SELECT value_text, changed_at
         FROM acaciadb_column_history
         WHERE table_name = ?
           AND column_name = ?
           AND primary_key_value = ?
         ORDER BY changed_at, id'
    );
    $primaryKeyText = (string) $primaryKeyValue;
    $stmt->bind_param('sss', $tableName, $columnName, $primaryKeyText);
    $stmt->execute();

    $history = [];
    foreach ($stmt->get_result() as $row) {
        $history[] = [
            'value' => (string) ($row['value_text'] ?? ''),
            'changedAt' => (string) ($row['changed_at'] ?? ''),
        ];
    }

    return $history;
}

function lookup_relationship_columns(array $columns): array
{
    return array_values(array_filter($columns, function (array $column): bool {
        $lookup = $column['lookup'] ?? null;
        return is_array($lookup)
            && ($lookup['kind'] ?? 'static') === 'table'
            && ($lookup['mode'] ?? 'single') === 'multiple'
            && !empty($lookup['relationshipTable'])
            && !empty($lookup['localKeyColumn'])
            && !empty($lookup['remoteKeyColumn']);
    }));
}

function multiple_lookup_keys(mixed $value): array
{
    if (is_array($value)) {
        $items = $value;
    } else {
        $decoded = json_decode((string) ($value ?? ''), true);
        $items = is_array($decoded) ? $decoded : explode(',', (string) ($value ?? ''));
    }

    return array_values(array_unique(array_filter(array_map(
        fn ($item): string => trim(is_array($item) ? (string) ($item['key'] ?? '') : (string) $item),
        $items
    ), fn (string $value): bool => $value !== '')));
}

function multiple_lookup_json(mixed $value, array $lookup): string
{
    $labels = [];
    foreach ((array) ($lookup['source'] ?? []) as $option) {
        $labels[lookup_option_value($option)] = lookup_option_label($option);
    }

    return json_encode(array_map(
        fn (string $key): array => ['key' => $key, 'value' => $labels[$key] ?? $key],
        multiple_lookup_keys($value)
    ), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
}

function sync_lookup_relationships(mysqli|SQLiteConnection $db, array $columns, string $primaryKeyValue, array $row): void
{
    foreach (lookup_relationship_columns($columns) as $column) {
        $lookup = $column['lookup'];
        $relationshipTable = (string) $lookup['relationshipTable'];
        if (!physical_table_exists($db, $relationshipTable)) {
            continue;
        }

        $localColumn = (string) $lookup['localKeyColumn'];
        $remoteColumn = (string) $lookup['remoteKeyColumn'];
        $values = multiple_lookup_keys($row[$column['name']] ?? '');

        $db->query(
            'DELETE FROM ' . db_identifier($relationshipTable) .
            ' WHERE ' . db_identifier($localColumn) . ' = ' . sql_literal($db, $primaryKeyValue)
        );

        foreach ($values as $value) {
            $db->query(
                'INSERT INTO ' . db_identifier($relationshipTable) .
                ' (' . db_identifier($localColumn) . ', ' . db_identifier($remoteColumn) . ') VALUES (' .
                sql_literal($db, $primaryKeyValue) . ', ' . sql_literal($db, $value) . ')'
            );
        }
    }
}

function record_defaults(mysqli|SQLiteConnection $db, array $columns): array
{
    $values = [];
    foreach ($columns as $column) {
        $mode = $column['sqlDefaultMode'] ?? 'none';
        if ($mode === 'defined') $values[$column['name']] = $column['sqlDefaultValue'];
        elseif ($mode === 'current_timestamp') $values[$column['name']] = $db->query('SELECT CURRENT_TIMESTAMP AS value')->fetch_assoc()['value'];
    }
    return $values;
}

function event_field_expressions(array $columns, array $row, string $mode): array
{
    $code = 'function(context, api) { const fields = context.record; const changes = {};';
    $count = 0;
    foreach ($columns as $column) {
        $source = trim((string) ($column[$mode . 'Javascript'] ?? ''));
        if ($source === '') continue;
        $name = json_encode($column['name'], JSON_THROW_ON_ERROR);
        if ($mode === 'default' && array_key_exists($column['name'], $row)) continue;
        ++$count;
        $source = rtrim($source, "; \t\r\n");
        if ($mode === 'validation') {
            $message = json_encode(($column['validationText'] ?? '') ?: ($column['name'] . ' does not satisfy its validation rule.'), JSON_THROW_ON_ERROR);
            $optional = empty($column['required']) || !empty($column['allowZeroLength']) ? 'true' : 'false';
            $code .= '{ const value = fields[' . $name . ']; if (!(' . $optional . ' && (value == null || String(value).trim() === ""))) { const valid = (' . $source . ')({...fields}); if (typeof valid !== "boolean") throw new Error("Field validation must return true or false."); if (!valid) api.cancel(' . $message . '); }}';
        } else $code .= 'changes[' . $name . '] = fields[' . $name . '] = (' . $source . ')({...fields}) ?? null;';
    }
    if (!$count) return $row;
    $commands = table_event_javascript($code . 'api.message(JSON.stringify(changes)); }', ['record' => (object) $row]);
    return array_merge($row, json_decode($commands[0]['text'], true, 512, JSON_THROW_ON_ERROR));
}

/** All hook-generated commands reuse this write path, validation, and the root transaction. */
function mutate_table_record(mysqli|SQLiteConnection $db, string $resolvedTable, string $action, array $row, mixed $primaryKeyValue, array &$state, int $depth = 0): ?array
{
    if ($depth > 4 || ++$state['writes'] > 50 || microtime(true) > $state['deadline']) throw new RuntimeException('Table event recursion or execution limit exceeded.');
    if (!in_array($action, ['insert', 'update', 'delete'], true)) throw new RuntimeException('Unsupported record action.');
    [$columns, $primaryKey] = fetch_table_columns($db, $resolvedTable);
    $columns = hydrate_lookup_metadata($db, $resolvedTable, $columns, $primaryKey);
    $events = fetch_table_metadata($db, $resolvedTable)['events'] ?? [];
    $hasEvents = (bool) array_filter($events, fn ($e) => !empty($e['enabled']));
    if (($action !== 'insert' || $hasEvents) && count(array_filter($columns, fn ($c) => !empty($c['primaryKey']))) !== 1) throw new RuntimeException('Editing, deleting, or using table events requires a single-column primary key.');
    if ($state['hasEvents'] || $hasEvents) {
        $state['hasEvents'] = true;
        event_transaction_table($db, $resolvedTable);
        event_transaction_table($db, 'acaciadb_column_history');
        foreach (lookup_relationship_columns($columns) as $column) event_transaction_table($db, $column['lookup']['relationshipTable']);
    }
    foreach ($row as $name => $value) {
        if (!in_array($name, array_column($columns, 'name'), true)) throw new RuntimeException('Unknown field: ' . $name);
        if (is_array($value) || is_object($value)) throw new RuntimeException('Record values must be scalar or null.');
    }
    $old = null;
    if ($action !== 'insert') {
        if ($primaryKeyValue === null || $primaryKeyValue === '' || !is_scalar($primaryKeyValue)) throw new RuntimeException('Original primary key value is required.');
        $old = $db->query('SELECT * FROM ' . db_identifier($resolvedTable) . ' WHERE ' . db_identifier($primaryKey) . ' = ' . sql_literal($db, $primaryKeyValue) . ' LIMIT 1' . ($db instanceof SQLiteConnection ? '' : ' FOR UPDATE'))->fetch_assoc();
        if (!$old) throw new RuntimeException('The record no longer exists. Refresh the table.');
        // Virtual multi-value lookup fields are not in SELECT *; preserve them on partial event updates.
        foreach (lookup_relationship_columns($columns) as $column) {
            $lookup = $column['lookup']; $keys = [];
            foreach ($db->query('SELECT ' . db_identifier($lookup['remoteKeyColumn']) . ' AS value FROM ' . db_identifier($lookup['relationshipTable']) . ' WHERE ' . db_identifier($lookup['localKeyColumn']) . ' = ' . sql_literal($db, $primaryKeyValue)) as $item) $keys[] = $item['value'];
            $old[$column['name']] = implode(',', $keys);
        }
    }
    if ($action === 'delete') {
        run_table_event($db, $resolvedTable, 'before-delete', $action, $old, $old, $columns, $state, $depth);
        $db->query('DELETE FROM ' . db_identifier($resolvedTable) . ' WHERE ' . db_identifier($primaryKey) . ' = ' . sql_literal($db, $primaryKeyValue) . ' LIMIT 1');
        run_table_event($db, $resolvedTable, 'after-delete', $action, $old, $old, $columns, $state, $depth);
        return null;
    }
    $row = array_merge($action === 'insert' ? record_defaults($db, $columns) : $old, $row);
    if ($state['hasEvents'] && $action === 'insert') $row = event_field_expressions($columns, $row, 'default');
    if ($action === 'update') $row[$primaryKey] = $old[$primaryKey];
    $row = run_table_event($db, $resolvedTable, 'before-change', $action, $row, $old, $columns, $state, $depth);
    if ($state['hasEvents']) $row = event_field_expressions($columns, $row, 'calculated');
    $values = []; $stored = [];
    foreach ($columns as $column) {
        $name = $column['name'];
        if ($name === $primaryKey && $column['type'] === 'AutoNumber' && ($action === 'update' || ($row[$name] ?? '') === '' || ($row[$name] ?? null) === null)) continue;
        $lookup = $column['lookup'] ?? null;
        if (is_array($lookup) && ($lookup['kind'] ?? '') === 'table' && ($lookup['mode'] ?? '') === 'multiple') {
            $values[$name] = implode(',', multiple_lookup_keys($row[$name] ?? ''));
            if (($lookup['storageMode'] ?? (!empty($lookup['relationshipTable']) ? 'relationship' : 'json')) === 'relationship') { if (empty($column['virtual'])) $stored[$name] = null; }
            else $stored[$name] = multiple_lookup_json($row[$name] ?? '', $lookup);
            continue;
        }
        $unchangedMask = !empty($column['inputMask']) && $old !== null && (($row[$name] ?? null) === ($old[$name] ?? null) || (($row[$name] ?? null) !== null && ($old[$name] ?? null) !== null && (string) $row[$name] === (string) $old[$name]));
        $values[$name] = $unchangedMask || ($column['type'] === 'Attachment' && $old !== null && ($row[$name] ?? null) === ($old[$name] ?? null))
            ? ($old[$name] ?? null) : normalize_record_value($row[$name] ?? null, $column);
        $stored[$name] = $values[$name];
    }
    event_field_expressions($columns, array_merge($row, $values), 'validation');
    enforce_table_rule($db, $resolvedTable, $columns, array_merge($row, $values));
    if ($action === 'update') {
        unset($stored[$primaryKey]);
        if ($stored) {
            $assignments = [];
            foreach ($stored as $name => $value) $assignments[] = db_identifier($name) . '=' . sql_literal($db, $value);
            $db->query('UPDATE ' . db_identifier($resolvedTable) . ' SET ' . implode(',', $assignments) . ' WHERE ' . db_identifier($primaryKey) . '=' . sql_literal($db, $primaryKeyValue) . ' LIMIT 1');
        }
    } else {
        if (!$stored) $db->query('INSERT INTO ' . db_identifier($resolvedTable) . ' () VALUES ()');
        else $db->query('INSERT INTO ' . db_identifier($resolvedTable) . ' (' . implode(',', array_map('db_identifier', array_keys($stored))) . ') VALUES (' . implode(',', array_map(fn ($v) => sql_literal($db, $v), $stored)) . ')');
        $primaryKeyValue = $stored[$primaryKey] ?? ($db->insert_id ?: null);
    }
    if ($primaryKeyValue !== null && $primaryKeyValue !== '') sync_lookup_relationships($db, $columns, (string) $primaryKeyValue, $values);
    if ($action === 'update') foreach ($columns as $column) {
        $name = $column['name'];
        if (!empty($column['appendOnly']) && array_key_exists($name, $values) && (string) ($old[$name] ?? '') !== (string) ($values[$name] ?? '')) record_history_entry($db, $resolvedTable, $name, $primaryKeyValue, $values[$name]);
    }
    $saved = fetch_table_row_by_primary_key($db, $resolvedTable, $primaryKey, $primaryKeyValue);
    run_table_event($db, $resolvedTable, $action === 'insert' ? 'after-insert' : 'after-update', $action, array_merge($row, $saved ?? $values), $old, $columns, $state, $depth);
    return fetch_table_row_by_primary_key($db, $resolvedTable, $primaryKey, $primaryKeyValue);
}

function record_transaction(mysqli|SQLiteConnection $db, string $table, string $action, array $row, mixed $key): array
{
    ensure_acaciadb_storage($db); // Schema setup must precede MySQL BEGIN (DDL commits implicitly).
    $state = ['commands' => 0, 'writes' => 0, 'messages' => [], 'hasEvents' => false, 'deadline' => microtime(true) + 15];
    $owned = !($db instanceof SQLiteConnection) || !$db->pdo->inTransaction();
    if ($db instanceof SQLiteConnection) { if ($owned) $db->pdo->beginTransaction(); $db->pdo->exec('SAVEPOINT acacia_record'); }
    else $db->begin_transaction();
    try {
        $saved = mutate_table_record($db, $table, $action, $row, $key, $state);
        if ($db instanceof SQLiteConnection) {
            if ($db->pdo->query('PRAGMA foreign_key_check')->fetch()) throw new RuntimeException('The event would break a table relationship.');
            $db->pdo->exec('RELEASE SAVEPOINT acacia_record');
            if ($owned) $db->pdo->commit();
        } else $db->commit();
        return ['row' => $saved, 'messages' => $state['messages']];
    } catch (Throwable $e) {
        if ($db instanceof SQLiteConnection) { $db->pdo->exec('ROLLBACK TO SAVEPOINT acacia_record'); $db->pdo->exec('RELEASE SAVEPOINT acacia_record'); if ($owned) $db->pdo->rollBack(); }
        else $db->rollback();
        throw $e;
    }
}
