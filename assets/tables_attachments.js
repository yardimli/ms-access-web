const attachmentProviders = { server: 'Server', google: 'Google Drive', onedrive: 'Microsoft OneDrive', s3: 'Amazon S3' };
const attachmentPattern = /^api\/attachments\.php\?id=[a-f0-9]{32}&n=([1-9]|1[0-9]|20)$/;

async function attachmentRequest(action, fields = {}, link = 'api/attachments.php') {
    const body = fields instanceof FormData ? fields : new FormData();
    if (fields !== body) for (const [key, value] of Object.entries(fields)) body.append(key, value);
    if (action) body.set('action', action);
    const response = await fetch(link, action ? { method: 'POST', body } : { cache: 'no-store' });
    const result = await response.json();
    if (!result.ok || (action === 'upload' && result.link === undefined)) throw new Error(result.error || 'Upload failed. Check server size limits.');
    return result;
}

function attachmentLocation(config) {
    return attachmentProviders[config.provider] + ' · ' + (config.bucket ? config.bucket + '/' : '') + (config.path || config.folder || '/');
}

function attachmentDialog(title, body, submit) {
    const dialog = document.createElement('dialog');
    dialog.className = 'acaciadb-dialog table-properties-dialog attachment-dialog';
    dialog.innerHTML = `<form><div class="acaciadb-dialog-title"><span>${title}</span><button type="button" data-cancel aria-label="Close">×</button></div>
        <div class="acaciadb-dialog-body">${body}<div role="alert" data-error></div></div>
        <div class="dialog-actions"><button type="button" data-cancel>Cancel</button><button type="submit" class="primary">${submit}</button></div></form>`;
    for (const cancel of dialog.querySelectorAll('[data-cancel]')) cancel.onclick = () => dialog.close();
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    dialog.addEventListener('cancel', event => { if (dialog.inert) event.preventDefault(); });
    document.body.append(dialog);
    showMovableModal(dialog);
    return dialog;
}

async function attachmentTask(dialog, callback, message = 'Working…') {
    if (dialog.inert) return;
    const error = dialog.querySelector('[data-error]');
    dialog.inert = true;
    error.textContent = message;
    try { await callback(); error.textContent = ''; }
    catch (failure) { error.textContent = failure.message; }
    finally { dialog.inert = false; }
}

async function setupAttachments() {
    const { config } = await attachmentRequest();
    const dialog = attachmentDialog('Attachment storage', `
        <label>Store new files in<select name="provider">${Object.entries(attachmentProviders).map(([id, name]) => `<option value="${id}">${name}</option>`).join('')}</select></label>
        <div data-server>Files are stored in the project’s uploads folder.</div>
        <fieldset data-drive>
            <button type="button" data-connect>Connect account</button>
            <div data-browser hidden><div class="attachment-row"><button type="button" data-up>Up</button><span data-path></span></div>
            <div data-folders></div><small>Open a folder, then save to use the current location.</small></div>
        </fieldset>
        <fieldset data-s3>
            <label>Bucket<input name="bucket" required></label><label>Region<input name="region" required placeholder="us-east-1"></label>
            <label>Folder prefix<input name="prefix" placeholder="documents/receipts"></label>
            <label>Access key ID<input name="access" required autocomplete="off"></label>
            <label>Secret access key<input type="password" name="secret" required autocomplete="new-password"></label>
        </fieldset>
        <small>Applies to this database in this browser. Existing files stay where they are.</small>`, 'Save location');
    const get = selector => dialog.querySelector(selector);
    const form = get('form'), provider = form.elements.provider;
    if (!config.serverAllowed) {
        provider.querySelector('[value="server"]').remove();
        provider.prepend(new Option('Choose cloud storage…', ''));
        provider.required = true;
    }
    provider.value = config.provider;
    form.elements.bucket.value = config.bucket || '';
    form.elements.region.value = config.region || '';
    form.elements.prefix.value = config.provider === 's3' ? config.folder : '';
    let trail = [];
    function browse(next) {
        return attachmentTask(dialog, async () => {
            const { folders } = await attachmentRequest('folders', { provider: provider.value, folder: next.at(-1).id });
            trail = next;
            get('[data-browser]').hidden = false;
            get('[data-up]').disabled = trail.length === 1;
            get('[data-path]').textContent = trail.map(item => item.name).join(' / ');
            get('[data-folders]').replaceChildren(...folders.map(folder => {
                const button = document.createElement('button');
                button.type = 'button';
                button.textContent = '📁 ' + folder.name;
                button.onclick = () => browse([...trail, folder]);
                return button;
            }));
            if (!folders.length) get('[data-folders]').textContent = 'No subfolders';
        }, 'Loading folders…');
    }
    const root = () => [{ id: 'root', name: 'My Drive' }];
    provider.onchange = () => {
        const value = provider.value;
        get('[data-server]').hidden = value !== 'server';
        get('[data-s3]').hidden = get('[data-s3]').disabled = value !== 's3';
        get('[data-drive]').hidden = !['google','onedrive'].includes(value);
        get('[data-browser]').hidden = true;
        get('[data-error]').textContent = '';
        trail = [];
        if (!get('[data-drive]').hidden && value === config.provider) {
            const next = root();
            if (config.folder !== 'root') next.push({ id: config.folder, name: config.path || config.folder });
            browse(next);
        }
    };
    get('[data-up]').onclick = () => browse(trail.slice(0, -1));
    get('[data-connect]').onclick = async () => {
        let connected = false;
        await attachmentTask(dialog, async () => {
            const popup = window.open('', '_blank', 'width=610,height=740');
            if (!popup) throw new Error('Allow pop-ups to connect your drive.');
            try {
                const { url } = await attachmentRequest('connect', { provider: provider.value });
                popup.location.replace(url);
                await new Promise(resolve => {
                    const timer = setInterval(() => { if (popup.closed) { clearInterval(timer); resolve(); } }, 400);
                });
                await attachmentRequest('finish');
                connected = true;
            } finally { if (!popup.closed) popup.close(); }
        }, 'Complete sign-in in the new window.');
        if (connected) browse(root());
    };
    let saved;
    form.onsubmit = event => {
        event.preventDefault();
        const data = new FormData(form);
        attachmentTask(dialog, async () => {
            if (!get('[data-drive]').hidden) {
                if (!trail.length) throw new Error('Connect an account and choose a folder first.');
                data.set('folder', trail.at(-1).id);
                data.set('path', trail.slice(1).map(item => item.name).join('/') || '/');
            } else if (provider.value === 's3') data.set('folder', data.get('prefix'));
            saved = (await attachmentRequest('setup', data)).config;
            dialog.close();
        }, 'Checking storage…');
    };
    provider.onchange();
    return new Promise(resolve => dialog.addEventListener('close', () => resolve(saved), { once: true }));
}

function attachmentCell(value) {
    const match = attachmentPattern.exec(value);
    const count = match ? Number(match[1]) : attachmentFiles(value)?.length;
    const icon = '<i class="fas fa-paperclip" aria-hidden="true"></i>';
    if (match) return `<button type="button" class="attachment-cell" data-attachment-link="${escapeHtml(value)}" title="${count === 1 ? 'Open file' : 'View files'}">${icon} ${count} file${count === 1 ? '' : 's'}</button>
        <button type="button" data-attachment-manage title="Manage attachments" aria-label="Manage attachments">…</button>`;
    return `<span class="attachment-cell" title="Double-click to manage attachments">${icon} ${count == null ? 'Legacy attachment' : count ? count + ' embedded' : ''}</span>`;
}

async function openAttachment(file, download = false) {
    const tab = !download && window.open('about:blank', '_blank');
    if (tab) tab.opener = null;
    try {
        let blob = file.blob;
        if (!blob) {
            const response = await fetch(file.url + (download ? '&download=1' : ''));
            if (!response.ok) throw new Error((await response.json()).error);
            const filename = response.headers.get('content-disposition')?.split("UTF-8''")[1];
            if (filename) file.name = decodeURIComponent(filename);
            blob = await response.blob();
        }
        const url = URL.createObjectURL(blob);
        if (tab && /^(image\/(png|jpeg|gif|webp)|application\/pdf|text\/plain)$/.test(blob.type.split(';')[0])) tab.location.replace(url);
        else {
            if (tab) tab.close();
            const link = document.createElement('a');
            link.href = url;
            link.download = file.name;
            link.click();
        }
        setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (error) { if (tab) tab.close(); throw error; }
}

async function listAttachments(value) {
    if (attachmentPattern.test(value)) {
        const { files } = await attachmentRequest(null, {}, value + '&list=1');
        return files.map((file, index) => ({ ...file, index, url: value + '&file=' + index }));
    }
    return (attachmentFiles(value) || []).map(file => {
        const blob = new Blob([Uint8Array.from(atob(file.data), c => c.charCodeAt(0))]);
        return { blob, name: file.name, size: blob.size };
    });
}

async function showAttachmentsDialog(value, readOnly = false) {
    let files, config;
    try {
        files = await listAttachments(value);
        if (!readOnly) config = (await attachmentRequest()).config;
    } catch (error) { await showValidationDialog(error.message); return null; }
    const dialog = attachmentDialog('Attachments', `
        <div data-files></div>
        ${readOnly ? '' : `<div class="attachment-row"><span data-location></span><button type="button" data-setup>Storage setup…</button></div>
        <label>Add files<input type="file" multiple data-upload></label>
        <small>20 files maximum · 5 MB each · 10 MB total. Removing a link keeps the stored file.</small>
        ${value && !attachmentPattern.test(value) ? '<p>Saving replaces the old value with external links. Cancel to keep the original.</p>' : ''}`}`, 'OK');
    const get = selector => dialog.querySelector(selector);
    let result = null;
    function render() {
        get('[data-files]').innerHTML = files.length ? files.map((f, i) => `
            <div class="attachment-row"><span>${escapeHtml(f.name)} · ${f.size.toLocaleString()} bytes</span>
            ${f.url ? `<button type="button" data-open="${i}">Open</button>` : ''}
            <button type="button" data-download="${i}">Download</button>
            ${readOnly ? '' : `<button type="button" data-remove="${i}">Remove</button>`}</div>`).join('') : 'No files attached.';
        if (!readOnly) {
            get('[data-location]').textContent = config.provider ? attachmentLocation(config)
                : 'Server uploads are disabled. Choose cloud storage to add files.';
            get('[data-upload]').disabled = !config.provider;
            get('[type=submit]').disabled = !config.provider && files.some(file => file.blob);
        }
    }
    if (!readOnly) {
        get('[data-setup]').onclick = async () => {
            try { config = await setupAttachments() || config; render(); }
            catch (error) { get('[data-error]').textContent = error.message; }
        };
        get('[data-upload]').onchange = event => {
            const next = files.concat([...event.target.files].map(blob => ({ name: blob.name, size: blob.size, blob })));
            event.target.value = '';
            if (next.length > 20 || next.some(f => f.size > 5242880) || next.reduce((sum, f) => sum + f.size, 0) > 10485760) {
                get('[data-error]').textContent = 'Choose up to 20 files, 5 MB each and 10 MB total.';
                return;
            }
            files = next;
            get('[data-error]').textContent = '';
            render();
        };
    }
    get('[data-files]').onclick = event => {
        const { open, download, remove } = event.target.dataset;
        if (remove !== undefined) { files.splice(Number(remove), 1); render(); }
        if (open !== undefined || download !== undefined) {
            attachmentTask(dialog, () => openAttachment(files[open ?? download], download !== undefined), 'Opening file…');
        }
    };
    get('form').onsubmit = event => {
        event.preventDefault();
        if (readOnly) return dialog.close();
        attachmentTask(dialog, async () => {
            const data = new FormData();
            if (attachmentPattern.test(value)) data.set('previous', value);
            for (const file of files) {
                if (file.blob) data.append('files[]', file.blob, file.name);
                else data.append('keep[]', file.index);
            }
            data.set('count', data.getAll('files[]').length);
            result = files.length ? (await attachmentRequest('upload', data)).link : '';
            dialog.close();
        }, 'Saving files…');
    };
    render();
    return new Promise(resolve => dialog.addEventListener('close', () => resolve(result), { once: true }));
}

document.addEventListener('click', async event => {
    try {
        if (event.target.closest('[data-attachment-manage]')) {
            const cell = event.target.closest('td[data-column]');
            cell?.dispatchEvent(new CustomEvent('acaciadb-edit-cell', { bubbles: true, detail: { cell } }));
            return;
        }
        if (event.target.closest('.ribbon-group [data-command="attachment"]')) await setupAttachments();
        const link = event.target.closest('[data-attachment-link]')?.dataset.attachmentLink;
        if (!link || !attachmentPattern.test(link) || event.detail > 1) return;
        if (link.endsWith('&n=1')) await openAttachment({ url: link });
        else await showAttachmentsDialog(link, true);
    } catch (error) { await showValidationDialog(error.message); }
});
