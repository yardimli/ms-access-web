async function tablePropertiesRequest(request) {
    const response = await fetch('api/table_properties.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request) });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(data.error || 'Table properties request failed.');
    return data;
}

async function showTablePropertiesDialog({ table, columns, properties = {}, tab = 'general' }) {
    const catalog = await tablePropertiesRequest({ action: 'describe', table });
    return new Promise(resolve => {
        const p = { defaultView: 'Datasheet', orientation: 'Left-to-Right', subdatasheetName: '[None]', subdatasheetHeight: '0', orderByOnLoad: 'Yes', ...properties };
        const dialog = document.createElement('dialog');
        dialog.className = 'acaciadb-dialog table-properties-dialog table-properties-setup';
        let result = null;
        const input = (key, label, multiline = false) => `<label class="table-property-control"><span>${label}</span>${multiline ? `<textarea name="${key}" rows="3">${escapeHtml(p[key] || '')}</textarea>` : `<input name="${key}" value="${escapeHtml(p[key] || '')}">`}</label>`;
        const select = (key, label, values) => `<label class="table-property-control"><span>${label}</span><select name="${key}">${values.map(value => `<option ${p[key] === value ? 'selected' : ''}>${escapeHtml(value)}</option>`).join('')}</select></label>`;
        const check = (key, label) => `<label class="table-property-check"><input type="checkbox" name="${key}" ${p[key] === 'Yes' ? 'checked' : ''}> ${label}</label>`;
        const fields = columns.filter(c => !c.deleted && !c.virtual).map(c => c.name);
        dialog.innerHTML = `<form><div class="acaciadb-dialog-title"><span>Table Properties: ${escapeHtml(table)}</span><button type="button" data-close aria-label="Close">×</button></div>
            <div class="table-property-tabs" role="tablist">${['general', 'validation', 'display', 'subdatasheet'].map(name => `<button type="button" role="tab" data-tab="${name}">${name[0].toUpperCase() + name.slice(1)}</button>`).join('')}</div>
            <div class="acaciadb-dialog-body">
                <section data-panel="general">${input('description', 'Description', true)}${select('defaultView', 'Default View', ['Datasheet'])}${check('readOnlyWhenDisconnected', 'Read Only When Disconnected')}<p>When the browser is offline, block editing until the connection returns.</p></section>
                <section data-panel="validation">${input('validationRule', 'Describe when a record is valid', true)}
                    <div class="table-ai-buttons"><button type="button" class="table-generate-button" data-generate-validation>Generate JavaScript</button><button type="button" class="script-help-button" data-script-help>Help</button></div>
                    ${input('validationJavascript', 'Resulting JavaScript', true)}${input('validationText', 'Message when invalid', true)}
                    <p>AI maps your instructions to this table’s fields. The function returns true to accept the record or false to reject it. Clear both instructions and JavaScript to remove the rule.</p>
                </section>
                <section data-panel="display">${select('orientation', 'Orientation', ['Left-to-Right', 'Right-to-Left'])}${input('filter', 'Filter', true)}${check('filterOnLoad', 'Filter On Load')}${input('orderBy', 'Order By')}${check('orderByOnLoad', 'Order By On Load')}<p>Filter uses expressions such as <code>[Quantity] &gt; 0 And [Active] = True</code>. Order By accepts <code>[LastName] ASC, [FirstName] DESC</code>. These apply across all records, including pagination. A chosen datasheet sort overrides the default ordering.</p></section>
                <section data-panel="subdatasheet">${select('subdatasheetName', 'Subdatasheet Name', ['[None]', '[Auto]', ...Object.keys(catalog.tables)])}<p>[Auto] uses a single unambiguous incoming foreign key. Otherwise select a table and pair the linking fields. Related records are shown in a read-only, paged datasheet.</p><div data-links></div><button type="button" data-add-link>Add Link Field</button>${input('subdatasheetHeight', 'Subdatasheet Height')}${check('subdatasheetExpanded', 'Subdatasheet Expanded')}<p>Use 0 for automatic height, or a size such as 2in, 5cm, or 200px.</p></section>
            </div><p class="table-properties-status" data-error role="alert" tabindex="0"></p><div class="dialog-actions"><button type="button" data-check>Check Settings</button><button type="button" data-close>Cancel</button><button type="submit" class="primary">OK</button></div></form>`;
        document.body.appendChild(dialog);
        const form = dialog.querySelector('form');
        form.elements.validationRule.addEventListener('input', () => { form.elements.validationJavascript.value = ''; });
        const links = dialog.querySelector('[data-links]');
        const addLink = (master = '', child = '') => {
            const target = form.elements.subdatasheetName.value;
            const row = document.createElement('div'); row.className = 'table-link-row';
            row.innerHTML = `<select data-master aria-label="Link Master Field"><option value="">Master field…</option>${fields.map(f => `<option ${f === master ? 'selected' : ''}>${escapeHtml(f)}</option>`).join('')}</select><span>→</span><select data-child aria-label="Link Child Field"><option value="">Child field…</option>${(catalog.tables[target] || []).map(f => `<option ${f === child ? 'selected' : ''}>${escapeHtml(f)}</option>`).join('')}</select><button type="button" data-remove-link aria-label="Remove link">×</button>`;
            links.append(row);
        };
        const syncLinks = (restore = false) => {
            links.replaceChildren();
            const explicit = !['[None]', '[Auto]'].includes(form.elements.subdatasheetName.value);
            dialog.querySelector('[data-add-link]').disabled = !explicit;
            if (explicit) {
                const masters = restore ? (p.linkMasterFields || '').split(';') : [''];
                const children = (p.linkChildFields || '').split(';');
                masters.forEach((master, i) => addLink(master.trim(), restore ? children[i]?.trim() : ''));
            }
        };
        const read = () => {
            const next = { ...p };
            for (const el of form.elements) if (el.name) next[el.name] = el.type === 'checkbox' ? (el.checked ? 'Yes' : 'No') : el.value;
            next.linkMasterFields = [...links.querySelectorAll('[data-master]')].map(el => el.value).join(';');
            next.linkChildFields = [...links.querySelectorAll('[data-child]')].map(el => el.value).join(';');
            return next;
        };
        const activate = name => {
            dialog.querySelectorAll('[data-panel]').forEach(el => { el.hidden = el.dataset.panel !== name; });
            dialog.querySelectorAll('[data-tab]').forEach(el => el.setAttribute('aria-selected', String(el.dataset.tab === name)));
        };
        let checking = false;
        const generateValidation = async () => {
            if (checking) return;
            checking = true;
            const error = dialog.querySelector('[data-error]');
            dialog.querySelectorAll('button').forEach(button => button.disabled = true);
            error.textContent = 'Generating JavaScript…';
            try {
                const response = await fetch('api/expression.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ purpose: 'validation', tableName: table, columns: columns.filter(c => !c.deleted), expression: form.elements.validationRule.value, interpretNatural: true }) });
                const data = await response.json();
                if (!response.ok || !data.ok) throw new Error(data.error || 'Generation failed.');
                form.elements.validationJavascript.value = data.javascript;
                error.textContent = 'JavaScript generated. Choose OK to apply this draft.';
            } catch (failure) { error.textContent = failure.message; }
            finally { checking = false; dialog.querySelectorAll('button').forEach(button => button.disabled = false); }
        };
        dialog.addEventListener('cancel', event => { if (checking) event.preventDefault(); });
        const validate = async save => {
            if (checking) return;
            checking = true;
            const error = dialog.querySelector('[data-error]'); error.textContent = 'Checking…';
            try {
                const next = read();
                await tablePropertiesRequest({ action: 'validate', table, properties: next, columns });
                if (save) { result = next; dialog.close(); } else error.textContent = 'Settings are valid. Use Test Validation Rules to check existing records after saving.';
            } catch (failure) { error.textContent = failure.message; }
            finally { checking = false; }
        };
        dialog.addEventListener('click', event => {
            if (event.target.closest('[data-close]') && !checking) dialog.close();
            if (event.target.closest('[data-generate-validation]')) void generateValidation();
            if (event.target.closest('[data-tab]')) activate(event.target.closest('[data-tab]').dataset.tab);
            if (event.target.closest('[data-check]')) void validate(false);
            if (event.target.closest('[data-add-link]')) addLink();
            if (event.target.closest('[data-remove-link]')) event.target.closest('.table-link-row').remove();
        });
        form.elements.subdatasheetName.addEventListener('change', () => syncLinks());
        form.addEventListener('submit', event => { event.preventDefault(); void validate(true); });
        dialog.addEventListener('close', () => { dialog.remove(); resolve(result); }, { once: true });
        syncLinks(true); activate(tab); showMovableModal(dialog);
    });
}

async function testTableValidation(table, properties) {
    const dialog = document.createElement('dialog'); dialog.className = 'acaciadb-dialog table-properties-dialog';
    dialog.innerHTML = `<div class="acaciadb-dialog-title">Test Validation Rules: ${escapeHtml(table)}</div><div class="acaciadb-dialog-body"><p data-progress>Checking records…</p><ul data-results></ul></div><div class="dialog-actions"><button type="button">Cancel</button></div>`;
    document.body.append(dialog); showMovableModal(dialog);
    let cancelled = false;
    dialog.querySelector('button').onclick = () => dialog.close();
    dialog.addEventListener('close', () => { cancelled = true; dialog.remove(); });
    let checked = 0, invalid = 0;
    try {
        while (!cancelled) {
            const data = await tablePropertiesRequest({ action: 'test', table, properties, skip: checked });
            if (cancelled) break;
            data.rows.forEach((row, i) => {
                const errors = [...(data.errors[i] || [])];
                if (errors.length) {
                    invalid++;
                    if (invalid <= 50) { const li = document.createElement('li'); li.textContent = `${data.key}: ${row[data.key] ?? checked + i + 1} — ${errors.join(' ')}`; dialog.querySelector('[data-results]').append(li); }
                }
            });
            checked += data.rows.length;
            dialog.querySelector('[data-progress]').textContent = `Checked ${checked} of ${data.total} records. ${invalid} invalid records${invalid > 50 ? ' (first 50 shown)' : ''}.`;
            if (!data.rows.length || checked >= data.total) break;
        }
        if (!cancelled) { dialog.querySelector('[data-progress]').textContent += ' Check complete.'; dialog.querySelector('button').textContent = 'Close'; }
    } catch (error) { if (!cancelled) { dialog.querySelector('[data-progress]').textContent = `Check stopped after ${checked} records: ${error.message}`; dialog.querySelector('button').textContent = 'Close'; } }
}

function attachmentFiles(value) {
    if (!value) return [];
    try { const files = JSON.parse(value); return Array.isArray(files) && files.every(f => typeof f.name === 'string' && typeof f.data === 'string') ? files : null; } catch { return null; }
}

function showAttachmentsDialog(value) {
    return new Promise(resolve => {
        const parsed = attachmentFiles(value);
        let files = parsed ? structuredClone(parsed) : [];
        let result = null, busy = false;
        const dialog = document.createElement('dialog'); dialog.className = 'acaciadb-dialog table-properties-dialog';
        dialog.innerHTML = `<form><div class="acaciadb-dialog-title"><span>Attachments</span><button type="button" data-cancel aria-label="Close">×</button></div><div class="acaciadb-dialog-body"><p>Up to 20 files, 5 MB each and 10 MB total. Files are stored in this database and downloaded using Save As.</p>${parsed === null ? '<p>Existing value is not an attachment bundle. Cancel to keep it, or add files and choose OK to replace it.</p>' : ''}<div data-files></div><label class="table-property-control">Add files<input type="file" multiple data-upload></label><p data-error role="alert"></p></div><div class="dialog-actions"><button type="button" data-cancel>Cancel</button><button type="submit" class="primary">OK</button></div></form>`;
        const render = () => {
            dialog.querySelector('[data-files]').innerHTML = files.length ? files.map((f, i) => `<div class="attachment-row"><span>${escapeHtml(f.name)} (${Number(f.size).toLocaleString()} bytes)</span><button type="button" data-download="${i}">Save As…</button><button type="button" data-remove="${i}">Remove</button></div>`).join('') : '<p>No attachments.</p>';
        };
        dialog.querySelector('[data-upload]').addEventListener('change', async event => {
            busy = true; dialog.querySelector('[type=submit]').disabled = true;
            const error = dialog.querySelector('[data-error]'); error.textContent = '';
            try {
                const selected = [...event.target.files];
                if (files.length + selected.length > 20 || selected.some(f => f.size > 5 * 1024 * 1024) || [...files, ...selected].reduce((sum, f) => sum + f.size, 0) > 10 * 1024 * 1024) throw new Error('Choose at most 20 files, 5 MB per file and 10 MB total.');
                const additions = [];
                for (const file of selected) {
                    const data = await new Promise((done, fail) => { const reader = new FileReader(); reader.onload = () => done(String(reader.result).split(',')[1]); reader.onerror = () => fail(new Error('Could not read ' + file.name)); reader.readAsDataURL(file); });
                    additions.push({ name: file.name, size: file.size, data });
                }
                files.push(...additions); render();
            } catch (failure) { error.textContent = failure.message; }
            finally { busy = false; event.target.value = ''; dialog.querySelector('[type=submit]').disabled = false; }
        });
        dialog.addEventListener('click', event => {
            if (event.target.closest('[data-cancel]')) dialog.close();
            const remove = event.target.closest('[data-remove]'); if (remove && !busy) { files.splice(Number(remove.dataset.remove), 1); render(); }
            const download = event.target.closest('[data-download]');
            if (download) {
                try {
                    const file = files[Number(download.dataset.download)];
                    const bytes = Uint8Array.from(atob(file.data), c => c.charCodeAt(0));
                    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
                    const link = document.createElement('a'); link.href = url; link.download = file.name; link.click(); setTimeout(() => URL.revokeObjectURL(url), 30000);
                } catch { dialog.querySelector('[data-error]').textContent = 'This attachment cannot be decoded.'; }
            }
        });
        dialog.querySelector('form').addEventListener('submit', event => { event.preventDefault(); if (!busy) { result = files.length ? JSON.stringify(files) : ''; dialog.close(); } });
        dialog.addEventListener('close', () => { dialog.remove(); resolve(result); }, { once: true });
        document.body.append(dialog); render(); showMovableModal(dialog);
    });
}

function safeHyperlink(value) {
    const text = String(value || '');
    const parts = text.split('#');
    const target = parts.length > 1 && parts[1] ? parts[1] : text;
    try { const url = new URL(target); return ['https:', 'http:', 'mailto:'].includes(url.protocol) ? { url: url.href, label: parts.length > 1 ? parts[0] || target : text } : null; } catch { return null; }
}

function installSubdatasheets(host, table, tableDef, rows) {
    host.subdatasheetObserver?.disconnect();
    const p = tableDef.structure.tableProperties || {};
    host.closest('[data-table-view]').dataset.readOnlyDisconnected = p.readOnlyWhenDisconnected === 'Yes' ? 'true' : 'false';
    if (!tableDef.structure.subdatasheet) return;
    const observer = new IntersectionObserver(entries => entries.forEach(entry => {
        if (entry.isIntersecting) { observer.unobserve(entry.target); entry.target.click(); }
    }), { root: host });
    host.subdatasheetObserver = observer;
    host.querySelectorAll(':scope > table > tbody > tr[data-row-index]').forEach(row => {
        const index = Number(row.dataset.rowIndex);
        const button = document.createElement('button'); button.type = 'button'; button.textContent = '+';
        button.className = 'subdatasheet-toggle'; button.title = 'Expand related records'; button.setAttribute('aria-expanded', 'false');
        row.querySelector('.row-head').prepend(button);
        let childRow = null, loading = false;
        const load = async (skip = 0) => {
            if (loading) return;
            loading = true;
            if (!childRow) {
                childRow = document.createElement('tr'); childRow.className = 'subdatasheet-row';
                const cell = document.createElement('td'); cell.colSpan = row.children.length;
                childRow.append(cell); row.after(childRow);
                ['click', 'dblclick', 'keydown', 'pointerdown', 'contextmenu', 'dragstart'].forEach(type => childRow.addEventListener(type, event => event.stopPropagation()));
            }
            button.textContent = '−'; button.setAttribute('aria-expanded', 'true');
            const cell = childRow.firstElementChild; cell.textContent = 'Loading related records…';
            try {
                const data = await tablePropertiesRequest({ action: 'subdatasheet', table, values: rows[index], skip });
                if (!childRow?.isConnected) return;
                cell.innerHTML = `<div class="subdatasheet-heading">${escapeHtml(data.table)} — ${data.total} related records (read only)</div><div class="subdatasheet-scroll"></div><div class="subdatasheet-paging"><button type="button" data-prev ${skip === 0 ? 'disabled' : ''}>Previous</button> ${data.total ? skip + 1 : 0}–${skip + data.rows.length} of ${data.total} <button type="button" data-next ${skip + data.rows.length >= data.total ? 'disabled' : ''}>Next</button></div>`;
                const scroll = cell.querySelector('.subdatasheet-scroll');
                const match = String(p.subdatasheetHeight || '0').match(/^\s*(\d+(?:\.\d+)?)\s*("|in|cm|px)?\s*$/);
                if (match && Number(match[1]) > 0) scroll.style.maxHeight = `${match[1]}${match[2] === '"' || !match[2] ? 'in' : match[2]}`;
                scroll.innerHTML = buildTableMarkup({ structure: { columns: data.columns } }, data.rows, { showInsertRow: false, emptyRows: 0 });
                scroll.querySelectorAll('button, .column-resizer, .row-height-resizer').forEach(el => el.remove());
                cell.querySelector('[data-prev]').onclick = () => load(Math.max(0, skip - 100));
                cell.querySelector('[data-next]').onclick = () => load(skip + 100);
            } catch (error) { if (cell.isConnected) cell.textContent = error.message; }
            finally { loading = false; }
        };
        button.addEventListener('click', event => {
            event.stopPropagation(); observer.unobserve(button);
            if (loading) return;
            if (childRow) { childRow.remove(); childRow = null; button.textContent = '+'; button.setAttribute('aria-expanded', 'false'); }
            else void load();
        });
        if (p.subdatasheetExpanded === 'Yes') observer.observe(button);
    });
}

function installSubdatasheets(host, table, tableDef, rows) {
    host.subdatasheetObserver?.disconnect();
    const p = tableDef.structure.tableProperties || {};
    host.closest('[data-table-view]').dataset.readOnlyDisconnected = p.readOnlyWhenDisconnected === 'Yes' ? 'true' : 'false';
    if (!tableDef.structure.subdatasheet) return;
    const observer = new IntersectionObserver(entries => entries.forEach(entry => {
        if (entry.isIntersecting) { observer.unobserve(entry.target); entry.target.click(); }
    }), { root: host });
    host.subdatasheetObserver = observer;
    host.querySelectorAll(':scope > table > tbody > tr[data-row-index]').forEach(row => {
        const index = Number(row.dataset.rowIndex);
        const button = document.createElement('button'); button.type = 'button'; button.textContent = '+';
        button.className = 'subdatasheet-toggle'; button.title = 'Expand related records'; button.setAttribute('aria-expanded', 'false');
        row.querySelector('.row-head').prepend(button);
        let childRow = null, loading = false;
        const load = async (skip = 0) => {
            if (loading) return;
            loading = true;
            if (!childRow) {
                childRow = document.createElement('tr'); childRow.className = 'subdatasheet-row';
                const cell = document.createElement('td'); cell.colSpan = row.children.length;
                childRow.append(cell); row.after(childRow);
                ['click', 'dblclick', 'keydown', 'pointerdown', 'contextmenu', 'dragstart'].forEach(type => childRow.addEventListener(type, event => event.stopPropagation()));
            }
            button.textContent = '−'; button.setAttribute('aria-expanded', 'true');
            const cell = childRow.firstElementChild; cell.textContent = 'Loading related records…';
            try {
                const data = await tablePropertiesRequest({ action: 'subdatasheet', table, values: rows[index], skip });
                if (!childRow?.isConnected) return;
                cell.innerHTML = `<div class="subdatasheet-heading">${escapeHtml(data.table)} — ${data.total} related records (read only)</div><div class="subdatasheet-scroll"></div><div class="subdatasheet-paging"><button type="button" data-prev ${skip === 0 ? 'disabled' : ''}>Previous</button> ${data.total ? skip + 1 : 0}–${skip + data.rows.length} of ${data.total} <button type="button" data-next ${skip + data.rows.length >= data.total ? 'disabled' : ''}>Next</button></div>`;
                const scroll = cell.querySelector('.subdatasheet-scroll');
                const match = String(p.subdatasheetHeight || '0').match(/^\s*(\d+(?:\.\d+)?)\s*("|in|cm|px)?\s*$/);
                if (match && Number(match[1]) > 0) scroll.style.maxHeight = `${match[1]}${match[2] === '"' || !match[2] ? 'in' : match[2]}`;
                scroll.innerHTML = buildTableMarkup({ structure: { columns: data.columns } }, data.rows, { showInsertRow: false, emptyRows: 0 });
                scroll.querySelectorAll('button, .column-resizer, .row-height-resizer').forEach(el => el.remove());
                cell.querySelector('[data-prev]').onclick = () => load(Math.max(0, skip - 100));
                cell.querySelector('[data-next]').onclick = () => load(skip + 100);
            } catch (error) { if (cell.isConnected) cell.textContent = error.message; }
            finally { loading = false; }
        };
        button.addEventListener('click', event => {
            event.stopPropagation(); observer.unobserve(button);
            if (loading) return;
            if (childRow) { childRow.remove(); childRow = null; button.textContent = '+'; button.setAttribute('aria-expanded', 'false'); }
            else void load();
        });
        if (p.subdatasheetExpanded === 'Yes') observer.observe(button);
    });
}

document.addEventListener('click', event => {
    const link = event.target.closest('[data-table-hyperlink]');
    if (!link) return;
    event.preventDefault();
    if (event.ctrlKey) { event.stopPropagation(); window.open(link.href, '_blank', 'noopener,noreferrer'); }
}, true);
