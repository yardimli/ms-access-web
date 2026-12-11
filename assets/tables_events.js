const TABLE_EVENT_LABELS = { 'before-change': 'Before Change', 'before-delete': 'Before Delete', 'after-insert': 'After Insert', 'after-update': 'After Update', 'after-delete': 'After Delete' };

async function tableEventRequest(request) {
    const response = await fetch('api/table_events.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request) });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(data.error || 'Table event request failed.');
    return data;
}

async function showTableEventDialog({ table, event }) {
    const catalog = await tableEventRequest({ action: 'get', table, event });
    const definition = catalog.definition;
    return new Promise(resolve => {
        const dialog = document.createElement('dialog');
        dialog.className = 'acaciadb-dialog table-properties-dialog table-event-dialog';
        const initialCode = definition.javascript || '';
        dialog.innerHTML = `<form><div class="acaciadb-dialog-title"><span>${escapeHtml(TABLE_EVENT_LABELS[event])}: ${escapeHtml(table)}</span><button type="button" data-close aria-label="Close">×</button></div>
            <div class="acaciadb-dialog-body">
                <label class="table-property-control"><span>What should happen?</span><textarea name="prompt" rows="4" maxlength="8000" placeholder="Describe what you want in plain language…">${escapeHtml(definition.prompt || '')}</textarea></label>
                <div class="table-ai-actions"><p>AI uses your table fields to generate the code.</p><div class="table-ai-buttons"><button type="button" class="table-generate-button" data-generate>Generate JavaScript</button><button type="button" class="script-help-button" data-script-help>Help</button></div></div>
                <label class="table-property-control"><span>Resulting JavaScript</span><textarea name="javascript" rows="12" spellcheck="false" style="font-family:monospace" placeholder="Generated JavaScript will appear here.">${escapeHtml(initialCode)}</textarea></label>
                <label class="table-property-check"><input type="checkbox" name="enabled" ${definition.enabled ? 'checked' : ''}><span>Enable this event</span></label>
                <pre data-result role="status" style="white-space:pre-wrap"></pre>
            </div><div class="dialog-actions"><button type="button" data-close>Cancel</button><button type="submit" class="primary">Save Event</button></div></form>`;
        document.body.append(dialog);
        const form = dialog.querySelector('form');
        const result = dialog.querySelector('[data-result]');
        let busy = false;
        let saved = false;
        const act = async action => {
            if (busy) return;
            busy = true;
            dialog.querySelectorAll('button').forEach(button => button.disabled = true);
            result.textContent = action === 'generate' ? 'Generating JavaScript…' : 'Checking…';
            try {
                if (action === 'generate') {
                    if (!form.elements.prompt.value.trim()) throw new Error('Describe what the event should do first.');
                    const response = await fetch('api/expression.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ purpose: 'table-event', tableName: table, eventName: event, expression: form.elements.prompt.value, interpretNatural: true }) });
                    const data = await response.json();
                    if (!response.ok || !data.ok) throw new Error(data.error || 'Generation failed.');
                    form.elements.javascript.value = data.javascript;
                    result.textContent = 'Draft generated. Enable and save the event when ready.\n' + (data.notes || '');
                } else {
                    await tableEventRequest({ action: 'save', table, event, definition: { enabled: form.elements.enabled.checked, javascript: form.elements.javascript.value, prompt: form.elements.prompt.value } });
                    saved = true; dialog.close();
                }
            } catch (error) { result.textContent = error.message; }
            finally { busy = false; dialog.querySelectorAll('button').forEach(button => button.disabled = false); }
        };
        form.addEventListener('submit', e => { e.preventDefault(); void act('save'); });
        dialog.addEventListener('click', e => {
            if (e.target.closest('[data-close]') && !busy) dialog.close();
            if (e.target.closest('[data-generate]')) void act('generate');
        });
        dialog.addEventListener('cancel', e => { if (busy) e.preventDefault(); });
        dialog.addEventListener('close', () => { dialog.remove(); resolve(saved); }, { once: true });
        showMovableModal(dialog);
    });
}
