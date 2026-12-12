function datasheetToolDialog(title, body, buttons, closeText = 'Close') {
    const dialog = document.createElement('dialog');
    dialog.className = 'acaciadb-dialog datasheet-tools-dialog';
    dialog.innerHTML = `<form><div class="acaciadb-dialog-title"><span>${escapeHtml(title)}</span><button type="button" data-close aria-label="Close">×</button></div><div class="acaciadb-dialog-body">${body}</div><p data-tool-status role="status"></p><div class="dialog-actions">${buttons}<button type="button" data-close>${closeText}</button></div></form>`;
    document.body.append(dialog);
    dialog.querySelector('form').addEventListener('submit', e => e.preventDefault());
    dialog.querySelectorAll('[data-close]').forEach(b => b.onclick = () => dialog.close());
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    showMovableModal(dialog);
    return dialog;
}
const datasheetFieldRef = name => `[${name.replaceAll(']', ']]')}]`;
const datasheetLiteral = value => `'${String(value).replaceAll("'", "''")}'`;

function syncSortingRibbon(levels) {
    const label = ribbon.querySelector('[data-command="sorting"] > span:nth-child(2)');
    if (label) label.textContent = levels.length ? `Sorting (${levels.length})` : 'Sorting';
}

function showSortingDialog(controller, context) {
    const levels = controller.getSortLevels();
    const columns = context.columns.filter(column => !column.virtual);
    const dialog = datasheetToolDialog('Sorting', `
        <div data-levels></div>
        <button type="button" data-reset-sort><i class="fas fa-sort-alpha-down"></i> Reset sorting</button>`,
        '<button type="button" data-apply-sort class="primary">OK</button>', 'Cancel');
    dialog.classList.add('sorting-dialog');
    dialog.querySelector('.dialog-actions').insertAdjacentHTML('beforeend', '<button type="button" data-add-sort>Add Col</button>');
    const rows = dialog.querySelector('[data-levels]');
    const add = dialog.querySelector('[data-add-sort]');
    const reset = dialog.querySelector('[data-reset-sort]');
    const message = dialog.querySelector('[data-tool-status]');
    function render() {
        message.textContent = '';
        const used = new Set(levels.map(level => level.field));
        add.disabled = levels.length >= Math.min(columns.length, 10);
        reset.disabled = !levels.length;
        rows.replaceChildren();
        if (!levels.length) rows.textContent = 'No sorting. Choose Add Col to start.';
        levels.forEach((level, index) => {
            const row = document.createElement('div');
            row.className = 'datasheet-sort-row';
            const asc = level.order === 'ASC';
            const direction = asc ? 'Ascending' : 'Descending';
            row.innerHTML = `<span>${index + 1}.</span>
                <select data-sort-field aria-label="Sort column ${index + 1}"></select>
                <button type="button" data-sort-order="${level.order}" aria-label="${direction}, toggle direction" title="${direction}">
                    <i class="fas ${asc ? 'fa-sort-alpha-down' : 'fa-sort-alpha-up-alt'}"></i></button>
                <button type="button" data-delete-sort title="Remove column" aria-label="Remove column ${index + 1}"><i class="fas fa-times"></i></button>`;
            const select = row.querySelector('select');
            for (const { name } of columns) select.add(new Option(name, name));
            select.value = level.field;
            select.onchange = () => {
                const other = levels.find(item => item.field === select.value);
                if (other) other.field = level.field;
                level.field = select.value;
                render();
            };
            row.querySelector('[data-sort-order]').onclick = () => { level.order = asc ? 'DESC' : 'ASC'; render(); };
            row.querySelector('[data-delete-sort]').onclick = () => { levels.splice(index, 1); render(); };
            rows.append(row);
        });
        add.onclick = () => {
            const next = columns.find(c => c.name === context.field && !used.has(c.name)) || columns.find(c => !used.has(c.name));
            if (!next) return;
            levels.push({ field: next.name, order: 'ASC' });
            render();
            rows.lastElementChild.querySelector('select').focus();
        };
    }
    reset.onclick = () => { levels.length = 0; render(); };
    dialog.querySelector('[data-apply-sort]').onclick = async () => {
        dialog.inert = true;
        try {
            if (await controller.saveSortLevels(levels)) dialog.close();
        } catch (error) { message.textContent = error.message; }
        finally { dialog.inert = false; }
    };
    render();
}

async function openDatasheetTool(kind) {
    const controller = window.acaciadbActiveTableController;
    if (kind === 'sort') await controller?.waitForSort();
    if (!controller || controller !== window.acaciadbActiveTableController || !await controller.prepareTools()) return;
    const context = controller.getToolsContext();
    const fields = (selected = '', blank = false) => (blank ? '<option value="">—</option>' : '') + context.columns.map(c => `<option value="${escapeHtml(c.name)}" ${c.name === selected ? 'selected' : ''}>${escapeHtml(c.label || c.name)}</option>`).join('');
    if (kind === 'filter') {
        const dialog = datasheetToolDialog(`Filter: ${context.table}`, `<p>Combine conditions, or enter an advanced expression. Filters apply to all records and are saved with this table.</p>
            <label>Combine <select data-filter-join><option>AND</option><option>OR</option></select></label>
            <div data-criteria>${Array.from({length:4}, (_, i) => `<div class="datasheet-criteria-row"><select data-filter-field>${fields(i ? '' : context.field, true)}</select><select data-filter-op>${['=','<>','>','>=','<','<=','Contains','Starts with','Is blank','Is not blank'].map(op=>`<option>${escapeHtml(op)}</option>`).join('')}</select><input data-filter-value aria-label="Filter value"></div>`).join('')}</div>
            <button type="button" data-build-filter>Use these conditions</button><label>Filter expression<textarea data-filter-expression rows="3">${escapeHtml(context.properties.filter || '')}</textarea></label>`, '<button type="button" data-apply-filter class="primary">Apply filter</button><button type="button" data-clear-filter>Clear filter</button>');
        dialog.querySelector('[data-build-filter]').onclick = () => {
            const parts = [...dialog.querySelectorAll('.datasheet-criteria-row')].flatMap(row => {
                const name = row.querySelector('[data-filter-field]').value; if (!name) return [];
                const field = datasheetFieldRef(name), op = row.querySelector('[data-filter-op]').value, value = row.querySelector('input').value;
                if (op === 'Is blank') return [`(${field} IS NULL OR ${field} = '')`];
                if (op === 'Is not blank') return [`(${field} IS NOT NULL AND ${field} <> '')`];
                if (op === 'Contains' || op === 'Starts with') return [`${field} LIKE ${datasheetLiteral((op === 'Contains' ? '*' : '') + value + '*')}`];
                return [`${field} ${op} ${datasheetLiteral(value)}`];
            });
            dialog.querySelector('[data-filter-expression]').value = parts.join(` ${dialog.querySelector('[data-filter-join]').value} `);
        };
        let criteriaChanged = false;
        dialog.querySelector('[data-criteria]').addEventListener('input',()=>{criteriaChanged=true;});
        dialog.querySelector('[data-filter-join]').addEventListener('change',()=>{criteriaChanged=true;});
        dialog.querySelector('[data-filter-expression]').addEventListener('input',()=>{criteriaChanged=false;});
        const save = async clear => {
            if (!clear && criteriaChanged) dialog.querySelector('[data-build-filter]').click();
            try { await controller.saveDatasheetProperties({filter:clear ? '' : dialog.querySelector('[data-filter-expression]').value,filterOnLoad:clear ? 'No' : 'Yes'}); dialog.close(); }
            catch(e) { dialog.querySelector('[data-tool-status]').textContent=e.message; }
        };
        dialog.querySelector('[data-apply-filter]').onclick=()=>save(false); dialog.querySelector('[data-clear-filter]').onclick=()=>save(true);
    } else if (kind === 'sort') {
        showSortingDialog(controller, context);
    } else if (kind === 'columns') {
        const f=context.formatting;
        const dialog=datasheetToolDialog(`Columns: ${context.table}`,`<p>Keep at least one column visible. Frozen columns move to the left and stay visible while scrolling.</p><div class="datasheet-column-options">${context.columns.map(c=>`<div data-column-option="${escapeHtml(c.name)}"><span>${escapeHtml(c.name)}</span><label><input type="checkbox" data-visible ${!(f.hiddenColumns||[]).includes(c.name)?'checked':''}>Visible</label><label><input type="checkbox" data-frozen ${(f.frozenColumns||[]).includes(c.name)?'checked':''}>Frozen</label><label>Width <input type="number" data-width min="40" max="1000" value="${f.columnWidths?.[c.name]||c.width||110}"></label></div>`).join('')}</div><label>Row height <input type="number" data-height min="20" max="200" value="${f.rowHeight||24}"></label>`, '<button type="button" data-save-columns class="primary">Apply</button>');
        dialog.querySelector('[data-save-columns]').onclick=async()=>{
            try {
                const patch={hiddenColumns:[],frozenColumns:[],columnWidths:{},rowHeight:Number(dialog.querySelector('[data-height]').value)};
                dialog.querySelectorAll('[data-column-option]').forEach(row=>{const name=row.dataset.columnOption; if(!row.querySelector('[data-visible]').checked)patch.hiddenColumns.push(name);else if(row.querySelector('[data-frozen]').checked)patch.frozenColumns.push(name);patch.columnWidths[name]=Number(row.querySelector('[data-width]').value);});
                await controller.setFormatting(patch);dialog.close();
            }catch(e){dialog.querySelector('[data-tool-status]').textContent=e.message;}
        };
    } else if (kind === 'appearance') {
        const f={...datasheetFormatDefaults,...context.formatting};
        const dialog=datasheetToolDialog(`Datasheet Formatting: ${context.table}`,`<label>Font <input data-font value="${escapeHtml(f.font)}"></label><label>Size (points) <input type="number" data-size min="6" max="96" value="${f.size}"></label><div>${['bold','italic','underline'].map(key=>`<label><input type="checkbox" data-emphasis="${key}" ${f[key]?'checked':''}>${key}</label>`).join('')}</div>${[['color','Text color','#202124'],['fill','Background','#ffffff'],['alternateFill','Alternate rows','#f4f4f4'],['gridColor','Gridlines','#aeb7c1']].map(([key,label,fallback])=>`<label>${label}<input type="color" data-appearance-color="${key}" value="${f[key]||fallback}"><input type="checkbox" data-auto="${key}" ${!f[key]?'checked':''}>Automatic</label>`).join('')}<label>Gridlines <select data-gridlines>${['both','horizontal','vertical','none'].map(value=>`<option ${f.gridlines===value?'selected':''}>${value}</option>`).join('')}</select></label>`, '<button type="button" data-save-appearance class="primary">Apply</button>');
        dialog.querySelectorAll('[data-appearance-color]').forEach(input=>input.addEventListener('input',()=>{dialog.querySelector(`[data-auto="${input.dataset.appearanceColor}"]`).checked=false;}));
        dialog.querySelector('[data-save-appearance]').onclick=async()=>{
            try {
                const patch={font:dialog.querySelector('[data-font]').value,size:Number(dialog.querySelector('[data-size]').value),gridlines:dialog.querySelector('[data-gridlines]').value};
                dialog.querySelectorAll('[data-emphasis]').forEach(input=>patch[input.dataset.emphasis]=input.checked);
                dialog.querySelectorAll('[data-appearance-color]').forEach(input=>patch[input.dataset.appearanceColor]=dialog.querySelector(`[data-auto="${input.dataset.appearanceColor}"]`).checked?'':input.value);
                await controller.setFormatting(patch);dialog.close();
            }catch(e){dialog.querySelector('[data-tool-status]').textContent=e.message;}
        };
    } else if (kind === 'find' || kind === 'replace') {
        const replace=kind==='replace';
        const searchable=context.columns.filter(c=>c.type!=='Attachment'&&(!replace||(['Short Text','Long Text','Hyperlink'].includes(c.type)&&!c.primaryKey&&!c.calculatedJavascript&&!c.lookup)));
        const dialog=datasheetToolDialog(`${replace?'Find and Replace':'Find'}: ${context.table}`,`<p>Search all records in the current filter. ${replace?'Replacement supports editable plain-text fields and follows table validation and events. Replace All is atomic, up to 1000 matching cells.':''}</p><label>Find <input data-find autofocus></label>${replace?'<label>Replace with <input data-replace></label>':''}<label>Look in <select data-search-field><option value="">All ${replace?'plain-text ':''}fields</option>${searchable.map(c=>`<option value="${escapeHtml(c.name)}" ${c.name===context.field?'selected':''}>${escapeHtml(c.name)}</option>`).join('')}</select></label><label>Match <select data-search-match><option value="contains">Any part</option><option value="whole">Whole field</option><option value="start">Start of field</option></select></label><label><input type="checkbox" data-search-case>Match case</label>`, `<button type="button" data-search-action="find" class="primary">Find Next</button>${replace?'<button type="button" data-search-action="replace">Replace Next</button><button type="button" data-search-action="replaceAll">Replace All</button>':''}`);
        let start=0,startField=0;
        dialog.querySelectorAll('input,select').forEach(input=>input.addEventListener('input',()=>{start=0;startField=0;}));
        dialog.querySelectorAll('[data-search-action]').forEach(button=>button.onclick=async()=>{
            const status=dialog.querySelector('[data-tool-status]');
            status.textContent='';
            try {
                const action=button.dataset.searchAction;
                if(action==='replaceAll'&&!await showConfirmDialog({title:'Replace All',message:'Replace every matching plain-text cell in the current filter? All changes will roll back if a record fails validation.',cancelText:'Cancel',confirmText:'Replace All'}))return;
                dialog.querySelectorAll('[data-search-action]').forEach(b=>b.disabled=true);
                status.textContent=action==='find'?'Searching…':'Replacing…';
                const response=await fetch('api/datasheet_search.php',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...controller.getPageState(),table:context.table,action,find:dialog.querySelector('[data-find]').value,replace:dialog.querySelector('[data-replace]')?.value||'',field:dialog.querySelector('[data-search-field]').value,match:dialog.querySelector('[data-search-match]').value,case:dialog.querySelector('[data-search-case]').checked,start,startField})});
                const data=await response.json();if(!data.ok)throw new Error(data.error);
                if(action==='find'&&data.match){await controller.showSearchMatch(data.match);start=data.match.offset;startField=data.match.fieldIndex+1;status.textContent=`Found in ${data.match.field}, record ${data.match.offset+1}.`;}
                else if(action!=='find'){await controller.refresh();start=0;startField=0;status.textContent=`${data.count} cell(s) replaced.`;}
                else {start=0;startField=0;status.textContent='No more matches. Find Next starts from the beginning.';}
            }catch(e){status.textContent=e.message;}finally{dialog.querySelectorAll('[data-search-action]').forEach(b=>b.disabled=false);}
        });
    }
}

document.addEventListener('click', event=>{
    if(!isTableDatasheetView(currentView)||event.target.closest('button:disabled'))return;
    const command=event.target.closest('[data-command]')?.dataset.command;
    const item=event.target.closest('[data-home-menu-item]');const label=item?.dataset.homeValue;
    const c=window.acaciadbActiveTableController;if(!c)return;
    let action;
    if(['filter','find','replace'].includes(command))action=()=>openDatasheetTool(command);
    if(command==='toggle-filter')action=()=>c.saveDatasheetProperties({filterOnLoad:c.getToolsContext().properties.filterOnLoad==='Yes'?'No':'Yes'});
    if(command==='sorting')action=()=>openDatasheetTool('sort');
    if(command==='remove-sort')action=()=>c.sortRecords('none');
    if(['Unhide Fields','Row Height...','Field Width'].includes(label))action=()=>openDatasheetTool('columns');
    if(label==='Datasheet Formatting...')action=()=>openDatasheetTool('appearance');
    if(label==='Hide Fields')action=()=>c.setFormatting({hiddenColumns:[...new Set([...(c.getToolsContext().formatting.hiddenColumns||[]),c.getToolsContext().field])]});
    if(label==='Freeze Fields')action=()=>c.setFormatting({frozenColumns:[...new Set([...(c.getToolsContext().formatting.frozenColumns||[]),c.getToolsContext().field])]});
    if(label==='Unfreeze All Fields')action=()=>c.setFormatting({frozenColumns:[]});
    if(['Equals current value','Does not equal current value','Contains current value','Does not contain current value'].includes(label))action=()=>{
        const x=c.getToolsContext(),field=datasheetFieldRef(x.field),negative=label.startsWith('Does');
        const condition=x.value===null?`${field} IS ${negative?'NOT ':''}NULL`:label.toLowerCase().includes('contain')?`${field} ${negative?'NOT ':''}LIKE ${datasheetLiteral('*'+x.value+'*')}`:`${field} ${negative?'<>':'='} ${datasheetLiteral(x.value)}`;
        return c.saveDatasheetProperties({filter:condition,filterOnLoad:'Yes'});
    };
    if(action){event.preventDefault();event.stopImmediatePropagation();closeCreateMenu();Promise.resolve().then(action).catch(e=>showMessageDialog({title:'Datasheet',message:e.message}));}
},true);
document.addEventListener('keydown',event=>{
    if(!isTableDatasheetView(currentView)||document.querySelector('dialog[open]')||!(event.ctrlKey||event.metaKey))return;
    if(['f','h'].includes(event.key.toLowerCase())){event.preventDefault();void openDatasheetTool(event.key.toLowerCase()==='h'?'replace':'find');}
});
