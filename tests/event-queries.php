<?php
require_once __DIR__ . '/../lib/record_mutations.php';
require_once __DIR__ . '/../lib/event_queries.php';
function query_check($value, $message) { if (!$value) throw new RuntimeException($message); }
function query_reject(callable $fn, $text) { try { $fn(); } catch (Throwable $e) { query_check(str_contains($e->getMessage(), $text), $e->getMessage()); return; } throw new RuntimeException('Expected: ' . $text); }
$mysql = in_array('--mysql', $argv, true);
if ($mysql) {
    $db = db_connect(false); $database = 'acacia_query_test_' . bin2hex(random_bytes(6));
    $db->query('CREATE DATABASE ' . db_identifier($database)); $db->select_db($database);
    register_shutdown_function(static function () use ($db, $database) { $db->query('DROP DATABASE ' . db_identifier($database)); });
} else $db = new SQLiteConnection(':memory:');
$db->query('CREATE TABLE Customers (id INTEGER PRIMARY KEY, name TEXT)');
$db->query('CREATE TABLE Orders (id INTEGER PRIMARY KEY, customer_id INT)');
$db->query('CREATE TABLE Invoices (id INTEGER PRIMARY KEY, order_id INT)');
$db->query("INSERT INTO Customers VALUES (1,'With invoice'),(2,'Without invoice')");
$db->query('INSERT INTO Orders VALUES (10,1),(11,1),(20,2)');
$db->query('INSERT INTO Invoices VALUES (1,11)');
$spec = ['table' => 'Invoices', 'joins' => [['table' => 'Orders', 'on' => ['Invoices.order_id', 'Orders.id']]], 'where' => ['Orders.customer_id' => 1]];
query_check(table_event_query($db, ['mode' => 'exists', 'query' => $spec]) === true, 'Indirect invoice not found');
$spec['where']['Orders.customer_id'] = 2;
query_check(table_event_query($db, ['mode' => 'exists', 'query' => $spec]) === false, 'Other customer matched');
$code = 'function(context, api) { if (api.exists({table:"Invoices", joins:[{table:"Orders",on:["Invoices.order_id","Orders.id"]}],where:{"Orders.customer_id":context.record.id}})) api.cancel("Invoices attached"); const rows = api.query({table:"Orders", columns:["id"],where:{customer_id:context.record.id}}); api.message(String(rows.length)); }';
save_table_metadata($db, 'Customers', ['events' => ['before-delete' => table_event_definition(['enabled' => true, 'javascript' => $code])]]);
query_reject(fn () => record_transaction($db, 'Customers', 'delete', [], 1), 'Invoices attached');
query_check($db->query('SELECT id FROM Customers WHERE id=1')->fetch_assoc() !== null, 'Rejected delete was applied');
$result = record_transaction($db, 'Customers', 'delete', [], 2);
query_check($result['messages'] === ['1'], 'Query rows unavailable in script');
// Multiple synchronous, dependent reads without replaying the script.
$commands = table_event_javascript('function(c, api) { const orders = api.query({table:"Orders",columns:["id"],where:{customer_id:1}}); if (api.exists({table:"Invoices",where:{order_id:{op:"in",value:orders.map(r=>r.id)}}})) api.message("found"); }', [], 'run', fn ($q) => table_event_query($db, $q));
query_check($commands[0]['text'] === 'found', 'Dependent reads failed');
query_reject(fn () => table_event_query($db, ['query' => ['table' => 'Orders', 'limit' => 1]]), 'row limit');
foreach ([['table'=>'acaciadb_object_definitions'], ['table'=>'other.Orders'], ['table'=>'Orders','columns'=>['id; DROP TABLE Orders']], ['table'=>'Orders','where'=>['id'=>['op'=>'OR 1=1','value'=>1]]], ['table'=>'Orders','sql'=>'DELETE FROM Orders']] as $bad) {
    try { table_event_query($db, ['query' => $bad]); throw new LogicException('Unsafe query accepted'); } catch (RuntimeException $e) { }
}
query_check(table_event_query($db, ['mode'=>'exists','query'=>['table'=>'Orders','where'=>['id'=>"1' OR 1=1 --"]]]) === false, 'Literal injection accepted');
query_reject(fn () => table_event_javascript('function(c, api) { for(let i=0;i<21;i++) api.exists({table:"Orders"}); }', [], 'run', fn ($q) => table_event_query($db, $q)), '20 reads');
// Reads see the triggering insert inside the still-open transaction.
save_table_metadata($db, 'Invoices', ['events' => ['after-insert' => table_event_definition(['enabled'=>true,'javascript'=>'function(c, api) { if (!api.exists({table:"Invoices",where:{id:c.record.id}})) api.cancel("Missing own insert"); api.cancel("Rollback after read"); }'])]]);
query_reject(fn () => record_transaction($db, 'Invoices', 'insert', ['id'=>9,'order_id'=>10], null), 'Rollback after read');
query_check(!table_event_query($db, ['mode'=>'exists','query'=>['table'=>'Invoices','where'=>['id'=>9]]]), 'Read event did not roll back');
echo 'PASS: joined invoice delete guard, dependent live reads, same-transaction visibility/rollback, limits and injection rejection (' . ($mysql ? 'MySQL' : 'SQLite') . ").\n";
