// User code lives only in QuickJS/WASM: no Node bindings, filesystem, network, or modules.
const { getQuickJS } = require('quickjs-emscripten');
const fs = require('node:fs');
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { input += chunk; if (Buffer.byteLength(input) > 20 * 1024 * 1024) process.exit(1); });
process.stdin.on('end', async () => {
    try {
        const request = JSON.parse(input);
        const source = String(request.source || '').trim().replace(/;$/, '');
        if (source.length > 65536 || !/^function(?:\s+[A-Za-z_$][\w$]*)?\s*\(/.test(source)) throw new Error('Enter a function(context, api) { ... } expression.');
        const engine = await getQuickJS();
        let deadline = Date.now() + 500;
        let reads = 0;
        const context = JSON.stringify(request.context || {});
        const program = request.mode === 'compile'
            ? `typeof (${source}) === "function"`
            : `(() => {
                "use strict";
                const context = ${context};
                const commands = [];
                const read = (mode, query) => {
                    const reply = JSON.parse(__eventRead(JSON.stringify({mode, query})));
                    if (!reply.ok) throw new Error(reply.error);
                    return reply.value;
                };
                const add = command => { if (commands.length >= 20) throw new Error("At most 20 commands per event."); commands.push(command); };
                const api = Object.freeze({
                    query: query => read("query", query),
                    exists: query => read("exists", query),
                    setField: (field, value) => add({type:"setField", field, value}),
                    cancel: message => { throw new Error(String(message || "Operation cancelled by table event.")); },
                    message: text => add({type:"message", text:String(text)}),
                    insert: (table, record) => add({type:"insert", table, record}),
                    update: (table, key, changes) => add({type:"update", table, key, record:changes}),
                    delete: (table, key) => add({type:"delete", table, key})
                });
                const fn = (${source});
                const result = fn(context, api);
                if (result && typeof result.then === "function") throw new Error("Event functions must be synchronous.");
                return JSON.stringify(commands);
            })()`;
        const vm = engine.newContext();
        let result;
        try {
            vm.runtime.setMemoryLimit(64 * 1024 * 1024);
            vm.runtime.setMaxStackSize(512 * 1024);
            vm.runtime.setInterruptHandler(() => Date.now() > deadline);
            const hostRead = vm.newFunction('__eventRead', value => {
                const started = Date.now();
                let reply;
                try {
                    if (!request.bridge) throw new Error('Database reads are available only in table events.');
                    if (++reads > 20) throw new Error('At most 20 reads per event.');
                    const payload = vm.getString(value);
                    if (Buffer.byteLength(payload) > 16384) throw new Error('Query request exceeds 16 KB.');
                    fs.writeFileSync(request.bridge.request, JSON.stringify({ id: reads, request: JSON.parse(payload) }));
                    while (Date.now() - started < 3500) {
                        try { reply = JSON.parse(fs.readFileSync(request.bridge.reply, 'utf8')); } catch { reply = null; }
                        if (reply?.id === reads) break;
                        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
                    }
                    if (reply?.id !== reads) throw new Error('Database read timed out.');
                } catch (error) { reply = { ok: false, error: String(error.message || error) }; }
                deadline += Date.now() - started;
                return vm.newString(JSON.stringify(reply));
            });
            vm.setProp(vm.global, '__eventRead', hostRead); hostRead.dispose();
            const handle = vm.unwrapResult(vm.evalCode(program));
            try { result = vm.dump(handle); } finally { handle.dispose(); }
        } finally { vm.dispose(); }
        if (request.mode !== 'compile' && (typeof result !== 'string' || Buffer.byteLength(result) > 65536)) throw new Error('Event output exceeds 64 KB.');
        process.stdout.write(JSON.stringify({ ok: true, commands: request.mode === 'compile' ? [] : JSON.parse(result) }));
    } catch (error) { process.stdout.write(JSON.stringify({ ok: false, error: String(error?.message || error).slice(0, 2000) })); }
});
