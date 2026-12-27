// Les places de calcul, partagées par toutes les suites : trop d'essais à la fois se ralentissent et échouent pour rien.
// Lancée par tests/lancer.js, une suite demande ses places au lanceur ; lancée seule, elle les a toutes.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const PLACES = Math.max(2, os.cpus().length); // les tests passent après le vrai bot (priorité basse, plus bas)
try { os.setPriority(10); } catch (_) { /* refusé par le système : sans gravité */ }

// Chacun son tour : une grosse demande n'est pas doublée par les petites
function pool(size) {
    let free = size;
    const queue = [];
    const serve = () => { while (queue.length && queue[0].n <= free) { const { n, go } = queue.shift(); free -= n; go(); } };
    return { take: (n) => new Promise((go) => { queue.push({ n, go }); serve(); }), give: (n) => { free += n; serve(); } };
}

const waiting = [];
const shared = process.send && process.env.LANCEUR;
const mine = shared ? {
    take: (n) => new Promise((go) => { waiting.push(go); process.send({ take: n }); }),
    give: (n) => process.send({ give: n })
} : pool(PLACES * 2);
if (shared) {
    process.on('message', () => waiting.shift()?.());
    process.on('disconnect', () => process.exit(130)); // lanceur arrêté : ne rien laisser tourner
}

// Fait task(ready) quand une place est libre. ready() : le plus dur est fait, la moitié de la place est rendue.
// cost : 2 par cœur occupé. alone : l'essai mesure une vitesse, rien d'autre ne doit tourner en même temps.
async function place(task, { alone, cost = 2 } = {}) {
    let held = alone ? PLACES * 2 : Math.min(cost, PLACES * 2);
    await mine.take(held);
    const ready = () => { if (held === 2) { held = 1; mine.give(1); } };
    try { return await task(ready); } finally { mine.give(held); }
}

// Le code des modules, déjà compilé : chaque faux bot démarre plus vite. Gardé d'une fois sur l'autre dans
// node_modules/.cache ; chaque lancement travaille sur une copie, effacée à la fin.
function compiled(temp) {
    if (process.env.COMPILE) return process.env.COMPILE;
    const project = path.join(__dirname, '..');
    const key = crypto.createHash('sha1').update(process.version).update(fs.readFileSync(path.join(project, 'package-lock.json'))).digest('hex').slice(0, 12);
    const kept = path.join(project, 'node_modules', '.cache', `mawulabs-tests-${key}`);
    if (!fs.existsSync(kept)) {
        const fresh = `${kept}-${process.pid}`;
        execFileSync(process.execPath, ['-e', 'for (const name of ["@whiskeysockets/baileys", "sharp", "cheerio", "gtts", "axios", "node-webpmux", "file-type", "pino"]) require(name); process.exit()'],
            { cwd: project, stdio: 'ignore', env: { PATH: process.env.PATH, NODE_COMPILE_CACHE: fresh } });
        try { fs.renameSync(fresh, kept); } catch (_) { fs.rmSync(fresh, { recursive: true, force: true }); } // une autre suite l'a fait
    }
    const copy = path.join(temp, 'compile');
    if (fs.existsSync(copy)) return copy;
    fs.cpSync(kept, copy, { recursive: true });
    return copy;
}

module.exports = { PLACES, pool, place, compiled };
