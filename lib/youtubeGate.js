// Le passage vers YouTube, commun à tous les comptes et à tous les processus du bot :
//   - une seule demande à la fois, espacée de quelques secondes ;
//   - après un blocage (« Sign in to confirm you're not a bot »), plus aucune demande pendant 1 heure ;
//   - puis un seul essai : s'il réussit, YouTube est rouvert ; sinon, encore 1 heure.
// L'état est sur disque (accounts/.youtube.json) : un redémarrage ne fait pas oublier un blocage.
//
//   visit(tâche)            une demande entière (recherche + téléchargement) ; après 1 h, c'est elle qui fait l'essai
//   run(appel, { proof })   un appel à YouTube. proof : sa réussite prouve que YouTube donne de nouveau les vidéos
//   Une erreur qui a `closed` : YouTube est fermé ('blocked') ou la file est trop longue ('busy').
const fs = require('fs');
const path = require('path');
const { AsyncLocalStorage } = require('async_hooks');
const account = require('./account');
const jsonFile = require('./jsonFile');

const BLOCK_MS = 60 * 60 * 1000;
const GAP_MS = Number(process.env.YOUTUBE_GAP_MS ?? 4000); // entre la fin d'une demande et le début de la suivante
const WAIT_MS = 90 * 1000;       // plus d'attente que ça : la musique passe par le secours
const SLOT_AGE_MS = 5 * 60 * 1000, TRIAL_AGE_MS = 15 * 60 * 1000; // verrous oubliés par un processus tué

const BLOCKED = /confirm (?:you.?re not a bot|it.?s you)|HTTP Error 429|Too Many Requests|rate.?limited/i;

const file = (name) => path.join(account.root(), name);
const read = () => jsonFile.read(file('.youtube.json'), {}, { backup: false });
const write = (changes) => {
    try {
        jsonFile.write(file('.youtube.json'), { ...read(), ...changes }, { backup: false, durable: false });
    } catch (error) {
        console.error('État de YouTube non enregistré :', error.message);
    }
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Un verrou : un fichier que personne ne peut créer deux fois. Repris si son processus est mort ou s'il est trop vieux.
function lock(name, maxAge) {
    const where = file(name);
    for (let i = 0; i < 2; i++) {
        try {
            fs.writeFileSync(where, `${process.pid} ${Date.now()}`, { flag: 'wx' });
            return () => fs.rmSync(where, { force: true });
        } catch (error) {
            if (error.code !== 'EEXIST') throw error;
        }
        try {
            const [pid, since] = fs.readFileSync(where, 'utf8').split(' ').map(Number);
            if (!pid && Date.now() - fs.statSync(where).mtimeMs < 5000) return null; // en train d'être écrit
            if (pid && Date.now() - since < maxAge) { process.kill(pid, 0); return null; } // lève ESRCH si ce processus est mort
        } catch (error) {
            if (error.code === 'EPERM') return null; // vivant, chez un autre utilisateur
            if (error.code === 'ENOENT') continue;
            if (error.code !== 'ESRCH') throw error;
        }
        fs.rmSync(where, { force: true });
    }
    return null;
}

const trial = new AsyncLocalStorage();
const isClosed = () => { const { until } = read(); return !!until && (Date.now() < until || !trial.getStore()); };
// minutes avant le prochain essai ; 0 : il est en cours, ou pour la prochaine demande
const minutesLeft = () => Math.max(0, Math.ceil(((read().until || 0) - Date.now()) / 60000));
const refusal = (closed) => Object.assign(new Error(closed === 'busy' ? 'file trop longue' : 'YouTube en pause'), { closed });

async function visit(task) {
    const { until } = read();
    if (!until || Date.now() < until || trial.getStore()) return task();
    const release = lock('.youtube-essai', TRIAL_AGE_MS);
    if (!release) return task(); // un autre fait déjà l'essai : pour moi, YouTube est encore fermé
    try {
        console.log('YouTube : une heure est passée, le bot fait un seul essai.');
        return await trial.run(true, task);
    } finally {
        release();
    }
}

async function run(call, { proof = false } = {}) {
    if (isClosed()) throw refusal('blocked');
    let release;
    for (const end = Date.now() + WAIT_MS; !(release = lock('.youtube-file', SLOT_AGE_MS)); await sleep(300)) {
        if (Date.now() > end) throw refusal('busy');
    }
    try {
        if (isClosed()) throw refusal('blocked'); // bloqué pendant que j'attendais
        const rest = (read().last || 0) + GAP_MS - Date.now();
        if (rest > 0) await sleep(Math.min(rest, GAP_MS));
        try {
            const result = await call();
            if (proof && read().until) {
                write({ until: null });
                console.log('YouTube : de nouveau disponible.');
            }
            return result;
        } catch (error) {
            if (BLOCKED.test(`${error?.stderr || ''} ${error?.message || ''}`)) {
                write({ until: Date.now() + BLOCK_MS });
                console.error('YouTube : le bot est bloqué. Plus aucune demande pendant 1 heure.');
                error.closed = 'blocked';
            }
            throw error;
        } finally {
            write({ last: Date.now() });
        }
    } finally {
        release();
    }
}

module.exports = { visit, run, isClosed, minutesLeft };
