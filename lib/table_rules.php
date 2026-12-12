<?php

/** Compile a deliberately bounded Access-style expression; never execute supplied SQL. */
final class TableRule
{
    private array $tokens = [];
    private int $at = 0;
    public function __construct(private mysqli|SQLiteConnection $db, string $source, private array $columns, private ?array $row = null)
    {
        if (strlen($source) > 4096) throw new RuntimeException('Expressions must be at most 4096 characters.');
        $pattern = '~\G\s*(\[(?:\]\]|[^\]])+\]|\'(?:\'\'|[^\'])*\'|"(?:""|[^"])*"|\#[^\#]+\#|\d+(?:\.\d+)?|<=|>=|<>|!=|[=<>+*/(),-]|[A-Za-z_][A-Za-z_0-9]*)~';
        $offset = 0;
        while ($offset < strlen(rtrim($source))) {
            if (!preg_match($pattern, $source, $m, 0, $offset)) throw new RuntimeException('Unsupported expression near: ' . substr($source, $offset, 24));
            $this->tokens[] = $m[1]; $offset += strlen($m[0]);
        }
    }
    private function peek(): string { return strtoupper($this->tokens[$this->at] ?? ''); }
    private function take(string $token): bool { if ($this->peek() !== $token) return false; $this->at++; return true; }
    private function expect(string $token): void { if (!$this->take($token)) throw new RuntimeException('Expected ' . $token . ' in expression.'); }
    private function literal(mixed $value): string { return $value === null ? 'NULL' : "'" . $this->db->real_escape_string((string) $value) . "'"; }
    public function sql(): string
    {
        if (!$this->tokens) return '1';
        $result = $this->logicalOr();
        if ($this->at !== count($this->tokens)) throw new RuntimeException('Unexpected expression token: ' . $this->tokens[$this->at]);
        return $result;
    }
    private function logicalOr(): string { $s = $this->logicalAnd(); while ($this->take('OR')) $s = '(' . $s . ' OR ' . $this->logicalAnd() . ')'; return $s; }
    private function logicalAnd(): string { $s = $this->comparison(); while ($this->take('AND')) $s = '(' . $s . ' AND ' . $this->comparison() . ')'; return $s; }
    private function comparison(): string
    {
        if ($this->take('NOT')) return '(NOT ' . $this->comparison() . ')';
        $s = $this->sum();
        if ($this->take('IS')) { $not = $this->take('NOT'); $this->expect('NULL'); return '(' . $s . ($not ? ' IS NOT NULL)' : ' IS NULL)'); }
        $not = $this->take('NOT');
        if ($this->take('BETWEEN')) { $a = $this->sum(); $this->expect('AND'); return '(' . $s . ($not ? ' NOT' : '') . ' BETWEEN ' . $a . ' AND ' . $this->sum() . ')'; }
        if ($this->take('IN')) {
            $this->expect('('); $values = [$this->sum()]; while ($this->take(',')) $values[] = $this->sum(); $this->expect(')');
            return '(' . $s . ($not ? ' NOT' : '') . ' IN (' . implode(',', $values) . '))';
        }
        if ($this->take('LIKE')) {
            $token = $this->tokens[$this->at++] ?? '';
            if (!in_array($token[0] ?? '', ["'", '"'], true)) throw new RuntimeException('LIKE requires a quoted pattern with * and ? wildcards.');
            $value = str_replace(str_repeat($token[0], 2), $token[0], substr($token, 1, -1));
            if (str_contains($value, '[')) throw new RuntimeException('LIKE character classes are not supported; use * and ? wildcards.');
            $value = strtr($value, ['!' => '!!', '%' => '!%', '_' => '!_', '*' => '%', '?' => '_']);
            return '(' . $s . ($not ? ' NOT' : '') . ' LIKE ' . $this->literal($value) . " ESCAPE '!')";
        }
        if ($not) throw new RuntimeException('NOT must precede IN, LIKE, or BETWEEN.');
        if (in_array($this->peek(), ['=', '<>', '!=', '<', '>', '<=', '>='], true)) { $op = $this->tokens[$this->at++]; return '(' . $s . ' ' . $op . ' ' . $this->sum() . ')'; }
        return $s;
    }
    private function sum(): string { $s = $this->product(); while (in_array($this->peek(), ['+', '-'], true)) { $op = $this->tokens[$this->at++]; $s = '(' . $s . $op . $this->product() . ')'; } return $s; }
    private function product(): string { $s = $this->atom(); while (in_array($this->peek(), ['*', '/'], true)) { $op = $this->tokens[$this->at++]; $s = '(' . $s . $op . $this->atom() . ')'; } return $s; }
    private function atom(): string
    {
        if ($this->take('(')) { $s = $this->logicalOr(); $this->expect(')'); return '(' . $s . ')'; }
        if ($this->take('-')) return '(-' . $this->atom() . ')';
        $token = $this->tokens[$this->at++] ?? '';
        if ($token === '') throw new RuntimeException('Expression is incomplete.');
        if (is_numeric($token)) return $token;
        if (in_array($token[0], ["'", '"'], true)) return $this->literal(str_replace(str_repeat($token[0], 2), $token[0], substr($token, 1, -1)));
        if ($token[0] === '#') {
            $date = substr($token, 1, -1);
            if (!preg_match('/^\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2}(?::\d{2})?)?$/', $date) || strtotime($date) === false) throw new RuntimeException('Use ISO dates, for example #2026-12-10#.');
            return $this->literal($date);
        }
        if ($token[0] === '[') {
            $name = str_replace(']]', ']', substr($token, 1, -1));
            $matches = array_values(array_filter($this->columns, fn ($c) => strcasecmp($c['name'], $name) === 0 && empty($c['virtual'])));
            if (!$matches) throw new RuntimeException('Unknown or virtual field: ' . $name);
            $column = $matches[0]; $name = $column['name'];
            if ($this->row === null) return db_identifier($name);
            $value = $this->row[$name] ?? null;
            if ($value !== null && preg_match('/^(?:TINYINT|SMALLINT|MEDIUMINT|INT|INTEGER|BIGINT|DECIMAL|NUMERIC|FLOAT|DOUBLE)\b/i', $column['mysqlType'] ?? '') && is_numeric($value)) return (string) $value;
            return $this->literal($value);
        }
        $upper = strtoupper($token);
        if (in_array($upper, ['NULL', 'TRUE', 'FALSE'], true)) return ['TRUE' => '1', 'FALSE' => '0', 'NULL' => 'NULL'][$upper];
        $functions = ['LEN' => 'LENGTH', 'ABS' => 'ABS', 'LCASE' => 'LOWER', 'UCASE' => 'UPPER', 'TRIM' => 'TRIM', 'NZ' => 'COALESCE', 'ISNULL' => '', 'DATE' => '', 'NOW' => ''];
        if (!array_key_exists($upper, $functions)) throw new RuntimeException('Unsupported name: ' . $token . '. Put field names in [brackets].');
        $this->expect('(');
        if ($upper === 'DATE' || $upper === 'NOW') { $this->expect(')'); return $upper === 'DATE' ? 'CURRENT_DATE' : 'CURRENT_TIMESTAMP'; }
        $args = [$this->logicalOr()]; while ($this->take(',')) $args[] = $this->logicalOr(); $this->expect(')');
        if (count($args) !== ($upper === 'NZ' ? 2 : 1)) throw new RuntimeException('Wrong number of arguments for ' . $token);
        return $upper === 'ISNULL' ? '(' . $args[0] . ' IS NULL)' : $functions[$upper] . '(' . implode(',', $args) . ')';
    }
}

function table_order_sql(string $source, array $columns): string
{
    if (trim($source) === '') return '';
    if (str_ends_with(rtrim($source), ',')) throw new RuntimeException('Choose a field after the last sort separator.');
    $parts = [];
    $offset = 0; $seen = [];
    while ($offset < strlen(trim($source))) {
        if (!preg_match('/\G\s*\[((?:\]\]|[^\]])+)\]\s*(ASC|DESC)?\s*(,|$)/i', $source, $m, 0, $offset)) throw new RuntimeException('Order By must use [Field] ASC or [Field] DESC, separated by commas.');
        $name = str_replace(']]', ']', $m[1]);
        if (!in_array($name, array_column(array_filter($columns, fn ($c) => empty($c['virtual'])), 'name'), true) || in_array($name, $seen, true)) throw new RuntimeException('Unknown or repeated sort field: ' . $name);
        $seen[] = $name; $parts[] = db_identifier($name) . ' ' . strtoupper(($m[2] ?? '') ?: 'ASC');
        $offset += strlen($m[0]);
        if (count($parts) > 10) throw new RuntimeException('Use at most ten sort fields.');
    }
    foreach ($columns as $column) if (!empty($column['primaryKey']) && !in_array($column['name'], $seen, true)) $parts[] = db_identifier($column['name']) . ' ASC';
    return implode(', ', $parts);
}

function enforce_table_rule(mysqli|SQLiteConnection $db, string $table, array $columns, array $row): void
{
    $p = fetch_table_metadata($db, $table)['tableProperties'] ?? [];
    enforce_javascript_table_rule($p, $row);
}

function enforce_javascript_table_rule(array $properties, array $row): void
{
    require_once __DIR__ . '/table_events.php';
    $source = trim($properties['validationJavascript'] ?? '');
    if ($source === '') {
        if (trim($properties['validationRule'] ?? '') !== '') throw new RuntimeException('Generate JavaScript for the table validation instructions in Table Properties before saving records.');
        return;
    }
    $source = rtrim($source, "; \t\r\n");
    $commands = table_event_javascript('function(context, api) { const valid = (' . $source . ')(context.record); if (typeof valid !== "boolean") throw new Error("Validation must return true or false."); api.message(String(valid)); }', ['record' => (object) $row]);
    if (($commands[0]['text'] ?? '') !== 'true') throw new RuntimeException(($properties['validationText'] ?? '') ?: 'This record does not satisfy the table validation rule.');
}

function validate_table_properties(mysqli|SQLiteConnection $db, string $table, array $p, array $columns): array
{
    require_once __DIR__ . '/table_events.php';
    (new TableRule($db, (string) ($p['filter'] ?? ''), $columns))->sql();
    $source = trim($p['validationJavascript'] ?? '');
    if ($source !== '') table_event_javascript($source, [], 'compile');
    elseif (trim($p['validationRule'] ?? '') !== '') throw new RuntimeException('Generate JavaScript for the table validation instructions, or clear the instructions to remove the rule.');
    table_order_sql((string) ($p['orderBy'] ?? ''), $columns);
    $p['defaultView'] = 'Datasheet';
    if (!in_array($p['orientation'] ?? 'Left-to-Right', ['Left-to-Right', 'Right-to-Left'], true)) throw new RuntimeException('Invalid table orientation.');
    if (!preg_match('/^\s*\d+(?:\.\d+)?\s*(?:"|in|cm|px)?\s*$/', $p['subdatasheetHeight'] ?? '0')) throw new RuntimeException('Subdatasheet height must be a number, optionally followed by in, cm, or px.');
    $child = $p['subdatasheetName'] ?? '[None]';
    if (!in_array($child, ['', '[None]', '[Auto]'], true)) {
        $resolved = resolve_table_name($db, $child);
        if (!$resolved) throw new RuntimeException('Subdatasheet table was not found.');
        [$childColumns] = fetch_table_columns($db, $resolved);
        $masters = array_map('trim', explode(';', $p['linkMasterFields'] ?? ''));
        $children = array_map('trim', explode(';', $p['linkChildFields'] ?? ''));
        if (count($masters) !== count($children)) throw new RuntimeException('Choose matching master and child fields.');
        foreach ($masters as $i => $master) {
            if (!in_array($master, array_column($columns, 'name'), true) || !in_array($children[$i], array_column($childColumns, 'name'), true)) throw new RuntimeException('Choose valid master and child fields.');
        }
    }
    return $p;
}

function table_subdatasheet_config(mysqli|SQLiteConnection $db, string $table, array $p): ?array
{
    $child = $p['subdatasheetName'] ?? '[None]';
    if ($child === '' || $child === '[None]') return null;
    if ($child !== '[Auto]') return ['table' => $child, 'master' => array_map('trim', explode(';', $p['linkMasterFields'] ?? '')), 'child' => array_map('trim', explode(';', $p['linkChildFields'] ?? ''))];
    $relations = [];
    if ($db instanceof SQLiteConnection) {
        foreach (fetch_table_names($db) as $candidate) {
            foreach ($db->pdo->query('PRAGMA foreign_key_list(' . db_identifier($candidate) . ')') as $fk) {
                if (strcasecmp($fk['table'], $table) !== 0) continue;
                $id = $candidate . ':' . $fk['id'];
                $relations[$id]['table'] = $candidate;
                $relations[$id]['master'][] = $fk['to'];
                $relations[$id]['child'][] = $fk['from'];
            }
        }
    } else {
        $sql = "SELECT TABLE_NAME, CONSTRAINT_NAME, COLUMN_NAME, REFERENCED_COLUMN_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE() AND REFERENCED_TABLE_SCHEMA=DATABASE() AND REFERENCED_TABLE_NAME='" . $db->real_escape_string($table) . "' ORDER BY TABLE_NAME, CONSTRAINT_NAME, ORDINAL_POSITION";
        foreach ($db->query($sql) as $fk) {
            $id = $fk['TABLE_NAME'] . ':' . $fk['CONSTRAINT_NAME'];
            $relations[$id]['table'] = $fk['TABLE_NAME'];
            $relations[$id]['master'][] = $fk['REFERENCED_COLUMN_NAME'];
            $relations[$id]['child'][] = $fk['COLUMN_NAME'];
        }
    }
    // Ambiguous relationships need an explicit selection in Table Properties.
    return count($relations) === 1 ? array_values($relations)[0] : null;
}
