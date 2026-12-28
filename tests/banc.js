// Banc d'essai : fait vivre le vrai bot dans un processus à part, avec un faux WhatsApp, puis le tue net.
// Rien de réel n'est touché : le code est copié dans un dossier temporaire (sans session/, data/,
// accounts/ ni .env), WhatsApp est faux (faux-whatsapp.js) et Internet est coupé.
const fs = require('fs');
const os = require('os');
const path = require('path');

const A = '22890000000', B = '22890000099';
const pn = (number) => `${number}@s.whatsapp.net`;
const SELF = pn(A), GROUP = '1203630000001@g.us', STATUS = 'status@broadcast';
const GODWIN = pn('22890000001'), AWA = pn('22890000002'), PAUL = pn('22890000003');
const LIDS = { [SELF]: '900@lid', [pn(B)]: '999@lid', [GODWIN]: '901@lid', [AWA]: '902@lid', [PAUL]: '903@lid' };

const image = (id, more) => ({ imageMessage: { mimetype: 'image/jpeg', directPath: id, mediaKey: 'KEY', ...more } });
const viewOnce = (id) => ({ viewOnceMessageV2: { message: image(id, { viewOnce: true }) } });
const tagging = (text, ...people) => ({ extendedTextMessage: { text, contextInfo: { mentionedJid: people } } });
const statusOf = (jid) => ({ chat: STATUS, participant: LIDS[jid], participantAlt: jid });
const inGroup = (jid) => ({ chat: GROUP, participant: jid });

// Dans le processus fils : une vie du bot, puis arrêt net, comme une coupure de courant.
// prepare(world) : état de WhatsApp avant la connexion. task({ open, result }) ; open(numéro, principal) renvoie les outils de ce compte.
async function live({ step, later = 0, prepare }, task) {
    const { world, wait, real } = require(path.join(__dirname, 'faux-whatsapp.js'));
    const root = process.cwd();
    const logs = [];
    console.log = console.warn = console.info = (...args) => logs.push(args.map(String).join(' '));
    console.error = (...args) => logs.push(args.map((a) => a?.stack || String(a)).join(' '));
    process.on('unhandledRejection', (error) => logs.push(`Rejet non traité : ${error?.stack || error}`));
    process.on('uncaughtException', (error) => logs.push(`Erreur non traitée : ${error?.stack || error}`));
    if (later) {
        const now = Date.now;
        Date.now = () => now() + later * 60000;
    }

    world.lids = LIDS;
    world.group.participants = [
        { id: SELF, admin: 'superadmin' }, { id: GODWIN, admin: null }, { id: AWA, admin: null }, { id: PAUL, admin: null }
    ];
    prepare?.(world);
    const account = require(path.join(root, 'lib/account'));
    const { useSqliteAuth } = require(path.join(root, 'lib/sqliteAuth'));
    const { startAccount } = require(path.join(root, 'lib/connection'));

    async function open(number, main) {
        account.prepare(number, { main });
        const auth = await useSqliteAuth(path.join(account.dirOf(number), 'session.db'));
        Object.assign(auth.state.creds, { me: { id: `${number}:3@s.whatsapp.net`, lid: LIDS[pn(number)].replace('@', ':3@'), name: 'Kofi' }, account: {} });
        await auth.saveCreds();
        auth.close();
        await startAccount(number);
        // main.js le règle sur un dossier commun, qu'un autre bot du banc, à l'horloge avancée, viderait
        process.env.TMPDIR = path.join(process.env.ACCOUNTS_DIR, 'temp');
        fs.mkdirSync(process.env.TMPDIR, { recursive: true });
        const sock = world.sockets.get(number);
        sock.ev.emit('connection.update', { connection: 'open' });
        sock.ev.emit('connection.update', { receivedPendingNotifications: true });
        await wait(100);
        if (main) fs.writeSync(1, 'PRÊT\n'); // le chargement est fini : le reste est surtout de l'attente
        return tools(sock, number);
    }

    let count = 0;
    function tools(sock, number) {
        const self = pn(number);
        let { sent, calls } = sock;
        const until = async (test, ms = 4000) => {
            for (const end = performance.now() + ms; performance.now() < end; await wait(20)) if (test()) return true;
            return !!test();
        };
        const deliver = (content, { chat, id = `${step}${++count}`, ...key }) => {
            const raw = JSON.parse(JSON.stringify(content), (_, value) => (value === 'KEY' ? Buffer.alloc(32, 7).toString('base64') : value));
            const { message } = real.proto.WebMessageInfo.fromObject({ key: { id }, message: raw });
            sock.ev.emit('messages.upsert', {
                type: 'notify',
                messages: [{ key: { remoteJid: chat, fromMe: false, id, ...key }, message, messageTimestamp: Math.floor(Date.now() / 1000), pushName: 'Ami' }]
            });
            return wait(60);
        };
        const asText = (content) => (typeof content === 'string' ? { conversation: content } : content);
        const t = {
            sent, calls, until, wait, world, account,
            fakeSocket: () => world.sockets.get(number),
            // réglages du compte, lus et abîmés directement sur le disque
            file: (name) => path.join(account.dirOf(number), 'data', name),
            json: (name) => JSON.parse(fs.readFileSync(path.join(account.dirOf(number), 'data', name), 'utf8')),
            advance: (minutes) => { const now = Date.now; Date.now = () => now() + minutes * 60000; },
            // coupure puis nouvelle connexion du même compte
            reconnect: async () => {
                const old = world.sockets.get(number);
                old.ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: Object.assign(new Error('coupure'), { output: { statusCode: 428 } }) } });
                await until(() => world.sockets.get(number) !== old, 8000);
                const fresh = world.sockets.get(number);
                Object.assign(t, { sent: fresh.sent, calls: fresh.calls });
                sock = fresh; sent = fresh.sent; calls = fresh.calls;
                fresh.ev.emit('connection.update', { connection: 'open' });
                await wait(100);
            },
            id: () => `${step}-${++count}-${process.pid}`,
            cut: () => { world.cut = true; },
            emit: (event, data) => sock.ev.emit(event, data),
            receive: deliver,
            mine: (content, chat = self, id) => deliver(asText(content),
                { chat, fromMe: true, ...(chat.endsWith('@g.us') ? { participant: self } : {}), ...(id ? { id } : {}) }),
            // écrit une commande et attend une réponse
            ask: async (content, chat = self) => {
                const from = sent.length;
                await t.mine(content, chat);
                await until(() => sent.length > from);
            },
            revoke: (id, { chat, ...key }) => deliver({ protocolMessage: { type: 0, key: { remoteJid: chat, id } } }, { chat, ...key }),
            // une modification, comme Baileys l'annonce (messages.update)
            edit: (id, content, { chat, ...key }, at = Date.now()) => {
                sock.ev.emit('messages.update', [{
                    key: { remoteJid: chat, fromMe: false, ...key, id },
                    update: { message: { editedMessage: { message: asText(content) } }, messageTimestamp: Math.floor(at / 1000) }
                }]);
                return wait(60);
            },
            // quelqu'un a lu mon message, comme Baileys l'annonce
            read: (id, chat, person, at = Date.now()) => {
                sock.ev.emit('message-receipt.update', [{ key: { remoteJid: chat, id, fromMe: true, participant: person }, receipt: { userJid: person, readTimestamp: Math.floor(at / 1000) } }]);
                return wait(30);
            },
            // WhatsApp annonce un changement du groupe comme un message sans contenu. type : 32 parti, 28 retiré, 29 nommé admin, 21 nom, 22 photo
            moves: (type, params, by, { id = `${step}m${++count}`, at = Date.now(), chat = GROUP } = {}) => {
                sock.ev.emit('messages.upsert', {
                    type: 'append', messages: [{
                        key: { remoteJid: chat, fromMe: false, participant: by, id }, messageStubType: type, messageTimestamp: Math.floor(at / 1000),
                        messageStubParameters: params.map((one) => (LIDS[one] ? JSON.stringify({ id: LIDS[one], phoneNumber: one, admin: null }) : one))
                    }]
                });
                return wait(60);
            },
            said: (chat, pattern, from = 0) => sent.slice(from).some((s) => s.to === chat && pattern.test(s.text || s.caption || '')),
            gets: (chat, id) => until(() => sent.some((s) => (!chat || s.to === chat) && s.file.includes(`MEDIA-${id};`))),
            publishes: (words) => until(() => calls.some(([name, to, message]) => {
                const text = name === 'relayMessage' && to === STATUS && (message.imageMessage?.caption || message.extendedTextMessage?.text);
                return text && (words instanceof RegExp ? words.test(text) : text.includes(words));
            })),
            deletes: (id) => until(() => sent.some((s) => s.delete?.id === id)),
            did: (name, test) => until(() => calls.some(([called, ...args]) => called === name && test(...args))),
            // répertoire et confidentialité des statuts, donnés une seule fois par WhatsApp
            knows: async () => {
                sock.ev.emit('contacts.upsert', [{ id: GODWIN, name: 'Godwin' }, { id: AWA, name: 'Awa' }, { id: pn(B), name: 'Kofi' }]);
                sock.ev.emit('settings.update', { setting: 'statusPrivacy', value: { mode: 2, userJid: [] } });
                await wait(200);
            },
            keep: (data) => fs.writeFileSync(path.join(process.env.ACCOUNTS_DIR, 'note.json'), JSON.stringify(data)),
            kept: () => JSON.parse(fs.readFileSync(path.join(process.env.ACCOUNTS_DIR, 'note.json'), 'utf8')),
            commandNames: () => [...require(path.join(root, 'lib/commandLoader')).loadCommands().byName.keys()]
        };
        return t;
    }

    const result = {};
    try {
        await task({ open, result });
    } catch (error) {
        result.crash = error.stack;
    }
    result.logs = logs.filter((line) => /rror|Erreur|échou|Rejet|❌/.test(line)).slice(-4).map((line) => line.slice(0, 300));
    await wait(100);
    fs.writeSync(1, `RESULTAT ${JSON.stringify(result)}\n`);
    process.kill(process.pid, 'SIGKILL');
}

// Dans le processus principal : copie du code, et un bot par place (places.js)
function bench(file) {
    const { spawn } = require('child_process');
    const { place, compiled } = require('./places');
    const project = path.join(__dirname, '..');
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'mawulabs-test-'));
    const code = path.join(temp, 'code');
    for (const item of ['commands', 'lib', 'data-langage', 'assets', 'main.js', 'index.js', 'worker.js', 'config.js', 'settings.js', 'package.json', 'NOUVEAUTES.md']) {
        fs.cpSync(path.join(project, item), path.join(code, item), { recursive: true });
    }
    fs.mkdirSync(path.join(code, 'tmp'), { recursive: true }); // sinon .cleartmp dépend de l'essai qui le crée le premier
    fs.symlinkSync(path.join(project, 'node_modules'), path.join(code, 'node_modules'));
    const alive = new Set();
    process.on('exit', () => {
        for (const child of alive) child.kill('SIGKILL');
        fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    });
    process.on('SIGINT', () => process.exit(130));

    const cache = compiled(temp);
    const readies = new Map(); // dossier d'un essai -> rendre la moitié de sa place
    let dirs = 0;
    const slot = (task, options) => place(async (ready) => {
        const accounts = path.join(temp, `comptes-${++dirs}`);
        readies.set(accounts, ready);
        try {
            return await task(accounts);
        } finally {
            fs.rmSync(accounts, { recursive: true, force: true });
            readies.delete(accounts);
        }
    }, options);

    const life = (accounts, order) => new Promise((resolve) => {
        const child = spawn(process.execPath, [file, '--phase', JSON.stringify(order)], {
            cwd: code, timeout: 60000, killSignal: 'SIGKILL',
            env: {
                PATH: process.env.PATH, HOME: temp, ACCOUNTS_DIR: accounts, NODE_ENV: 'test', NODE_COMPILE_CACHE: cache, SANS_PRECHAUFFE: '1',
                SYNC_OPEN_DELAY_MS: '600000', SYNC_SETTLE_MS: '10', REPOST_PAUSE_MS: '10', HORLOGE_MS: '150'
            }
        });
        alive.add(child);
        let out = '', err = '';
        child.stdout.on('data', (data) => { out += data; if (out.startsWith('PRÊT')) readies.get(accounts)?.(); });
        child.stderr.on('data', (data) => { err += data; });
        child.on('close', () => {
            alive.delete(child);
            const line = out.split('\n').find((l) => l.startsWith('RESULTAT '));
            resolve(line ? JSON.parse(line.slice(9)) : { crash: `Le bot du test s'est arrêté : ${err.slice(-400) || out.slice(-400)}` });
        });
    });
    return { slot, life };
}

module.exports = {
    A, B, pn, SELF, GROUP, STATUS, GODWIN, AWA, PAUL, LIDS,
    image, viewOnce, tagging, statusOf, inGroup, live, bench
};
