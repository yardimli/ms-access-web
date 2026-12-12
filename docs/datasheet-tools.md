# Datasheet tools

## Filtering and sorting

Home **Filter** opens a four-row conditions builder. Choose fields, comparisons and values, then Apply Filter. Changed conditions are combined with AND or OR. You can also edit the advanced expression directly, for example `[amount] >= 100 AND [closed] = 0`. The expression uses the existing bounded table-rule language, not raw SQL. Contains/prefix conditions use Access-style `*` and `?` wildcards.

**Selection** filters on the selected cell's value. **Toggle Filter** suspends/re-enables the saved filter. **Filter → Clear filter** removes it. Filters run on the server before pagination; displayed counts reflect matching records. Applying a filter saves it in table properties and preserves the current saved sort order.

Click a column’s sort icon to add it to the saved order. Click again to reverse it, then once more to remove it. The number to the left of each arrow gives its priority, starting at 1. Removing a column renumbers the remaining levels. Sorting preserves column widths.

**Home → Sorting** shows the active count and opens the current order. Use **Add Col** for up to ten levels. Choose a field from the dropdown, click the direction icon to reverse it, or click **×** to remove it. Choosing a field already in the list swaps the two fields. **Reset sorting** clears the draft. **OK** saves the changes and **Cancel** discards them. **Remove Sort** on Home clears all levels immediately. Primary-key tie breakers keep paging stable.

## Find and Replace

Home **Find** (`Ctrl+F`) searches all pages of the current filtered table. Choose a field or all fields, any-part/whole-field/start-of-field matching, and optional case sensitivity. Find Next selects the matched cell; if it was hidden, the column is revealed. At the end, the dialog says there are no more matches and the next click starts at the beginning.

Search uses stored values, rather than currency/date display strings or lookup captions. HTML fields are searched as plain text. Attachments are excluded.

Home **Replace** (`Ctrl+H`) supports editable Short Text, Long Text and Hyperlink fields. It excludes primary keys, calculated fields, lookups, HTML and attachments. **Replace Next** replaces the next matching cell. **Replace All** asks for confirmation and updates every matching plain-text cell within the current filter, up to 1000 cells. Larger requests must be narrowed with a filter; they are rejected before writing. Replacement text is literal, including `$` characters.

Replacement uses normal record normalization, masks, field/table validation, events and history. Any failure rolls back the whole replacement operation, including event writes. A record changed since it was matched causes a rollback. MySQL replacement requires transactional InnoDB tables. Searches have a time limit; narrow the filter if a large search exceeds it.

## Columns and appearance

Home **More** includes Hide Fields, Unhide Fields, Freeze Fields and Unfreeze All Fields. Hide/Freeze acts on the current column. Unhide Fields opens the column dialog, which also controls visible/frozen columns, widths and row height. At least one column must remain visible. Frozen columns are placed on the left and remain visible during horizontal scrolling.

Widths (40–1000 px) and row height (20–200 px) are saved in table metadata. Drag resizing uses the same saved dimensions. These settings, visibility and freezing belong to the table, rather than only the current browser session.

**More → Datasheet Formatting** controls font, size, emphasis, text/background colors, alternate-row color, gridline color and gridline visibility. Automatic colors follow the theme. Selection highlighting remains visible. Home's alignment buttons still apply only to the current field; the other text-formatting buttons apply to the table. HTML content formatting remains in its separate editor dialog.

## Date/time editing

Unmasked date/time fields use native browser date, time or date-and-time controls. DATE saves a date only; TIME saves a clock time; DATETIME saves a local wall-clock date and time. Seconds are retained and omitted seconds become `00`. No browser-to-UTC conversion is performed. Invalid calendar dates, clock times and timezone-suffixed values are rejected by the record API. TIME editing is for 24-hour clock values, not MySQL duration values above 23 hours. Masked fields retain guided input-mask editing.

## Verification

- `php tests/datasheet-tools.php` and `--mysql`: cross-page search, filtered order/counts, event-triggered rollback, replacement and dates.
- `tests/datasheet-tools-browser.cjs`: real ribbon/menu/dialog flows, saved appearance, hidden/frozen fields, Find/Replace confirmation/cancel and native date editing.
- Existing table-property, mask, Home-ribbon and contrast tests cover shared behavior.
