<?php
require_once __DIR__ . '/record_mutations.php';

function datasheet_matches(mysqli|SQLiteConnection $db, string $table, array $request, bool $all = false): array
{
    [$columns, $key] = fetch_table_columns($db, $table);
    $needle = (string) ($request['find'] ?? '');
    if ($needle === '' || strlen($needle) > 1000) throw new RuntimeException('Enter search text (up to 1000 characters).');
    $field = (string) ($request['field'] ?? '');
    if ($field !== '' && !in_array($field, array_column($columns, 'name'), true)) throw new RuntimeException('Unknown search field.');
    $replace = ($request['action'] ?? 'find') !== 'find';
    if (strlen((string) ($request['replace'] ?? '')) > 16384) throw new RuntimeException('Replacement text must be at most 16384 bytes.');
    if ($replace && !$key) throw new RuntimeException('Replacing text requires a primary key.');
    $columns = array_values(array_filter($columns, fn ($c) => ($field === '' || $c['name'] === $field) && $c['type'] !== 'Attachment'
        && (!$replace || (in_array($c['type'], ['Short Text', 'Long Text', 'Hyperlink'], true) && empty($c['primaryKey']) && empty($c['calculatedJavascript']) && empty($c['lookup'])))));
    if (!$columns) throw new RuntimeException('Choose an editable plain-text field for replacement.');
    $mode = $request['match'] ?? 'contains';
    if (!in_array($mode, ['contains', 'whole', 'start'], true)) throw new RuntimeException('Invalid match mode.');
    $pattern = '~' . ($mode !== 'contains' ? '^' : '') . preg_quote($needle, '~') . ($mode === 'whole' ? '$' : '') . '~u' . (!empty($request['case']) ? '' : 'i');
    $matches = []; $start = max(0, (int) ($request['start'] ?? 0));
    $startField = max(0, (int) ($request['startField'] ?? 0));
    $deadline = microtime(true) + 20;
    for ($skip = $all ? 0 : (int) (floor($start / 500) * 500); ; $skip += 500) {
        if (microtime(true) > $deadline) throw new RuntimeException('Search took too long. Narrow the filter or choose a single field.');
        $payload = fetch_table_payload($db, $table, true, $skip, 500, (string) ($request['sortColumn'] ?? ''), (string) ($request['sortDirection'] ?? 'none'));
        if ($skip >= $payload['pagination']['total']) break;
        foreach ($payload['data'] as $i => $row) {
            $offset = $skip + $i;
            if (!$all && $offset < $start) continue;
            foreach ($columns as $ci => $column) {
                if (!$all && $offset === $start && $ci < $startField) continue;
                $name = $column['name']; $raw = $row[$name] ?? null;
                if ($raw === null) continue;
                $value = in_array($column['type'], ['HTML Text', 'Rich Text'], true) ? html_entity_decode(strip_tags((string) $raw)) : (string) $raw;
                if (!preg_match($pattern, $value)) continue;
                $matches[] = ['offset' => $offset, 'field' => $name, 'fieldIndex' => $ci, 'key' => $row[$key] ?? null, 'value' => $raw,
                    'replacement' => preg_replace_callback($pattern, fn () => (string) ($request['replace'] ?? ''), $value)];
                if (!$all) return $matches;
                if (count($matches) > 1000) throw new RuntimeException('More than 1000 matching cells. Narrow the filter before Replace All. No records changed.');
            }
        }
        if ($skip + 500 >= $payload['pagination']['total']) break;
    }
    return $matches;
}

function datasheet_replace(mysqli|SQLiteConnection $db, string $table, array $matches): int
{
    ensure_acaciadb_storage($db);
    [$columns, $key] = fetch_table_columns($db, $table);
    if (!$key) throw new RuntimeException('A primary key is required.');
    event_transaction_table($db, $table);
    $owned = !($db instanceof SQLiteConnection) || !$db->pdo->inTransaction();
    if ($db instanceof SQLiteConnection) { if ($owned) $db->pdo->beginTransaction(); $db->pdo->exec('SAVEPOINT acacia_replace'); } else $db->begin_transaction();
    try {
        $rows = [];
        foreach ($matches as $match) $rows[(string) $match['key']][] = $match;
        $deadline = microtime(true) + 30;
        foreach ($rows as $keyValue => $cells) {
            $row = fetch_table_row_by_primary_key($db, $table, $key, $keyValue);
            $patch = [];
            foreach ($cells as $cell) {
                if (!$row || (string) ($row[$cell['field']] ?? '') !== (string) $cell['value']) throw new RuntimeException('A matching record changed. Search again; no replacements were saved.');
                $patch[$cell['field']] = $cell['replacement'];
            }
            $state = ['commands'=>0, 'writes'=>0, 'messages'=>[], 'hasEvents'=>false, 'deadline'=>$deadline];
            mutate_table_record($db, $table, 'update', $patch, $keyValue, $state);
        }
        if ($db instanceof SQLiteConnection && $db->pdo->query('PRAGMA foreign_key_check')->fetch()) throw new RuntimeException('Replacement would break a relationship.');
        if ($db instanceof SQLiteConnection) { $db->pdo->exec('RELEASE SAVEPOINT acacia_replace'); if ($owned) $db->pdo->commit(); } else $db->commit();
        return count($matches);
    } catch (Throwable $error) { if ($db instanceof SQLiteConnection) { $db->pdo->exec('ROLLBACK TO SAVEPOINT acacia_replace'); $db->pdo->exec('RELEASE SAVEPOINT acacia_replace'); if ($owned) $db->pdo->rollBack(); } else $db->rollback(); throw $error; }
}
