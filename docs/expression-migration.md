# Migrating expressions with AI

## Start with the expression you already know

Paste your old expression into the instructions box and explain its purpose in ordinary language. You do not need to rewrite field names into JavaScript yourself. The model receives the available field names and types. Ask it to use those names exactly and explain any ambiguity rather than inventing fields.

In the field Expression Builder, conversion starts after you stop typing. In Table Properties Validation and table event dialogs, choose Generate JavaScript. Read the resulting code, then use OK or Save Event. Generation alone does not save the rule. In Design view, apply the design changes to persist table properties.

## A useful migration prompt

```
Convert this old expression: Len(Trim([CustomerName])) > 0
Purpose: record validation.
CustomerName is required. Null and whitespace-only values must be rejected.
Use the available field names and return strictly true or false.
```

Replace CustomerName with a field in your table. Mention what should happen for null, empty text, zero, negative numbers and invalid dates. State the desired date format, timezone, locale, rounding and case sensitivity when relevant.

## Choose the correct kind of script

- Field and record validation: function(fields) returns boolean true to accept or false to reject. Set the rejection message separately. A number such as 1 or a string such as "true" is not a valid result.
- Calculated fields: function(fields) returns the calculated value. Do not reference the calculated field itself.
- Default values: function(fields) returns the initial value. Describe a constant or standalone calculation; avoid relying on other unsaved fields.
- Table events: function(context, api) performs actions. This is a different contract; returning false does not cancel an event. Use api.cancel("Reason") to reject it.
- Before Change can use api.setField("Field", value). Before Delete can cancel. After events can queue api.insert(table, record), api.update(table, key, changes), and api.delete(table, key).
- Event context contains record, oldRecord, operation, table and event. oldRecord is null for inserts. Direct context changes are not saved; use the event API.
- All table events can read related records with api.query(spec) or api.exists(spec). These are synchronous structured database calls, not SQL strings or network requests. Field/default/calculation functions do not have this event API.

### Check related invoices before deleting a company

Prompt: Before deleting this customer/company, reject deletion if any invoice is linked through its orders. Use the schema and declared relationships to find the exact key names. Use api.exists with a join so a customer with many orders is checked completely.

```javascript
function(context, api) {
    const hasInvoices = api.exists({
        table: 'invoices',
        joins: [{ table: 'orders', on: ['invoices.order_id', 'orders.id'] }],
        where: { 'orders.customer_id': context.record.id }
    });
    if (hasInvoices) api.cancel('This company still has invoices.');
}
```

This example assumes orders.id and customers.id; your schema may use order_id or customer_id. Ask the model to use your exact identifiers.

api.query({table: 'orders', columns: ['id'], where: {customer_id: context.record.id}, limit: 100}) returns matching rows. api.exists uses the same query specification and returns a boolean without a row-count limit. Query supports up to three inner joins, ANDed equality/null filters or explicit operators (=, !=, <, <=, >, >=, in). A filter example is {amount: {op: '>', value: 0}}. IN accepts up to 100 non-null values. Qualified field names use Table.Field. No aliases, OR, SQL strings, aggregates, sorting or pagination are supported.

Select only needed fields. api.query throws if more than its limit (maximum 100) matches or its result exceeds 256 KB; it never silently truncates. Prefer api.exists with joins for completeness checks. There are at most 20 reads per script and 50 per event chain. Reads ignore datasheet filters and use the current transaction; they do not see queued write commands until the script returns. The LLM receives schema/relationships, not queried record contents.

## Common conversion examples

These are examples to adapt to your actual schema, not automatically installed rules.

### Required text

Old expression: Len(Trim([CustomerName])) > 0
Prompt: Reject missing, empty or whitespace-only CustomerName. Return a boolean.

```javascript
function(fields) {
    return fields.CustomerName != null &&
        String(fields.CustomerName).trim().length > 0;
}
```

### Calculated amount

Old expression: [Quantity] * [UnitPrice]
Prompt: Calculate Quantity times UnitPrice. Both are numeric; database values may arrive as strings. Treat missing values as zero.

```javascript
function(fields) {
    return Number(fields.Quantity ?? 0) * Number(fields.UnitPrice ?? 0);
}
```

### Date validation

Old expression: [StartDate] <= [EndDate]
Prompt: Require both dates and reject EndDate earlier than StartDate. The stored values use YYYY-MM-DD. Return a boolean. Reject invalid dates.

For DateAdd("m", 1, [StartDate]), tell the model whether a month-end date should clamp to the last valid day of the next month. For DateDiff, specify whether you want elapsed duration or calendar-boundary counting.

### Text cleanup

Old expression: UCase(Trim([Code]))
Prompt: Trim Code and convert it to uppercase. Treat null as empty text. This is a calculated value.

For Left, Mid, Right and InStr, tell the model to preserve the old one-based character positions and the chosen case sensitivity.

### Financial calculation

Old expression: Pmt([AnnualRate]/12, [Months], -[Principal])
Prompt: Calculate the monthly payment with end-of-period payments, rate expressed as a decimal, and a zero-rate case. Preserve the cash-flow sign convention. Return a number, not formatted currency.

Financial routines may need a complete algorithm rather than a single built-in JavaScript call. Verify against known results.

### Event action

Prompt: Before saving, reject negative Quantity and trim Description. Use the exact fields in this table.

```javascript
function(context, api) {
    if (Number(context.record.Quantity) < 0) {
        api.cancel("Quantity cannot be negative.");
    }
    api.setField("Description", String(context.record.Description ?? "").trim());
}
```

## Operators and constants from the old builder

- Arithmetic: +, -, *, /, integer division (backslash), ^, Mod. Ask for integer division explicitly; JavaScript ^ is not exponentiation.
- Comparison: =, <>, <, <=, >, >=, Between, In, Like. Do not copy = directly into a JavaScript comparison.
- Logical: And, Or, Not, Xor, Eqv, Imp. Explain boolean logic versus bitwise integer behavior.
- Text concatenation: &. Specify how null values should be handled.
- Constants: True, False, Null and "" (empty text). Null and empty text are different.
- Field references: [Field Name] becomes a field lookup such as fields["Field Name"]. Use the actual spelling supplied by the table.
- Like patterns need explicit wildcard rules. Tell the model whether * and ? are wildcards or literal characters.
- You can also describe conditional/fallback logic directly: "if Discount is missing, use zero." Do not assume an old function name is a JavaScript built-in.

## Complete legacy function catalog

The following list is generated from the old builder's function catalog (111 unique names, including $ variants). Some functions appeared in multiple categories, so they are repeated below. These are migration inputs and signature examples, not a promise that every Access behavior has a direct JavaScript equivalent. Replace argument placeholders with your fields or values. Brackets around signature parameters indicate optional parameters, not table fields.

Use the prompt pattern: "Convert FUNCTION(arguments) for my [validation/calculation/default] purpose. Preserve these behaviors: ...". The model may need to generate helper logic inside the function. Unsupported behavior should be explained, not silently approximated.

### Conversion

- `Asc(string)`
- `AscW(string)`
- `CBool(expression)`
- `CByte(expression)`
- `CCur(expression)`
- `CDate(expression)`
- `CDbl(expression)`
- `Chr(charcode)`
- `Chr$(charcode)`
- `ChrW(charcode)`
- `ChrW$(charcode)`
- `CInt(expression)`
- `CLng(expression)`
- `CLngPtr(expression)`
- `CSng(expression)`
- `CStr(expression)`
- `CVar(expression)`
- `CVDate(expression)`
- `DateSerial(year, month, day)`
- `DateValue(date)`
- `Day(date)`
- `FormatCurrency(expression, [digitsAfterDecimal])`
- `FormatDateTime(expression, [namedFormat])`
- `FormatNumber(expression, [digitsAfterDecimal])`
- `FormatPercent(expression, [digitsAfterDecimal])`
- `GUIDFromString(string)`
- `Hex(number)`
- `Hex$(number)`
- `Hour(time)`
- `HtmlEncode(string)`
- `Minute(time)`
- `Month(date)`
- `Oct(number)`
- `Oct$(number)`
- `PlainText(richText)`
- `Second(time)`
- `Str(number)`
- `Str$(number)`
- `StrConv(string, conversion, [LCID])`
- `StringFromGUID(guid)`
- `TimeSerial(hour, minute, second)`
- `TimeValue(time)`
- `Val(string)`
- `Weekday(date, [firstdayofweek])`
- `Year(date)`

### Date/Time

- `CDate(expression)`
- `CVDate(expression)`
- `Date()`
- `Date$()`
- `DateAdd(interval, number, date)`
- `DateDiff(interval, date1, date2)`
- `DatePart(interval, date)`
- `DateSerial(year, month, day)`
- `DateValue(date)`
- `Day(date)`
- `Hour(time)`
- `IsDate(expression)`
- `Minute(time)`
- `Month(date)`
- `MonthName(month, [abbreviate])`
- `Now()`
- `Second(time)`
- `Time()`
- `Time$()`
- `Timer()`
- `TimeSerial(hour, minute, second)`
- `TimeValue(time)`
- `Weekday(date, [firstdayofweek])`
- `WeekdayName(weekday, [abbreviate], [firstdayofweek])`
- `Year(date)`

### Financial

- `DDB(cost, salvage, life, period, [factor])`
- `FV(rate, nper, pmt, [pv], [type])`
- `IPmt(rate, per, nper, pv, [fv], [type])`
- `NPer(rate, pmt, pv, [fv], [type])`
- `Pmt(rate, nper, pv, [fv], [type])`
- `PPmt(rate, per, nper, pv, [fv], [type])`
- `PV(rate, nper, pmt, [fv], [type])`
- `Rate(nper, pmt, pv, [fv], [type], [guess])`
- `SLN(cost, salvage, life)`
- `SYD(cost, salvage, life, period)`

### General

- `QBColor(color)`
- `RGB(red, green, blue)`

### Inspection

- `IsDate(expression)`
- `IsNull(expression)`

### Math

- `Abs(number)`
- `Atn(number)`
- `Cos(number)`
- `Exp(number)`
- `Fix(number)`
- `Int(number)`
- `Log(number)`
- `Rnd([number])`
- `Round(number, [numdecimalplaces])`
- `Sgn(number)`
- `Sin(number)`
- `Sqr(number)`
- `Tan(number)`

### Text

- `Asc(string)`
- `AscW(string)`
- `Chr(charcode)`
- `Chr$(charcode)`
- `ChrW(charcode)`
- `ChrW$(charcode)`
- `Format(expression, [format])`
- `Format$(expression, [format])`
- `GUIDFromString(string)`
- `HtmlEncode(string)`
- `InStr([start], string1, string2, [compare])`
- `InStrRev(string1, string2, [start], [compare])`
- `LCase(string)`
- `LCase$(string)`
- `Left(string, length)`
- `Left$(string, length)`
- `Len(string)`
- `LTrim(string)`
- `LTrim$(string)`
- `Mid(string, start, [length])`
- `Mid$(string, start, [length])`
- `PlainText(richText)`
- `Replace(expression, find, replace, [start], [count], [compare])`
- `Right(string, length)`
- `Right$(string, length)`
- `RTrim(string)`
- `RTrim$(string)`
- `Space(number)`
- `Space$(number)`
- `StrComp(string1, string2, [compare])`
- `StrConv(string, conversion, [LCID])`
- `String(number, character)`
- `String$(number, character)`
- `StringFromGUID(guid)`
- `StrReverse(string)`
- `Trim(string)`
- `Trim$(string)`
- `UCase(string)`
- `UCase$(string)`

## Compatibility details to include in your prompt

- Conversion: specify accepted inputs, overflow handling and rounding. CInt, CLng, CCur and related functions should not be replaced blindly with parseInt or Number.
- Text: specify locale, case comparison, Unicode behavior and one-based positions. $ variants still need their string/null semantics considered.
- Dates: specify parsing format, timezone, first day of week and week numbering. JavaScript Date parsing alone does not reproduce every old date function.
- Rounding: ask for the desired tie-breaking rule, especially for Round and currency calculations.
- Formatting: specify locale, currency, decimal places and whether the result should be text or a stored number. Formatting functions do not change the datasheet format automatically.
- Colors and GUIDs: QBColor/RGB numeric encodings and GUID string/binary representations require explicit output requirements. They do not enable random/GUID AutoNumber.
- HTML: HtmlEncode and PlainText need clear entity/tag-handling rules. Server scripts cannot use the browser DOM.
- Random values: describe whether results may change on each evaluation. Do not use Rnd for secure identifiers or security decisions.

## Verify before saving

Try normal values and boundary cases, especially nulls, empty text, numeric strings, negative values, month ends and leap days. Check that validation returns a boolean on every path. Generated JavaScript is a draft and may need correction.

Use Test Validation Rules from Fields after saving to check existing records. Record saves enforce field and table validation on the server. Existing legacy table validation text must be converted to JavaScript or explicitly cleared before records can be saved.

Table event failures roll back the record operation and its related commands. Scripts run with time/memory limits and cannot access arbitrary SQL, files, network, browser APIs or external modules in the server runtime. Direct SQL or external writers that bypass the record API do not execute these application validations/events.

Display filters and Order By use their own expression syntax; this guide does not change them into JavaScript.

