<?php
require_once __DIR__ . '/../lib/record_mutations.php';
function check_event($condition, $message) { if (!$condition) throw new RuntimeException($message); }
function event_rejects(callable $fn, $text) { try { $fn(); } catch (Throwable $e) { check_event(str_contains($e->getMessage(), $text), $e->getMessage()); return; } throw new RuntimeException('Expected rejection: ' . $text); }
$mysql = in_array('--mysql', $argv, true);
if ($mysql) {
    $db = db_connect(false); $database = 'acacia_events_test_' . bin2hex(random_bytes(6));
    $db->query('CREATE DATABASE ' . db_identifier($database)); $db->select_db($database);
    register_shutdown_function(static function () use ($db, $database) { $db->query('DROP DATABASE ' . db_identifier($database)); });
} else $db = new SQLiteConnection(':memory:');
$db->query('CREATE TABLE Items (id INTEGER PRIMARY KEY, qty INT, label TEXT)');
$db->query('CREATE TABLE Audit (id INTEGER PRIMARY KEY, label TEXT)');
$hook = function ($event, $code, $enabled = true) use ($db) { $meta = fetch_table_metadata($db, 'Items'); $meta['events'][$event] = table_event_definition(['enabled' => $enabled, 'javascript' => $code]); save_table_metadata($db, 'Items', $meta); };
$write = fn ($action, $row = [], $key = null) => record_transaction($db, 'Items', $action, $row, $key);
$hook('before-change', 'function(c, api) { if (Number(c.record.qty) < 0) api.cancel("Negative quantity"); api.setField("label", "changed"); }');
$hook('after-insert', 'function(c, api) { api.insert("Audit", {id: c.record.id, label: c.record.label}); }');
$result = $write('insert', ['id' => 1, 'qty' => 2, 'label' => 'original']);
check_event($result['row']['label'] === 'changed', 'Before Change did not change insert');
check_event($db->query('SELECT label FROM Audit WHERE id=1')->fetch_assoc()['label'] === 'changed', 'After Insert did not run');
event_rejects(fn () => $write('insert', ['id' => 2, 'qty' => -1]), 'Negative quantity');
$hook('after-update', 'function(c, api) { api.update("Audit", c.record.id, {label: "updated"}); api.message("Saved"); }');
$result = $write('update', ['qty' => 3], 1);
check_event($result['messages'] === ['Saved'], 'Event messages lost');
check_event($db->query('SELECT label FROM Audit WHERE id=1')->fetch_assoc()['label'] === 'updated', 'After Update failed');
$hook('before-delete', 'function(c, api) { api.cancel("Protected"); }');
event_rejects(fn () => $write('delete', [], 1), 'Protected');
$hook('before-delete', 'function(c, api) { api.cancel("Protected"); }', false);
$hook('after-update', 'function(c, api) { api.update("Audit", c.record.id, {label: "must rollback"}); api.insert("MissingTable", {}); }');
event_rejects(fn () => $write('update', ['qty' => 9], 1), 'target table was not found');
check_event((int) $db->query('SELECT qty FROM Items WHERE id=1')->fetch_assoc()['qty'] === 3, 'Root update not rolled back');
check_event($db->query('SELECT label FROM Audit WHERE id=1')->fetch_assoc()['label'] === 'updated', 'Related update not rolled back');
$hook('after-update', 'function(c, api) { api.update("Items", c.record.id, {qty: 4}); }');
event_rejects(fn () => $write('update', ['qty' => 8], 1), 'recursion');
check_event((int) $db->query('SELECT qty FROM Items WHERE id=1')->fetch_assoc()['qty'] === 3, 'Recursive update not rolled back');
$hook('after-delete', 'function(c, api) { api.delete("Audit", c.record.id); }');
$write('delete', [], 1);
check_event(!$db->query('SELECT * FROM Audit')->fetch_assoc(), 'After Delete failed');
$fields = [['name' => 'qty', 'calculatedJavascript' => 'function(f) { return Number(f.base) * 2; }', 'validationJavascript' => 'function(f) { return Number(f.qty) < 10; }', 'validationText' => 'Too large']];
$row = event_field_expressions($fields, ['base' => 3], 'calculated');
check_event($row['qty'] === 6, 'Calculated field was not recalculated');
event_rejects(fn () => event_field_expressions($fields, ['qty' => 12], 'validation'), 'Too large');
event_rejects(fn () => table_event_javascript('function() { while(true) {} }'), 'interrupted');
event_rejects(fn () => table_event_javascript('function() { process.exit(); }'), 'not defined');
event_rejects(fn () => table_event_javascript('function() { require("fs"); }'), 'not defined');
echo 'PASS: five events, disabled hooks, server isolation, timeout, related commands, messages, recursion and transaction rollback (' . ($mysql ? 'MySQL' : 'SQLite') . ").\n";
