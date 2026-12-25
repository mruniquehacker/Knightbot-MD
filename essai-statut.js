// Essai de publication d'un statut, en dehors du bot, pour trouver pourquoi rien n'apparaît.
//   node essai-statut.js [numéro-de-test] [--compte <numéro>]
// ARRÊTE LE BOT D'ABORD : deux connexions sur la même session se coupent.
// Tout ce que WhatsApp répond est écrit dans essais/statut-<date>.log.
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { execFileSync } = require('child_process');
const pino = require('pino');
const baileys = require('@whiskeysockets/baileys');
const account = require('./lib/account');
const { useSqliteAuth } = require('./lib/sqliteAuth');
const nameSearch = require('./lib/nameSearch');
const appSync = require('./lib/appSync');

const RECEIPTS_MS = Number(process.env.ESSAI_ATTENTE_MS ?? 45000); // accusés de réception à attendre
const SETTLE_MS = Number(process.env.ESSAI_PAUSE_MS ?? 8000);      // après la connexion
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
const logDir = path.join(__dirname, 'essais');
const logFile = path.join(logDir, `statut-${stamp}.log`);
// les numéros sont masqués : seuls les 4 derniers chiffres restent
const mask = (text) => String(text).replace(/\d{5,}(\d{4})(?=(:\d+)?@)/g, '…$1');
function log(line) {
    const clean = mask(line);
    console.log(clean);
    fs.appendFileSync(logFile, clean + '\n');
}
const note = (line) => fs.appendFileSync(logFile, mask(line) + '\n'); // journal seulement

const reader = readline.createInterface({ input: process.stdin, output: process.stdout });
const queue = [];
let waiting = null;
reader.on('line', (line) => { if (waiting) { waiting(line); waiting = null; } else queue.push(line); });
const ask = (question) => new Promise((resolve) => {
    process.stdout.write(question);
    const done = (answer) => { note(`${question}${answer}`); resolve(answer.trim()); };
    if (queue.length) done(queue.shift()); else waiting = done;
});
const yes = async (question) => /^o(ui)?$/i.test(await ask(`${question} (o/n) `));

const user = (jid) => String(jid || '').split('@')[0].split(':')[0];
const bare = (jid) => (jid ? `${user(jid)}@${String(jid).split('@')[1]}` : null);
const isLid = (jid) => jid.endsWith('@lid');

// Un nœud reçu du serveur, en clair
function show(node, depth = 0) {
    const pad = '  '.repeat(depth);
    const attrs = Object.entries(node.attrs || {}).map(([k, v]) => ` ${k}='${v}'`).join('');
    if (Array.isArray(node.content) && node.content.length) {
        return `${pad}<${node.tag}${attrs}>\n${node.content.map((c) => show(c, depth + 1)).join('\n')}\n${pad}</${node.tag}>`;
    }
    const size = node.content ? ` [${node.content.length} octets]` : '';
    return `${pad}<${node.tag}${attrs}/>${size}`;
}

// Résumé du paquet envoyé : destinataires par format, sans le contenu chiffré
function summarize(xml) {
    const head = xml.slice(0, xml.indexOf('>') + 1);
    const to = [...xml.matchAll(/<to jid='([^']+)'/g)].map((m) => m[1]);
    const list = to.length <= 12 ? ` : ${to.join(', ')}` : '';
    const count = (test) => to.filter(test).length;
    const types = [...xml.matchAll(/<enc ([^>]*?)\/?>/g)].map((m) => m[1]);
    return `${head}\n  ${to.length} appareils destinataires (${count(isLid)} en @lid, ${count((j) => j.endsWith('@s.whatsapp.net'))} en numéro)${list}\n` +
        `  blocs chiffrés : ${[...new Set(types)].slice(0, 6).join(' | ')}`;
}

let current = null; // essai en cours : { id, ack, receipts }
const sent = new Map(); // pour renvoyer un message si un appareil le redemande

function watchFrames(sock, me) {
    sock.ws.on('frame', (node) => {
        if (!node?.tag) return;
        if (node.tag === 'stream:error' || node.tag === 'failure') return log(`REÇU\n${show(node)}`);
        if (!current) return;
        const items = Array.isArray(node.content) ? node.content.flatMap((c) => (Array.isArray(c.content) ? c.content : [])) : [];
        if (node.attrs?.id !== current.id && !items.some((i) => i.attrs?.id === current.id)) return;
        log(`REÇU\n${show(node)}`);
        if (node.tag === 'ack') current.ack = node.attrs.error ? `refusé, erreur ${node.attrs.error}` : 'accepté';
        if (node.tag === 'receipt') {
            const from = node.attrs.participant || node.attrs.from;
            const mine = [me.phone, me.lid].map(user).includes(user(from));
            current.receipts.push({ who: mine ? 'mes appareils' : 'autres', from: user(from), type: node.attrs.type || 'reçu' });
        }
    });
}

// Ce que Baileys lui-même dit : avertissements, erreurs, et le paquet du statut
function logger() {
    return pino({ level: 'trace' }, {
        write(line) {
            let entry;
            try { entry = JSON.parse(line); } catch (_) { return; }
            if (entry.msg === 'xml send' && current && entry.xml?.includes(current.id)) {
                log(`ENVOYÉ\n${summarize(entry.xml)}`);
            } else if (entry.level >= 40) {
                note(`Baileys ${entry.level >= 50 ? 'ERREUR' : 'attention'} : ${entry.msg} ${entry.err?.message || ''} ${entry.attrs ? JSON.stringify(entry.attrs) : ''}`);
            }
        }
    });
}

async function connect(me, auth) {
    const { version } = await baileys.fetchLatestBaileysVersion();
    for (let attempt = 1; attempt <= 4; attempt++) {
        const log_ = logger();
        const sock = baileys.default({
            version,
            logger: log_,
            browser: baileys.Browsers.android('17'),
            auth: { creds: auth.state.creds, keys: baileys.makeCacheableSignalKeyStore(auth.state.keys, pino({ level: 'silent' })) },
            syncFullHistory: false,
            getMessage: async (key) => sent.get(key.id),
            connectTimeoutMs: 60000,
            defaultQueryTimeoutMs: 60000
        });
        sock.ev.on('creds.update', () => auth.saveCreds());
        // contacts et confidentialité : mêmes modules que le bot
        const on = (event, handler) => sock.ev.on(event, (...args) => account.run(me, () => handler(...args)));
        nameSearch.bind({ on });
        on('settings.update', (update) => appSync.handleSettingsUpdate(sock, update));

        const result = await new Promise((resolve) => {
            let timer = null;
            sock.ev.on('connection.update', ({ connection, lastDisconnect, receivedPendingNotifications }) => {
                if (connection === 'open') timer = setTimeout(() => resolve({ ok: true }), 30000);
                if (receivedPendingNotifications) { clearTimeout(timer); timer = setTimeout(() => resolve({ ok: true }), SETTLE_MS); }
                if (connection === 'close') { clearTimeout(timer); resolve({ code: lastDisconnect?.error?.output?.statusCode, message: lastDisconnect?.error?.message }); }
            });
        });
        if (result.ok) return sock;
        log(`Connexion fermée (${result.message}, code ${result.code}).`);
        if (result.code === baileys.DisconnectReason.loggedOut) throw new Error('session déconnectée depuis le téléphone');
        if (result.code === baileys.DisconnectReason.connectionReplaced) throw new Error('la session est ouverte ailleurs : arrête le bot');
        await wait(3000);
    }
    throw new Error('connexion impossible');
}

// Publie et rapporte tout. Renvoie le résultat de l'essai.
async function attempt(sock, label, content, jids, additionalAttributes) {
    const message = await baileys.generateWAMessage('status@broadcast', content, {
        userJid: sock.user.id,
        upload: sock.waUploadToServer,
        messageId: baileys.generateMessageIDV2(sock.user.id),
        backgroundColor: '#1F2C34'
    });
    current = { id: message.key.id, ack: 'aucune réponse', receipts: [] };
    sent.set(message.key.id, message.message);
    log(`\n=== ${label} ===`);
    log(`identifiant ${message.key.id} ; ${jids.length} destinataire(s) demandé(s)` +
        (jids.length <= 4 ? ` : ${jids.join(', ')}` : '') + (additionalAttributes ? ` ; ${JSON.stringify(additionalAttributes)}` : ''));
    const started = Date.now();
    try {
        await sock.relayMessage('status@broadcast', message.message,
            { messageId: message.key.id, statusJidList: jids, awaitServerAck: true, additionalAttributes });
        current.ack = 'accepté';
    } catch (error) {
        const code = Number(error.data) || error.output?.statusCode;
        if (current.ack === 'aucune réponse' || !current.ack.startsWith('refusé')) current.ack = `échec : ${error.message} (code ${code ?? '?'})`;
        log(`ERREUR : ${error.message} (code ${code ?? '?'})`);
    }
    log(`Réponse du serveur : ${current.ack} (${Math.round((Date.now() - started) / 1000)} s)`);
    if (current.ack === 'accepté') {
        console.log(`J'attends les accusés de réception (${Math.round(RECEIPTS_MS / 1000)} s). Regarde les téléphones.`);
        await wait(RECEIPTS_MS);
    }
    const count = (who, retry) => new Set(current.receipts.filter((r) => r.who === who && (r.type === 'retry') === retry).map((r) => r.from)).size;
    const result = {
        label,
        ack: current.ack,
        receipts: `reçu par mes appareils : ${count('mes appareils', false) ? 'oui' : 'non'}, par ${count('autres', false)} autre(s) ; ` +
            `demandes de renvoi (indéchiffrable) : ${current.receipts.filter((r) => r.type === 'retry').length}`
    };
    log(result.receipts);
    return result;
}

async function devices(sock, label, jid) {
    try {
        const found = await sock.getUSyncDevices([jid], false, false);
        const theirs = found.filter((d) => user(d.jid) === user(jid) || d.user === user(jid));
        log(`appareils ${label} : ${theirs.length} trouvé(s) sur ${found.length}`);
    } catch (error) {
        log(`appareils ${label} : erreur (${error.message})`);
    }
}

// Contacts du répertoire autorisés par les réglages, dans le format voulu. Prudence : on ne garde
// que les contacts dont on connaît le numéro ET le @lid, et dont aucun des deux n'est exclu.
async function wave(sock, me, format) {
    if (!nameSearch.getContacts().some((c) => c.saved)) await appSync.fullSync(sock);
    if (!await appSync.upToDate(sock)) throw new Error('impossible de vérifier ton réglage de confidentialité');
    const privacy = appSync.loadPrivacy(sock);
    if (!privacy || ![0, 1, 2].includes(privacy.mode)) throw new Error('réglage de confidentialité inconnu : aucun envoi');
    const blocked = await sock.fetchBlocklist();
    const book = nameSearch.getContacts().filter((c) => c.saved).map((c) => c.ids.map(bare));
    const mapping = sock.signalRepository.lidMapping;
    const all = [...new Set([...book.flat(), ...privacy.userJid.map(bare), ...blocked.map(bare)])];
    const pairs = new Map(); // identifiant -> l'autre forme
    for (const [method, list] of [['getLIDsForPNs', all.filter((j) => !isLid(j))], ['getPNsForLIDs', all.filter(isLid)]]) {
        for (let i = 0; i < list.length; i += 500) {
            for (const p of await mapping[method](list.slice(i, i + 500)) || []) {
                pairs.set(bare(p.pn), bare(p.lid));
                pairs.set(bare(p.lid), bare(p.pn));
            }
        }
    }
    const forms = (ids) => [...new Set(ids.flatMap((j) => [j, pairs.get(j)]).filter(Boolean))];
    const listed = new Set(forms(privacy.userJid.map(bare)));
    const excluded = new Set(forms([...blocked.map(bare), me.phone, me.lid, ...(privacy.mode === 1 ? privacy.userJid.map(bare) : [])]));
    const chosen = new Set();
    for (const ids of book) {
        const known = forms(ids);
        const phone = known.find((j) => !isLid(j));
        const lid = known.find(isLid);
        if (!phone || !lid || known.some((j) => excluded.has(j))) continue;
        if (privacy.mode === 0 && !known.some((j) => listed.has(j))) continue;
        chosen.add(format === 'lid' ? lid : phone);
    }
    return [...chosen];
}

function lock() {
    const file = path.join(account.root(), '.lock');
    try {
        const pid = Number(fs.readFileSync(file, 'utf8'));
        if (pid) {
            process.kill(pid, 0); // lève une erreur si ce processus n'existe plus
            console.log(`Le bot tourne (processus ${pid}). Arrête-le d'abord (Ctrl+C dans son terminal).`);
            process.exit(1);
        }
    } catch (error) {
        if (!['ENOENT', 'ESRCH'].includes(error.code)) throw error;
    }
    fs.writeFileSync(file, String(process.pid));
    process.on('exit', () => { try { fs.rmSync(file, { force: true }); } catch (_) { } });
}

function testPhoto() {
    const file = path.join(logDir, 'photo-test.jpg');
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=640x640', '-frames:v', '1', file]);
    return file;
}

async function main() {
    const args = process.argv.slice(2);
    const at = args.indexOf('--compte');
    const wanted = at >= 0 ? args.splice(at, 2)[1] : null;
    const number = wanted || account.list().find((n) => account.info(n)?.main);
    if (!number || !account.info(number)) throw new Error('compte introuvable (--compte <numéro>)');
    lock();
    fs.mkdirSync(logDir, { recursive: true });

    let test = (args[0] || await ask('Numéro de test, avec l\'indicatif (ex. 22890123456) : ')).replace(/\D/g, '');
    if (test.length < 8 || test === number) throw new Error('il faut un autre numéro que le tien, avec l\'indicatif');

    const me = account.get(number);
    await account.run(me, async () => {
        const auth = await useSqliteAuth(path.join(me.dir, 'session.db'));
        if (!auth.state.creds.account && !auth.state.creds.registered) throw new Error('ce compte n\'est pas relié');
        log(`Essai du ${new Date().toLocaleString('fr-FR')} ; Baileys ${require('@whiskeysockets/baileys/package.json').version}`);
        const sock = await connect(me, auth);
        const own = { phone: `${number}@s.whatsapp.net`, lid: bare(sock.user?.lid || auth.state.creds.me?.lid) };
        watchFrames(sock, own);
        log(`Connecté. Mon compte a un @lid : ${own.lid ? 'oui' : 'non'}`);

        const testPn = `${test}@s.whatsapp.net`;
        const testLid = bare((await sock.signalRepository.lidMapping.getLIDsForPNs([testPn]))?.[0]?.lid);
        log(`Numéro de test : ${testLid ? '@lid trouvé' : '@lid INTROUVABLE (est-il sur WhatsApp ?)'}`);
        await devices(sock, 'de moi, par numéro', own.phone);
        if (own.lid) await devices(sock, 'de moi, par @lid', own.lid);
        await devices(sock, 'du test, par numéro', testPn);
        if (testLid) await devices(sock, 'du test, par @lid', testLid);
        console.log('\nLes deux téléphones doivent avoir enregistré le numéro de l\'autre.');

        const variants = [{ key: 'A', name: 'numéros (@s.whatsapp.net)', format: 'pn', jids: [own.phone, testPn] }];
        if (own.lid && testLid) variants.push({ key: 'B', name: '@lid', format: 'lid', jids: [own.lid, testLid] });
        const extra = [];
        if (own.lid && testLid) {
            extra.push({ key: 'C', name: '@lid + addressing_mode=lid', format: 'lid', jids: [own.lid, testLid], attrs: { addressing_mode: 'lid' } });
        }
        extra.push({ key: 'D', name: 'numéros + addressing_mode=pn', format: 'pn', jids: [own.phone, testPn], attrs: { addressing_mode: 'pn' } });

        const results = [];
        const run = async (variant, content, label, jids = variant.jids) => {
            const result = await attempt(sock, label, content, jids, variant.attrs);
            result.phone = await yes('Le statut apparaît-il sur TON téléphone ?');
            result.other = await yes('Apparaît-il sur le téléphone de TEST ?');
            result.variant = variant;
            results.push(result);
            return result;
        };
        const textOf = (v) => ({ text: `test ${v.key}` });
        for (const v of variants) await run(v, textOf(v), `texte « test ${v.key} » — ${v.name}`);
        const good = () => results.find((r) => r.phone && r.other);
        if (!good() && await yes('Aucune forme n\'est visible partout. Essayer deux autres variantes ?')) {
            for (const v of extra) await run(v, textOf(v), `texte « test ${v.key} » — ${v.name}`);
        }

        const winner = good()?.variant;
        if (!winner) {
            log('\n❌ Aucun essai n\'a fait apparaître le statut sur les deux téléphones. La publication NE MARCHE PAS.');
        } else {
            log(`\nLe texte marche avec : ${winner.name}.`);
            const photo = await run(winner, { image: { url: testPhoto() }, caption: 'test photo' }, `photo — ${winner.name}`);
            let go = photo.phone && photo.other;
            if (!go) log('❌ La photo n\'apparaît pas : je m\'arrête avant les essais à 50 et 500.');
            for (const size of [50, 500]) {
                if (!go) break;
                let jids;
                try {
                    jids = (await wave(sock, own, winner.format)).filter((j) => !winner.jids.includes(j)).slice(0, size);
                } catch (error) {
                    log(`Palier ${size} impossible : ${error.message}`);
                    break;
                }
                console.log(`\nPalier ${size} : « test ${size} » sera visible par ${jids.length} VRAIS contacts (et toi, et le test).`);
                if (await ask('Tape OUI en majuscules pour publier, autre chose pour arrêter : ') !== 'OUI') break;
                const result = await run(winner, { text: `test ${size}` }, `texte à ${jids.length} contacts — ${winner.name}`,
                    [...jids, ...winner.jids]);
                go = result.ack === 'accepté' && result.phone;
                if (jids.length < size) break;
            }
        }

        log('\n=== Bilan ===');
        for (const r of results) {
            log(`${r.label}\n  serveur : ${r.ack}\n  ${r.receipts}\n  vu sur mon téléphone : ${r.phone ? 'oui' : 'non'} ; sur le test : ${r.other ? 'oui' : 'non'}`);
        }
        log(`\nJournal complet : ${logFile}`);
        await wait(3000);
        sock.end(undefined);
        await wait(1500);
        auth.close();
    });
}

main().then(() => process.exit(0)).catch((error) => {
    console.log(`Essai arrêté : ${error.message}`);
    if (fs.existsSync(logDir)) note(`Essai arrêté : ${error.stack}`);
    process.exit(1);
});
