<?php

function table_event_relationships(mysqli|SQLiteConnection $db): array
{
    $allowed = fetch_table_names($db); $result = [];
    if ($db instanceof SQLiteConnection) {
        foreach ($allowed as $table) foreach ($db->pdo->query('PRAGMA foreign_key_list(' . db_identifier($table) . ')') as $row) {
            if (in_array($row['table'], $allowed, true)) $result[] = ['table' => $table, 'field' => $row['from'], 'relatedTable' => $row['table'], 'relatedField' => $row['to'], 'constraint' => $row['id']];
        }
    } else {
        foreach ($db->query('SELECT TABLE_NAME,COLUMN_NAME,REFERENCED_TABLE_NAME,REFERENCED_COLUMN_NAME,CONSTRAINT_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE() AND REFERENCED_TABLE_SCHEMA=DATABASE() AND REFERENCED_TABLE_NAME IS NOT NULL ORDER BY TABLE_NAME,CONSTRAINT_NAME,ORDINAL_POSITION') as $row) {
            if (in_array($row['TABLE_NAME'], $allowed, true) && in_array($row['REFERENCED_TABLE_NAME'], $allowed, true)) $result[] = ['table' => $row['TABLE_NAME'], 'field' => $row['COLUMN_NAME'], 'relatedTable' => $row['REFERENCED_TABLE_NAME'], 'relatedField' => $row['REFERENCED_COLUMN_NAME'], 'constraint' => $row['CONSTRAINT_NAME']];
        }
    }
    return $result;
}

/** Compile a bounded, read-only query against the current database's user tables. */
function table_event_query(mysqli|SQLiteConnection $db, array $request): mixed
{
    $mode = $request['mode'] ?? 'query';
    if (!in_array($mode, ['query', 'exists'], true)) throw new RuntimeException('Unknown read operation.');
    $spec = $request['query'] ?? null;
    if (!is_array($spec)) throw new RuntimeException('Query must be an object.');
    foreach (array_keys($spec) as $key) if (!in_array($key, ['table', 'columns', 'where', 'joins', 'limit'], true)) throw new RuntimeException('Unknown query option: ' . $key);
    $allowed = fetch_table_names($db);
    $tables = []; $physical = [];
    $addTable = function ($name) use ($db, $allowed, &$tables, &$physical) {
        if (!is_string($name)) throw new RuntimeException('Unknown or unavailable query table.');
        $matches = array_values(array_filter($allowed, fn ($candidate) => strcasecmp($candidate, $name) === 0));
        $actual = in_array($name, $allowed, true) ? $name : (count($matches) === 1 ? $matches[0] : null);
        if ($actual === null) throw new RuntimeException('Unknown or unavailable query table.');
        if (isset($tables[$name]) || in_array($actual, $physical, true)) throw new RuntimeException('A table may occur only once in a query.');
        $physical[$name] = $actual;
        $tables[$name] = array_column(array_filter(fetch_table_columns($db, $actual)[0], fn ($c) => empty($c['virtual'])), null, 'name');
        return $name;
    };
    $base = $addTable($spec['table'] ?? null);
    $field = function ($name) use (&$tables, $base) {
        if (!is_string($name)) throw new RuntimeException('Query field must be a name.');
        $parts = explode('.', $name);
        if (count($parts) === 1) $parts = [$base, $name];
        if (count($parts) !== 2 || !isset($tables[$parts[0]][$parts[1]])) throw new RuntimeException('Unknown query field: ' . $name);
        return db_identifier($parts[0]) . '.' . db_identifier($parts[1]);
    };
    $literal = function ($value) use ($db) {
        if ($value === null) return 'NULL';
        if (!is_scalar($value) || strlen((string) $value) > 4096) throw new RuntimeException('Query values must be scalars of at most 4096 bytes.');
        return "'" . $db->real_escape_string(is_bool($value) ? ($value ? '1' : '0') : (string) $value) . "'";
    };
    $from = db_identifier($physical[$base]) . ' AS ' . db_identifier($base);
    $joins = $spec['joins'] ?? [];
    if (!is_array($joins) || !array_is_list($joins) || count($joins) > 3) throw new RuntimeException('Use at most three joins.');
    foreach ($joins as $join) {
        if (!is_array($join) || count(array_diff(array_keys($join), ['table', 'on']))) throw new RuntimeException('Join requires table and on.');
        $existing = array_keys($tables);
        $name = $addTable($join['table'] ?? null);
        $on = $join['on'] ?? [];
        if (!is_array($on) || count($on) !== 2 || !array_is_list($on) || !is_string($on[0]) || !is_string($on[1])) throw new RuntimeException('Join on must be two qualified field names.');
        $owners = [explode('.', $on[0])[0], explode('.', $on[1])[0]];
        if (!(($owners[0] === $name && in_array($owners[1], $existing, true)) || ($owners[1] === $name && in_array($owners[0], $existing, true)))) throw new RuntimeException('Join must connect the new table to an earlier table.');
        $from .= ' INNER JOIN ' . db_identifier($physical[$name]) . ' AS ' . db_identifier($name) . ' ON ' . $field($on[0]) . '=' . $field($on[1]);
    }
    $where = $spec['where'] ?? [];
    if (!is_array($where) || count($where) > 20) throw new RuntimeException('Use at most 20 field filters.');
    $conditions = [];
    foreach ($where as $name => $value) {
        $column = $field($name); $op = '=';
        if (is_array($value)) {
            if (count(array_diff(array_keys($value), ['op', 'value'])) || !array_key_exists('value', $value)) throw new RuntimeException('Filter requires op and value.');
            $op = strtolower((string) ($value['op'] ?? '=')); $value = $value['value'];
        }
        if (!in_array($op, ['=', '!=', '<', '<=', '>', '>=', 'in'], true)) throw new RuntimeException('Unsupported filter operator.');
        if ($op === 'in') {
            if (!is_array($value) || !array_is_list($value) || count($value) > 100 || in_array(null, $value, true)) throw new RuntimeException('IN requires up to 100 non-null scalar values.');
            $conditions[] = $value ? $column . ' IN (' . implode(',', array_map($literal, $value)) . ')' : '0=1';
        } elseif ($value === null) {
            if (!in_array($op, ['=', '!='], true)) throw new RuntimeException('Null supports only = and !=.');
            $conditions[] = $column . ($op === '=' ? ' IS NULL' : ' IS NOT NULL');
        } else $conditions[] = $column . ' ' . $op . ' ' . $literal($value);
    }
    $limit = $spec['limit'] ?? 100;
    if (!is_int($limit) || $limit < 1 || $limit > 100) throw new RuntimeException('Query limit must be 1–100.');
    $columns = $spec['columns'] ?? ($mode === 'exists' ? [array_key_first($tables[$base])] : array_keys($tables[$base]));
    if (!is_array($columns) || !array_is_list($columns) || !$columns || count($columns) > 100) throw new RuntimeException('Choose 1–100 query columns.');
    $projection = [];
    foreach ($columns as $name) $projection[] = $field($name) . ' AS ' . db_identifier($name);
    $sql = 'SELECT ' . ($mode === 'exists' ? '1 AS found' : implode(',', $projection)) . ' FROM ' . $from . ($conditions ? ' WHERE ' . implode(' AND ', $conditions) : '') . ' LIMIT ' . ($mode === 'exists' ? 1 : $limit + 1);
    if ($db instanceof mysqli) {
        if (stripos($db->server_info, 'MariaDB') !== false) $sql = 'SET STATEMENT max_statement_time=2 FOR ' . $sql;
        else $sql = preg_replace('/^SELECT /', 'SELECT /*+ MAX_EXECUTION_TIME(2000) */ ', $sql);
    }
    $rows = []; $bytes = 0;
    $result = $db instanceof SQLiteConnection ? $db->pdo->query($sql) : $db->query($sql, MYSQLI_USE_RESULT);
    try {
        while ($row = ($result instanceof PDOStatement ? $result->fetch(PDO::FETCH_ASSOC) : $result->fetch_assoc())) {
            $bytes += strlen(json_encode($row, JSON_THROW_ON_ERROR));
            if ($bytes > 262144) throw new RuntimeException('Query result exceeds 256 KB; select fewer columns or rows.');
            $rows[] = $row;
        }
    } finally {
        if ($result instanceof PDOStatement) $result->closeCursor(); else $result->free();
    }
    if ($mode === 'exists') return (bool) $rows;
    if (count($rows) > $limit) throw new RuntimeException('Query exceeds its row limit; narrow the filters or use api.exists with joins.');
    if (strlen(json_encode($rows, JSON_THROW_ON_ERROR)) > 262144) throw new RuntimeException('Query result exceeds 256 KB; select fewer columns or rows.');
    return $rows;
}
