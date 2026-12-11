<?php

const TABLE_EVENT_NAMES = ['before-change', 'before-delete', 'after-insert', 'after-update', 'after-delete'];

function table_event_javascript(string $source, array $context = [], string $mode = 'run', ?callable $query = null): array
{
    if (!function_exists('proc_open')) throw new RuntimeException('Table events require PHP proc_open and Node.js with npm dependencies installed.');
    if (strlen($source) > 65536) throw new RuntimeException('Event code must be at most 64 KB.');
    $paths = []; $process = null;
    try {
        foreach (['input', 'output', 'error', 'query', 'reply'] as $kind) {
            $path = tempnam(sys_get_temp_dir(), 'acacia-event-');
            if ($path === false) throw new RuntimeException('Cannot create event runtime files.');
            $paths[$kind] = $path;
        }
        $input = json_encode(['source' => $source, 'context' => $context, 'mode' => $mode, 'bridge' => $query ? ['request' => $paths['query'], 'reply' => $paths['reply']] : null], JSON_THROW_ON_ERROR);
        if (strlen($input) > 20 * 1024 * 1024) throw new RuntimeException('Event input exceeds 20 MB.');
        file_put_contents($paths['input'], $input);
        $node = env_value('TABLE_EVENT_NODE_BINARY', 'node');
        $process = proc_open([$node, dirname(__DIR__) . '/scripts/table-event-runner.cjs'], [0 => ['file', $paths['input'], 'r'], 1 => ['file', $paths['output'], 'w'], 2 => ['file', $paths['error'], 'w']], $pipes, dirname(__DIR__), null, ['bypass_shell' => true, 'create_no_window' => true]);
        if (!is_resource($process)) throw new RuntimeException('Could not start Node.js for table events. Configure TABLE_EVENT_NODE_BINARY if Node is not on PATH.');
        $deadline = microtime(true) + 5;
        $lastQuery = 0;
        while (proc_get_status($process)['running']) {
            if ($query) {
                $request = json_decode(file_get_contents($paths['query']) ?: '', true);
                if (is_array($request) && ($request['id'] ?? 0) > $lastQuery) {
                    $lastQuery = $request['id'];
                    try {
                        if ($lastQuery > 20) throw new RuntimeException('At most 20 reads per event.');
                        $reply = ['ok' => true, 'value' => $query($request['request'] ?? [])];
                    } catch (Throwable $error) { $reply = ['ok' => false, 'error' => $error->getMessage()]; }
                    file_put_contents($paths['reply'], json_encode(['id' => $lastQuery] + $reply, JSON_THROW_ON_ERROR));
                }
            }
            if (microtime(true) > $deadline) { proc_terminate($process); throw new RuntimeException('Table event exceeded its execution time limit.'); }
            usleep(10000);
        }
        $result = json_decode(file_get_contents($paths['output']) ?: '', true);
        if (!is_array($result)) throw new RuntimeException('Table event runtime did not respond. Install Node.js and run npm install on the PHP server.');
        if (empty($result['ok'])) throw new RuntimeException((string) ($result['error'] ?? 'Table event failed.'));
        $commands = $result['commands'] ?? null;
        if (!is_array($commands) || !array_is_list($commands) || count($commands) > 20) throw new RuntimeException('Invalid event command output.');
        return $commands;
    } finally {
        if (is_resource($process)) proc_close($process);
        foreach ($paths as $path) if (is_file($path)) unlink($path);
    }
}

function table_event_definition(array $definition): array
{
    $source = trim((string) ($definition['javascript'] ?? ''));
    $enabled = filter_var($definition['enabled'] ?? false, FILTER_VALIDATE_BOOL);
    if ($enabled && $source === '') throw new RuntimeException('Enter JavaScript before enabling this event.');
    if ($source !== '') table_event_javascript($source, [], 'compile');
    $prompt = (string) ($definition['prompt'] ?? '');
    if (strlen($prompt) > 8000) throw new RuntimeException('The event prompt must be at most 8000 characters.');
    return ['enabled' => $enabled, 'javascript' => $source, 'prompt' => $prompt];
}

function event_transaction_table(mysqli|SQLiteConnection $db, string $table): void
{
    if ($db instanceof SQLiteConnection) return;
    $result = $db->query("SELECT ENGINE FROM information_schema.tables WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='" . $db->real_escape_string($table) . "'")->fetch_assoc();
    if (strtoupper($result['ENGINE'] ?? '') !== 'INNODB') throw new RuntimeException('Event-driven writes require InnoDB tables for rollback: ' . $table);
}

function run_table_event(mysqli|SQLiteConnection $db, string $table, string $event, string $operation, array $record, ?array $oldRecord, array $columns, array &$state, int $depth): array
{
    $definition = fetch_table_metadata($db, $table)['events'][$event] ?? [];
    if (empty($definition['enabled']) || trim($definition['javascript'] ?? '') === '') return $record;
    if (microtime(true) > $state['deadline']) throw new RuntimeException('Table event chain exceeded its execution time limit.');
    event_transaction_table($db, $table);
    try {
        require_once __DIR__ . '/event_queries.php';
        $commands = table_event_javascript($definition['javascript'], ['table' => $table, 'event' => $event, 'operation' => $operation, 'record' => (object) $record, 'oldRecord' => $oldRecord === null ? null : (object) $oldRecord], 'run', function ($request) use ($db, &$state) {
            $state['reads'] = ($state['reads'] ?? 0) + 1;
            if ($state['reads'] > 50 || microtime(true) > $state['deadline']) throw new RuntimeException('Event query chain limit exceeded.');
            return table_event_query($db, $request);
        });
        foreach ($commands as $command) {
            if (++$state['commands'] > 50) throw new RuntimeException('Table event chain exceeded 50 commands.');
            $type = $command['type'] ?? '';
            if ($type === 'message') {
                $state['messages'][] = substr((string) ($command['text'] ?? ''), 0, 1000);
            } elseif ($type === 'setField') {
                if ($event !== 'before-change') throw new RuntimeException('setField is only available in Before Change.');
                $field = $command['field'] ?? '';
                $column = array_column($columns, null, 'name')[$field] ?? null;
                if (!$column || !empty($column['primaryKey']) || !empty($column['virtual']) || !empty($column['calculatedJavascript'])) throw new RuntimeException('Cannot set protected or unknown field: ' . $field);
                if (!array_key_exists('value', $command) || (is_array($command['value']) || is_object($command['value']))) throw new RuntimeException('setField expects a scalar or null.');
                $record[$field] = $command['value'];
            } elseif (in_array($type, ['insert', 'update', 'delete'], true)) {
                if (!str_starts_with($event, 'after-')) throw new RuntimeException('Related-record commands are available only in After events.');
                $target = resolve_table_name($db, (string) ($command['table'] ?? ''));
                if (!$target) throw new RuntimeException('Event target table was not found.');
                event_transaction_table($db, $target);
                $values = $command['record'] ?? [];
                if (!is_array($values) || ($values && array_is_list($values))) throw new RuntimeException('Record commands expect a field/value object.');
                mutate_table_record($db, $target, $type, $values, $command['key'] ?? null, $state, $depth + 1);
            } else throw new RuntimeException('Unknown table event command.');
        }
    } catch (Throwable $error) { throw new RuntimeException($table . ' / ' . $event . ': ' . $error->getMessage()); }
    return $record;
}
