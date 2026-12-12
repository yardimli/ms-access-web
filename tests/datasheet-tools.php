<?php
require_once __DIR__ . '/../lib/datasheet_search.php';
function tool_check($condition, $message) { if (!$condition) throw new RuntimeException($message); }
$mysql = in_array('--mysql', $argv, true);
if ($mysql) {
    $db = db_connect(false); $database = 'acacia_tools_test_' . bin2hex(random_bytes(6));
    $db->query('CREATE DATABASE ' . db_identifier($database)); $db->select_db($database);
    register_shutdown_function(static function () use ($db, $database) { $db->query('DROP DATABASE ' . db_identifier($database)); });
} else $db = new SQLiteConnection(':memory:');
$db->query('CREATE TABLE Items (id INTEGER PRIMARY KEY, label VARCHAR(80), category INT, stamp DATETIME, clock TIME, day DATE)');
for ($i=1;$i<=605;$i++) $db->query("INSERT INTO Items (id,label,category) VALUES ($i,'" . ($i>=604?'Target':'Other') . "'," . ($i%3) . ')');
$request=['action'=>'find','find'=>'target','field'=>'label'];
$matches=datasheet_matches($db,'Items',$request);
tool_check($matches[0]['offset']===603,'Search did not cross page boundary');
$meta=fetch_table_metadata($db,'Items');
$meta['tableProperties']=['filter'=>'[category] = 1','filterOnLoad'=>'Yes','orderBy'=>'[category] ASC, [id] DESC','orderByOnLoad'=>'Yes'];
save_table_metadata($db,'Items',$meta);
$payload=fetch_table_payload($db,'Items');
tool_check((int)$payload['data'][0]['id']===604,'Multi-column order not applied');
tool_check($payload['pagination']['total']===202,'Filter count wrong');
tool_check(datasheet_matches($db,'Items',$request)[0]['offset']===0,'Search ignored filtered order');
$meta['tableProperties']=[];save_table_metadata($db,'Items',$meta);
$request=['action'=>'replaceAll','find'=>'Target','replace'=>'Changed','field'=>'label','match'=>'whole'];
$matches=datasheet_matches($db,'Items',$request,true);
tool_check(count($matches)===2,'Wrong replacement count');
$meta['events']['before-change']=['enabled'=>true,'javascript'=>'function(c,api){if(Number(c.record.id)===605) api.cancel("Blocked row");}'];
save_table_metadata($db,'Items',$meta);
try { datasheet_replace($db,'Items',$matches); throw new RuntimeException('Did not reject'); }
catch(Throwable $e) { tool_check(str_contains($e->getMessage(),'Blocked row'),$e->getMessage()); }
tool_check($db->query('SELECT label FROM Items WHERE id=604')->fetch_assoc()['label']==='Target','Replace All partially committed');
unset($meta['events']);save_table_metadata($db,'Items',$meta);
tool_check(datasheet_replace($db,'Items',$matches)===2,'Replace All failed');
foreach (['2026-02-30','2026-12-11 25:00:00','2026-12-11T10:30:00Z'] as $bad) {
    try { normalize_record_value($bad,['type'=>'Date/Time','mysqlType'=>'DATETIME']); throw new RuntimeException('Accepted bad date'); }
    catch(Throwable $e) { tool_check($e->getMessage()!=='Accepted bad date','Invalid date accepted'); }
}
tool_check(normalize_record_value('2024-02-29T10:15',['type'=>'Date/Time','mysqlType'=>'DATETIME'])==='2024-02-29 10:15:00','Date shifted');
tool_check(normalize_record_value('10:15',['type'=>'Date/Time','mysqlType'=>'TIME'])==='10:15:00','Time parsing wrong');
tool_check(normalize_record_value('2024-02-29',['type'=>'Date/Time','mysqlType'=>'DATE'])==='2024-02-29','DATE became DATETIME');
echo 'PASS: cross-page search, filtered multi-sort, atomic event-aware replacement and strict local dates (' . ($mysql?'MySQL':'SQLite') . ").\n";
