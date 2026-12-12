# SQL workspace implementation worklist

Added: 2026-10-05. This is the active, standalone worklist for building the SQL workspace. Use this file to plan and track this work; todo.md is not the active plan. ACA references below are background links to earlier roadmap stories, not prerequisites to using this worklist. All items below are planned, not implemented.

### Table feature integration update — 2026-12-10

- [x] 2026-12-11: Datasheet filter/selection/toggle, numbered multi-column sorting through headers and Home → Sorting, cross-page Find/Replace, saved hidden/frozen columns, dimensions and appearance are wired to their server/data paths. Filters and sort order use validated table metadata; replacement follows record validation/events with atomic rollback. Native date/time editing validates calendar/clock values without timezone conversion. See `docs/datasheet-tools.md`; these features do not silently alter arbitrary SQL queries or direct SQL writes.

- [x] 2026-12-11: Datasheet appearance persists in table metadata; column alignment persists with field properties. HTML editing now has a dedicated formatting dialog and uses normal record saving. These settings do not automatically apply to arbitrary SQL result sets.

- [x] 2026-12-11: Shared `app.css` UI colors use theme tokens for readable menus, panels, controls and helper text. Home font/More/Selection/size menu contrast is checked in both themes, including hover and keyboard focus. SQL workspace features are unchanged.

- [x] 2026-12-11: Shared editable grids and input-mask wizard use locally bundled IMask for guided entry with visible slots and literals. This is an editor enhancement; SQL execution and existing record values are unaffected.

- [x] 2026-12-11: Database chat can set input masks as field metadata without SQL constraints or rewriting records. Record APIs enforce masks only for inserts/changed field values; unrelated edits preserve legacy values. Existing-record validation scans exclude input masks. Direct SQL behavior is unchanged.

- [x] Table events now have structured read-only `api.query`/`api.exists` calls using the active database transaction, including joins for indirect invoice checks. This is not a raw SQL execution surface; identifiers/operators/results are bounded and validated. SQL workspace writes still bypass application events.

- [x] Shared expression-migration help is available from AI JavaScript authoring dialogs, with a downloadable guide covering all 111 old function names/signatures. It distinguishes record API validation/events from direct SQL and does not change SQL expression handling.

- [x] 2026-12-11 event dialog refinement: compact spacing, visible Generate JavaScript action in both themes, aligned checkboxes; the generation button style is shared with table validation.

- [x] 2026-12-11 dark-theme scan: fixed low-contrast shared validation/memo menus and secondary text in table/property/database/import components. Query-node secondary text already has dark overrides and is covered by the contrast regression fixtures.

- [x] AI calls for database chat and expression generation use session CSRF checks and server-side reCAPTCHA v3 verification. Manual SQL and table editing remain independent of reCAPTCHA.

The table-design workstream is tracked in `todo.md` under “Table design delivery — 2026-12-10”; it does not complete any SQL workspace milestone below.

- [x] Shared table rendering now supports field text alignment, Ctrl+click hyperlinks, and attachment counts. Table Properties supports record validation, saved filters/order, orientation, and read-only paged subdatasheets.
- [x] Table record APIs enforce strict boolean JavaScript validation for table and field rules, plus input masks. Table Properties validation is AI-first; legacy Access-style rules require conversion before writes. Display filters retain the bounded expression language. Attachments use managed VARCHAR links to files in uploads/ or a configured Google Drive, OneDrive or S3 folder. See docs/attachments.md.
- [ ] SQL-07/SQL-23 integration: reuse display metadata only where result-column identity is known. Arbitrary SQL results must not inherit table filters or trigger editable-table behavior automatically.
- [ ] SQL-10/SQL-11 integration: explain that direct SQL writes bypass AcaciaDB table-rule and input-mask API validation; never silently rewrite user SQL to enforce those rules.
- **Table events:** Before Change, Before Delete, After Insert, After Update, and After Delete use AI-first dialogs at the end of the Datasheet Fields ribbon alongside Table Properties. The Table tab is removed. Design uses Home with Property Sheet, Indexes and Foreign Keys. The two schema dialogs provide six-row lists and footer creation buttons. Table Design supports editing ordinary SQLite foreign keys as well as MySQL/MariaDB constraints. All overflowing ribbons support dragging empty space horizontally without a visible scrollbar. Sample testing remains an API capability. Execution is transactional through the record API. SQL workspace writes bypass these application hooks; they are not database triggers.
- **Database Tools → Relationships** shows live schema metadata and declared foreign keys across the database. The SQLite diagram is view-only. MySQL/MariaDB supports the existing Foreign Keys editor for eligible tables.
- **Deferred table UI:** Named Macro and Object Dependencies remain removed from table ribbons. OLE is no longer a selectable type. Increment-only AutoNumber remains; Date/Time Extended is intentionally out of scope.

### Scope and Windows application UI contract

Start with the configured MySQL connection and its supported server version. Users must be able to write and execute backend-native SQL, inspect results, run scripts, and save reusable queries. Additional database providers, a complete visual query designer, editable query results, full backup/restore, and dedicated server-administration screens remain separate workstreams.

- Keep the existing application frame: File backstage, ribbon, left object pane, document tabs, and bottom status bar. Reuse theme tokens, typography, icons, borders, selection colors, dialogs, and datasheet components.
- **Create > SQL Query** opens a document named `Query1`; a modified document shows an asterisk. Multiple query documents can remain open independently.
- A contextual **Query Tools** ribbon contains View, Run, Results, and Query groups. Run offers **Run Selection**, **Run Statement**, and **Run Script** with distinct, predictable behavior; Stop is available while executing.
- Each SQL document has a database selector, an editor, and a resizable lower pane with **Results** and **Messages** tabs. Multiple outputs appear as numbered result tabs associated with their originating statements.
- **SQL View**, **Design View**, and **Datasheet View** are real views of the same query document. Unavailable conversions have a clear reason; switching views must never silently discard SQL.
- Use standard application dialogs for Save As, parameters, query properties, execution options, and unsaved changes. Ordinary editing and successful execution stay in the document, without modal interruptions.
- Use compact command groups and grids, not dashboard cards or a separate website-style query page. Ribbon commands, context menus, and shortcuts invoke the same command handlers.
- Proposed shortcuts: **Ctrl+N** new query when the query workspace owns focus, **Ctrl+S** save, **F5** run selection or current statement, **Ctrl+F5** run script, **Ctrl+F/H** editor find/replace, and **Ctrl+Enter** run selection or current statement. Show shortcuts in tooltips; verify browser conflicts before finalizing them. Do not override ordinary text-editing keys.

### Milestone 1 — Write SQL and inspect a real result

#### SQL-01 — Query document state and workspace integration

- [ ] Add a query document model containing a stable ID, name, SQL text, database context, dirty state, editor state, and execution state; keep result data separate from saved definitions.
- **Done when:** New and existing SQL documents open through the object pane/document tabs; switching tabs preserves text, cursor, selection, and results. Closing a changed document offers Save, Don't Save, or Cancel. No placeholder query is opened by Create > SQL Query.
- **Build on:** ACA-063; `assets/app_views.js`, `assets/app_object_pane.js`, `templates.php`.

#### SQL-02 — SQL editor

- [ ] Integrate an editor with SQL highlighting, line numbers, indentation, bracket matching, undo/redo, selection, find/replace, and adjustable font size.
- **Done when:** Multiline SQL, Unicode, comments, and long lines remain editable; clipboard and keyboard behavior work in both themes. Undo affects editor text only, never already executed database changes. Editor dependencies are selected for browser compatibility, licensing, accessibility, and existing build integration.

#### SQL-03 — Contextual ribbon and split results pane

- [ ] Implement the Query Tools commands and per-document editor/results split using the UI contract above.
- **Done when:** Commands enable/disable from actual document state, panes resize with minimum sizes, results can be hidden and restored, focus returns predictably, and smaller windows expose ribbon overflow. Persist layout preferences independently of SQL/results.

#### SQL-04 — Execution API and database context

- [ ] Add a query execution service with request/run IDs, explicit database context, SQL text, execution options, and a structured response contract for outputs, warnings, errors, timing, and completion state.
- **Done when:** A statement executes against the database displayed in its document even if another tab changes databases. Results belong only to the originating run/document; stale responses cannot overwrite newer results. Missing databases and insufficient privileges produce useful messages.
- **Design decision:** Use a database context captured for each execution; do not rely only on the session-wide active database. Changes made by `USE` inside a script must be reflected in its execution context and reported to the UI.

#### SQL-05 — Execution authorization and resource boundaries

- [ ] Enforce the execution access policy on the server, protect mutation requests against cross-site submission, keep credentials server-side, and bound execution duration, result bytes, and returned rows.
- **Done when:** Direct API calls cannot bypass access controls; any configured read-only mode is enforced by database permissions or an equally reliable mechanism, not just the first SQL keyword. SQL/password literals are not copied into generic application logs. The existing shared configured account is explicitly distinguished from future per-user database credentials.
- **Dependency:** Reuse or add the minimum required parts of the authentication/permission backlog before exposing unrestricted SQL to users. Full connection-manager UI is not required for this milestone.

#### SQL-06 — Run a statement or selection

- [ ] Implement Run Selection and Run Statement, including reliable statement-at-cursor detection and the documented F5 behavior.
- **Done when:** Selection executes exactly the selected SQL; without a selection, the current statement executes. Comments and quoted semicolons do not break detection. Invalid partial selections return errors without silently expanding the requested SQL. Repeated clicks cannot accidentally submit the same run twice.

#### SQL-07 — Result datasheet

- [ ] Render arbitrary query columns and rows using the existing datasheet appearance, initially read-only.
- **Done when:** Empty results still show column headers; duplicate column labels remain distinct; NULL, empty text, large integers, decimals, dates, long text, and binary values have explicit, loss-aware representations. Columns can resize and cells/rows can be copied. Row/byte limits are visible; a truncated result never looks complete.
- **Implementation requirement:** Use column metadata plus positional row values rather than objects keyed only by column name. Do not silently coerce exact database numeric values to JavaScript numbers.

#### SQL-08 — Messages, errors, and completion state

- [ ] Show execution status, elapsed time, returned/affected rows, database warnings, statement number, and database error code/message in Messages.
- **Done when:** Success with zero rows, SQL failure, cancellation, timeout, and connection loss are distinct. Error navigation highlights a trustworthy source location when available and otherwise identifies the statement. A lost response to a write is marked as an unknown outcome rather than automatically retried.

**Milestone 1 acceptance:** Create a query, choose a database, run a SELECT or selected statement, inspect/copy typed results, run a statement returning no rows, and correct a syntax error entirely within the desktop-style workspace. Verify context isolation across two documents. Later commands remain disabled with reasons.

### Milestone 2 — Execute complete SQL scripts

#### SQL-09 — Script parsing and execution order

- [ ] Execute multiple statements in source order and add explicit Stop on Error / Continue on Error options, defaulting to Stop on Error.
- **Done when:** Strings, escaped quotes, identifiers, comments, and routine bodies are handled correctly. Support documented MySQL-client `DELIMITER` directives for routine scripts without forwarding those directives to the server; reject unsupported client commands clearly. Do not split scripts with a simple semicolon expression.

#### SQL-10 — Native SQL and multiple outputs

- [ ] Support server-permitted SELECT, INSERT, UPDATE, DELETE, DDL, administrative statements, and routine calls through the same execution service.
- **Done when:** Each statement produces its own result/message entry; stored procedures returning multiple result sets display all sets and completion messages. Mixed read/write scripts retain earlier outputs when a later statement fails. All protocol results are consumed so subsequent execution remains usable.
- **Scope:** This provides SQL access to views, routines, triggers, events, grants, and maintenance where the database account permits them; dedicated management screens remain separate.

#### SQL-11 — Write execution behavior

- [ ] Distinguish read-only execution policy from ordinary write-enabled SQL execution; show destructive-action confirmation when required by the selected execution policy.
- **Done when:** Any confirmation names the target database and statements, runs once per submitted batch, and makes implicit-commit or non-rollbackable operations clear. No preview is presented as an exact affected-row count unless it can be established reliably. SQL is not silently rewritten to add WHERE or LIMIT clauses.

#### SQL-12 — Execution jobs, Stop, and timeouts

- [ ] Add a server-side job lifecycle and an authorized cancellation path with bounded cleanup and execution ownership.
- **Done when:** Stop attempts to cancel actual database work, not merely browser fetches; the interface distinguishes cancellation requested from cancellation confirmed. Cancelled/timed-out jobs release connections and stored results. One document cannot cancel another user's job. Browser disconnection does not imply successful cancellation or rollback.
- **Implementation decision:** Select a deployment-compatible worker/job mechanism before this milestone. Ordinary request-scoped PHP connections alone do not supply a resumable execution job.

#### SQL-13 — Large results and retrieval

- [ ] Retrieve bounded result chunks or page a stored execution result without rerunning the SQL for each page.
- **Done when:** Large results do not exhaust PHP/browser memory; fetching another page never repeats writes or routine calls. Display whether sorting/filtering applies to loaded rows or the full stored result. Expiry, row/byte limits, ordering, and incomplete results are explicit.

#### SQL-14 — Refresh objects after SQL changes

- [ ] Refresh relevant schema/object metadata after successful schema statements and provide an explicit Refresh command for changes that cannot be classified reliably.
- **Done when:** Tables and columns created, renamed, or dropped through SQL are reflected in navigation/autocomplete. Open documents referencing changed objects show useful state instead of silently discarding drafts. Metadata refresh cannot rerun the submitted SQL.

**Milestone 2 acceptance:** Run a script containing reads, writes, DDL, and an error; verify both error policies, quoted semicolons, routine bodies, multiple result sets, large-result limits, cancellation, and schema refresh. Report partial completion honestly.

### Milestone 3 — Save and reuse work

#### SQL-15 — Saved SQL query objects

- [ ] Implement New, Save, Save As, Rename, Duplicate, Delete, and Open for SQL query definitions using versioned application metadata.
- **Done when:** SQL, database binding, parameter definitions, and query options survive reopening; object navigation updates immediately. Existing visual query definitions remain readable. Concurrent saves detect conflicts rather than silently overwriting another edit. Saving a query does not create a MySQL VIEW.
- **Build on:** ACA-063 and `acaciadb_object_definitions`.

#### SQL-16 — Parameters and parameter dialog

- [ ] Add named, typed parameter definitions with defaults, required/optional behavior, and a standard application dialog before execution.
- **Done when:** Values are bound through the driver; NULL, empty strings, dates, decimals, and repeated named parameters behave predictably. Parameter tokens inside comments/strings are ignored. Object names are not treated as bindable values. Unsupported parameterized statement kinds fail clearly; passwords and sensitive values are not retained by default.
- **Build on:** ACA-067.

#### SQL-17 — Execution history and draft recovery

- [ ] Add a History pane that records permitted SQL history with database, timestamp, outcome, and timing; add recovery for unsaved SQL documents.
- **Done when:** Users can reopen history as a draft without executing it, clear history, and recover interrupted editing without rerunning previous queries. History is scoped to the appropriate user/context and has retention controls. Sensitive SQL can be excluded; credentials, parameter values, and result rows are not stored in browser recovery by default.

#### SQL-18 — Open/save SQL files and export results

- [ ] Add File/ribbon commands to open and save `.sql` documents, and copy/export result sets as CSV and JSON.
- **Done when:** Opening a file never executes it automatically; encoding errors are reported. Export selects a particular result and states whether it includes the full retained result or a limited subset. NULL, duplicate column names, exact numeric values, quoting, and spreadsheet formula-like text have documented output behavior. Full database dump/restore remains outside this item.

**Milestone 3 acceptance:** Save and reopen SQL, duplicate it, execute with parameters, reopen a history entry, recover a draft, load a script file, and export a selected result without losing text or silently rerunning work.

### Milestone 4 — Transactions and productive SQL editing

#### SQL-19 — Explicit execution session lifecycle

- [ ] Add a session owner capable of retaining one database connection for an explicitly opened workspace session, with timeout, ownership, and cleanup rules.
- **Done when:** Temporary tables, session variables, and connection state persist only within their documented session. Tabs do not accidentally share sessions. Reconnect/reset and session expiry are visible. A request-scoped connection or a generic persistent-connection pool is not assumed to preserve the user's session.
- **Dependency:** SQL-12 job infrastructure. A normal script already uses one connection for its duration; session continuity across separate runs requires this additional work.

#### SQL-20 — Transaction commands and state

- [ ] Add Auto-commit, Begin Transaction, Commit, and Rollback commands with a persistent transaction indicator; reconcile transaction-control SQL with the same state model.
- **Done when:** Supported transactional writes can be committed/rolled back across executions in an explicit session. Closing/switching context with an open transaction prompts appropriately. Disconnect/timeout cleanup is defined; implicit commits and nontransactional effects are not advertised as undoable. Never automatically replay writes after session loss.
- **Build on:** ACA-010; depends on SQL-19.

#### SQL-21 — Schema completion and editing tools

- [ ] Add table/column completion, alias-aware suggestions where supported, SQL formatting, comment/uncomment, and insert-object-name from the navigation pane.
- **Done when:** Suggestions respect database context and permissions, refresh after DDL, and quote identifiers correctly. Formatting preserves string values, comments, and executable meaning; it is undoable and never silently runs SQL.

#### SQL-22 — Explain query

- [ ] Add an Explain command with a readable plan grid and raw output where supported.
- **Done when:** The plan is associated with its SQL/database and unsupported statements show a reason. Any analysis mode that actually executes SQL is a separate, explicitly labeled operation rather than being hidden behind Explain.

#### SQL-23 — Connect SQL View and visual Query Design

- [ ] Make the existing view switch operate on the saved query model. Generate SQL from supported visual designs and preserve arbitrary hand-written SQL as authoritative SQL-only queries.
- **Done when:** Supported conversions retain fields, joins, filters, parameters, and sorting. Unsupported SQL opens unchanged in SQL View; Design View explains the limitation and offers an explicit separate copy if conversion is possible with changes. Datasheet View displays the associated execution result and never automatically repeats a write.
- **Build on:** ACA-061, ACA-062, ACA-064, ACA-066. Full Query Wizard work can follow separately.

#### SQL-24 — End-to-end verification and Windows-style UX review

- [ ] Add integration coverage against supported MySQL versions and browser acceptance coverage for the complete workspace; use disposable databases for write/DDL scenarios.
- **Done when:** Coverage includes parser edge cases, duplicate result labels, large values, permission failures, multi-result procedures, result limits, cancellation races, unknown write outcomes, schema refresh, parameter binding, save conflicts, and transaction/session cleanup. Keyboard-only operation, focus restoration, accessible announcements, both themes, zoom, splitters, tab switching, and ribbon overflow pass review.
- **Execution rule:** Validate each milestone as it is built; this final review consolidates the checks rather than deferring testing until the end.

### Delivery order and completion gate

1. **First usable slice:** SQL-01 through SQL-08: New SQL Query > edit > Run > Results/Messages.
2. **Script-capable workspace:** SQL-09 through SQL-14: scripts, native commands, multiple outputs, Stop, bounded results, refresh.
3. **Reusable workspace:** SQL-15 through SQL-18: saved queries, parameters, history/recovery, files, result export.
4. **Complete SQL workspace:** SQL-19 through SQL-24: sessions, transactions, editing assistance, Explain, designer integration, and final verification.

The workspace is complete when these user workflows work against real data without leaving the existing Windows-style application frame. A visible button, stored prototype definition, or client-only status-mode change does not satisfy an item. Full phpMyAdmin parity still requires the separate schema, import/export, account, and server-administration worklists.

