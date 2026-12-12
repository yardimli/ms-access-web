<?php
require_once __DIR__ . '/../lib/acaciadb_data.php';
require_once __DIR__ . '/../lib/relationships.php';

$db = new SQLiteConnection(':memory:');
$db->pdo->exec('CREATE TABLE Parent (a INTEGER, b INTEGER, PRIMARY KEY (b,a));
    CREATE TABLE child_relationship (id INTEGER PRIMARY KEY, x INTEGER, y INTEGER,
        FOREIGN KEY (x,y) REFERENCES parent ON DELETE CASCADE);
    CREATE TABLE tree (id INTEGER PRIMARY KEY, parent INTEGER REFERENCES tree(id));
    CREATE TABLE isolated (id INTEGER PRIMARY KEY);
    CREATE VIEW omitted AS SELECT * FROM isolated;');
$schema = relationship_schema($db);
if (count($schema['tables']) !== 4 || count($schema['links']) !== 2) throw new RuntimeException('Unexpected schema size');
$links = array_column($schema['links'], null, 'from');
$fk = $links['child_relationship'];
if ($fk['to'] !== 'Parent' || $fk['pairs'] !== [['x','b'], ['y','a']] || $fk['delete'] !== 'CASCADE') throw new RuntimeException('Composite relationship mismatch');
if ($links['tree']['pairs'] !== [['parent','id']]) throw new RuntimeException('Missing self reference');
echo json_encode($schema, JSON_THROW_ON_ERROR);
