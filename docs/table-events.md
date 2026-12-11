# Table events

Open a table in Datasheet view, select the Fields ribbon and choose Before Change, Before Delete,
After Insert, After Update, or After Delete. Describe what should happen in plain
language and choose Generate JavaScript. The resulting code appears below and can
be edited. Enable the event and choose Save Event. Uncheck Enable and save to disable it while
keeping its code. Cancel discards edits.

Event groups are at the end of Fields. If they do not fit, drag left on empty ribbon
space to reveal them. There is no separate Table tab or visible scrollbar.

AI generation uses the Expression Builder's configured OpenRouter model.
It sends instructions and table schemas, not record values. Generated code stays in
the editor draft until saved.

```javascript
function(context, api) {
    if (Number(context.record.Quantity) < 0) api.cancel('Quantity cannot be negative.');
    api.setField('Description', String(context.record.Description || '').trim());
}
```

This Before Change example runs for inserts and updates. Context contains `table`,
`event`, `operation`, `record`, and `oldRecord` (null on insert). Numeric values may
be strings. Field identifiers must match the table schema.

- `api.setField(name, value)` is available only in Before Change; keys, virtual and
  calculated fields are protected. Direct context mutations are not persisted.
- After events can queue `api.insert(table, record)`, `api.update(table, key, changes)`,
  and `api.delete(table, key)`. Commands return no values and fire target events.
- `api.cancel(message)` or a thrown error rolls back the operation and related writes.
- `api.message(text)` displays a message after success.

## Reading related records

Every event can call synchronous `api.query(spec)` to retrieve rows or
`api.exists(spec)` to test whether any matching row exists. The model receives the
current schema and declared relationships so it can generate these calls. Database
record contents are returned to the isolated script, not sent to the model.

For example, a customer Before Delete rule can follow orders to invoices:

```javascript
function(context, api) {
    if (api.exists({
        table: 'invoices',
        joins: [{ table: 'orders', on: ['invoices.order_id', 'orders.id'] }],
        where: { 'orders.customer_id': context.record.id }
    })) api.cancel('This customer has invoices and cannot be deleted.');
}
```

Adapt the identifiers to your actual schema: an order primary key might be `id` or
`order_id`. Read specifications have these options:

- `table`: a user table in the active database; internal metadata tables are excluded.
- `columns`: fields to return, for example `['id', 'name']`. Defaults to base-table fields.
- `where`: ANDed field/value filters. Scalars mean equality; null means IS NULL.
  An operator filter is `{ op: '>=', value: 10 }`. Operators are =, !=, <, <=, >,
  >=, and in. IN takes an array of up to 100 non-null values. Empty IN never matches.
- `joins`: up to three inner equality joins, each with `table` and an `on` pair of
  qualified field names linking the new table to an earlier one. A table occurs once;
  aliases and self-joins are not supported.
- `limit`: 1–100 rows for query, default 100. Overflow throws rather than silently
  returning an incomplete set. Use exists with joins for checks across many records.

Bare fields refer to the base table. Qualified fields use `Table.Field`; returned
object keys match the requested column names. No raw SQL, sorting, pagination,
aggregates or OR expressions are accepted. Choose only needed columns: results are
limited to 256 KB. Each script has at most 20 reads and each event chain at most 50.

Reads use the same connection/transaction as the record operation and ignore UI
filters. After events can read the triggering write. Queued insert/update/delete
commands execute only after the function returns, so a query inside that same
function does not see those queued changes. Normal database transaction isolation
applies; this API does not replace database foreign-key constraints.

The sample test endpoint executes real reads but still does not apply write commands.

Queued commands do not alter context during the script invocation. The API's sample
test action previews commands without validating or applying database writes; this
technical test interface is not shown in the user dialog. Event writes apply
defaults, calculated fields, field/table validation, masks, and required values.

## Deployment

Install Node.js and run `npm install` on the PHP server. PHP must allow `proc_open`.
Set `TABLE_EVENT_NODE_BINARY` to the Node executable if it is not on the service PATH.
QuickJS runs in WebAssembly without filesystem, network, raw SQL, browser or Node APIs.
Only the documented structured read API crosses into the database connection.
Scripts must be synchronous. Limits: 64 KB source, 64 MB memory, 500 ms JavaScript
execution, 20 commands per script, five-second process timeout, fifteen-second chain
deadline, four nested command levels, and 50 commands/writes per operation.

Event tables require a single-column primary key; participating MySQL tables must
use InnoDB. Hooks run through the record API, not direct SQL, import or external
writers that bypass it. They are application events, not native database triggers.

## Tests

Run `php tests/table-events.php` and `php tests/table-events.php --mysql`; the MySQL
test creates and removes a disposable database. `tests/table-events-browser.cjs`
uses a fresh browser workspace against ACACIA_TEST_URL (default localhost:8765).
Set ACACIA_PLAYWRIGHT to a Playwright installation when needed. AI browser coverage
mocks the provider and confirms generation does not persist the draft.
