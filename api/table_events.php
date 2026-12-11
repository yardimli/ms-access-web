<?php
require_once __DIR__ . '/../lib/acaciadb_data.php';
require_once __DIR__ . '/../lib/table_events.php';
require_once __DIR__ . '/../lib/event_queries.php';

try {
    $db = db_connect();
    $request = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
    $table = resolve_table_name($db, (string) ($request['table'] ?? ''));
    if (!$table) throw new RuntimeException('Table was not found.');
    $event = (string) ($request['event'] ?? '');
    if (!in_array($event, TABLE_EVENT_NAMES, true)) throw new RuntimeException('Unknown table event.');
    $action = $request['action'] ?? 'get';
    $metadata = fetch_table_metadata($db, $table);
    [$columns] = fetch_table_columns($db, $table);
    if ($action === 'get') {
        $tables = [];
        foreach (fetch_table_names($db) as $name) $tables[$name] = array_map(fn ($c) => ['name' => $c['name'], 'type' => $c['type'], 'primaryKey' => $c['primaryKey']], fetch_table_columns($db, $name)[0]);
        json_response(['ok' => true, 'definition' => $metadata['events'][$event] ?? ['enabled' => false, 'javascript' => '', 'prompt' => ''], 'columns' => $columns, 'tables' => $tables]); exit;
    }
    if ($action === 'save') {
        $definition = table_event_definition((array) ($request['definition'] ?? []));
        if ($definition['enabled']) {
            event_transaction_table($db, $table);
            if (count(array_filter($columns, fn ($c) => !empty($c['primaryKey']))) !== 1) throw new RuntimeException('Table events require a single-column primary key.');
        }
        $metadata['events'][$event] = $definition;
        save_table_metadata($db, $table, $metadata);
        json_response(['ok' => true, 'definition' => $definition]); exit;
    }
    if ($action === 'test') {
        $context = (array) ($request['context'] ?? []);
        $operation = $event === 'before-change' ? ($context['operation'] ?? 'update') : ($event === 'after-insert' ? 'insert' : ($event === 'after-update' ? 'update' : 'delete'));
        if (!in_array($operation, ['insert', 'update'], true) && $event === 'before-change') throw new RuntimeException('Before Change operation must be insert or update.');
        $record = $context['record'] ?? [];
        $oldRecord = $context['oldRecord'] ?? null;
        if (!is_array($record) || ($oldRecord !== null && !is_array($oldRecord))) throw new RuntimeException('Sample record and oldRecord must be JSON objects.');
        $commands = table_event_javascript((string) ($request['javascript'] ?? ''), ['table' => $table, 'event' => $event, 'operation' => $operation, 'record' => (object) $record, 'oldRecord' => $operation === 'insert' ? null : (object) ($oldRecord ?? [])], 'run', fn ($query) => table_event_query($db, $query));
        foreach ($commands as $command) {
            if (($command['type'] ?? '') === 'setField' && $event !== 'before-change') throw new RuntimeException('setField is only available in Before Change.');
            if (in_array($command['type'] ?? '', ['insert', 'update', 'delete'], true) && !str_starts_with($event, 'after-')) throw new RuntimeException('Related-record commands are only available in After events.');
        }
        json_response(['ok' => true, 'commands' => $commands, 'note' => 'Preview only. Queries read the current database; no write commands were applied.']); exit;
    }
    throw new RuntimeException('Unknown event editor action.');
} catch (Throwable $error) { json_response(['ok' => false, 'error' => $error->getMessage()], 400); }
