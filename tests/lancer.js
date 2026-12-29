// Lance les tests en parallèle, et ne montre que ce qui échoue.
//   npm test                       tout
//   npm run test:vite              ce qui touche les fichiers modifiés (sinon, ceux du dernier commit), en moins de 30 s
//   node tests/lancer.js vu radar  seulement ces suites
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync, execFileSync } = require('child_process');
const { PLACES, pool, compiled } = require('./places');

const project = path.join(__dirname, '..');
const SUITES = fs.readdirSync(__dirname).filter((name) => name.endsWith('.test.js')).map((name) => name.slice(0, -8));
const VITE_S = Number(process.env.VITE_S) || 26; // à ce moment-là, tout s'arrête ; ce qui n'a pas été fait est dit, et laissé à « npm test »
const COSTS = path.join(project, 'node_modules', '.cache', 'mawulabs-tests-durees.json'); // mesurés la dernière fois
let costs = {};
try { costs = JSON.parse(fs.readFileSync(COSTS, 'utf8')); } catch (_) { /* premier lancement */ }

// Fichier modifié -> suites, la plus utile d'abord. « reglages anticall » : seulement les essais de ce nom.
// Une suite du même nom, ou à défaut une qui cite le fichier, est trouvée toute seule : ne mettre ici que le reste.
const TOUCHES = [
    [/^(lib|commands)\/(menu\w*|help)\.js|^COMMANDES\.md/, 'menu', 'menage'], [/^NOUVEAUTES\.md|^(lib|commands)\/(nouveautes|help|menu)\.js/, 'nouveautes'],
    [/^data-langage\/|^lib\/(langageProche|langues|mots|nameSearch|phrases)\.js/, 'proche', 'dialogue'],
    [/^lib\/langage\w*\.js|^data-langage\//, 'langage', 'phrases'],
    [/^lib\/langage(Bot|Proche)\.js|^commands\/langage\.js|^data-langage\//, 'bot'],
    [/^commands\/langage\.js/, 'dialogue', 'phrases', 'langage'],
    [/^(index|worker|gardien|ecosystem\.config)\.js|^lib\/(gardien\/.*|aBlanc|encours|unSeulBot|supervisor)\.js|^commands\/redemarrer\.js/, 'redemarrage', 'liaison'],
    [/^lib\/(coupures|retard)\.js/, 'redemarrage', 'liaison'],
    [/^lib\/(connection|sqliteAuth|account|neverLinked)\.js|^commands\/pair\.js|^lib\/comptes\.js/, 'liaison', 'comptes', 'corrections', 'bugs', 'bot'],
    [/^main\.js|^lib\/(commandLoader|context|commandArgs|live|jsonFile|savedState)\.js/, 'corrections', 'discret', 'reglages', 'bugs'],
    [/^lib\/(messageStore|mediaStore|messageContent|lightweight_store)\.js/, 'reglages', 'bugs', 'memoire'],
    [/^lib\/(archive|periode|myData|mouvements|avenir)\.js|^commands\/(memoire|modifies|antidelete)\.js/, 'memoire', 'rapport'],
    [/^lib\/(statusPost|envois|identity)\.js|^commands\/(repost|credit|monstatut|publier)\.js/, 'monstatut', 'statutcible', 'reglages repost', 'verrouille'],
    [/^lib\/(affiches|statuts)\.js|^commands\/(carte|fans|bilan)\.js/, 'wrapped', 'carte', 'fans', 'bilan'],
    [/^lib\/(compteurs|archive|cartes|polices|marque|miroir)\.js/, 'compteurs', 'bilan', 'wrapped', 'carte', 'amitie', 'flammes', 'proches'],
    [/^lib\/(horloge|alerts)\.js/, 'programme', 'promesses', 'question', 'reponse'],
    [/^lib\/(questions|attente)\.js/, 'bugs', 'dialogue'],
    [/^lib\/(yt|youtube|choix|notes|catalogue|chrono|file|trouver|recherche|secours|tiktok|reserve|audioFile)\w*\.js|^commands\/(song|video|tiktok)\.js/, 'youtube', 'telechargements', 'titres', 'formats'],
    [/^commands\/(sticker|take|signature|imagine|translate|tts|weather|staff|groupinfo)\.js/, 'commandes {nom}'],
    [/^lib\/(sticker|stickerMedia|converter|exif|photo|uploader)\.js|^commands\/(sticker\w+|sticker-alt|simage|attp)\.js/, 'commandes'],
    [/^(lib|commands)\/(antilink|antibadword|welcome)\.js|^commands\/(anticall|antitag|mention|mute|ban|warn|goodbye|topmembers)\.js/, 'reglages {nom}'],
    [/^lib\/(antilinkHelper|index|isAdmin)\.js/, 'reglages anti'], [/^commands\/viewonce\.js/, 'reglages .vv', 'reglages statut'], [/^commands\/warnings\.js/, 'reglages .warn'],
    [/^commands\/unban\.js|^lib\/isBanned\.js/, 'reglages .ban'], [/^commands\/unmute\.js/, 'reglages .mute'],
    [/^tests\/(banc|faux-whatsapp|lot2|statuts|places)\.js/, 'vu', 'statutcible', 'corrections'],
    [/^tests\/(faux-worker)\.js/, 'redemarrage'],
    [/^tests\/.*\.(txt|json)$/, 'proche', 'titres']
];

function changed() {
    const git = (...args) => execFileSync('git', args, { cwd: project, encoding: 'utf8' }).split('\n').filter(Boolean);
    const now = git('status', '--porcelain', '-uall').map((line) => line.slice(3).split(' -> ').at(-1).replace(/^"|"$/g, '')).filter((file) => /\.(js|txt|json)$|^NOUVEAUTES\.md$/.test(file));
    return now.length ? now : git('diff', '--name-only', 'HEAD~1', 'HEAD');
}

function suitesFor(files) {
    const found = new Map(); // suite -> plus utile d'abord
    const add = (suite, rank) => { if (rank < (found.get(suite) ?? Infinity)) found.set(suite, rank); };
    const texts = SUITES.map((suite) => [suite, fs.readFileSync(path.join(__dirname, `${suite}.test.js`), 'utf8')]);
    for (const file of files.filter((one) => /^(lib|commands|tests|data-langage)\/|^[\w.]+\.js$|^NOUVEAUTES\.md$/.test(one) && !/^tests\/(lancer|youtube-reel)\.js/.test(one))) {
        const stem = path.basename(file).replace(/(\.test)?\.\w+$/, '');
        const before = found.size;
        for (const suite of SUITES) if (suite === stem.toLowerCase() || `langage${suite}` === stem.toLowerCase()) add(suite, 0);
        TOUCHES.filter(([pattern]) => pattern.test(file)).forEach(([, ...list]) => list.forEach((suite, i) => add(suite.replace('{nom}', stem), 1 + i)));
        if (found.size === before) for (const [suite, text] of texts) if (!['reglages', 'commandes'].includes(suite) && /^(lib|commands)\//.test(file) && new RegExp(`${file.replace(/\.js$/, '').replace(/[.\\/]/g, '\\$&')}(\\.js)?['\\s).,:]`).test(text)) add(suite, 3);
        if (found.size === before && /^(lib|commands)\//.test(file)) ['discret', 'phrases'].forEach((suite) => add(suite, 5)); // tapent toutes les commandes
    }
    // une suite entière contient déjà ses essais choisis
    return [...found].filter(([suite]) => !suite.includes(' ') || !found.has(suite.split(' ')[0])).sort((a, b) => a[1] - b[1]).map(([suite]) => suite);
}

const costOf = (suite) => Number(costs[suite]) || 200; // jamais mesurée : tôt, pour ne pas finir seule

// limit : s'arrêter au bout de ce nombre de secondes. Renvoie les suites en échec, et celles qui n'ont pas fini.
async function runAll(list, temp, limit) {
    // peu de suites ouvertes à la fois quand le temps est compté : les premières, les plus utiles, finissent
    const places = pool(PLACES * 2), started = pool(limit ? 2 : 8);
    const open = new Set(), left = [];
    let stopped = false;
    if (limit) setTimeout(() => { stopped = true; for (const child of open) if (child.connected) child.disconnect(); }, limit * 1000).unref();
    if (limit) setTimeout(() => { for (const child of open) child.kill('SIGKILL'); }, limit * 1000 + 1500).unref(); // trop occupée pour entendre
    const failures = [];
    if (!limit) list = [...list].sort((a, b) => costOf(b) - costOf(a)); // la plus longue d'abord
    await Promise.all(list.map(async (suite) => {
        await started.take(1);
        if (stopped) { left.push(suite); return started.give(1); }
        const [name, ...words] = suite.split(' ');
        const from = performance.now();
        let out = '', held = 0;
        const child = spawn(process.execPath, [path.join(__dirname, `${name}.test.js`), ...words], {
            cwd: project, stdio: ['ignore', 'pipe', 'pipe', 'ipc'], env: { ...process.env, LANCEUR: '1', ...(limit && { VITE: '1' }), COMPILE: compiled(temp) }
        });
        open.add(child);
        const give = (n) => { held -= n; places.give(n); };
        child.on('message', ({ take, give: back }) => {
            if (back) return give(back);
            places.take(take).then(() => { held += take; if (child.connected) child.send('ok'); else give(take); });
        });
        for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => { out += data; });
        const code = await new Promise((resolve) => {
            child.on('close', resolve);
            child.on('exit', (exit) => stopped && setTimeout(resolve, 200, exit)); // après un arrêt, « close » peut ne jamais venir
        });
        if (held) give(held);
        started.give(1);
        open.delete(child);
        const wall = (performance.now() - from) / 1000;
        const good = out.split('\n').filter((line) => /^OK /.test(line)).length;
        // rien d'essayé sous ce nom, ou un essai raté avant l'arrêt : un échec aussi
        const failed = stopped && code !== 0 && code !== 1 ? /^ÉCHEC/m.test(out) : code || (words.length && !good);
        if (!limit && !words.length) costs[suite] = Math.round(wall);
        if (failed) failures.push(suite);
        else if (stopped && code !== 0 && code !== 1) return left.push(`${suite}${good ? ` (${good} essais réussis, pas fini)` : ''}`);
        console.log(`${failed ? 'ÉCHEC' : 'OK   '}  ${suite.padEnd(20)} ${wall.toFixed(0).padStart(4)} s${limit && name === 'proche' ? '   (une phrase sur 10)' : ''}`);
        if (failed) console.log(out.split('\n').filter((line) => !/^(OK|BON) /.test(line)).join('\n').slice(0, 6000) || `aucun essai ne contient « ${words.join(' ')} »`);
    }));
    return { failures, left };
}

(async () => {
    const from = performance.now();
    const asked = process.argv.slice(2);
    const vite = asked[0] === '--vite';
    let list = vite ? [] : asked.length ? asked : SUITES;
    if (vite) {
        const files = asked.length > 1 ? asked.slice(1) : changed(); // ou des fichiers donnés à la main
        const wrong = files.filter((file) => file.endsWith('.js') && fs.existsSync(path.join(project, file)) && spawnSync(process.execPath, ['--check', file], { cwd: project, stdio: 'inherit' }).status);
        if (wrong.length) { console.log(`ÉCHEC  faute d'écriture : ${wrong.join(' ')}`); process.exit(1); }
        list = ['menage', 'horssujet', ...suitesFor(files).filter((suite) => !['menage', 'horssujet'].includes(suite))]; // les deux, à chaque fois
        console.log(`${files.length} fichier(s) modifié(s) : ${files.slice(0, 8).join(' ')}${files.length > 8 ? '…' : ''}`);
    }
    const temp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'mawulabs-lanceur-'));
    process.on('exit', () => fs.rmSync(temp, { recursive: true, force: true }));
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => process.exit(130)); // les suites s'arrêtent avec lui
    const { failures, left } = await runAll(list, temp, vite && VITE_S);
    fs.writeFileSync(COSTS, JSON.stringify(costs));
    console.log(`\n${list.length - failures.length - left.length} suite(s) sur ${list.length} réussie(s) en ${((performance.now() - from) / 1000).toFixed(0)} s${failures.length ? ` ; en échec : ${failures.join(', ')}` : ''}`);
    if (left.length) console.log(`Pas fini, pour rester sous 30 s : ${left.join(', ')}. « npm test » fait tout.`);
    process.exit(failures.length ? 1 : 0);
})();
