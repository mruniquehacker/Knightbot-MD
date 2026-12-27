// Le passage vers YouTube, commun à tous les comptes et à tous les processus du bot :
//   - une seule demande à la fois, espacée de quelques secondes ;
//   - après un blocage (« Sign in to confirm you're not a bot »), plus aucune demande pendant 10 minutes ;
//   - puis un seul essai : s'il réussit, YouTube est rouvert ; sinon, encore 10 minutes.
// L'état est sur disque (accounts/.youtube.json) : un redémarrage ne fait pas oublier un blocage.
//
//   visit(tâche)            une demande entière (recherche + téléchargement) ; après la pause, c'est elle qui fait l'essai
//   run(appel, { proof })   un appel à YouTube. proof : sa réussite prouve que YouTube donne de nouveau les vidéos
//   Une erreur qui a `closed` : YouTube est fermé ('blocked') ou la file est trop longue ('busy').
const fs = require('fs');
const path = require('path');
const { AsyncLocalStorage } = require('async_hooks');
const account = require('./account');
const jsonFile = require('./jsonFile');

const BLOCK_MS = 10 * 60 * 1000;
const GAP_MS = Number(process.env.YOUTUBE_GAP_MS ?? 4000); // entre la fin d'une demande et le début de la suivante
const WAIT_MS = 90 * 1000;       // plus d'attente que ça : la musique passe par le secours
const SLOT_AGE_MS = 5 * 60 * 1000, TRIAL_AGE_MS = 15 * 60 * 1000; // verrous oubliés par un processus tué

const BLOCKED = /confirm (?:you.?re not a bot|it.?s you)|HTTP Error 429|Too Many Requests|rate.?limited/i;

// yt-dlp n'a pas su résoudre la protection de YouTube : c'est l'installation du serveur, pas YouTube
const SOLVER = /(?:challenge|signature) solving failed|No supported JavaScript runtime/i;
const rawText = (error) => `${error?.stderr || ''}\n${error?.message || ''}`;
// Les lignes ERROR seules : un simple avertissement ne dit pas pourquoi ça a échoué
const errorText = (error) => String(error?.stderr || '').split('\n').filter((line) => /^ERROR/.test(line)).join('\n') || String(error?.stderr?.trim() || error?.message || error || '');

const file = (name) => path.join(account.root(), name);
const read = () => {
    const state = jsonFile.read(file('.youtube.json'), {}, { backup: false });
    // plus longue que la pause prévue : écrite par une ancienne version (1 heure). Elle ne compte plus.
    return state.until - Date.now() > BLOCK_MS ? { ...state, until: null } : state;
};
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
// la pause vient-elle d'un problème d'installation ?
const needsInstall = () => !!read().install;
const minutesLeft = () => Math.max(0, Math.ceil(((read().until || 0) - Date.now()) / 60000));
const refusal = (closed) => Object.assign(new Error(closed === 'busy' ? 'file trop longue' : 'YouTube en pause'), { closed });

async function visit(task) {
    const { until } = read();
    if (!until || Date.now() < until || trial.getStore()) return task();
    const release = lock('.youtube-essai', TRIAL_AGE_MS);
    if (!release) return task(); // un autre fait déjà l'essai : pour moi, YouTube est encore fermé
    try {
        console.log('YouTube : la pause est finie, le bot fait un seul essai.');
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
                write({ until: null, install: false });
                console.log('YouTube : de nouveau disponible.');
            }
            return result;
        } catch (error) {
            if (BLOCKED.test(errorText(error))) {
                const install = SOLVER.test(rawText(error));
                write({ until: Date.now() + BLOCK_MS, install });
                console.error(`YouTube : ${install ? 'yt-dlp ne sait pas résoudre sa protection (installation à vérifier)' : 'le bot est bloqué'}. Plus aucune demande pendant 10 minutes.`);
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

module.exports = { visit, run, isClosed, minutesLeft, needsInstall, errorText, rawText, SOLVER };
