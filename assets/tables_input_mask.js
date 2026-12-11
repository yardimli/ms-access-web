const acaciadbInputMaskPresets = [
    { name: 'Custom', mask: '', example: '' },
    { name: 'Phone Number', mask: '(999) 000-0000', example: '(206) 555-1212' },
    { name: 'US Phone with Country Code', mask: '+\\1 (000) 000-0000', example: '+1 (206) 555-1212' },
    { name: 'Social Security Number', mask: '000-00-0000', example: '831-86-7180' },
    { name: 'Zip Code', mask: '00000-9999', example: '98052-6399' },
    { name: 'US ZIP (5 digits)', mask: '00000', example: '98052' },
    { name: 'Canadian Postal Code', mask: '>L0L 0L0', example: 'K1A 0B1' },
    { name: 'Date (MM/DD/YYYY)', mask: '00/00/0000', example: '10/17/2026' },
    { name: 'Date (DD/MM/YYYY)', mask: '00/00/0000', example: '17/10/2026' },
    { name: 'Date (YYYY-MM-DD)', mask: '0000-00-00', example: '2026-10-17' },
    { name: 'Short Time (24-hour)', mask: '00:00', example: '13:12' },
    { name: 'PIN (4 digits)', mask: '0000', example: '1234' },
    { name: 'Product Code', mask: '>LLL-0000', example: 'ABC-1234' },
    { name: 'Extension', mask: '99999', example: '63215' },
    { name: 'Password', mask: 'Password', example: '********' },
    { name: 'Long Time', mask: '00:00:00', example: '13:12:00' }
];

function formatInputMaskPreview(value, mask, placeholder = '_') {
    if (!mask) return String(value || '');
    if (mask === 'Password') return '*'.repeat(String(value || '').length);
    const source = [...String(value || '').replace(/[^A-Za-z0-9]/g, '')];
    let sourceIndex = 0;
    let caseMode = '';
    let escaped = false;
    const output = [];
    const matchesToken = (token, character) => {
        if (['0', '9', '#'].includes(token)) return /[0-9]/.test(character);
        if (['L', '?'].includes(token)) return /[A-Za-z]/.test(character);
        if (['A', 'a'].includes(token)) return /[A-Za-z0-9]/.test(character);
        return true;
    };

    for (const token of mask) {
        if (escaped) {
            output.push(token);
            escaped = false;
            continue;
        }
        if (token === '\\') {
            escaped = true;
            continue;
        }
        if (token === '>') {
            caseMode = 'upper';
            continue;
        }
        if (token === '<') {
            caseMode = 'lower';
            continue;
        }
        if (token === '!') continue;
        if (!['0', '9', '#', 'L', '?', 'A', 'a', '&', 'C'].includes(token)) {
            output.push(token);
            continue;
        }
        let character = '';
        while (sourceIndex < source.length && !matchesToken(token, source[sourceIndex])) sourceIndex += 1;
        if (sourceIndex < source.length) character = source[sourceIndex++];
        if (caseMode === 'upper') character = character.toUpperCase();
        if (caseMode === 'lower') character = character.toLowerCase();
        output.push(character || placeholder);
    }
    return output.join('');
}

function enforceInputMask(value, column = {}) {
    const mask = column.inputMask || '';
    if (value === null || value === undefined || value === '' || !mask || mask === 'Password') return value;
    let canonical = null;
    const temporal = ['Date/Time', 'Date & Time'].includes(column.type);
    const date = temporal && String(value).match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}:\d{2})(?::(\d{2}))?)?$/);
    if (date) {
        const parsed = new Date(`${date[1]}-${date[2]}-${date[3]}T00:00:00Z`);
        if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== `${date[1]}-${date[2]}-${date[3]}`) throw new Error('Enter a valid calendar date.');
        canonical = value;
        if (mask === '00/00/0000') value = (column.inputMaskName || '').includes('DD/MM') ? `${date[3]}/${date[2]}/${date[1]}` : `${date[2]}/${date[3]}/${date[1]}`;
        else if (mask === '0000-00-00') value = `${date[1]}-${date[2]}-${date[3]}`;
        else if (mask === '00:00' || mask === '00:00:00') value = (date[4] || '00:00') + (mask === '00:00:00' ? ':' + (date[5] || '00') : '');
        else canonical = null;
    }
    if (mask.length > 256 || String(value).length > 4096) throw new Error('Input mask or value is too long.');
    const tokens = []; let mode = '', escaped = false;
    for (const char of mask) {
        if (char === '\\' && !escaped) { escaped = true; continue; }
        if (!escaped && ['>', '<'].includes(char)) { mode = char; continue; }
        if (!escaped && char === '!') continue;
        tokens.push({ char, slot: !escaped && '09#L?Aa&C'.includes(char), mode }); escaped = false;
    }
    const input = [...String(value)], failed = new Set();
    function walk(ti, vi) {
        const key = `${ti}:${vi}`;
        if (failed.has(key)) return null;
        if (ti === tokens.length) return vi === input.length ? ['', ''] : null;
        const { char, slot, mode } = tokens[ti];
        if (!slot) {
            let next = input[vi] === char ? walk(ti + 1, vi + 1) : null;
            next ??= walk(ti + 1, vi);
            if (next) return [char + next[0], next[1]];
        } else {
            let value = input[vi] || '';
            const pattern = { '0': /^[0-9]$/, '9': /^[0-9 ]$/, '#': /^[0-9 +\-]$/, L: /^[A-Za-z]$/, '?': /^[A-Za-z]$/, A: /^[A-Za-z0-9]$/, a: /^[A-Za-z0-9]$/ }[char] || /^.$/su;
            if (value && pattern.test(value)) {
                const next = walk(ti + 1, vi + 1);
                if (next) { value = mode === '>' ? value.toUpperCase() : mode === '<' ? value.toLowerCase() : value; return [value + next[0], value + next[1]]; }
            }
            if ('9#?aC'.includes(char)) { const next = walk(ti + 1, vi); if (next) return next; }
        }
        failed.add(key); return null;
    }
    const result = walk(0, 0);
    if (!result) throw new Error(`${column.label || column.name || 'Value'} must match input mask ${mask}.`);
    return canonical ?? result[!temporal && column.inputMaskStoreSymbols === false ? 1 : 0];
}

// Translate Access tokens rather than exposing IMask's different token syntax.
function inputMaskEditorOptions(column) {
    let mask = '', mode = '', escaped = false, index = 0;
    const definitions = {};
    for (const token of column.inputMask) {
        if (!escaped && token === '\\') { escaped = true; continue; }
        if (!escaped && ['>', '<'].includes(token)) { mode = token; continue; }
        if (!escaped && token === '!') continue;
        if (!escaped && '09#L?Aa&C'.includes(token)) {
            const key = String.fromCharCode(0xE000 + index++);
            const caseMode = mode;
            definitions[key] = {
                mask: { '0': /[0-9]/, '9': /[0-9 ]/, '#': /[0-9 +\-]/, L: /[A-Za-z]/, '?': /[A-Za-z]/, A: /[A-Za-z0-9]/, a: /[A-Za-z0-9]/ }[token] || /[^\r\n]/u,
                prepareChar: value => caseMode === '>' ? value.toUpperCase() : caseMode === '<' ? value.toLowerCase() : value
            };
            // Show optional positions too. Completion is checked by our Access
            // validator, which can leave these slots empty.
            mask += key;
        } else mask += `\\${token}`;
        escaped = false;
    }
    return { mask, definitions, lazy: false, placeholderChar: column.inputMaskPlaceholder || '_', overwrite: 'shift' };
}

function attachInputMaskEditor(input, column, { preserveOriginal = true } = {}) {
    if (!column.inputMask || column.inputMask === 'Password' || input.type !== 'text') return null;
    const original = input.value;
    let mask = null, edited = false;
    input.title = `Input mask: ${column.inputMask}`;
    input.setAttribute('aria-description', `Enter a value using mask ${column.inputMask}`);
    input.placeholder = formatInputMaskPreview('', column.inputMask, column.inputMaskPlaceholder || '_');
    function start(value) {
        input.value = value;
        mask = IMask(input, inputMaskEditorOptions(column));
        mask.on('accept', () => { edited = true; });
    }
    let initial = original;
    let legacy = false;
    try {
        enforceInputMask(original, column);
        if (['Date/Time', 'Date & Time'].includes(column.type)) {
            const date = original.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}:\d{2})(?::(\d{2}))?)?/);
            if (date && column.inputMask === '00/00/0000') initial = (column.inputMaskName || '').includes('DD/MM') ? `${date[3]}/${date[2]}/${date[1]}` : `${date[2]}/${date[3]}/${date[1]}`;
            else if (date && column.inputMask.startsWith('00:00')) initial = (date[4] || '00:00') + (column.inputMask === '00:00:00' ? ':' + (date[5] || '00') : '');
            else if (date && column.inputMask === '0000-00-00') initial = original.slice(0, 10);
        }
    } catch { legacy = preserveOriginal && original !== ''; }
    // Do not silently filter historical values merely by opening their editor.
    if (!legacy) start(initial);
    function beforeInput() {
        edited = true;
        if (!mask) { start(''); input.setSelectionRange(0, 0); }
    }
    input.addEventListener('beforeinput', beforeInput);
    return {
        value(validate = true) {
            if (preserveOriginal && !edited) return original;
            if (!mask) return input.value;
            if (!mask.unmaskedValue) return '';
            return validate ? enforceInputMask(mask.unmaskedValue, column) : mask.value;
        },
        destroy() { input.removeEventListener('beforeinput', beforeInput); mask?.destroy(); }
    };
}

function showInputMaskHelpDialog() {
    const rows = [
        ['0', 'Numbers 0 to 9 required; plus and minus signs not allowed.', '&', 'Character or space required.'],
        ['9', 'Numbers 0 to 9 optional.', 'C', 'Character or space optional.'],
        ['#', 'Number, space, plus or minus sign optional.', '<', 'Converts the following characters to lowercase.'],
        ['. , : ; - /', 'Decimal point, thousands, date, and time separators.', '>', 'Converts the following characters to uppercase.'],
        ['A', 'Letter or number required.', '!', 'Displays characters from right to left, rather than left to right.'],
        ['a', 'Letter or number optional.', '\\', 'Displays the following input mask character. For example, \\* would display *.'],
        ['L', 'Letters A to Z required.', 'Password', 'Displays an asterisk (*) for each character you type.'],
        ['?', 'Letter or number optional.', '', '']
    ];
    const dialog = document.createElement('dialog');
    dialog.className = 'acaciadb-dialog input-mask-help-dialog';
    dialog.innerHTML = `<form method="dialog"><div class="acaciadb-dialog-title"><span><i class="fas fa-question-circle"></i> Input Mask Characters</span><button type="button" data-mask-help-close aria-label="Close"><i class="fas fa-times"></i></button></div>
        <div class="input-mask-help-body"><p>Use these characters to control which values can be entered and how they are displayed.</p>
        <div class="input-mask-help-table-wrap"><table><thead><tr><th>Character</th><th>Description</th><th>Character</th><th>Description</th></tr></thead><tbody>
        ${rows.map(row => `<tr>${row.map((cell, index) => `<td class="${index % 2 === 0 ? 'mask-character' : ''}">${escapeHtml(cell)}</td>`).join('')}</tr>`).join('')}
        </tbody></table></div></div><div class="dialog-actions"><button class="primary" type="submit">OK</button></div></form>`;
    document.body.appendChild(dialog);
    dialog.querySelector('[data-mask-help-close]').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    showMovableModal(dialog);
}

window.AcaciaDBInputMaskWizard = {
    open(options = {}) {
        return new Promise(resolve => {
            const existingMask = String(options.mask || '');
            const matchedPreset = acaciadbInputMaskPresets.find(preset => preset.mask === existingMask && preset.name === options.name)
                || acaciadbInputMaskPresets.find(preset => preset.mask === existingMask);
            const state = {
                step: 0,
                selectedPreset: matchedPreset?.name || 'Custom',
                name: options.name || matchedPreset?.name || (existingMask ? 'Custom' : acaciadbInputMaskPresets[0].name),
                mask: existingMask || matchedPreset?.mask || acaciadbInputMaskPresets[0].mask,
                placeholder: options.placeholder ?? '_',
                storeSymbols: options.storeSymbols !== false,
                tryValue: ''
            };
            let result = null;
            let tryEditor = null;
            const dialog = document.createElement('dialog');
            dialog.className = 'acaciadb-dialog input-mask-wizard-dialog';
            document.body.appendChild(dialog);

            const preview = () => formatInputMaskPreview(state.tryValue, state.mask, state.placeholder);
            const finish = value => {
                result = value;
                dialog.close(value ? 'finish' : 'cancel');
            };

            function tryBox() {
                return `<div class="input-mask-try"><label for="mask-try-value">Try It:</label><input id="mask-try-value" data-mask-try value="${escapeHtml(state.tryValue)}" autocomplete="off">
                    ${state.step === 0 ? `<label for="mask-pattern">Mask:</label><input id="mask-pattern" data-mask-pattern value="${escapeHtml(state.mask)}" spellcheck="false" autocomplete="off">` : ''}
                    <output data-mask-preview aria-live="polite">${escapeHtml(preview())}</output></div>`;
            }

            function stepBody() {
                if (state.step === 0) {
                    return `<div class="input-mask-copy"><p>Which input mask matches how you want data to look?</p><p>Choose a preset or start with Custom, then edit the Mask below Try It.<br>Use Try It to preview your mask, or Help to see the mask characters.</p></div>
                        <div class="input-mask-list-head"><span>Input Mask:</span><span>Data Look:</span></div>
                        <div class="input-mask-list" role="listbox" aria-label="Input mask presets">${acaciadbInputMaskPresets.map(preset => `<button type="button" role="option" aria-selected="${preset.name === state.selectedPreset}" class="${preset.name === state.selectedPreset ? 'selected' : ''}" data-mask-preset="${escapeHtml(preset.name)}"><span>${escapeHtml(preset.name)}</span><span>${escapeHtml(preset.example)}</span></button>`).join('')}</div>
                        ${tryBox()}`;
                }
                if (state.step === 1) {
                    return `<div class="input-mask-copy"><p>Do you want to change the input mask?</p></div>
                        <div class="input-mask-form">
                            <label><span>Input Mask Name:</span><input data-mask-name value="${escapeHtml(state.name)}"></label>
                            <label><span>Input Mask:</span><input data-mask-pattern value="${escapeHtml(state.mask)}" spellcheck="false"></label>
                            <p>What placeholder character do you want the field to display?</p>
                            <p>Placeholders are replaced as you enter data into the field.</p>
                            <label><span>Placeholder character:</span><select data-mask-placeholder>${['_', '#', '•', ' '].map(item => `<option value="${escapeHtml(item)}" ${item === state.placeholder ? 'selected' : ''}>${item === ' ' ? '(space)' : escapeHtml(item)}</option>`).join('')}</select></label>
                        </div>${tryBox()}`;
                }
                if (state.step === 2) {
                    const withSymbols = formatInputMaskPreview('4287262103', state.mask, '').replace(/_/g, '');
                    const withoutSymbols = '4287262103';
                    return `<div class="input-mask-copy"><p>How do you want to store the data?</p></div>
                        <div class="input-mask-storage">
                            <label><input type="radio" name="maskStorage" value="with" ${state.storeSymbols ? 'checked' : ''}><span>With the symbols in the mask, like this:<strong>${escapeHtml(withSymbols)}</strong></span></label>
                            <label><input type="radio" name="maskStorage" value="without" ${!state.storeSymbols ? 'checked' : ''}><span>Without the symbols in the mask, like this:<strong>${escapeHtml(withoutSymbols)}</strong></span></label>
                        </div>`;
                }
                return `<div class="input-mask-finish"><div class="input-mask-finish-art"><i class="fas fa-flag-checkered"></i></div><div><p>That's all the information the wizard needs to create your input mask.</p><dl><dt>Name</dt><dd>${escapeHtml(state.name)}</dd><dt>Mask</dt><dd>${escapeHtml(state.mask)}</dd><dt>Store symbols</dt><dd>${state.storeSymbols ? 'Yes' : 'No'}</dd></dl></div></div>`;
            }

            function render() {
                tryEditor?.destroy();
                dialog.innerHTML = `<form method="dialog"><div class="acaciadb-dialog-title"><span>Input Mask Wizard</span><button type="button" data-mask-cancel aria-label="Close"><i class="fas fa-times"></i></button></div>
                    <div class="input-mask-wizard-body">${stepBody()}</div>
                    <div class="input-mask-wizard-footer">
                        <div class="input-mask-footer-tools"><button type="button" data-mask-help><i class="fas fa-question-circle"></i> Help</button>${state.step === 0 ? '<button type="button" data-mask-edit-list>Edit List</button>' : ''}</div>
                        <div><button type="button" data-mask-cancel>Cancel</button><button type="button" data-mask-back ${state.step === 0 ? 'disabled' : ''}>&lt; Back</button><button type="button" data-mask-next ${state.step === 3 ? 'disabled' : ''}>Next &gt;</button><button class="primary" type="button" data-mask-finish>Finish</button></div>
                    </div></form>`;

                dialog.querySelectorAll('[data-mask-cancel]').forEach(button => button.addEventListener('click', () => finish(null), { once: true }));
                dialog.querySelector('[data-mask-help]')?.addEventListener('click', showInputMaskHelpDialog);
                dialog.querySelector('[data-mask-back]')?.addEventListener('click', () => { state.step = Math.max(0, state.step - 1); render(); });
                dialog.querySelector('[data-mask-next]')?.addEventListener('click', () => { state.step = Math.min(3, state.step + 1); render(); });
                dialog.querySelector('[data-mask-edit-list]')?.addEventListener('click', () => { state.step = 1; render(); });
                dialog.querySelector('[data-mask-finish]')?.addEventListener('click', () => finish({
                    name: state.name || 'Custom', mask: state.mask, placeholder: state.placeholder, storeSymbols: state.storeSymbols
                }));
                dialog.querySelectorAll('[data-mask-preset]').forEach(button => button.addEventListener('click', () => {
                    const preset = acaciadbInputMaskPresets.find(item => item.name === button.dataset.maskPreset);
                    if (!preset) return;
                    state.name = preset.name;
                    state.selectedPreset = preset.name;
                    state.mask = preset.mask;
                    render();
                }));
                function bindTryEditor() {
                    tryEditor?.destroy();
                    const input = dialog.querySelector('[data-mask-try]');
                    if (!input) return;
                    input.value = state.tryValue;
                    input.type = state.mask === 'Password' ? 'password' : 'text';
                    tryEditor = attachInputMaskEditor(input, { inputMask: state.mask, inputMaskPlaceholder: state.placeholder }, { preserveOriginal: false });
                }
                bindTryEditor();
                dialog.querySelector('[data-mask-name]')?.addEventListener('input', event => { state.name = event.target.value; });
                dialog.querySelector('[data-mask-pattern]')?.addEventListener('input', event => {
                    state.mask = event.target.value;
                    bindTryEditor();
                    state.selectedPreset = 'Custom';
                    state.name = 'Custom';
                    const nameInput = dialog.querySelector('[data-mask-name]');
                    if (nameInput) nameInput.value = state.name;
                    dialog.querySelectorAll('[data-mask-preset]').forEach(button => {
                        const selected = button.dataset.maskPreset === 'Custom';
                        button.classList.toggle('selected', selected);
                        button.setAttribute('aria-selected', String(selected));
                    });
                    const output = dialog.querySelector('[data-mask-preview]');
                    if (output) output.textContent = preview();
                });
                dialog.querySelector('[data-mask-placeholder]')?.addEventListener('change', event => { state.placeholder = event.target.value; render(); });
                dialog.querySelectorAll('input[name="maskStorage"]').forEach(input => input.addEventListener('change', () => { state.storeSymbols = input.value === 'with'; }));
                dialog.querySelector('[data-mask-try]')?.addEventListener('input', event => {
                    state.tryValue = tryEditor ? tryEditor.value(false) : event.target.value;
                    const output = dialog.querySelector('[data-mask-preview]');
                    if (output) output.textContent = preview();
                });
            }

            dialog.addEventListener('cancel', event => { event.preventDefault(); finish(null); });
            dialog.addEventListener('close', () => { tryEditor?.destroy(); dialog.remove(); resolve(result); }, { once: true });
            render();
            showMovableModal(dialog);
        });
    }
};
