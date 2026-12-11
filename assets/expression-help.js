// Shared, read-only help for every AI JavaScript authoring surface.
async function showExpressionMigrationHelp() {
    if (document.querySelector('.expression-help-dialog')) return;
    const dialog = document.createElement('dialog');
    dialog.className = 'acaciadb-dialog expression-help-dialog';
    dialog.innerHTML = `<div class="acaciadb-dialog-title"><span>Expression migration help</span><button type="button" data-help-close aria-label="Close">×</button></div>
        <div class="expression-help-toolbar"><label>Jump to <select data-help-jump aria-label="Jump to help section"><option>Loading…</option></select></label><a href="docs/expression-migration.md" download>Download guide</a></div>
        <article class="expression-help-content" tabindex="0"><p role="status">Loading guide…</p></article>
        <div class="dialog-actions"><button type="button" data-help-close>Close</button></div>`;
    document.body.append(dialog);
    dialog.querySelectorAll('[data-help-close]').forEach(button => button.onclick = () => dialog.close());
    const controller = new AbortController();
    dialog.addEventListener('close', () => { controller.abort(); dialog.remove(); }, { once: true });
    showMovableModal(dialog);
    try {
        const response = await fetch('docs/expression-migration.md', { signal: controller.signal });
        if (!response.ok) throw new Error('Could not load the migration guide.');
        const source = await response.text();
        // Render our small Markdown subset; escape all document text before inserting HTML.
        const inline = text => escapeHtml(text).replace(/`([^`]+)`/g, '<code>$1</code>');
        const sections = [];
        let html = '', code = null, list = false;
        const closeList = () => { if (list) { html += '</ul>'; list = false; } };
        for (const line of source.split(/\r?\n/)) {
            if (line.startsWith('```')) {
                closeList();
                if (code === null) code = [];
                else { html += `<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`; code = null; }
                continue;
            }
            if (code !== null) { code.push(line); continue; }
            const heading = /^(#{1,3}) (.+)$/.exec(line);
            if (heading) {
                closeList(); const id = 'expression-help-section-' + sections.length;
                sections.push({ id, label: heading[2] });
                html += `<h${heading[1].length} id="${id}">${inline(heading[2])}</h${heading[1].length}>`;
            } else if (line.startsWith('- ')) {
                if (!list) { html += '<ul>'; list = true; }
                html += `<li>${inline(line.slice(2))}</li>`;
            } else { closeList(); if (line.trim()) html += `<p>${inline(line)}</p>`; }
        }
        closeList();
        dialog.querySelector('article').innerHTML = html;
        const jump = dialog.querySelector('[data-help-jump]');
        jump.innerHTML = sections.map(section => `<option value="${section.id}">${escapeHtml(section.label)}</option>`).join('');
        jump.onchange = () => dialog.querySelector('#' + jump.value)?.scrollIntoView({ block: 'start' });
    } catch (error) {
        if (error.name !== 'AbortError') dialog.querySelector('article').textContent = error.message;
    }
}

document.addEventListener('click', event => {
    const button = event.target.closest('[data-script-help]');
    if (!button || button.disabled) return;
    event.preventDefault();
    void showExpressionMigrationHelp();
});
