function configureHtmlEditorDialog(dialog, input, field) {
    dialog.className = 'acaciadb-dialog cell-edit-control html-editor-dialog';
    dialog.setAttribute('aria-label', `Edit HTML: ${field}`);
    input.setAttribute('role', 'textbox'); input.setAttribute('aria-multiline', 'true'); input.setAttribute('aria-label', field);
    const commands = [['bold','Bold'], ['italic','Italic'], ['underline','Underline'], ['justifyLeft','Align left'], ['justifyCenter','Align center'], ['justifyRight','Align right'], ['insertUnorderedList','Bullets'], ['insertOrderedList','Numbering'], ['indent','Indent'], ['outdent','Outdent'], ['removeFormat','Clear formatting']];
    dialog.innerHTML = `<div class="acaciadb-dialog-title"><span>Edit HTML: ${escapeHtml(field)}</span><button type="button" data-html-cancel aria-label="Close">×</button></div>
        <div class="html-editor-toolbar" role="toolbar" aria-label="Text formatting">
        <label>Font <select data-html-font>${['Calibri','Arial','Georgia','Times New Roman','Verdana','Courier New'].map(font => `<option>${font}</option>`).join('')}</select></label>
        <label>Size <select data-html-size>${[8,9,10,11,12,14,16,18,24,36,48,72].map(size => `<option ${size === 11 ? 'selected' : ''}>${size}</option>`).join('')}</select></label>
        ${commands.map(([command, label]) => `<button type="button" data-html-command="${command}" title="${label}">${label}</button>`).join('')}
        <label>Text color <input type="color" data-html-color="foreColor" value="#000000"></label>
        <label>Highlight <input type="color" data-html-color="hiliteColor" value="#ffff00"></label>
        </div><div class="dialog-actions"><button type="button" data-html-cancel>Cancel</button><button type="button" class="primary" data-html-save>Apply</button></div>`;
    let range = null;
    const remember = () => {
        const selection = getSelection();
        if (selection.rangeCount && input.contains(selection.anchorNode)) range = selection.getRangeAt(0).cloneRange();
        dialog.querySelectorAll('[data-html-command]').forEach(button => {
            const pressed = document.queryCommandState(button.dataset.htmlCommand);
            button.classList.toggle('active', pressed); button.setAttribute('aria-pressed', String(pressed));
        });
    };
    input.addEventListener('keyup', remember); input.addEventListener('mouseup', remember); input.addEventListener('input', remember);
    const run = (command, value = null) => {
        input.focus();
        if (range) { const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range); }
        document.execCommand('styleWithCSS', false, true);
        document.execCommand(command, false, value);
        remember();
    };
    dialog.querySelector('.html-editor-toolbar').addEventListener('mousedown', event => {
        remember(); if (event.target.closest('button')) event.preventDefault();
    });
    dialog.querySelectorAll('[data-html-command]').forEach(button => button.addEventListener('click', () => run(button.dataset.htmlCommand)));
    dialog.querySelector('[data-html-font]').addEventListener('change', event => run('fontName', event.target.value));
    dialog.querySelector('[data-html-size]').addEventListener('change', event => {
        run('fontSize', '7');
        input.querySelectorAll('font[size="7"], [style*="xxx-large"]').forEach(node => { node.removeAttribute('size'); node.style.fontSize = `${Number(event.target.value)}pt`; });
    });
    dialog.querySelectorAll('[data-html-color]').forEach(picker => picker.addEventListener('change', () => run(picker.dataset.htmlColor, picker.value)));
    dialog.querySelectorAll('[data-html-cancel]').forEach(button => button.addEventListener('click', () => closeActiveCellEditor(false)));
    dialog.querySelector('[data-html-save]').addEventListener('click', () => closeActiveCellEditor(true));
    dialog.addEventListener('cancel', event => { event.preventDefault(); closeActiveCellEditor(false); });
}
