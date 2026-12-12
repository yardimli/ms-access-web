// Schema dialogs operate on fresh engine metadata and apply one operation at a time.
async function openTableManagementDialog({ table, mode, column = '', selectedName = '', onSaved }) {
    const initial = await postSchemaAction({ action: 'getTableManagement', table });
    const state = initial.management;
    const foreign = mode === 'foreign';
    const listMode = foreign || mode === 'indexes';
    const items = foreign ? state.foreignKeys : state.indexes;
    const targets = new Map();
    if (foreign) {
        const result = await (await fetch('api/relationships.php', { cache: 'no-store' })).json();
        if (!result.ok) throw new Error(result.error);
        for (const target of result.tables) targets.set(target.name, target.fields.map(f => f.name));
    }
    const sqlite = state.options.engine === 'sqlite';
    const dialog = document.createElement('dialog');
    dialog.className = 'acaciadb-dialog schema-management-dialog';
    const titles = { indexes: 'Indexes', primary: 'Primary Key', foreign: 'Foreign Keys', auto: 'AUTO_INCREMENT', table: 'Table Properties' };
    const esc = escapeHtml;
    const options = (items, selected) => items.map(value => `<option value="${esc(value)}" ${value === selected ? 'selected' : ''}>${esc(value)}</option>`).join('');
    const field = (label, control) => `<label class="dialog-field"><span>${label}</span>${control}</label>`;
    dialog.innerHTML = `<form><div class="acaciadb-dialog-title"><span>${titles[mode]}: ${esc(table)}</span><button type="button" data-close aria-label="Close">×</button></div>
        <div class="acaciadb-dialog-body">${listMode ? `<label class="schema-list">${titles[mode]}<select name="existing" size="6">${items.map(item => `<option value="${esc(item.name)}">${esc(item.name)} — ${esc(item.columns.map(c => c.name || '(expression)').join(', '))}${foreign ? ' → ' + esc(item.table) + ' (' + esc(item.columns.map(c => c.reference || '?').join(', ')) + ')' : ' · ' + esc(item.type)}</option>`).join('')}</select></label>` : ''}<fieldset data-editor></fieldset><p class="dialog-help schema-help">Changes are applied to the database when you click Apply.</p><p data-error role="alert"></p></div>
        <div class="dialog-actions">${listMode ? `<button type="button" data-new>New ${foreign ? 'Foreign Key' : 'Index'}</button>` : ''}<button type="button" data-delete hidden>Delete</button><button type="button" data-close>Close</button><button type="submit" class="primary">Apply</button></div></form>`;
    document.body.appendChild(dialog);
    const editor = dialog.querySelector('[data-editor]');
    const error = dialog.querySelector('[data-error]');
    const deleteButton = dialog.querySelector('[data-delete]');
    const submit = dialog.querySelector('[type=submit]');
    const list = dialog.querySelector('[name=existing]');
    let chosen = null;
    let busy = false;
    const read = name => editor.querySelector(`[name="${name}"]`)?.value || '';
    const names = () => state.columns.map(c => c.name);
    function populateReference(select, reference = '') {
        const fields = targets.get(read('referenceTable')) || [];
        select.replaceChildren(new Option('Choose field…', ''), ...fields.map(name => new Option(name, name)));
        if (reference && !fields.includes(reference)) select.add(new Option(reference, reference));
        select.value = reference;
    }
    function partRow(part = {}) {
        const tr = document.createElement('tr');
        tr.innerHTML = `<td><select data-part-name aria-label="Field">${options(names(), part.name)}</select></td>` + (mode === 'foreign'
            ? `<td><select data-part-reference aria-label="Referenced field" required></select></td>`
            : `<td><input data-part-prefix aria-label="Prefix length" type="number" min="1" step="1" placeholder="Full column" value="${esc(part.prefix || '')}" ${sqlite || mode === 'primary' ? 'disabled' : ''}></td><td><select data-part-direction aria-label="Sort order">${options(['ASC', 'DESC'], part.direction || 'ASC')}</select></td>`)
            + '<td><button type="button" data-up aria-label="Move field up">↑</button><button type="button" data-remove aria-label="Remove field">×</button></td>';
        if (foreign) populateReference(tr.querySelector('[data-part-reference]'), part.reference);
        editor.querySelector('tbody').appendChild(tr);
    }
    function render(selectedName = '') {
        error.textContent = '';
        deleteButton.hidden = true;
        submit.disabled = false;
        if (mode === 'indexes' || mode === 'primary' || mode === 'foreign') {
            chosen = mode === 'primary' ? items.find(i => i.type === 'PRIMARY') : items.find(i => i.name === selectedName);
            if (list) list.value = chosen?.name || '';
            const primary = chosen?.type === 'PRIMARY';
            const types = primary ? ['PRIMARY'] : sqlite ? ['INDEX', 'UNIQUE'] : ['INDEX', 'UNIQUE', 'FULLTEXT', 'SPATIAL'];
            const tables = [...state.tables];
            if (foreign && chosen && !tables.includes(chosen.table)) tables.push(chosen.table);
            const rules = ['RESTRICT', 'CASCADE', 'SET NULL', 'NO ACTION'];
            if (sqlite) rules.push('SET DEFAULT');
            editor.innerHTML = (mode === 'primary' ? '<p>Select the primary-key fields in key order. Composite keys currently make existing records read-only in the datasheet.</p>' : '')
                + (mode === 'primary' ? '' : field('Name', `<input name="name" required maxlength="64" value="${esc(chosen?.name || '')}">`))
                + (mode === 'indexes' ? field('Type', `<select name="type">${options(types, chosen?.type || 'INDEX')}</select>`) : '')
                + (mode === 'foreign' ? field('References table', `<select name="referenceTable">${options(tables, chosen?.table || tables.find(t => t !== table) || table)}</select>`)
                    + field('On update', `<select name="onUpdate">${options(rules, chosen?.onUpdate || 'RESTRICT')}</select>`)
                    + field('On delete', `<select name="onDelete">${options(rules, chosen?.onDelete || 'RESTRICT')}</select>`) : '')
                + `<table class="schema-parts"><thead><tr><th>Field</th>${mode === 'foreign' ? '<th>Referenced field</th>' : '<th>Prefix length</th><th>Order</th>'}<th></th></tr></thead><tbody></tbody></table><button type="button" data-add>Add field</button>`;
            (chosen?.columns || [{ name: column || names()[0] }]).forEach(partRow);
            deleteButton.hidden = !chosen;
            editor.disabled = Boolean(chosen?.readOnly || (primary && (listMode || (sqlite && state.autoColumn))));
            submit.disabled = deleteButton.disabled = editor.disabled;
            if (editor.disabled) error.textContent = primary && listMode
                ? 'Use the Primary Key command to change this index.'
                : 'This constraint has engine-managed or unsupported options and is read-only here.';
        } else if (mode === 'auto') {
            const enabled = state.autoColumn === column;
            editor.innerHTML = field('Field', `<input value="${esc(column)}" readonly>`)
                + field('AUTO_INCREMENT', `<select name="enabled" ${sqlite ? 'disabled' : ''}>${options(['No', 'Yes'], enabled ? 'Yes' : 'No')}</select>`)
                + field('Next value', `<input name="next" inputmode="numeric" pattern="[1-9][0-9]*" value="${esc(enabled ? state.nextAutoIncrement : '')}" placeholder="Automatic">`)
                + '<p>The field must be an indexed integer. Only one AUTO_INCREMENT field is allowed per table. The next value must exceed existing values.</p>';
            if (sqlite && !enabled) { submit.disabled = true; error.textContent = 'SQLite supports changing the next value of an existing AUTOINCREMENT field.'; }
        } else {
            editor.innerHTML = field('Table name', `<input name="name" required maxlength="64" value="${esc(state.name)}">`)
                + field('Storage engine', `<select name="storageEngine" ${sqlite ? 'disabled' : ''}>${options(sqlite ? ['SQLite'] : state.engines, state.storageEngine)}</select>`)
                + field('Table collation', `<select name="collation" ${sqlite ? 'disabled' : ''}>${options(sqlite ? ['Not supported'] : state.options.collations.map(c => c.name), state.collation)}</select>`)
                + field('SQL comment', `<textarea name="comment" ${sqlite ? 'disabled' : ''}>${esc(state.comment)}</textarea>`)
                + '<p>Table collation changes the default for new columns. Existing columns keep their collations. Renaming updates structured app references; SQL expressions may need manual updates.</p>';
        }
    }
    async function apply(remove = false) {
        if (busy || editor.disabled) return;
        if (!remove && (listMode || mode === 'primary') && !editor.querySelector('tbody tr')) {
            error.textContent = 'Add at least one field.';
            return;
        }
        if (remove && !await showChoiceDialog({ title: 'Delete constraint', message: `Delete ${chosen?.name}?`, choices: [{ value: 'delete', label: 'Delete' }, { value: 'cancel', label: 'Cancel' }] }).then(value => value === 'delete')) return;
        const parts = Array.from(editor.querySelectorAll('tbody tr')).map(tr => ({ name: tr.querySelector('[data-part-name]').value,
            ...(mode === 'foreign' ? { reference: tr.querySelector('[data-part-reference]').value.trim() } : { prefix: tr.querySelector('[data-part-prefix]').value, direction: tr.querySelector('[data-part-direction]').value }) }));
        let request = { table };
        if (mode === 'indexes' || mode === 'primary') Object.assign(request, { action: remove ? 'deleteIndex' : 'saveIndex', originalName: chosen?.name || '', name: read('name'), type: mode === 'primary' ? 'PRIMARY' : read('type'), columns: parts });
        if (mode === 'foreign') Object.assign(request, { action: remove ? 'deleteForeignKey' : 'saveForeignKey', originalName: chosen?.name || '', name: read('name'), referenceTable: read('referenceTable'), onUpdate: read('onUpdate'), onDelete: read('onDelete'), columns: parts });
        if (mode === 'auto') Object.assign(request, { action: 'configureAutoIncrement', column, enabled: read('enabled') === 'Yes', next: read('next') });
        if (mode === 'table') Object.assign(request, { action: 'saveTableOptions', name: read('name'), storageEngine: read('storageEngine'), collation: read('collation'), comment: read('comment') });
        busy = true; dialog.inert = true;
        try {
            const response = await postSchemaAction(request);
            await onSaved(response);
            dialog.close();
        } catch (failure) { error.textContent = failure.message; }
        finally { busy = false; dialog.inert = false; }
    }
    dialog.querySelector('form').addEventListener('submit', event => { event.preventDefault(); apply(); });
    dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
    dialog.addEventListener('click', event => {
        if (busy) return;
        if (event.target.closest('[data-close]')) dialog.close();
        if (event.target.closest('[data-delete]')) apply(true);
        if (event.target.closest('[data-add]')) partRow();
        if (event.target.closest('[data-remove]')) event.target.closest('tr').remove();
        if (event.target.closest('[data-up]')) { const row = event.target.closest('tr'); if (row.previousElementSibling) row.parentNode.insertBefore(row, row.previousElementSibling); }
    });
    list?.addEventListener('change', () => render(list.value));
    dialog.querySelector('[data-new]')?.addEventListener('click', () => {
        if (busy) return;
        render();
        editor.querySelector('[name=name]').focus();
    });
    editor.addEventListener('change', event => {
        if (event.target.name === 'referenceTable') {
            editor.querySelectorAll('[data-part-reference]').forEach(select => populateReference(select));
        }
    });
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    render(selectedName || (listMode ? items[0]?.name : ''));
    showMovableModal(dialog);
}
