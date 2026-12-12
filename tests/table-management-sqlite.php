<?php
require_once __DIR__ . '/../lib/acaciadb_data.php';
require_once __DIR__ . '/../lib/table_management.php';

function validate_field_name(string $name): string { return $name; }
function check(bool $ok, string $message): void { if (!$ok) throw new RuntimeException($message); }

$db = new SQLiteConnection(':memory:');
$db->pdo->exec('CREATE TABLE parent (a INTEGER,b INTEGER, PRIMARY KEY(b,a));
    CREATE TABLE child (x INTEGER,y INTEGER, note TEXT);
    CREATE INDEX child_x ON child(x);
    INSERT INTO parent VALUES(1,2);
    INSERT INTO child(rowid,x,y,note) VALUES(42,2,1,"kept");');
$run = fn($request) => apply_table_management($db, 'child', $request);
$save = ['action' => 'saveForeignKey', 'name' => 'fk_pair', 'referenceTable' => 'parent',
    'columns' => [['name' => 'x', 'reference' => 'b'], ['name' => 'y', 'reference' => 'a']]];
$run($save);
$state = table_management_state($db, 'child');
check($state['foreignKeys'][0]['columns'] === $save['columns'], 'Wrong column order');
$run(['originalName' => 'fk_pair', 'name' => 'fk_changed', 'onDelete' => 'CASCADE'] + $save);
$updated = table_management_state($db, 'child')['foreignKeys'][0];
check($updated['name'] === 'fk_changed' && $updated['onDelete'] === 'CASCADE', 'Edit failed');
$run(['action' => 'deleteForeignKey', 'originalName' => 'fk_changed']);
check(!table_management_state($db, 'child')['foreignKeys'], 'Delete failed');
check($db->pdo->query('SELECT note FROM child WHERE rowid=42')->fetchColumn() === 'kept', 'Record changed');
check(table_management_state($db, 'child')['indexes'][0]['name'] === 'child_x', 'Index lost');
$indexes = table_management_state($db, 'parent')['indexes'];
check(count($indexes) === 1 && array_column($indexes[0]['columns'], 'name') === ['b', 'a'], 'Duplicate or unordered primary index');
$db->pdo->exec('UPDATE child SET x=99');
try { $run($save); } catch (Throwable $error) { $rejected = true; }
check(!empty($rejected) && !table_management_state($db, 'child')['foreignKeys'], 'Invalid reference was not rolled back');
echo "PASS: SQLite composite foreign keys, index and row preservation, rollback.\n";
