let activeCellEditor = null;
let rowMenu = null;

function rowClipboardKey(tableName) {
    return `acaciadbWeb.table.${tableName}.rowClipboard`;
}

function closeRowMenu() {
    rowMenu?.remove();
    rowMenu = null;
}

document.addEventListener('click', event => {
    if (rowMenu && !event.target.closest('.row-popup-menu') && !event.target.closest('[data-row-menu-target]')) {
        closeRowMenu();
    }
});

function positionActiveCellEditor() {
    if (!activeCellEditor) {
        return;
    }

    const { editor, cell } = activeCellEditor;
    if (!cell.isConnected) {
        closeActiveCellEditor(false);
        return;
    }

    const rect = cell.getBoundingClientRect();
    const isMultipleLookup = activeCellEditor.lookupMode === 'multiple';
    const editorWidth = isMultipleLookup ? Math.max(rect.width, 160) : rect.width;
    editor.style.left = `${Math.max(0, Math.min(rect.left, window.innerWidth - editorWidth - 8))}px`;
    editor.style.top = `${isMultipleLookup ? rect.bottom + 1 : rect.top}px`;
    editor.style.width = `${editorWidth}px`;
    editor.style.height = isMultipleLookup || activeCellEditor.htmlMode ? 'auto' : `${rect.height}px`;
}

function normalizeCellValue(value, type, column = {}) {
    value = enforceInputMask(value, column);
    let text = column.inputMask ? String(value ?? '') : String(value ?? '').trim();
    if (text === '' || text === '(New)') return '';
    if (/^(DECIMAL|NUMERIC|FLOAT|DOUBLE)\b/i.test(column.mysqlType || column.actualMysqlType || '')) {
        const cleaned = text.replace(/[$,]/g, '');
        if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(cleaned)) throw new Error('Enter a valid number.');
        return cleaned;
    }

    if (isYesNoColumn(type)) {
        return coerceYesNo(value) ? '1' : '0';
    }

    if (isNumericColumn(type)) {
        const cleaned = text.replace(/[$,]/g, '');
        const number = Number(cleaned);
        if (!Number.isFinite(number)) {
            throw new Error(`${type} fields must contain a valid number.`);
        }
        return type === 'Currency' ? number.toFixed(2) : String(Math.trunc(number));
    }

    if (isDateColumn(type)) {
        if (column.inputMask === '00/00/0000' && /^\d{2}\/\d{2}\/\d{4}$/.test(text)) {
            const [a, b, year] = text.split('/');
            const dayFirst = (column.inputMaskName || '').includes('DD/MM');
            text = `${year}-${dayFirst ? b : a}-${dayFirst ? a : b}`;
            const parsed = new Date(text + 'T00:00:00Z');
            if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text) throw new Error('Enter a valid calendar date.');
        }
        if (/^TIME\b/i.test(column.mysqlType || '') && /^\d{2}:\d{2}(?::\d{2})?$/.test(text)) return text;
        const date = new Date(text);
        if (Number.isNaN(date.getTime())) {
            throw new Error('Date/Time fields must contain a valid date.');
        }
        return text;
    }

    return text;
}

function dateInputValue(value) {
    const text = String(value || '').trim();
    if (!text) return '';
    const match = text.match(/^\d{4}-\d{2}-\d{2}/);
    if (match) return match[0];
    const date = new Date(text);
    if (Number.isNaN(date.getTime())) return text;
    return date.toISOString().slice(0, 10);
}

function showValidationDialog(message) {
    return showMessageDialog({
        title: 'Validation Error',
        message,
        confirmText: 'Edit'
    });
}

function showLargeTextEditorDialog({ title, value, htmlMode = false }) {
    return new Promise(resolve => {
        const dialog = document.createElement('dialog');
        dialog.className = 'acaciadb-dialog large-text-editor-dialog';
        dialog.innerHTML = `
            <form method="dialog">
                <div class="acaciadb-dialog-title">
                    <span>${escapeHtml(title)}</span>
                    <button type="button" data-long-text-cancel aria-label="Close"><i class="fas fa-times"></i></button>
                </div>
                <div class="acaciadb-dialog-body">
                    <label class="large-text-editor-field">
                        <span>${htmlMode ? 'HTML source' : 'Text'}</span>
                        <textarea data-long-text-input rows="18" spellcheck="true">${escapeHtml(value)}</textarea>
                    </label>
                    <p class="dialog-help large-text-editor-help">Use Ctrl+Enter to save. Press Escape to cancel.</p>
                </div>
                <div class="dialog-actions">
                    <button type="button" data-long-text-cancel>Cancel</button>
                    <button class="primary" type="submit">Save</button>
                </div>
            </form>
        `;

        document.body.appendChild(dialog);
        const textarea = dialog.querySelector('[data-long-text-input]');

        dialog.querySelectorAll('[data-long-text-cancel]').forEach(button => {
            button.addEventListener('click', () => dialog.close('cancel'));
        });
        dialog.querySelector('form').addEventListener('submit', event => {
            event.preventDefault();
            dialog.close('save');
        });
        textarea.addEventListener('keydown', event => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                dialog.querySelector('form').requestSubmit();
            }
        });
        dialog.addEventListener('cancel', event => {
            event.preventDefault();
            dialog.close('cancel');
        });
        dialog.addEventListener('close', () => {
            const result = dialog.returnValue === 'save' ? textarea.value : null;
            dialog.remove();
            resolve(result);
        }, { once: true });

        showMovableModal(dialog);
        textarea.focus();
        textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    });
}

function lookupOptionValue(option) {
    return typeof option === 'object' && option !== null ? String(option.key) : String(option);
}

function lookupOptionLabel(option) {
    return typeof option === 'object' && option !== null ? String(option.value) : String(option);
}

function createSingleLookupInput(lookup, current, editor) {
    const freeInput = lookup.kind === 'static' && lookup.limitToList === false;
    const input = document.createElement(freeInput ? 'input' : 'select');
    input.className = 'cell-edit-input';
    const options = lookup.source || [];
    if (freeInput) {
        input.type = 'text';
        const list = document.createElement('datalist');
        list.id = 'active-cell-lookup-values';
        list.innerHTML = options.map(option => `<option value="${escapeHtml(lookupOptionValue(option))}">${escapeHtml(lookupOptionLabel(option))}</option>`).join('');
        editor.appendChild(list);
        input.setAttribute('list', list.id);
        input.value = current;
    } else {
        input.innerHTML = `<option value=""></option>${options.map(option => {
            const value = lookupOptionValue(option);
            return `<option value="${escapeHtml(value)}" ${value === current ? 'selected' : ''}>${escapeHtml(lookupOptionLabel(option))}</option>`;
        }).join('')}`;
        if (current && !options.some(option => lookupOptionValue(option) === current)) {
            input.innerHTML += `<option value="${escapeHtml(current)}" selected>${escapeHtml(current)}</option>`;
        }
    }
    return input;
}

function editorValue(activeEditor, validateMask = false) {
    if (activeEditor.maskEditor) return activeEditor.maskEditor.value(validateMask);
    if (activeEditor.htmlMode) {
        return sanitizeHtmlText(activeEditor.input.innerHTML);
    }
    if (activeEditor.lookupMode === 'multiple') {
        return Array.from(activeEditor.editor.querySelectorAll('input[type="checkbox"]:checked'))
            .map(input => input.value)
            .join(',');
    }
    return activeEditor.input.type === 'checkbox' ? activeEditor.input.checked : activeEditor.input.value;
}

function closeActiveCellEditor(commit = true) {
    if (!activeCellEditor) {
        return true;
    }

    const {
        input,
        editor,
        cell,
        row,
        rowIndex,
        column,
        columnDef,
        type,
        originalValue,
        insertRow,
        onInsertEdit,
        onCancelInsert,
        onRowEdit,
        onCancelRowEdit,
        onClose
    } = activeCellEditor;
    let nextValue;
    try { nextValue = commit ? editorValue(activeCellEditor, true) : originalValue; }
    catch (error) { showValidationDialog(error.message); input.focus(); return false; }

    if (commit && (insertRow || String(nextValue ?? '') !== String(originalValue ?? ''))) {
        try {
            nextValue = normalizeCellValue(nextValue, type, columnDef);
            window.ExpressionBuilder.validateFields([columnDef], { ...(activeCellEditor.getFields?.() || row || {}), [column]: nextValue });
        } catch (error) {
            showValidationDialog(error.message);
            input.focus();
            return false;
        }
    }

    if (insertRow) {
        if (commit) {
            onInsertEdit?.(column, nextValue);
        } else {
            onCancelInsert?.(column, originalValue);
        }
    } else {
        if (commit) {
            if (String(nextValue ?? '') !== String(originalValue ?? '')) {
                onRowEdit?.(rowIndex, column, nextValue);
            }
            cell.outerHTML = tableCellMarkup(columnDef || { name: column, type }, nextValue);
        } else {
            onCancelRowEdit?.(rowIndex);
        }
    }

    cell.classList.remove('editing-cell');
    activeCellEditor.maskEditor?.destroy();
    editor.remove();
    activeCellEditor = null;
    onClose?.();
    return true;
}

function shouldKeepCellEditorOpen(target) {
    return Boolean(target?.closest?.('.cell-edit-control, .cell-edit-input, .lookup-checkbox-editor, .html-editor-toolbar, header, .create-menu, .more-fields-menu, [data-add-column], [data-add-column-button]'));
}

function enableEditableCells(container, rows, options = {}) {
    async function openCellEditor(cell) {
        if (!cell) {
            return false;
        }

        const row = cell.closest('tr');
        const isInsertRow = row?.hasAttribute('data-insert-row');
        const rowIndex = Number(row?.dataset.rowIndex);
        if (!isInsertRow && (!Number.isInteger(rowIndex) || !rows[rowIndex])) {
            return false;
        }

        if (!closeActiveCellEditor(true)) {
            return false;
        }

        const column = cell.dataset.column;
        const columnDefs = typeof options.columns === 'function' ? options.columns() : (options.columns || []);
        const columnDef = columnDefs.find(item => item.name === column) || { name: column, type: cell.dataset.type };
        if (window.acaciadbActiveTableController?.tableName && !navigator.onLine && content.querySelector('[data-table-view]')?.dataset.readOnlyDisconnected === 'true') {
            await showValidationDialog('This table is read only while disconnected.'); return false;
        }
        if (columnDef.acaciadbType === 'Calculated Field' || columnDef.calculatedJavascript) {
            return false;
        }
        const type = cell.dataset.type;
        const originalValue = isInsertRow
            ? (options.getInsertValue?.(column) ?? '')
            : rowIndex >= 0 && rows[rowIndex]
                ? rows[rowIndex][column]
                : isYesNoColumn(type)
                    ? (cell.querySelector('input[type="checkbox"]')?.checked ? '1' : '0')
                    : cell.textContent.trim();

        if ((columnDef.acaciadbType || columnDef.type) === 'Attachment') {
            const result = await showAttachmentsDialog(isInsertRow ? options.getInsertValue?.(column) : rows[rowIndex]?.[column]);
            if (result === null) return false;
            try {
                // Upgrade legacy VARCHAR attachment columns only when saving an attachment edit.
                if (!/^(?:LONGTEXT|JSON)$/i.test(columnDef.actualMysqlType || columnDef.mysqlType || '')) {
                    await postSchemaAction({ action: 'setColumnType', table: window.acaciadbActiveTableController.tableName, column, acaciadbType: 'Attachment' });
                    columnDef.mysqlType = columnDef.actualMysqlType = 'LONGTEXT';
                }
                if (isInsertRow) options.onInsertEdit?.(column, result);
                else { options.onRowEdit?.(rowIndex, column, result); cell.outerHTML = tableCellMarkup(columnDef, result); }
                options.onClose?.();
            } catch (error) { await showValidationDialog(error.message); }
            return true;
        }
        if (isLargeTextColumn(columnDef)) {
            const label = columnDef.label || columnDef.friendlyName || columnDef.name || column;
            const editValue = isInsertRow || originalValue === '(New)' ? '' : String(originalValue ?? '');
            const htmlMode = isHtmlTextColumn(columnDef.acaciadbType || columnDef.type);
            const result = await showLargeTextEditorDialog({
                title: `Edit ${label}`,
                value: editValue,
                htmlMode
            });

            if (result === null) {
                return false;
            }

            let nextValue;
            try {
                nextValue = normalizeCellValue(htmlMode ? sanitizeHtmlText(result) : result, type, columnDef);
                window.ExpressionBuilder.validateFields([columnDef], {
                    ...(isInsertRow ? Object.fromEntries(columnDefs.map(field => [field.name, options.getInsertValue?.(field.name) ?? ''])) : rows[rowIndex]),
                    [column]: nextValue
                });
            } catch (error) {
                await showValidationDialog(error.message);
                return false;
            }
            if (isInsertRow) {
                options.onInsertEdit?.(column, nextValue);
            } else {
                options.onRowEdit?.(rowIndex, column, nextValue);
                if (cell.isConnected) {
                    cell.outerHTML = tableCellMarkup(columnDef, nextValue);
                }
            }
            options.onClose?.();
            return true;
        }

        const editor = document.createElement('div');
        let input = document.createElement('input');

        editor.className = `cell-edit-control ${isDateColumn(type) ? 'date-editor' : ''} ${isHtmlTextColumn(type) ? 'html-text-control' : ''}`;
        if (isHtmlTextColumn(type)) {
            input = document.createElement('div');
            input.className = 'cell-edit-input html-text-editor';
            input.contentEditable = 'true';
            input.innerHTML = sanitizeHtmlText(isInsertRow || originalValue === '(New)' ? '' : originalValue);
            const toolbar = document.createElement('div');
            toolbar.className = 'html-editor-toolbar';
            toolbar.innerHTML = `
                <button type="button" data-html-command="bold" title="Bold"><i class="fas fa-bold"></i></button>
                <button type="button" data-html-command="italic" title="Italic"><i class="fas fa-italic"></i></button>
                <button type="button" data-html-command="underline" title="Underline"><i class="fas fa-underline"></i></button>
            `;
            toolbar.addEventListener('mousedown', toolbarEvent => toolbarEvent.preventDefault());
            toolbar.addEventListener('click', toolbarEvent => {
                const button = toolbarEvent.target.closest('[data-html-command]');
                if (!button) return;
                document.execCommand(button.dataset.htmlCommand, false, null);
                input.focus();
            });
            editor.appendChild(toolbar);
        } else if (columnDef.lookup?.mode === 'single') {
            const current = isInsertRow || originalValue === '(New)' ? '' : String(originalValue ?? '');
            input = createSingleLookupInput(columnDef.lookup, current, editor);
        } else if (columnDef.lookup?.mode === 'multiple') {
            input = document.createElement('input');
            input.type = 'hidden';
            input.className = 'cell-edit-input';
            const selected = new Set(String(isInsertRow || originalValue === '(New)' ? '' : originalValue ?? '').split(',').map(item => item.trim()).filter(Boolean));
            const box = document.createElement('div');
            box.className = 'lookup-checkbox-editor';
            box.innerHTML = (columnDef.lookup.source || []).map(option => {
                const value = lookupOptionValue(option);
                return `<label><input type="checkbox" value="${escapeHtml(value)}" ${selected.has(value) ? 'checked' : ''}> <span>${escapeHtml(lookupOptionLabel(option))}</span></label>`;
            }).join('');
            box.addEventListener('click', event => event.stopPropagation());
            editor.appendChild(box);
        } else if (isYesNoColumn(type)) {
            input.type = 'checkbox';
            input.className = 'cell-edit-input';
            input.checked = isInsertRow ? false : coerceYesNo(originalValue);
        } else {
            const sqlTemporal = (columnDef.mysqlType || '').toUpperCase();
            input.type = columnDef.inputMask === 'Password' ? 'password' : isDateColumn(type) && !columnDef.inputMask ? (sqlTemporal === 'DATE' ? 'date' : sqlTemporal === 'TIME' ? 'time' : 'datetime-local') : 'text';
            if (input.type === 'time' || input.type === 'datetime-local') input.step = '1';
            input.className = 'cell-edit-input';
            const editValue = isInsertRow || originalValue === '(New)' ? '' : originalValue;
            input.value = isDateColumn(type) && !columnDef.inputMask ? String(editValue || '').replace(' ', 'T') : editValue;
            if (columnDef.inputMask && columnDef.inputMask !== 'Password') {
                input.placeholder = formatInputMaskPreview('', columnDef.inputMask, columnDef.inputMaskPlaceholder || '_');
                input.title = `Input mask: ${columnDef.inputMask}`;
            }
        }
        editor.appendChild(input);
        const maskEditor = attachInputMaskEditor(input, columnDef);

        cell.classList.add('editing-cell');
        document.body.appendChild(editor);
        activeCellEditor = {
            maskEditor,
            editor,
            input,
            cell,
            row: isInsertRow ? null : rows[rowIndex],
            rowIndex: isInsertRow ? null : rowIndex,
            column,
            columnDef,
            getFields: () => isInsertRow
                ? Object.fromEntries(columnDefs.map(field => [field.name, options.getInsertValue?.(field.name) ?? '']))
                : rows[rowIndex],
            type,
            originalValue,
            insertRow: isInsertRow,
            onInsertEdit: options.onInsertEdit,
            onCancelInsert: options.onCancelInsert,
            onRowEdit: options.onRowEdit,
            onCancelRowEdit: options.onCancelRowEdit,
            onClose: options.onClose,
            htmlMode: isHtmlTextColumn(type),
            lookupMode: columnDef.lookup?.mode || ''
        };
        positionActiveCellEditor();

        input.focus();
        input.select?.();

        input.addEventListener('keydown', async keyEvent => {
            if (keyEvent.key === 'Enter') {
                if (isHtmlTextColumn(type) && !keyEvent.ctrlKey && !keyEvent.metaKey) {
                    return;
                }
                keyEvent.preventDefault();
                closeActiveCellEditor(true);
            }

            if (keyEvent.key === 'Escape') {
                keyEvent.preventDefault();
                closeActiveCellEditor(false);
            }

            if (keyEvent.key === 'Tab') {
                keyEvent.preventDefault();
                if (closeActiveCellEditor(true)) {
                    await options.onNavigateFromEditor?.(keyEvent.key, keyEvent.shiftKey);
                }
            }
        });

        return true;
    }

    container.addEventListener('dblclick', event => {
        const cell = event.target.closest('td[data-column]');
        if (cell) {
            options.onSelectCell?.(cell);
            void openCellEditor(cell);
        }
    });

    container.addEventListener('acaciadb-edit-cell', event => {
        void openCellEditor(event.detail?.cell);
    });
}
