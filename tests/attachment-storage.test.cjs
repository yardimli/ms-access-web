const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

test('disabled server storage blocks new uploads but keeps existing downloads', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'acacia-storage-'));
    const env = path.join(root, '.env');
    for (const dir of ['api', 'lib']) fs.mkdirSync(path.join(root, dir));
    for (const file of ['api/attachments.php', ...['attachment_store', 'attachment_http', 'attachment_cloud',
        'db', 'config', 'sqlite_connection', 'workspaces'].map(name => 'lib/' + name + '.php')]) {
        fs.copyFileSync(path.join(__dirname, '..', file), path.join(root, file));
    }
    const server = spawn('php', ['-S', '127.0.0.1:0'], { cwd: root, windowsHide: true });
    try {
        const [line] = await once(server.stderr, 'data');
        const base = String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0] + '/';
        const request = (body, url = 'api/attachments.php') => fetch(base + url, {
            method: body ? 'POST' : 'GET', body, headers: { 'X-Acacia-User': workspace }
        });
        const workspace = crypto.randomUUID();
        const setup = new URLSearchParams({action: 'setup', provider: 'server'});
        const form = new FormData();
        form.set('action', 'upload');
        form.set('count', '1');
        form.set('files[]', new Blob(['hello']), 'hello.txt');
        assert.equal((await request(setup)).status, 200);
        const { link } = await (await request(form)).json();
        assert.ok(link);
        fs.writeFileSync(env, 'ALLOW_SERVER_ATTACHMENTS=false');
        const { config } = await (await request()).json();
        assert.equal(config.serverAllowed, false);
        assert.equal(config.provider, '');
        assert.equal((await request(setup)).status, 403);
        assert.equal((await request(form)).status, 403);
        assert.equal(await (await request(null, link)).text(), 'hello');
        fs.writeFileSync(env, 'ALLOW_SERVER_ATTACHMENTS=true');
        assert.equal((await (await request()).json()).config.provider, 'server');
    } finally {
        if (server.exitCode === null) {
            server.kill();
            await once(server, 'exit');
        }
        fs.rmSync(root, { recursive: true, force: true });
    }
});
