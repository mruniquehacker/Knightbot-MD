// .pair de bout en bout : le vrai worker.js et le vrai index.js, avec un faux WhatsApp.
//   node tests/liaison.test.js           DETAIL=1 : montre aussi les logs du bot
const fs = require('fs');
const path = require('path');
const { A, B, pn, LIDS, bench } = require('./banc');

const NEW = '22890000055', OLD = '22890000066';
const failure = (statusCode, message) => Object.assign(new Error(message), { output: { statusCode } });
const QR_END = () => failure(408, 'QR refs attempts ended');
const EXPIRED = `⌛ Le code a expiré, personne ne l'a entré à temps. Refais .pair ${NEW} quand la personne est prête.`;

const TESTS = {
    'code jamais tapé : 408, une seule demande, vraie raison, rien ne reste, et un nouveau .pair marche': async (t) => {
        await t.pair(NEW);
        const sock = await t.socket(1);
        await t.wait(400);
        if (t.codes(sock)) return 'code demandé avant le premier « qr »';
        t.qr(sock);
        if (!await t.told('ABCD-1234')) return 'code non envoyé';
        if (!t.heard(/Valable environ 2 minutes\./)) return 'la durée du code n\'est pas annoncée';
        for (let i = 0; i < 4; i++) { t.qr(sock); await t.wait(20); }
        if (t.codes(sock) !== 1) return `${t.codes(sock)} codes demandés`;
        t.close(sock, QR_END());
        if (!await t.told(EXPIRED)) return `réponse : ${t.last()}`;
        if (!await t.until(() => !fs.existsSync(t.dir(NEW)))) return 'dossier non effacé';
        await t.wait(1500);
        if (t.world.made.length !== 2) return 'reconnexion automatique d\'une session jamais liée';
        if (fs.existsSync(t.dir(NEW))) return 'dossier revenu';

        await t.pair(NEW);
        const again = await t.socket(2);
        t.qr(again);
        if (!await t.until(() => t.codes(again) === 1)) return 'pas de code au second .pair';
        await t.link(again);
        const open = await t.socket(3);
        t.open(open);
        if (!await t.told(`✅ Le +${NEW} est relié.`)) return `réponse : ${t.last()}`;
        const sheet = t.account.info(NEW);
        return sheet.linked === true && !sheet.disabled && fs.existsSync(path.join(t.dir(NEW), 'session.db')) || `fiche : ${JSON.stringify(sheet)}`;
    },

    'bienvenue : une seule fois, à la toute première liaison ; ni reconnexion, ni nouvelle liaison ne la renvoie': async (t) => {
        const welcomes = () => t.world.made.slice(1).flatMap((sock) => sock.sent).filter((s) => /Bienvenue/.test(s.text || ''));
        const linkNow = async (index) => {
            await t.pair(NEW);
            const sock = await t.socket(index);
            t.qr(sock);
            await t.until(() => t.codes(sock) === 1);
            await t.link(sock);
            t.open(await t.socket(index + 1));
            await t.wait(300);
        };
        await linkNow(1);
        if (welcomes().length !== 1 || welcomes()[0].to !== pn(NEW)) return `à la première liaison : ${welcomes().length}`;
        t.close(t.world.made[2], failure(428, 'Connection Closed'));
        t.open(await t.socket(3));
        await t.wait(300);
        if (welcomes().length !== 1) return 'renvoyée à la reconnexion';
        t.close(t.world.made[3], failure(401, 'logged out'));
        if (!await t.until(() => t.account.info(NEW)?.disabled === 'loggedOut')) return 'pas délié';
        await t.wait(300);
        await linkNow(4);
        if (!t.account.info(NEW).linked || t.account.info(NEW).disabled) return 'pas relié de nouveau';
        const others = t.world.made.slice(1).flatMap((sock) => sock.sent);
        return others.length === 1 || `envoyé : ${JSON.stringify(others.map((s) => s.text))}`;
    },

    'code tapé mais liaison non terminée : pas de boucle, et le bot dit qu\'un code a été tapé': async (t) => {
        await t.pair(NEW);
        const sock = await t.socket(1);
        t.qr(sock);
        await t.told('ABCD-1234');
        sock.config.auth.creds.registered = true;
        sock.ev.emit('creds.update', sock.config.auth.creds);
        await t.wait(50);
        t.close(sock, QR_END());
        if (!await t.until(() => t.heard(/^❌ .*code a été tapé/))) return `réponse : ${t.last()}`;
        await t.wait(1500);
        if (t.world.made.length !== 2) return 'reconnexion en boucle';
        return !fs.existsSync(t.dir(NEW)) || 'dossier non effacé';
    },

    'chaque étape est dans les logs, avec l\'heure et sans le code': async (t) => {
        await t.pair(NEW);
        const sock = await t.socket(1);
        t.qr(sock);
        await t.told('ABCD-1234');
        t.close(sock, QR_END());
        await t.told(EXPIRED);
        await t.until(() => !fs.existsSync(t.dir(NEW)));
        const lines = t.logs.filter((line) => line.includes(NEW));
        const missing = [/\.pair demandé/, /Premier QR reçu/, /Code demandé/, /Code donné par WhatsApp/, /expiré.*408/, /effacé/]
            .filter((step) => !lines.some((line) => step.test(line) && /\d\d:\d\d:\d\d/.test(line)));
        if (missing.length) return `étapes absentes : ${missing.join(' ')}\n${lines.join('\n')}`;
        return !t.logs.some((line) => /ABCD-?1234/.test(line)) || 'le code est écrit dans les logs';
    },

    'demande de code refusée : vraie raison, rien ne reste': async (t) => {
        t.world.codeAnswer = async () => { throw new Error('rate-overlimit'); };
        await t.pair(NEW);
        const sock = await t.socket(1);
        t.qr(sock);
        if (!await t.until(() => t.heard(/^❌ .*trop de codes/))) return `réponse : ${t.last()}`;
        await t.wait(1000);
        if (t.world.made.length !== 2 || t.codes(sock) !== 1) return 'nouvel essai automatique';
        return !fs.existsSync(t.dir(NEW)) || 'dossier non effacé';
    },

    'connexion fermée avant le code : vraie raison, pas de nouvel essai': async (t) => {
        await t.pair(NEW);
        t.close(await t.socket(1), failure(428, 'Connection Terminated'));
        if (!await t.until(() => t.heard(/^❌ .*avant de donner un code.*428/))) return `réponse : ${t.last()}`;
        await t.wait(1500);
        if (t.world.made.length !== 2) return 'nouvel essai automatique';
        return !fs.existsSync(t.dir(NEW)) || 'dossier non effacé';
    },

    'WhatsApp ne donne pas de code : abandon, et le code arrivé trop tard ne part pas': async (t) => {
        let late;
        t.world.codeAnswer = () => new Promise((resolve) => { late = resolve; });
        await t.pair(NEW);
        t.qr(await t.socket(1));
        if (!await t.until(() => t.heard(/^❌ .*n'a pas donné de code/))) return `réponse : ${t.last()}`;
        late('ABCD1234');
        await t.wait(1000);
        if (t.heard(/ABCD/)) return 'code envoyé après l\'abandon';
        await t.pair(NEW);
        if (!await t.until(() => t.heard(/^❌ .*ne s'est pas ouverte/))) return `réponse : ${t.last()}`;
        t.qr(t.world.made[2]);
        await t.wait(300);
        if (t.codes(t.world.made[2])) return 'code demandé après l\'abandon';
        return !fs.existsSync(t.dir(NEW)) || 'dossier non effacé';
    },

    'testeur déjà lié : après un 408, il se reconnecte et rien n\'est effacé': async (t) => {
        await t.session(OLD, { account: {} });
        await t.pair(OLD);
        const sock = await t.socket(1);
        t.close(sock, failure(408, 'Connection was lost'));
        const next = await t.socket(2);
        if (!next) return 'pas de reconnexion';
        t.open(next);
        if (!await t.told(`✅ Le +${OLD} est reconnecté, sans code.`)) return `réponse : ${t.last()}`;
        return !t.codes(sock) && !t.codes(next) || 'code demandé';
    },

    'ancien testeur relié de nouveau, code expiré : ses réglages restent': async (t) => {
        await t.session(OLD, { account: {} }, { lid: '7@lid', disabled: 'loggedOut' });
        fs.writeFileSync(path.join(t.dir(OLD), 'data', 'banned.json'), '["x"]');
        await t.pair(OLD);
        const sock = await t.socket(1);
        t.qr(sock);
        await t.told('ABCD-1234');
        t.close(sock, QR_END());
        await t.until(() => t.heard(/^⌛/));
        if (!await t.until(() => t.account.info(OLD)?.disabled === 'notLinked')) return 'il serait relancé au prochain démarrage';
        await t.wait(300);
        return fs.readFileSync(path.join(t.dir(OLD), 'data', 'banned.json'), 'utf8') === '["x"]' || 'réglages perdus';
    },

    'démarrage : les jamais liés sont effacés, les testeurs liés intacts': async (t) => {
        const LINKED = '22890000071', LOOP = '22890000072', EMPTY = '22890000073', PAST = '22890000074', BROKEN = '22890000075', CUT = '22890000076';
        await t.session(LINKED, { account: {}, registered: true });
        await t.session(LOOP, { registered: true, me: { id: pn(LOOP) }, pairingCode: 'X' }); // le cas réel : en boucle
        t.account.prepare(EMPTY, { disabled: 'notLinked' });
        await t.session(PAST, {}, { lid: '8@lid' });
        await t.session(BROKEN, { account: {} });
        for (const end of ['-wal', '-shm']) fs.rmSync(path.join(t.dir(BROKEN), `session.db${end}`), { force: true });
        fs.writeFileSync(path.join(t.dir(BROKEN), 'session.db'), 'ceci n\'est pas une base');
        await t.session(CUT, { account: {} }, { disabled: 'unpaired' });
        const started = await t.supervisor();
        const left = t.account.list();
        for (const number of [LOOP, EMPTY]) if (left.includes(number)) return `${number} pas effacé`;
        for (const number of [A, LINKED, PAST, BROKEN, CUT]) if (!left.includes(number)) return `${number} effacé à tort`;
        if (t.account.info(CUT).disabled !== 'unpaired') return 'fiche changée';
        if (t.account.info(LINKED).disabled || !(await t.creds(LINKED)).account) return 'testeur lié touché';
        return started.join() === [A, LINKED, BROKEN].join() || `démarrés : ${started}`;
    },

    '.unpair : « coupé » est dit une fois la connexion vraiment arrêtée ; .pair la rouvre sans code': async (t) => {
        await t.session(OLD, { account: {} }, { linked: true });
        await t.pair(OLD);
        const sock = await t.socket(1);
        t.open(sock);
        if (!await t.told(`✅ Le +${OLD} est reconnecté, sans code.`)) return `réponse : ${t.last()}`;
        await t.receive(`.unpair ${OLD}`);
        if (!await t.until(() => t.heard(new RegExp(`^✅ .*${OLD}.* est coupé\\. Sa session est gardée`)))) return `réponse : ${t.last()}`;
        await t.wait(1000);
        if (t.world.made.length !== 2) return 'il se reconnecte tout seul';
        if (!(await t.creds(OLD)).account) return 'session perdue';
        await t.pair(OLD);
        t.open(await t.socket(2));
        return await t.until(() => t.told(`✅ Le +${OLD} est reconnecté, sans code.`)) && !t.codes(t.world.made[2]) || `réponse : ${t.last()}`;
    },

    'processus principal : qui est connecté ; un compte coupé l\'est sur le disque, et « coupé » attend l\'arrêt': async (t) => {
        await t.session(OLD, { account: {} }, { linked: true });
        await t.supervisor();
        const [child] = t.children, last = () => child.got.at(-1);
        child.emit('message', { type: 'opened', number: OLD });
        child.emit('message', { type: 'request', id: 1, action: 'online' });
        if (last().event !== 'online' || last().numbers.join() !== OLD) return `connectés : ${JSON.stringify(last())}`;
        child.emit('message', { type: 'request', id: 2, action: 'unpair', number: OLD });
        if (last().type !== 'stop' || t.account.info(OLD).disabled !== 'unpaired') return `arrêt : ${JSON.stringify(last())}`;
        child.emit('message', { type: 'gone', number: OLD });
        child.emit('message', { type: 'event', id: last().id, event: 'stopped' });
        if (last().id !== 2 || last().event !== 'stopped') return `réponse : ${JSON.stringify(last())}`;
        child.emit('message', { type: 'request', id: 3, action: 'online' });
        if (last().numbers.length) return 'encore connecté';
        child.emit('message', { type: 'request', id: 4, action: 'unpair', number: A });
        return last().event === 'failed' && !t.account.info(A).disabled || 'le compte principal a été coupé';
    },

    'plus de « No antibadword config found » à chaque message': async (t) => {
        await t.receive('bonjour', { remoteJid: '1203630000001@g.us', fromMe: false, participant: pn(B) });
        return !t.logs.some((line) => /No antibadword/.test(line)) || 'ligne encore là';
    }
};

async function phase(name) {
    // faux-whatsapp.js divise par 20 les délais jusqu'à 20 s, pas les autres
    process.env.PAIR_ANSWER_MS = /abandon/.test(name) ? '20000' : '30000';
    const { world, wait } = require(path.join(__dirname, 'faux-whatsapp.js'));
    const root = process.cwd();
    const logs = [];
    for (const kind of ['log', 'warn', 'info', 'error']) console[kind] = (...args) => logs.push(args.map((a) => a?.stack || String(a)).join(' '));
    world.lids = LIDS;
    world.group.participants = [{ id: pn(A), admin: 'superadmin' }, { id: pn(B), admin: null }];
    const account = require(path.join(root, 'lib/account'));
    const { useSqliteAuth } = require(path.join(root, 'lib/sqliteAuth'));
    const until = async (test, ms = 5000) => {
        for (const end = performance.now() + ms; performance.now() < end; await wait(20)) if (test()) return true;
        return !!test();
    };
    const sessionOf = (number) => useSqliteAuth(path.join(account.dirOf(number), 'session.db'));
    async function session(number, creds, sheet = {}) {
        account.prepare(number, sheet);
        const auth = await sessionOf(number);
        Object.assign(auth.state.creds, creds.account ? { me: { id: `${number}:3@s.whatsapp.net`, name: 'X' } } : {}, creds);
        await auth.saveCreds();
        auth.close();
    }
    await session(A, { account: {}, me: { id: `${A}:3@s.whatsapp.net`, lid: LIDS[pn(A)].replace('@', ':3@'), name: 'Kofi' } }, { main: true });

    let main = null;
    const boot = async () => { // le compte principal tourne dans le vrai worker ; le superviseur est imité ici
        if (main) return;
        process.connected = true;
        process.send = (message) => setImmediate(() => process.emit('message', message.type === 'request'
            ? { type: message.action === 'unpair' ? 'stop' : message.action, id: message.id, number: message.number } : message));
        process.argv[2] = JSON.stringify({ numbers: [A], linkNumber: null, pairingCode: false, delayMs: 0 });
        require(path.join(root, 'worker.js'));
        await until(() => world.made.length);
        main = world.made[0];
        main.ev.emit('connection.update', { connection: 'open' });
        await wait(100);
    };
    const receive = async (text, key = {}) => {
        await boot();
        main.ev.emit('messages.upsert', { type: 'notify', messages: [{
            key: { remoteJid: pn(A), fromMe: true, id: `M${Math.random()}`, ...key }, message: { conversation: text }, messageTimestamp: Math.floor(Date.now() / 1000)
        }] });
        await wait(100);
    };
    const t = {
        world, wait, until, logs, account, session, receive,
        dir: (number) => account.dirOf(number),
        creds: async (number) => { const auth = await sessionOf(number); auth.close(); return auth.state.creds; },
        pair: (number) => receive(`.pair ${number}`),
        socket: async (index) => { await until(() => world.made[index], 7000); return world.made[index]; },
        qr: (sock) => sock.ev.emit('connection.update', { qr: 'REF' }),
        codes: (sock) => sock.calls.filter(([called]) => called === 'requestPairingCode').length,
        open: (sock) => sock.ev.emit('connection.update', { connection: 'open' }),
        close: (sock, error) => sock.ev.emit('connection.update', { connection: 'close', lastDisconnect: { error } }),
        // le bon code est tapé : WhatsApp signe l'appareil, puis demande de redémarrer
        link: async (sock) => {
            Object.assign(sock.config.auth.creds, { registered: true, account: {}, me: { id: `${NEW}:1@s.whatsapp.net`, name: 'Y' } });
            sock.ev.emit('creds.update', sock.config.auth.creds);
            sock.ev.emit('connection.update', { isNewLogin: true });
            await wait(50);
            t.close(sock, failure(515, 'Restart Required'));
        },
        heard: (pattern) => main.sent.some((s) => pattern.test(s.text || '')),
        told: (text) => until(() => main.sent.some((s) => s.text === text)),
        last: () => main.sent.at(-1)?.text,
        children: [],
        // le vrai index.js ; renvoie les numéros confiés aux processus
        supervisor: async () => {
            const started = [];
            require('child_process').fork = (file, [options]) => {
                started.push(...JSON.parse(options).numbers);
                const child = Object.assign(new (require('events'))(), { connected: true, got: [], send(message) { child.got.push(message); }, kill() { } });
                t.children.push(child);
                return child;
            };
            process.argv.length = 2;
            require(path.join(root, 'index.js'));
            await until(() => started.length);
            return started;
        }
    };
    let verdict;
    try { verdict = await TESTS[name](t); } catch (error) { verdict = error.stack; }
    fs.writeSync(1, `RESULTAT ${JSON.stringify({ verdict, logs: process.env.DETAIL || verdict !== true ? logs.slice(-25) : [] })}\n`);
    process.kill(process.pid, 'SIGKILL');
}

async function main() {
    const { slot, life } = bench(__filename);
    let failed = 0;
    await Promise.all(Object.keys(TESTS).map((name) => slot(async (accounts) => {
        const { verdict, crash, logs } = await life(accounts, name);
        if (verdict !== true) failed++;
        console.log(verdict === true ? `OK     ${name}` : `ÉCHEC  ${name} : ${verdict || crash}`);
        if (process.env.DETAIL) console.log(logs?.map((line) => `         ${line}`).join('\n'));
    })));
    console.log(`\ntotal : ${Object.keys(TESTS).length - failed} réussis, ${failed} échecs`);
    process.exit(failed ? 1 : 0);
}

if (process.argv[2] === '--phase') phase(JSON.parse(process.argv[3]));
else main();
