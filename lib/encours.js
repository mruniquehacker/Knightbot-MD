// Ce que ce processus est en train de faire, pour finir avant de s'arrêter (worker.js).
//   during(promesse, { soft, what })   suit ce travail ; renvoie la même promesse
//     soft : enregistrement ou téléchargement qui sait reprendre tout seul : attendu moins longtemps
//     what : ma demande, pour me dire si elle a été coupée
//   finish()   plus rien de nouveau ne commence ; attend la fin de ce qui est commencé. Renvoie ce qui n'a pas pu finir.
const account = require('./account');

const FINISH_MS = Number(process.env.FIN_MS) || 60 * 1000;
const SOFT_MS = Math.min(10 * 1000, FINISH_MS);
const QUIET_MS = 300; // plus rien pendant ce temps : ce qui suit un envoi (l'écrire sur disque) est fait aussi

const jobs = new Set();
let closing = false;

function during(promise, { soft = false, what = null } = {}) {
    let number = null;
    try { number = account.current().number; } catch (_) { /* hors d'un compte */ }
    const job = { soft, what, number };
    jobs.add(job);
    const over = () => jobs.delete(job);
    Promise.resolve(promise).then(over, over);
    return promise;
}

async function finish() {
    closing = true;
    const started = Date.now();
    let quietSince = null;
    for (;;) {
        const spent = Date.now() - started;
        const left = [...jobs].filter((job) => !job.soft || spent < SOFT_MS);
        if (left.length) quietSince = null;
        else quietSince ??= Date.now();
        if (quietSince !== null && Date.now() - quietSince >= QUIET_MS) return [];
        if (spent >= FINISH_MS) return left;
        await new Promise((resolve) => setTimeout(resolve, 50));
    }
}

module.exports = { during, finish, isClosing: () => closing };
