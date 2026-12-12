const datasheetFormatDefaults = { font: 'Calibri', size: 11, bold: false, italic: false, underline: false, gridlines: 'both', color: '', fill: '' };
let formattingQueue = Promise.resolve();
let formattingColorTarget = 'color';

function applyDatasheetFormatting(host, saved) {
    const format = { ...datasheetFormatDefaults, ...saved };
    host.dataset.gridlines = format.gridlines;
    const values = { font: format.font, size: `${format.size}pt`, weight: format.bold ? '700' : '400', style: format.italic ? 'italic' : 'normal', decoration: format.underline ? 'underline' : 'none', color: format.color || 'var(--acacia-text)', fill: format.fill || 'var(--acacia-bg)' };
    Object.entries(values).forEach(([key, value]) => host.style.setProperty(`--datasheet-${key}`, value));
    host.style.setProperty('--datasheet-alternate', format.alternateFill || format.fill || 'var(--acacia-bg)');
    host.style.setProperty('--datasheet-grid', format.gridColor || 'var(--acacia-border)');
    let left = host.querySelector('.row-head')?.getBoundingClientRect().width || 24;
    if (format.frozenColumns?.length) host.querySelectorAll('.row-head').forEach(el => { el.style.position='sticky'; el.style.left='0px'; el.style.zIndex='6'; });
    for (const name of format.frozenColumns || []) {
        const header = [...host.querySelectorAll('[data-header-column]')].find(el => el.dataset.headerColumn === name);
        if (!header) continue;
        [header, ...[...host.querySelectorAll('td[data-column]')].filter(el => el.dataset.column === name)].forEach(el => {
            el.classList.add('frozen-column'); el.style.position = 'sticky'; el.style.left = `${left}px`; el.style.zIndex = el.tagName === 'TH' ? '5' : '2';
        });
        left += header.getBoundingClientRect().width;
    }
}

function syncDatasheetFormattingRibbon() {
    const enabled = isTableDatasheetView(currentView) && Boolean(window.acaciadbActiveTableController?.getFormatting);
    const format = { ...datasheetFormatDefaults, ...window.acaciadbActiveTableController?.getFormatting?.() };
    const properties = window.acaciadbActiveTableController?.getToolsContext?.().properties || {};
    const filterToggle = ribbon.querySelector('[data-command="toggle-filter"]');
    if (filterToggle) {
        filterToggle.disabled = !enabled || !properties.filter;
        filterToggle.classList.toggle('active', properties.filterOnLoad === 'Yes');
        filterToggle.setAttribute('aria-pressed', String(properties.filterOnLoad === 'Yes'));
    }
    ribbon.querySelectorAll('.home-text-group button').forEach(button => {
        const command = button.dataset.command;
        button.disabled = !enabled || (command === 'edit-html' && !window.acaciadbActiveTableController?.canEditHtml?.());
        if (['bold', 'italic', 'underline'].includes(command)) {
            button.classList.toggle('active', format[command]); button.setAttribute('aria-pressed', String(format[command]));
        }
        if (command?.startsWith('align-')) {
            const selected = format.textAlign?.toLowerCase() === command.slice(6);
            button.classList.toggle('active', selected); button.setAttribute('aria-pressed', String(selected));
        }
        if (command === 'font-color') button.style.borderBottomColor = format.color || 'var(--acacia-text)';
        if (command === 'fill-color') button.style.borderBottom = `4px solid ${format.fill || 'transparent'}`;
    });
    for (const key of ['font', 'size']) {
        const label = ribbon.querySelector(`[data-home-menu="${key}"] span`);
        if (label) label.textContent = format[key];
    }
}

function saveDatasheetFormatting(patch) {
    const controller = window.acaciadbActiveTableController;
    formattingQueue = formattingQueue.then(async () => {
        await controller.setFormatting(typeof patch === 'function' ? patch(controller.getFormatting()) : patch);
    }).catch(error => showMessageDialog({ title: 'Formatting', message: error.message }));
    return formattingQueue;
}

document.addEventListener('mousedown', event => {
    if (activeCellEditor?.htmlMode && event.target.closest('.home-text-group, .home-menu, .color-menu')) event.preventDefault();
}, true);

document.addEventListener('click', event => {
    if (!isTableDatasheetView(currentView)) return;
    const button = event.target.closest('.home-text-group button');
    if (button?.disabled) return;
    if (button?.dataset.command === 'fill-color') formattingColorTarget = 'fill';
    if (button?.dataset.command === 'font-color') formattingColorTarget = 'color';
    const item = event.target.closest('[data-home-menu-item]');
    const owner = createMenu?.dataset.owner?.replace('home-', '');
    let patch;
    if (item && owner === 'font') patch = { font: item.dataset.homeValue.replace(/ \((?:Detail|Header)\)$/, '') };
    if (item && owner === 'size') patch = { size: Number(item.dataset.homeValue) };
    if (item && owner === 'gridlines') patch = { gridlines: item.dataset.homeValue.split(': ').pop().toLowerCase() };
    const command = button?.dataset.command;
    if (['bold', 'italic', 'underline'].includes(command)) patch = current => ({ [command]: !current[command] });
    if (command?.startsWith('align-')) patch = { textAlign: command.slice(6).replace(/^./, c => c.toUpperCase()) };
    if (command === 'edit-html') {
        event.stopImmediatePropagation(); event.preventDefault();
        window.acaciadbActiveTableController?.editHtml();
        return;
    }
    const colorButton = event.target.closest('.color-menu button');
    if (colorButton) {
        if (colorButton.classList.contains('more-colors')) {
            event.stopImmediatePropagation();
            const target = formattingColorTarget;
            const picker = document.createElement('input'); picker.type = 'color';
            picker.addEventListener('change', () => { void saveDatasheetFormatting({ [target]: picker.value }); });
            picker.click(); closeCreateMenu(); return;
        }
        const rgb = colorButton.style.backgroundColor.match(/\d+/g);
        patch = { [formattingColorTarget]: rgb ? '#' + rgb.slice(0, 3).map(n => Number(n).toString(16).padStart(2, '0')).join('') : '' };
    }
    if (patch) {
        event.preventDefault(); event.stopImmediatePropagation(); closeCreateMenu();
        void saveDatasheetFormatting(patch);
    }
}, true);

// Ribbon recreation, selection changes and opening/closing editors all update availability.
new MutationObserver(() => syncDatasheetFormattingRibbon()).observe(ribbon, { childList: true });
