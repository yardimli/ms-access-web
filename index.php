<?php
$initialView = $_GET['view'] ?? 'table-customers';
$tableAssetVersion = max(array_map('filemtime', array_merge(
    glob(__DIR__ . '/assets/tables_*.js'),
    [__DIR__ . '/assets/tables.css']
)));
$appAssetVersion = max(array_map('filemtime', array_merge(
    glob(__DIR__ . '/assets/app_*.js'),
    [__DIR__ . '/assets/app.css']
)));
$tailwindAssetVersion = filemtime(__DIR__ . '/assets/tailwind.css');
$themeAssetVersion = max(filemtime(__DIR__ . '/assets/theme.css'), filemtime(__DIR__ . '/assets/theme.js'));
$brandAssetVersion = filemtime(__DIR__ . '/assets/acaciadb-icon.png');
?>
<!doctype html>
<html lang="en" translate="no" class="notranslate">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="google" content="notranslate">
    <title>AcaciaDB Web Mockup</title>
    <link rel="icon" type="image/png" href="assets/acaciadb-icon.png?v=<?= $brandAssetVersion ?>">
    <script>
        (() => {
            const savedTheme = localStorage.getItem('acaciadb-theme');
            const theme = savedTheme === 'dark' ? 'dark' : 'light';
            document.documentElement.dataset.theme = theme;
        })();
    </script>
    <link rel="stylesheet" href="vendor/fontawesome/css/all.min.css">
    <link rel="stylesheet" href="assets/app.css?v=<?= $appAssetVersion ?>">
    <link rel="stylesheet" href="assets/tables.css?v=<?= $tableAssetVersion ?>">
    <link rel="stylesheet" href="assets/relationships.css?v=<?= filemtime(__DIR__ . '/assets/relationships.css') ?>">
    <link rel="stylesheet" href="assets/forms.css">
    <link rel="stylesheet" href="assets/queries.css">
    <link rel="stylesheet" href="assets/reports.css">
    <link rel="stylesheet" href="assets/expression-builder.css">
    <link rel="stylesheet" href="assets/tailwind.css?v=<?= $tailwindAssetVersion ?>">
    <link rel="stylesheet" href="assets/theme.css?v=<?= $themeAssetVersion ?>">
</head>
<body class="h-screen w-screen overflow-hidden bg-white text-[13px] text-neutral-900">
    <div id="acaciadb-app" class="flex h-screen w-screen flex-col bg-white" data-initial-view="<?= htmlspecialchars($initialView, ENT_QUOTES) ?>">
        <header class="select-none">
            <div class="flex h-8 items-center bg-access-red text-white">
                <div class="flex h-full w-[168px] items-center gap-2 px-3">
                    <img class="app-brand-icon" src="assets/acaciadb-icon.png?v=<?= $brandAssetVersion ?>" alt="AcaciaDB">
                    <button class="quick-btn" data-quick-save title="Save" disabled><i class="fas fa-save"></i></button>
                    <button class="quick-btn opacity-50" title="Undo"><i class="fas fa-undo"></i></button>
                    <button class="quick-btn opacity-50" title="Redo"><i class="fas fa-redo"></i></button>
                    <button class="quick-btn" title="Customize"><i class="fas fa-caret-down"></i></button>
                </div>
                <div id="contextual-tools-label" class="contextual-tools-label hidden">Table Tools</div>
                <div id="database-title" class="flex-1 truncate text-center text-xs">AcaciaDB</div>
                <div class="flex h-full items-center gap-5 px-4">
                    <span class="text-xs">Lisa Washington</span>
                    <button id="theme-toggle" class="theme-toggle win-btn" type="button" aria-label="Switch to dark mode" title="Switch to dark mode"><i class="fas fa-moon"></i></button>
                    <button class="win-btn" title="Minimize"><i class="fas fa-minus"></i></button>
                    <button class="win-btn" title="Maximize"><i class="far fa-square"></i></button>
                    <button class="win-btn" title="Close"><i class="fas fa-times"></i></button>
                </div>
            </div>

            <div class="flex h-11 items-end bg-access-red text-white">
                <nav class="flex h-full items-end" id="standard-ribbon-tabs">
                    <button class="ribbon-tab px-5" data-ribbon="file">File</button>
                    <button class="ribbon-tab active px-5" data-ribbon="home">Home</button>
                    <button class="ribbon-tab px-5" data-ribbon="create">Create</button>
                    <button class="ribbon-tab px-5" data-ribbon="import">Import</button>
                    <button class="ribbon-tab px-5" data-ribbon="export">Export</button>
                    <button class="ribbon-tab px-5" data-ribbon="database">Database Tools</button>
                    <button class="ribbon-tab px-5" data-ribbon="text-formatting">Text Formatting</button>
                </nav>
                <nav class="contextual-ribbon-tabs hidden" id="table-tools-tabs" aria-label="Table Tools">
                    <button class="ribbon-tab table-context-tab px-5 hidden" data-ribbon="fields" data-table-context="datasheet">Fields</button>
                </nav>
                <nav class="contextual-ribbon-tabs hidden" id="form-tools-tabs" aria-label="Form Design Tools">
                    <button class="ribbon-tab form-context-tab px-5" data-ribbon="form-design">Design</button>
                    <button class="ribbon-tab form-context-tab px-5" data-ribbon="form-arrange">Arrange</button>
                    <button class="ribbon-tab form-context-tab px-5" data-ribbon="form-format">Format</button>
                </nav>
                <nav class="flex h-full items-end" id="help-ribbon-tab">
                    <button class="ribbon-tab px-5" data-ribbon="help">Help</button>
                </nav>
                <button type="button" data-database-chat class="mb-3 ml-3 flex min-w-[260px] items-center gap-2 text-white/95" aria-label="Tell me what you want to do">
                    <span class="text-lg leading-none">?</span>
                    <span>Tell me what you want to do</span>
                </button>
                <div class="ml-auto mb-3 mr-5 text-lg">:)</div>
            </div>

            <section id="ribbon" class="h-[105px] border-b border-[#c8c8c8] bg-[#f4f4f4]"></section>
        </header>

        <main id="workspace-main" class="grid min-h-0 flex-1 bg-white">
            <aside id="object-pane" class="flex min-h-0 flex-col border-r border-[#aeb7c1] bg-[#f8f8f8]">
                <div class="flex h-9 items-center border-b border-[#d0d0d0] px-2">
                    <h1 class="truncate text-[22px] text-[#9b3035]">All AcaciaDB Objects</h1>
                    <button id="object-pane-toggle" class="object-pane-toggle ml-auto" type="button" aria-label="Collapse object pane" aria-expanded="true"><i class="fas fa-angle-double-left"></i></button>
                </div>
                <div class="border-b border-[#d0d0d0] p-2">
                    <label class="flex h-7 items-center border border-[#aab7c4] bg-white">
                        <input class="h-full flex-1 px-2 italic outline-none" value="Search..." aria-label="Search">
                        <span class="grid h-full w-7 place-items-center border-l border-[#aab7c4] text-access-blue"><i class="fas fa-search"></i></span>
                    </label>
                </div>
                <nav class="min-h-0 flex-1 overflow-auto p-2" id="object-list">
                    <div class="p-2 text-neutral-500">Loading database objects...</div>
                </nav>
            </aside>

            <div id="object-pane-splitter" class="object-pane-splitter" role="separator" aria-label="Resize object pane" aria-orientation="vertical" aria-hidden="true" tabindex="-1" title="Drag to resize the object pane"></div>

            <section class="flex min-w-0 flex-col">
                <div class="flex h-7 items-end border-b border-[#aeb7c1] bg-[#f5f7f9] pl-2" id="document-tabs"></div>
                <div id="content" class="min-h-0 flex-1 overflow-auto bg-white"></div>
            </section>
        </main>

        <footer class="flex h-6 items-center border-t border-[#b8b8b8] bg-[#efefef] px-2 text-xs">
            <span id="view-status">Datasheet View</span>
            <div class="ml-auto flex items-center gap-5">
                <span>Num Lock</span>
                <div id="status-view-buttons" class="status-view-buttons"></div>
            </div>
        </footer>
    </div>
    <div id="file-backstage" class="file-backstage" hidden></div>
    <?php include __DIR__ . '/templates.php'; ?>
    <?php include __DIR__ . '/templates/expression-builder.php'; ?>
    <script src="assets/expression-functions.js"></script>
    <script src="assets/expression-help.js?v=<?= filemtime(__DIR__ . '/assets/expression-help.js') ?>"></script>
    <script src="assets/expression-builder.js?v=<?= filemtime(__DIR__ . '/assets/expression-builder.js') ?>"></script>
    <script src="assets/tables_ribbon.js?v=<?= $tableAssetVersion ?>"></script>
    <script src="assets/tables_grid.js?v=<?= $tableAssetVersion ?>"></script>
    <script src="assets/tables_editing.js?v=<?= $tableAssetVersion ?>"></script>
    <script src="vendor/imask/imask.min.js?v=7.6.1"></script>
    <script src="assets/tables_input_mask.js?v=<?= $tableAssetVersion ?>"></script>
    <script src="assets/tables_properties.js?v=<?= $tableAssetVersion ?>"></script>
    <script src="assets/tables_attachments.js?v=<?= $tableAssetVersion ?>"></script>
    <script src="assets/tables_events.js?v=<?= $tableAssetVersion ?>"></script>
    <script src="assets/tables_lookup.js?v=<?= $tableAssetVersion ?>"></script>
    <script src="assets/tables_datasheet.js?v=<?= $tableAssetVersion ?>"></script>
    <script src="assets/tables_design.js?v=<?= $tableAssetVersion ?>"></script>
    <script src="assets/tables_management.js?v=<?= $tableAssetVersion ?>"></script>
    <script src="assets/tables_design_editor.js?v=<?= $tableAssetVersion ?>"></script>
    <script src="assets/forms.js?v=<?= filemtime(__DIR__ . '/assets/forms.js') ?>"></script>
    <script src="assets/queries.js?v=<?= filemtime(__DIR__ . '/assets/queries.js') ?>"></script>
    <script src="assets/reports.js"></script>
    <script src="assets/app_storage.js?v=<?= $appAssetVersion ?>"></script>
    <script src="assets/app_llm.js?v=<?= $appAssetVersion ?>"></script>
    <script src="assets/app_config.js?v=<?= $appAssetVersion ?>"></script>
    <script src="assets/app_data.js?v=<?= $appAssetVersion ?>"></script>
    <script src="assets/app_file.js?v=<?= $appAssetVersion ?>"></script>
    <script src="assets/app_object_pane.js?v=<?= $appAssetVersion ?>"></script>
    <script src="assets/app_ribbon.js?v=<?= $appAssetVersion ?>"></script>
    <script src="assets/app_views.js?v=<?= $appAssetVersion ?>"></script>
    <script src="assets/app_relationships.js?v=<?= $appAssetVersion ?>"></script>
    <script src="assets/app_chat.js?v=<?= $appAssetVersion ?>"></script>
    <script src="assets/app_events.js?v=<?= $appAssetVersion ?>"></script>
    <script src="assets/datasheet_formatting.js?v=<?= filemtime(__DIR__ . '/assets/datasheet_formatting.js') ?>"></script>
    <script src="assets/html_editor.js?v=<?= filemtime(__DIR__ . '/assets/html_editor.js') ?>"></script>
    <script src="assets/datasheet_tools.js?v=<?= filemtime(__DIR__ . '/assets/datasheet_tools.js') ?>"></script>
    <script src="assets/theme.js?v=<?= $themeAssetVersion ?>"></script>
</body>
</html>
