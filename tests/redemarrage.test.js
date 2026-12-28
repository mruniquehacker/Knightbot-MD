// .restart de bout en bout : le vrai gardien.js, le vrai index.js et le vrai worker.js, dans une copie, avec un faux WhatsApp.
// Ni PM2, ni le vrai bot, ni les vrais comptes : l'essai joue le rôle de PM2 (il relance le gardien, sauf code 78).
//   node tests/redemarrage.test.js [mots du nom]      DETAIL=1 : montre les logs du bot
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const { place, compiled } = require('./places');

const OWNER = require('../settings').ownerNumber;
const OTHERS = ['22890000011', '22890000012', '22890000013'];
const NUMBERS = [...OTHERS, OWNER];
const pn = (number) => `${number}@s.whatsapp.net`;
const GROUP = '1203630000001@g.us', SLOW = 'LENT@g.us';
const DONE = '✅ Redémarré. 4 comptes reconnectés sur 4.';
const project = path.join(__dirname, '..');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const isAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (_) { return false; } };

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'mawulabs-redemarrage-'));
const model = path.join(base, 'modele');
const cache = compiled(base);
const children = new Set();
process.on('exit', () => {
    for (const child of children) try { process.kill(-child.pid, 'SIGKILL'); } catch (_) { /* déjà arrêté */ }
    fs.rmSync(base, { recursive: true, force: true });
});
process.on('SIGINT', () => process.exit(130));

// Le code, dans un dépôt git à lui, et quatre comptes déjà liés
async function prepareModel() {
    for (const item of ['commands', 'lib', 'data-langage', 'assets', '.gitignore', 'package.json', 'NOUVEAUTES.md', ...fs.readdirSync(project).filter((name) => name.endsWith('.js'))]) {
        fs.cpSync(path.join(project, item), path.join(model, item), { recursive: true });
    }
    fs.symlinkSync(path.join(project, 'node_modules'), path.join(model, 'node_modules'));
    fs.appendFileSync(path.join(model, '.gitignore'), 'node_modules\nfaux/\n');
    fs.mkdirSync(path.join(model, 'faux', 'ordres'), { recursive: true });
    const git = (...args) => execFileSync('git', ['-c', 'user.name=Essai', '-c', 'user.email=essai@localhost', ...args], { cwd: model, stdio: 'pipe' });
    git('init', '-q', '-b', 'travail');
    git('add', '.');
    git('commit', '-q', '-m', 'Départ');
    process.env.ACCOUNTS_DIR = path.join(model, 'accounts');
    const account = require('../lib/account');
    const { useSqliteAuth } = require('../lib/sqliteAuth');
    for (const number of NUMBERS) {
        account.prepare(number, { main: number === OWNER });
        const auth = await useSqliteAuth(path.join(account.dirOf(number), 'session.db'));
        Object.assign(auth.state.creds, { account: {}, me: { id: `${number}:3@s.whatsapp.net`, lid: `9${number}:3@lid`, name: 'Kofi' } });
        await auth.saveCreds();
        auth.close();
    }
}

function life(name) {
    const code = path.join(base, name);
    fs.cpSync(model, code, { recursive: true, verbatimSymlinks: true });
    const faux = path.join(code, 'faux');
    const { copies } = require('../lib/gardien/copies');
    const versions = copies(code);
    let keeper = null, count = 0, logs = '';
    const until = async (test, ms = 30000) => {
        for (const end = Date.now() + ms; Date.now() < end; await wait(50)) if (test()) return true;
        return !!test();
    };
    const t = {
        code, until, versions, OWNER,
        file: (one) => path.join(code, one),
        read: (one) => fs.readFileSync(path.join(code, one), 'utf8'),
        write: (one, text) => fs.writeFileSync(path.join(code, one), text),
        git: (...args) => execFileSync('git', args, { cwd: code, encoding: 'utf8', stdio: 'pipe' }).trim(),
        state: () => { try { return JSON.parse(t.read('versions/etat.json')); } catch (_) { return {}; } },
        seed: (more) => { // cette version a déjà marché : pas d'essai au premier lancement
            const id = versions.take();
            t.write('versions/etat.json', JSON.stringify({ good: id, run: id, clean: false, ...more }));
            return id;
        },
        logs: () => logs,
        start(env = {}) {
            keeper = spawn(process.execPath, ['gardien.js'], {
                cwd: code, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
                env: {
                    PATH: process.env.PATH, HOME: base, NODE_ENV: 'test', NODE_COMPILE_CACHE: cache, SANS_PRECHAUFFE: '1', ESSAI_MS: '9000', ENTRE_MS: '9000', FIN_MS: '15000', RELANCE_MS: '20', SYNC_OPEN_DELAY_MS: '600000',
                    NODE_OPTIONS: `--require ${path.join(__dirname, 'faux-worker.js')}`, FAUX_DIR: faux, FAUX_RACINE: code, ...env
                }
            });
            children.add(keeper);
            keeper.ended = new Promise((resolve) => keeper.on('exit', (exit, signal) => resolve(signal || exit)));
            for (const stream of [keeper.stdout, keeper.stderr]) stream.on('data', (data) => { logs += data; });
            return keeper;
        },
        keeper: () => keeper,
        journal: () => (fs.existsSync(path.join(faux, 'journal')) ? fs.readFileSync(path.join(faux, 'journal'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []),
        opened: (n = 1) => until(() => NUMBERS.every((number) => t.journal().filter((e) => e.what === 'open' && e.number === number).length >= n)),
        sent: (pattern, number = OWNER) => t.journal().filter((e) => e.what === 'sent' && e.number === number && pattern.test(e.text)),
        hears: (pattern, ms) => until(() => t.sent(pattern).length, ms),
        receive(text, { number = OWNER, chat = pn(number), at = Date.now(), id = `M${++count}`, ...more } = {}) {
            const file = path.join(faux, 'ordres', `${String(++count).padStart(4, '0')}.json`);
            fs.writeFileSync(`${file}.part`, JSON.stringify({ number, chat, text, at, id, ...more }));
            fs.renameSync(`${file}.part`, file);
            return id;
        },
        worker: () => t.journal().findLast((e) => e.what === 'open')?.pid,
        // ce que le bot écrit ailleurs que chez moi
        elsewhere: () => t.journal().filter((e) => e.what === 'sent' && !(e.number === OWNER && e.to === pn(OWNER))),
        // les connexions d'un compte : 'off' coupe sans retour, 'on' laisse revenir, 'loggedOut' : délié depuis le téléphone
        network: (number, state) => fs.writeFileSync(path.join(faux, `reseau-${number}`), state)
    };
    return t;
}

const change = (t, file, from, to) => { const text = t.read(file); if (!text.includes(from)) throw new Error(`« ${from} » absent de ${file}`); t.write(file, text.replace(from, to)); };
const APART = (t, version) => { // les comptes de cette version : l'un après l'autre, avec une pause
    const opens = t.journal().filter((e) => e.what === 'open' && e.version === version);
    const gaps = opens.slice(1).map((e, i) => e.at - opens[i].at);
    return (opens.length === 4 && gaps.every((gap) => gap >= 120)) || `écarts entre comptes : ${gaps.join(', ')} ms pour ${opens.length} comptes (les pauses durent 20 fois moins ici)`;
};

const TESTS = {
    '.restart depuis un groupe : nouvelle version, « 4 comptes reconnectés sur 4 », rien d\'écrit dans le groupe, pas deux fois': async (t) => {
        const old = t.seed();
        t.start();
        if (!await t.opened()) return 'pas démarré';
        change(t, 'commands/ping.js', '\n', '\n// nouvelle version\n');
        const id = t.receive('.restart', { chat: GROUP, participant: pn(OWNER) });
        if (!await t.hears(/^🔄 Je redémarre/)) return 'pas de réponse';
        if (!await t.hears(/^✅/)) return 'pas de message au retour';
        const [{ text, to, version }] = t.sent(/^✅/);
        if (text !== DONE || to !== pn(OWNER)) return `${to} : ${text}`;
        if (version === old || version !== t.versions.take()) return 'ce n\'est pas le nouveau code qui tourne';
        const apart = APART(t, version);
        if (apart !== true) return apart;
        // le même message, renvoyé par WhatsApp ; puis une nouvelle demande trop tôt
        t.receive('.restart', { id });
        t.receive('.reboot');
        if (!await t.hears(/^⏳ J'ai redémarré il y a moins de 2 minutes\. Réessaie dans \d+ s\.$/)) return `trop tôt : ${t.sent(/⏳|❌/).map((e) => e.text)}`;
        if (!await t.until(() => t.state().good === version)) return 'nouvelle version jamais gardée comme bonne';
        await wait(500);
        if (t.sent(/^✅/).length !== 1 || t.sent(/^🔄/).length !== 1) return 'redémarré ou dit deux fois';
        // l'essai est fini : une autre demande passe, avec le même code
        t.receive('.bot redemarre stp');
        if (!await t.until(() => t.sent(/^✅/).length === 2)) return `2e redémarrage : ${t.sent(/./).at(-1).text}`;
        const elsewhere = t.elsewhere();
        return !elsewhere.length || `écrit ailleurs : ${JSON.stringify(elsewhere[0])}`;
    },

    'code cassé : il ne redémarre pas, dit où en une ligne, et continue de tourner': async (t) => {
        t.seed();
        t.start();
        await t.opened();
        const pid = t.worker();
        t.write('commands/casse.js', 'const a = 1;\nconst b = {;\n');
        t.receive('.restart');
        if (!await t.hears(/^❌/)) return 'faute d\'écriture : pas de réponse';
        const [first] = t.sent(/^❌/);
        if (!/^❌ Je n'ai pas redémarré, le nouveau code a une erreur : commands\/casse\.js ligne 2 : .+$/.test(first.text) || first.text.includes('\n')) return first.text;
        // bien écrit, mais la commande ne se charge pas
        t.write('commands/casse.js', 'const a = 1;\nmodule.exports.commands = [{ name: nexistePas }];\n');
        t.receive('.restart');
        if (!await t.until(() => t.sent(/^❌/).length === 2)) return 'chargement raté : pas de réponse';
        const second = t.sent(/^❌/)[1].text;
        if (!/casse\.js.*nexistePas is not defined/.test(second) || second.includes('\n')) return second;
        // une phrase « .bot » : même vérification ; puis le bot répond toujours
        t.receive('.ping');
        if (!await t.hears(/pong|ms/i)) return 'le bot ne répond plus';
        if (t.worker() !== pid || !isAlive(pid)) return 'le bot a été arrêté';
        fs.rmSync(t.file('commands/casse.js'));
        t.receive('.restart'); // un refus ne fait pas attendre 2 minutes
        return await t.hears(/^✅/) || `après correction : ${t.sent(/./).at(-1).text}`;
    },

    'plantage au démarrage : retour à la version d\'avant, prévenu, nouveau code gardé sur une branche': async (t) => {
        const old = t.seed();
        t.start();
        await t.opened();
        change(t, 'worker.js', 'async function main() {', 'async function main() {\n    setTimeout(() => { require("fs").writeSync(2, "TypeError: moteur cassé\\n    at main (/x/versions/abc/worker.js:7:1)\\n"); process.exit(1); }, 100);');
        t.write('commands/toutneuf.js', '// un fichier jamais enregistré dans git\n');
        const mine = t.read('worker.js'), head = t.git('rev-parse', 'HEAD'), status = t.git('status', '--porcelain');
        t.receive('.restart');
        if (!await t.hears(/^⚠️/)) return `pas prévenu ; ${t.sent(/^[✅❌]/).map((e) => e.text)}`;
        const [{ text, version }] = t.sent(/^⚠️/);
        const branch = /sur la branche (secours\/\S+)\.$/.exec(text)?.[1];
        if (version !== old || !text.startsWith('⚠️ La nouvelle version a planté : worker.js ligne 7 : moteur cassé.') || !text.includes('4 comptes reconnectés sur 4.') || !branch) return text;
        if (t.git('show', `${branch}:worker.js`) !== mine.trim() || !t.git('show', `${branch}:commands/toutneuf.js`)) return 'la branche n\'a pas le nouveau code';
        if (/accounts|session|\.env/.test(t.git('ls-tree', '-r', '--name-only', branch).split('\n').filter((name) => !/^(lib|commands)\//.test(name)).join())) return 'des données privées sont dans la branche';
        if (t.read('worker.js') !== mine || t.git('rev-parse', 'HEAD') !== head || t.git('status', '--porcelain') !== status || t.git('branch', '--show-current') !== 'travail') return 'le dossier de travail a bougé';
        if (t.sent(/^✅/).length) return 'dit « redémarré » pour une version qui a planté';
        await wait(1000);
        return isAlive(t.worker()) && t.state().good === old && !t.state().trial || 'pas stable après le retour';
    },

    'nouvelle version qui ne se connecte pas : retour à celle d\'avant au bout du délai': async (t) => {
        const old = t.seed();
        t.start();
        await t.opened();
        change(t, 'worker.js', 'for (const [position, number] of numbers.entries()) {', 'for (const [position, number] of []) {');
        change(t, 'worker.js', '    started = true;\n', '');
        t.receive('.reboot');
        if (!await t.hears(/^⚠️/, 40000)) return 'pas prévenu';
        const [{ text, version }] = t.sent(/^⚠️/);
        return (version === old && /ne s'est pas connectée en 9 secondes\.\nJe suis revenu à celle d'avant\. 4 comptes reconnectés sur 4\.\n/.test(text)) || text;
    },

    'arrêt pendant un envoi : il part en entier, une seule fois, et tout est écrit': async (t) => {
        t.seed();
        t.start();
        await t.opened();
        t.receive('.ping', { chat: SLOW, participant: pn(OWNER) });
        await t.until(() => t.journal().some((e) => e.text === '.ping'));
        t.receive('le dernier mot avant l\'arrêt');
        t.receive('.restart');
        if (!await t.until(() => /stopp|going|Je redémarre/.test(t.sent(/^🔄/)[0]?.text || ''))) return 'pas de réponse à .restart';
        await wait(300);
        t.receive('.ping', { chat: GROUP, participant: pn(OWNER) }); // pendant l'arrêt
        if (!await t.hears(/^✅/)) return 'pas revenu';
        const events = t.journal();
        const slow = events.filter((e) => e.what === 'sent' && e.to === SLOW);
        const closed = events.find((e) => e.what === 'end' && e.number === OWNER);
        const alert = events.find((e) => e.what === 'sent' && /^🔄 Je redémarre/.test(e.text));
        // .ping envoie deux messages, l'un après l'autre : les deux partent, avant la fermeture
        if (slow.length !== 2 || slow[0].text === slow[1].text) return `envois : ${JSON.stringify(slow.map((e) => e.text))}`;
        if (!(slow[1].at > alert.at && slow[1].at < closed.at)) return `l'essai ne coupe rien, ou l'envoi a été coupé : ${JSON.stringify(events.filter((e) => e.number === OWNER).map((e) => [e.at - events[0].at, e.what, (e.text || '').slice(0, 25), e.pid]))}`;
        if (!fs.readFileSync(t.file(`accounts/${OWNER}/store.json`), 'utf8').includes('le dernier mot avant')) return 'dernier message pas écrit';
        if (events.some((e) => e.what === 'sent' && e.to === GROUP)) return 'une commande a commencé pendant l\'arrêt';
        await wait(1000);
        return !t.sent(/redémarrais|J'ai redémarré/).length || 'un message parle du redémarrage';
    },

    'quelqu\'un d\'autre que l\'owner : ignoré, sans un mot': async (t) => {
        t.seed();
        t.start();
        await t.opened();
        const pid = t.worker();
        const [tester] = OTHERS;
        for (const text of ['.restart', '.reboot', '.bot redémarre', '.bot rdemarre']) t.receive(text, { number: tester });
        t.receive('.restart', { number: tester, chat: pn(OWNER) });
        t.receive('.restart', { chat: pn(tester), fromMe: false });
        t.receive('.bot redémarre', { chat: GROUP, fromMe: false, participant: pn(tester) });
        await wait(2500);
        // une faute de frappe d'un testeur peut lui proposer autre chose, jamais le redémarrage
        const said = t.elsewhere().filter((e) => !(e.to === pn(tester) && /^(?:Tu voulais dire|Je ne sais pas encore faire ça)/.test(e.text) && !/red[ée]marre|restart/i.test(e.text)));
        if (said.length || t.sent(/^[🔄✅⏳❌]/u).length) return `a répondu : ${JSON.stringify([...said, ...t.sent(/^[🔄✅⏳❌]/u)])}`;
        return t.worker() === pid && isAlive(pid) && !t.state().messageId || 'le bot a redémarré';
    },

    '.restart reçu en retard : jamais exécuté, et c\'est dit': async (t) => {
        t.seed();
        t.start();
        await t.opened();
        const pid = t.worker();
        t.receive('.restart', { at: Date.now() - 5 * 60000 });
        t.receive('.restart', { type: 'append', at: Date.now() - 20000 });
        t.receive('.bot redémarre', { at: Date.now() - 61000 });
        if (!await t.until(() => t.sent(/^⏳ Ton \.restart est arrivé en retard/).length === 2, 5000)) return `réponses : ${t.sent(/./).map((e) => e.text)}`;
        await wait(1500);
        return t.worker() === pid && isAlive(pid) && !t.sent(/🔄/).length || 'exécuté';
    },

    '5 plantages d\'affilée : le gardien abandonne (code 78), puis repart sans un mot quand c\'est corrigé': async (t) => {
        const good = t.read('index.js');
        t.write('index.js', 'throw new Error("index cassé");\n');
        t.seed();
        const codes = [];
        for (let i = 0; i < 8 && codes.at(-1) !== 78; i++) codes.push(await t.start().ended); // l'essai joue PM2
        if (codes.join() !== '1,1,1,1,78') return `codes de sortie : ${codes}`;
        // le processus des comptes qui plante : relancé par index.js, puis abandon aussi
        t.write('index.js', good);
        const worker = t.read('worker.js');
        t.write('worker.js', 'process.exit(3);\n');
        fs.rmSync(t.file('versions'), { recursive: true });
        t.seed();
        const code = await t.start().ended;
        const crashes = t.logs().split('Processus arrêté (3)').length - 1;
        if (code !== 78 || crashes !== 4) return `code ${code}, ${crashes} relances`;
        t.write('worker.js', worker);
        t.start();
        if (!await t.opened()) return 'pas reparti';
        await wait(1500);
        return !t.sent(/./).length || `au retour, sans .restart de ma part : ${t.sent(/./).map((e) => e.text)}`;
    },

    'pm2 stop puis start : rien ne reste, et le code du dossier est repris, à l\'essai': async (t) => {
        t.start(); // tout premier lancement : aucune version connue
        if (!await t.opened()) return 'pas démarré';
        const first = t.worker();
        if (!await t.until(() => t.state().good, 15000)) return 'première version jamais gardée';
        t.keeper().kill('SIGINT');
        if (await t.keeper().ended !== 0 || isAlive(first)) return 'mal arrêté';
        change(t, 'commands/ping.js', '\n', '\n// autre version\n');
        t.start();
        if (!await t.opened(2)) return 'pas relancé';
        if (t.sent(/Redémarré/).length) return 'message de redémarrage sans demande';
        return t.state().run === t.versions.take() && t.state().trial?.id === t.state().run || 'pas la nouvelle version, ou sans essai';
    },

    'gardien tué net : le bot s\'arrête aussi, le suivant attend puis repart, sans deux bots à la fois': async (t) => {
        t.seed();
        t.start();
        await t.opened();
        const first = t.worker();
        t.keeper().kill('SIGKILL');
        await t.keeper().ended;
        t.start();
        if (!await t.opened(2)) return 'pas reparti';
        const events = t.journal();
        const secondLife = events.find((e) => e.what === 'open' && e.pid !== first).at;
        if (events.filter((e) => e.what === 'end' && e.pid === first && e.at <= secondLife).length !== 4) return 'les anciennes connexions étaient encore ouvertes';
        return !isAlive(first) || 'deux bots';
    },

    '3 redémarrages de suite : 0 message aux utilisateurs, et à moi seulement ✅ après mon .restart': async (t) => {
        t.seed();
        t.start();
        if (!await t.opened()) return 'pas démarré';
        t.keeper().kill('SIGKILL'); // panne
        await t.keeper().ended;
        t.start();
        if (!await t.opened(2)) return 'pas revenu après la panne';
        t.keeper().kill('SIGINT'); // pm2 restart
        await t.keeper().ended;
        t.start();
        if (!await t.opened(3)) return 'pas revenu après pm2 restart';
        await wait(1500);
        const all = () => t.journal().filter((e) => e.what === 'sent');
        if (all().length) return `sans demande : ${JSON.stringify(all().map((e) => [e.number, e.text]))}`;
        t.receive('.restart');
        if (!await t.hears(/^✅/) || !await t.opened(4)) return `pas de ✅ : ${t.sent(/./).map((e) => e.text)}`;
        await wait(1500);
        const users = t.elsewhere();
        if (users.length) return `à un utilisateur : ${JSON.stringify(users.map((e) => [e.number, e.text]))}`;
        const mine = t.sent(/./).map((e) => e.text);
        return (mine.length === 2 && /^🔄/.test(mine[0]) && mine[1] === DONE) || `chez moi : ${JSON.stringify(mine)}`;
    },

    'compte déconnecté longtemps, puis un autre délié : une ligne chez moi, une seule fois, rien chez eux': async (t) => {
        const [lost, gone, brief] = OTHERS;
        const quick = { COUPURE_MS: '3000', START_DELAY_MS: '0' }; // 3 s au lieu de 10 minutes, après 4 s pour lancer les comptes
        t.seed();
        t.start(quick);
        await t.opened();
        t.network(brief, 'cut'); // simple coupure : il revient aussitôt
        t.network(lost, 'off');
        t.network(gone, 'loggedOut');
        if (!await t.hears(new RegExp(`^⚠️ \\+${gone} a retiré le bot`), 2500)) return `délié, pas dit tout de suite : ${t.sent(/./).map((e) => e.text)}`;
        if (t.sent(new RegExp(lost)).length) return 'déconnecté : dit trop tôt';
        if (!await t.hears(new RegExp(`^⚠️ \\+${lost} est déconnecté`), 10000)) return `déconnecté, pas dit : ${t.sent(/./).map((e) => e.text)}`;
        // toujours coupé, même après un redémarrage : pas redit
        t.keeper().kill('SIGINT');
        await t.keeper().ended;
        const before = t.journal().length;
        t.start(quick);
        if (!await t.until(() => t.journal().slice(before).some((e) => e.what === 'open' && e.number === OWNER))) return 'pas relancé';
        await wait(8500);
        const told = t.sent(/./).map((e) => e.text);
        if (told.length !== 2) return `dit : ${JSON.stringify(told)}`;
        // il revient, puis se coupe de nouveau : c'est une autre coupure
        t.network(lost, 'on');
        if (!await t.until(() => t.journal().slice(before).some((e) => e.what === 'open' && e.number === lost), 20000)) return 'jamais revenu';
        t.network(lost, 'off');
        if (!await t.until(() => t.sent(new RegExp(`${lost} est déconnecté`)).length === 2, 12000)) return 'nouvelle coupure, pas dite';
        const users = t.elsewhere();
        return !users.length || `à un utilisateur : ${JSON.stringify(users.map((e) => [e.number, e.text]))}`;
    },

    'demandes écrites pendant la coupure : le menu de moins d\'une minute part, une seule fois ; le reste, jamais': async (t) => {
        const [user] = OTHERS;
        t.seed();
        t.start();
        await t.opened();
        const at = (ms) => ({ number: user, type: 'append', at: Date.now() - ms });
        t.receive('.menu texte', { ...at(20000), id: 'RECENT' });
        t.receive('.menu texte', { ...at(20000), id: 'RECENT' }); // renvoyé par WhatsApp
        t.receive('.menu texte', at(70000));
        t.receive('.ping', at(5000));
        t.receive('.bot coupe les messages supprimés', at(5000));
        t.receive('.menu texte', { ...at(5000), fromMe: false });
        t.receive('.menu texte', { ...at(5000), status: 1 }); // écrit par le bot lui-même
        const menus = () => t.journal().filter((e) => e.what === 'sent' && e.number === user && e.text !== 'delete'); // un nouveau menu efface le précédent
        if (!await t.until(() => menus().length, 5000)) return 'le menu récent n\'est pas parti';
        await wait(1500);
        const once = menus().length;
        // de nouveau, après une panne : déjà fait
        t.keeper().kill('SIGKILL');
        await t.keeper().ended;
        t.start();
        if (!await t.opened(2)) return 'pas revenu';
        t.receive('.menu texte', { ...at(20000), id: 'RECENT' });
        await wait(1500);
        if (menus().length !== once) return 'fait deux fois';
        t.receive('.menu texte', at(1000));
        if (!await t.until(() => menus().length > once, 5000)) return 'une nouvelle demande récente n\'est pas faite';
        await wait(1000);
        return menus().length === 2 * once || `${menus().length} messages au lieu de ${2 * once} : ${JSON.stringify(menus().map((e) => e.text.slice(0, 60)))}`;
    },

    'demande écrite pendant l\'arrêt : le menu part au retour, .ping non': async (t) => {
        t.seed();
        t.start();
        await t.opened();
        t.receive('.ping', { chat: SLOW, participant: pn(OWNER) }); // retient l'arrêt
        await t.until(() => t.journal().some((e) => e.text === '.ping'));
        t.receive('.restart');
        if (!await t.hears(/^🔄/)) return 'pas de réponse à .restart';
        await wait(150);
        t.receive('.menu texte', { chat: GROUP, participant: pn(OWNER) });
        t.receive('.ping', { chat: GROUP, participant: pn(OWNER) });
        if (!await t.hears(/^✅/)) return 'pas revenu';
        const there = () => t.journal().filter((e) => e.what === 'sent' && [GROUP, pn(OWNER)].includes(e.to));
        if (!await t.until(() => there().some((e) => /toutes les commandes/.test(e.text)), 5000)) return 'le menu demandé pendant l\'arrêt n\'est pas parti';
        await wait(1000);
        return !there().some((e) => /pong/i.test(e.text)) || '.ping exécuté en retard';
    },

    'après une panne, un autre programme a repris le numéro du bot : il démarre quand même': async (t) => {
        fs.writeFileSync(t.file('accounts/.lock'), String(process.pid)); // cet essai : vivant, mais ce n'est pas le bot
        t.seed();
        t.start();
        return await t.until(() => t.journal().some((e) => e.what === 'open'), 15000) || `bloqué : ${t.logs().slice(-300)}`;
    }
};

(async () => {
    await prepareModel();
    const wanted = process.argv.slice(2).map((word) => word.toLowerCase());
    const names = Object.keys(TESTS).filter((name) => !wanted.length || wanted.some((word) => name.toLowerCase().includes(word)));
    let failed = 0;
    await Promise.all(names.map((name, i) => place(async () => {
        const t = life(`vie-${i}`);
        let verdict;
        try { verdict = await TESTS[name](t); } catch (error) { verdict = error.stack; }
        if (verdict !== true) failed++;
        console.log(verdict === true ? `OK     ${name}` : `ÉCHEC  ${name} : ${verdict}`);
        if (process.env.DETAIL || verdict !== true) console.log(t.logs().split('\n').slice(-40).map((line) => `         ${line.slice(0, 220)}`).join('\n'));
        try { process.kill(-t.keeper().pid, 'SIGKILL'); } catch (_) { /* déjà arrêté */ }
    }, { cost: 4 }))); // le gardien vérifie tous les fichiers, 4 à la fois
    console.log(`\ntotal : ${names.length - failed} réussis, ${failed} échecs`);
    process.exit(failed ? 1 : 0);
})();
