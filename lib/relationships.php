<?php

// Include junction tables hidden in the navigation pane, but never application storage.
function relationship_schema(mysqli|SQLiteConnection $db): array
{
    $sqlite = $db instanceof SQLiteConnection;
    $tables = $keys = $primary = $names = [];
    $internal = ['acaciadb_object_definitions', 'acaciadb_column_history'];
    if ($sqlite) {
        $pdo = $db->pdo;
        foreach ($pdo->query("SELECT name FROM main.sqlite_master WHERE type='table' AND name NOT GLOB 'sqlite_*' ORDER BY name COLLATE NOCASE") as $row) {
            $name = $row['name'];
            if (in_array($name, $internal, true)) continue;
            $names[strtolower($name)] = $name;
            $fields = [];
            foreach ($pdo->query('PRAGMA main.table_xinfo(' . $pdo->quote($name) . ')') as $field) {
                if ($field['hidden'] == 1) continue;
                $fields[] = ['name' => $field['name'], 'type' => $field['type'], 'primary' => (bool)$field['pk']];
                if ($field['pk']) $primary[$name][$field['pk']] = $field['name'];
            }
            $tables[$name] = ['name' => $name, 'fields' => $fields];
        }
        foreach ($tables as ['name' => $name]) {
            foreach ($pdo->query('PRAGMA main.foreign_key_list(' . $pdo->quote($name) . ')') as $fk) {
                $target = $names[strtolower($fk['table'])] ?? $fk['table'];
                $id = $fk['id'];
                $keys[$name][$id] ??= ['from' => $name, 'to' => $target, 'name' => 'FK ' . ($id + 1),
                    'update' => $fk['on_update'], 'delete' => $fk['on_delete'], 'pairs' => []];
                // REFERENCES parent without a column list follows primary key order.
                $keys[$name][$id]['pairs'][] = [$fk['from'], $fk['to'] ?? $primary[$target][$fk['seq'] + 1] ?? null];
            }
        }
    } else {
        $sql = "SELECT c.TABLE_NAME,c.COLUMN_NAME,c.COLUMN_TYPE,c.COLUMN_KEY
            FROM information_schema.COLUMNS c JOIN information_schema.TABLES t
            ON t.TABLE_SCHEMA=c.TABLE_SCHEMA AND t.TABLE_NAME=c.TABLE_NAME
            WHERE c.TABLE_SCHEMA=DATABASE() AND t.TABLE_TYPE='BASE TABLE'
            ORDER BY c.TABLE_NAME,c.ORDINAL_POSITION";
        foreach ($db->query($sql) as $field) {
            $name = $field['TABLE_NAME'];
            if (in_array($name, $internal, true)) continue;
            $tables[$name] ??= ['name' => $name, 'fields' => []];
            $tables[$name]['fields'][] = ['name' => $field['COLUMN_NAME'], 'type' => $field['COLUMN_TYPE'], 'primary' => $field['COLUMN_KEY'] === 'PRI'];
        }
        $sql = "SELECT k.*, r.UPDATE_RULE, r.DELETE_RULE, k.REFERENCED_TABLE_SCHEMA=DATABASE() AS local_target
            FROM information_schema.KEY_COLUMN_USAGE k LEFT JOIN information_schema.REFERENTIAL_CONSTRAINTS r
            ON r.CONSTRAINT_SCHEMA=k.CONSTRAINT_SCHEMA AND r.TABLE_NAME=k.TABLE_NAME AND r.CONSTRAINT_NAME=k.CONSTRAINT_NAME
            WHERE k.TABLE_SCHEMA=DATABASE() AND k.REFERENCED_TABLE_NAME IS NOT NULL
            ORDER BY k.TABLE_NAME,k.CONSTRAINT_NAME,k.ORDINAL_POSITION";
        foreach ($db->query($sql) as $fk) {
            $name = $fk['TABLE_NAME'];
            if (!isset($tables[$name])) continue;
            $id = $fk['CONSTRAINT_NAME'];
            $keys[$name][$id] ??= ['from' => $name, 'to' => $fk['REFERENCED_TABLE_NAME'], 'name' => $id,
                'external' => $fk['local_target'] ? null : $fk['REFERENCED_TABLE_SCHEMA'],
                'update' => $fk['UPDATE_RULE'], 'delete' => $fk['DELETE_RULE'], 'pairs' => []];
            $keys[$name][$id]['pairs'][] = [$fk['COLUMN_NAME'], $fk['REFERENCED_COLUMN_NAME']];
        }
    }
    $links = [];
    foreach ($keys as $constraints) foreach ($constraints as $key) $links[] = $key;
    return ['engine' => $sqlite ? 'sqlite' : 'mysql', 'tables' => array_values($tables), 'links' => $links];
}
