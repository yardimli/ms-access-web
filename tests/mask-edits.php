<?php
require_once __DIR__ . '/../lib/record_mutations.php';
function mask_check($condition, $message) { if (!$condition) throw new RuntimeException($message); }
function mask_reject(callable $fn) { try { $fn(); } catch (RuntimeException $e) { mask_check(str_contains($e->getMessage(), 'input mask'), $e->getMessage()); return; } throw new RuntimeException('Bad mask value accepted'); }
$mysql = in_array('--mysql', $argv, true);
if ($mysql) {
    $db = db_connect(false); $database = 'acacia_mask_test_' . bin2hex(random_bytes(6));
    $db->query('CREATE DATABASE ' . db_identifier($database)); $db->select_db($database);
    register_shutdown_function(static function () use ($db, $database) { $db->query('DROP DATABASE ' . db_identifier($database)); });
} else $db = new SQLiteConnection(':memory:');
$db->query('CREATE TABLE People (id INTEGER PRIMARY KEY, phone VARCHAR(100), name VARCHAR(100))');
$db->query("INSERT INTO People VALUES (1,'legacy phone ext. 9','Before')");
$metadata = ['columns' => ['phone' => ['inputMask' => '(000) 000-0000']]];
save_table_metadata($db, 'People', $metadata);
$write = fn ($action, $row, $key = null) => record_transaction($db, 'People', $action, $row, $key);
$result = $write('update', ['name' => 'After'], 1);
mask_check($result['row']['phone'] === 'legacy phone ext. 9', 'Unrelated update changed legacy value');
$result = $write('update', ['name' => 'Again', 'phone' => 'legacy phone ext. 9'], 1);
mask_check($result['row']['phone'] === 'legacy phone ext. 9', 'Full-row update checked unchanged value');
mask_reject(fn () => $write('update', ['phone' => 'bad edit'], 1));
mask_reject(fn () => $write('insert', ['id'=>2,'phone'=>'bad new','name'=>'New']));
$metadata['events']['before-change'] = ['enabled'=>true,'javascript'=>'function(c, api) { api.setField("phone", "bad event"); }'];
save_table_metadata($db, 'People', $metadata);
mask_reject(fn () => $write('update', ['name'=>'Event attempt'], 1));
unset($metadata['events']); save_table_metadata($db, 'People', $metadata);
$result = $write('update', ['phone'=>'2065551212'], 1);
mask_check($result['row']['phone'] === '(206) 555-1212', 'Changed phone was not masked');
echo 'PASS: masks preserve unchanged legacy values, reject invalid edits/inserts/event changes, and format valid edits (' . ($mysql ? 'MySQL' : 'SQLite') . ").\n";
