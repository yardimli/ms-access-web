async function renderRelationships(tab) {
    const shell = document.createElement('section');
    shell.className = 'view-shell rel-view';
    shell.innerHTML = `
        <div class="rel-toolbar">
            <select aria-label="Locate table"><option value="">Locate table…</option></select>
            <select aria-label="Inspect foreign key"><option value="">All foreign keys</option></select>
            <button data-edit hidden>Foreign Keys…</button>
            <span class="rel-spacer"></span>
            <button data-arrange>Auto Arrange</button>
            <button data-refresh>Refresh</button>
            <button data-minus aria-label="Zoom out">−</button>
            <button data-scale title="Reset to 100%">100%</button>
            <button data-plus aria-label="Zoom in">+</button>
            <button data-fit>Fit</button>
        </div>
        <div class="rel-scroll"><div class="rel-board"><div class="rel-world">
            <svg aria-hidden="true"><defs><marker id="rel-arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 L10 5 L0 10 Z" fill="var(--acacia-link)"/></marker></defs></svg>
        </div></div></div>
        <div class="rel-detail" role="status">Reading database schema…</div>`;
    content.replaceChildren(shell);
    const get = selector => shell.querySelector(selector);
    const scroll = get('.rel-scroll'), board = get('.rel-board'), world = get('.rel-world');
    const svg = get('svg'), info = get('.rel-detail');
    const [locator, inspector] = shell.querySelectorAll('select');
    const refresh = () => renderRelationships(tab);
    get('[data-refresh]').onclick = refresh;
    let schema;
    try {
        const response = await fetch('api/relationships.php', { cache: 'no-store' });
        schema = await response.json();
        if (!schema.ok) throw new Error(schema.error);
    } catch (error) {
        info.textContent = 'Unable to load relationships. ' + error.message;
        return;
    }
    if (!shell.isConnected) return;
    const { tables, links, engine } = schema;
    inspector.disabled = !links.length;
    if (!tables.length) {
        info.textContent = 'No tables in this database.';
        return;
    }
    const cards = new Map();
    const positions = tab.positions ??= new Map();
    const edit = get('[data-edit]');
    const fieldIndex = (card, name) => card.fields.findIndex(f => f.name.toLowerCase() === name?.toLowerCase());
    const label = link => link.from + ' (' + link.pairs.map(p => p[0]).join(', ') + ') → '
        + (link.external ? link.external + '.' : '') + link.to + ' (' + link.pairs.map(p => p[1] ?? '?').join(', ') + ')';
    const summary = tables.length + ' tables · ' + links.length + ' foreign keys';
    status.textContent = summary;
    info.textContent = links.length ? 'FK → referenced field   ·   Select a line to inspect its rules. Drag table headers to rearrange.' : 'No foreign keys declared. Drag table headers to rearrange.';
    const hint = info.textContent;
    for (const table of tables) {
        const el = document.createElement('article');
        el.className = 'rel-card';
        el.innerHTML = `<button class="rel-title" title="${escapeHtml(table.name)}"><i class="fas fa-table"></i> ${escapeHtml(table.name)}</button>`
            + table.fields.map(f => `<div class="rel-field" title="${escapeHtml(f.name + '  ' + f.type)}"><b>${f.primary ? 'PK' : ''}</b><span>${escapeHtml(f.name)}</span><small>${escapeHtml(f.type)}</small></div>`).join('');
        world.append(el);
        locator.add(new Option(table.name, table.name));
        const card = { ...table, el, rows: [...el.querySelectorAll('.rel-field')], neighbors: new Set(), height: el.offsetHeight };
        cards.set(table.name, card);
        const header = el.firstElementChild;
        header.onclick = () => selectTable(card);
        header.onpointerdown = event => {
            if (event.button !== 0) return;
            header.setPointerCapture(event.pointerId);
            const x = card.x, y = card.y;
            header.onpointermove = move => {
                place(card, Math.max(48, x + (move.clientX - event.clientX) / scale), Math.max(40, y + (move.clientY - event.clientY) / scale));
                positions.set(card.name, [card.x, card.y]);
                draw();
            };
            header.onlostpointercapture = () => { header.onpointermove = null; };
        };
    }
    const width = world.querySelector('.rel-card').offsetWidth;
    const paths = [];
    links.forEach((link, index) => {
        inspector.add(new Option(label(link), String(index)));
        const source = cards.get(link.from), target = !link.external && cards.get(link.to);
        if (target && target !== source) {
            source.neighbors.add(target);
            target.neighbors.add(source);
        }
        for (const [from, to] of link.pairs) {
            const a = fieldIndex(source, from), b = target ? fieldIndex(target, to) : -1;
            if (a < 0) continue;
            const row = source.rows[a];
            row.firstElementChild.textContent = source.fields[a].primary ? 'PK FK' : 'FK';
            row.classList.add('rel-fk');
            row.title += ' → ' + link.to + '.' + (to ?? '?');
            row.onclick = () => inspect(index);
            if (b < 0) continue;
            const path = document.createElementNS(svg.namespaceURI, 'path');
            path.classList.add('rel-line');
            path.setAttribute('marker-end', 'url(#rel-arrow)');
            path.innerHTML = '<title></title>';
            path.firstChild.textContent = label(link);
            path.onclick = () => inspect(index);
            svg.append(path);
            paths.push({ source, target, a, b, path, index });
        }
    });

    function highlight(match) {
        for (const card of cards.values()) {
            card.el.classList.remove('rel-selected');
            card.rows.forEach(row => row.classList.remove('rel-selected'));
        }
        for (const edge of paths) {
            const active = match(edge);
            edge.path.classList.toggle('rel-dim', !active);
            if (active) {
                edge.source.rows[edge.a].classList.add('rel-selected');
                edge.target.rows[edge.b].classList.add('rel-selected');
                svg.append(edge.path);
            }
        }
    }
    function selectTable(card) {
        locator.value = card?.name ?? '';
        inspector.value = '';
        highlight(edge => card && (edge.source === card || edge.target === card));
        if (!card) paths.forEach(edge => edge.path.classList.remove('rel-dim'));
        card?.el.classList.add('rel-selected');
        info.textContent = card ? card.name + ' · ' + card.fields.length + ' fields · ' + links.filter(link => link.from === card.name || (!link.external && link.to === card.name)).length + ' foreign keys' : hint;
        edit.hidden = engine !== 'mysql' || !card || card.name.toLowerCase().endsWith('_relationship');
    }
    function inspect(index) {
        const link = links[index];
        selectTable(cards.get(link.from));
        inspector.value = String(index);
        highlight(edge => edge.index === index);
        info.textContent = link.name + ' · ' + label(link) + ' · On update ' + link.update + ' · On delete ' + link.delete;
    }
    edit.onclick = async () => {
        try {
            await openTableManagementDialog({ table: locator.value, mode: 'foreign', selectedName: links[inspector.value]?.name, onSaved: () => {
                databasePromise = null;
                if (shell.isConnected) return refresh();
            } });
        } catch (error) { info.textContent = error.message; }
    };
    locator.onchange = () => {
        const card = cards.get(locator.value);
        selectTable(card);
        if (card) focusCards([card]);
    };
    inspector.onchange = () => {
        if (!inspector.value) return selectTable(null);
        const index = Number(inspector.value), link = links[index];
        inspect(index);
        focusCards([cards.get(link.from), !link.external && cards.get(link.to)].filter(Boolean));
    };
    scroll.onclick = event => {
        if (!event.target.closest('.rel-card, .rel-line')) selectTable(null);
    };

    function place(card, x, y) {
        Object.assign(card, { x, y });
        card.el.style.left = x + 'px';
        card.el.style.top = y + 'px';
    }
    function arrange() {
        // Traverse each connected component before placing unrelated tables.
        const remaining = new Set([...cards.values()].sort((a, b) => b.neighbors.size - a.neighbors.size));
        const ordered = [];
        for (const root of remaining) {
            const queue = [root];
            remaining.delete(root);
            for (const card of queue) {
                ordered.push(card);
                for (const next of card.neighbors) if (remaining.delete(next)) queue.push(next);
            }
        }
        const columns = Math.ceil(Math.sqrt(ordered.length * 1.4));
        let top = 48;
        for (let i = 0; i < ordered.length; i += columns) {
            const row = ordered.slice(i, i + columns);
            if ((i / columns) % 2) row.reverse();
            row.forEach((card, j) => place(card, 56 + j * (width + 100), top));
            top += Math.max(...row.map(card => card.height)) + 76;
        }
    }

    let scale = tab.scale ?? 1, w, h;
    function zoom(value) {
        scale = tab.scale = Math.max(0.01, Math.min(2, value));
        world.style.transform = 'scale(' + scale + ')';
        board.style.width = Math.ceil(w * scale) + 'px';
        board.style.height = Math.ceil(h * scale) + 'px';
        get('[data-scale]').textContent = Math.round(scale * 100) + '%';
    }
    function focusCards(list) {
        const x = Math.min(...list.map(c => c.x)) - 48, y = Math.min(...list.map(c => c.y)) - 40;
        const right = Math.max(...list.map(c => c.x + width)) + 48;
        const bottom = Math.max(...list.map(c => c.y + c.height)) + 40;
        zoom(Math.min(1, scroll.clientWidth / (right - x), scroll.clientHeight / (bottom - y)));
        scroll.scrollTo(x * scale, y * scale);
    }
    function draw() {
        w = Math.max(...Array.from(cards.values(), c => c.x)) + width + 56;
        h = Math.max(...Array.from(cards.values(), c => c.y + c.height)) + 48;
        world.style.width = w + 'px';
        world.style.height = h + 'px';
        for (const { source, target, a, b, path, index } of paths) {
            const y = source.y + source.rows[a].offsetTop + source.rows[a].offsetHeight / 2 + 1;
            const end = target.y + target.rows[b].offsetTop + target.rows[b].offsetHeight / 2 + 1;
            const lane = 14 + (index % 6) * 5;
            const dir = target.x >= source.x ? 1 : -1;
            const x = source.x + (dir > 0 ? width : 0);
            const dest = target.x + (dir > 0 ? 0 : width);
            let d;
            if (source === target && a === b) {
                d = 'M' + x + ' ' + (y - 6) + ' h' + lane + ' v12 H' + x;
            } else if (Math.abs(target.x - source.x) < width + 48) {
                const side = Math.max(source.x, target.x) + width + lane;
                d = 'M' + (source.x + width) + ' ' + y + ' H' + side + ' V' + end + ' H' + (target.x + width);
            } else if (Math.abs(dest - x) <= 110) {
                d = 'M' + x + ' ' + y + ' H' + (x + dir * lane) + ' V' + end + ' H' + dest;
            } else {
                const channel = Math.min(source.y, target.y) - lane;
                d = 'M' + x + ' ' + y + ' h' + (dir * lane) + ' V' + channel + ' H' + (dest - dir * lane) + ' V' + end + ' H' + dest;
            }
            path.setAttribute('d', d);
        }
        zoom(scale);
    }
    arrange();
    if (positions.size) {
        for (const [name, point] of positions) if (cards.has(name)) place(cards.get(name), ...point);
    }
    draw();
    get('[data-arrange]').onclick = () => { positions.clear(); arrange(); draw(); scroll.scrollTo(0, 0); };
    get('[data-fit]').onclick = () => focusCards([...cards.values()]);
    get('[data-minus]').onclick = () => zoom(scale / 1.2);
    get('[data-plus]').onclick = () => zoom(scale * 1.2);
    get('[data-scale]').onclick = () => zoom(1);
}
