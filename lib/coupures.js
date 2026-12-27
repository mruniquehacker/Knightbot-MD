// Un compte déconnecté plus de 10 minutes, ou délié par la personne : une ligne pour le propriétaire du bot, une seule fois
// par coupure. Rien chez la personne. Tourne dans index.js, qui voit tous les comptes ; un processus fait partir la ligne.
// Internet coupé pour tout le monde : les 10 minutes ne comptent qu'à partir du retour du compte du propriétaire.
const path = require('path');
const account = require('./account');
const jsonFile = require('./jsonFile');
const settings = require('../settings');

const LIMIT_MS = Number(process.env.COUPURE_MS) || 10 * 60 * 1000;
const BRIEF_MS = Math.min(60 * 1000, LIMIT_MS); // absence du propriétaire qui ne remet pas le compte à zéro

const hour = (ms) => new Date(ms).toISOString().slice(11, 16).replace(':', ' h ');
// Ce compte ne reviendra pas tout seul : dit sans attendre
const FINAL = {
    loggedOut: (n) => `⚠️ +${n} a retiré le bot depuis son téléphone. Pour le relier : .pair ${n}`,
    forbidden: (n) => `⚠️ +${n} est arrêté : WhatsApp refuse ce compte (403).`,
    wrongNumber: (n) => `⚠️ +${n} est arrêté : c'est un autre téléphone qui a été relié. Pour recommencer : .pair ${n}`,
    damaged: (n) => `⚠️ +${n} est arrêté : sa fiche était abîmée. Sa session est gardée. Pour le relancer : .pair ${n}`
};
// Dit au bout de 10 minutes
const LONG = {
    replaced: (n) => `⚠️ +${n} est arrêté : un autre bot utilise sa session. Pour le relancer : .pair ${n}`,
    crashed: (n) => `⚠️ +${n} est arrêté après plusieurs plantages d'affilée. Pour le relancer : .restart`
};
const lineFor = (number, { why, since }) => (FINAL[why] || LONG[why])?.(number)
    || `⚠️ +${number} est déconnecté depuis plus de 10 minutes (depuis ${hour(since)}, heure GMT). Je continue d'essayer.`;

/**
 * numbers : les comptes lancés. startMs : le temps qu'il faut pour tous les lancer.
 * tell(clé, texte) : écrire au propriétaire ; told(clé) répond quand c'est gardé sur le disque.
 */
function watch({ numbers, startMs = 0, tell }) {
    const owner = settings.ownerNumber;
    const file = path.join(account.root(), 'coupures.json');
    const down = new Map(); // numéro -> { since, why, told }
    const launched = Date.now();
    let ownerUp = false;
    let ownerSeen = null; // depuis quand il n'est plus connecté ; null : jamais vu
    let base = 0;
    let pending = null; // parti vers un processus, pas encore gardé

    // sur disque : ce qui a été dit, et ce qui reste à dire. Le reste se recompte à chaque démarrage.
    function save() {
        try {
            jsonFile.write(file, Object.fromEntries([...down].filter(([, { told, why }]) => told || FINAL[why])), { backup: false });
        } catch (error) {
            console.error('Coupures non gardées :', error.message);
        }
    }

    const saved = jsonFile.read(file, {}, { backup: false });
    for (const [number, entry] of Object.entries(saved)) {
        const sheet = account.info(number);
        if (!sheet) continue;
        if (numbers.includes(number)) down.set(number, { since: entry.since, told: entry.told }); // relancé : la raison d'avant ne vaut plus
        else if (sheet.disabled === entry.why) down.set(number, entry);
    }
    for (const number of numbers) if (!down.has(number)) down.set(number, { since: launched });
    for (const number of account.list()) {
        if (account.info(number).disabled === 'damaged' && !down.has(number)) down.set(number, { since: launched, why: 'damaged' });
    }
    save();

    const isDue = ([number, { since, why, told }]) => !told && number !== owner
        && (!!FINAL[why] || Date.now() - Math.max(since, base) >= LIMIT_MS);

    function check() {
        if (!ownerUp) return;
        if (!pending) {
            const due = [...down].filter(isDue);
            if (!due.length) return;
            // la même clé tant que ce n'est pas gardé : jamais deux fois la même ligne
            pending = { due, key: `coupure:${due.map(([number, { since }]) => `${number}@${since}`).join()}`, text: due.map(([number, entry]) => lineFor(number, entry)).join('\n') };
        }
        tell(pending.key, pending.text);
    }
    setInterval(check, Math.min(30 * 1000, LIMIT_MS / 4)).unref();

    return {
        opened(number) {
            if (number === owner && !ownerUp) {
                if (ownerSeen === null || Date.now() - ownerSeen > BRIEF_MS) base = Math.max(Date.now(), launched + startMs);
                ownerUp = true;
            }
            const entry = down.get(number);
            down.delete(number);
            if (entry?.told || entry?.why) save();
            if (number === owner) check();
        },
        closed(number) {
            if (number === owner && ownerUp) { ownerUp = false; ownerSeen = Date.now(); }
            if (!down.has(number)) down.set(number, { since: Date.now() });
        },
        // ne se reconnectera pas. why absent ou 'stopped' : arrêté exprès, ou déjà dit à qui l'a demandé
        gone(number, why) {
            if (number === owner && ownerUp) { ownerUp = false; ownerSeen = Date.now(); }
            const { since = Date.now(), told } = down.get(number) || {};
            if (FINAL[why] || LONG[why]) down.set(number, { since, told, why });
            else down.delete(number);
            save();
            check();
        },
        told(key) {
            if (key !== pending?.key) return;
            for (const [, entry] of pending.due) entry.told = true;
            pending = null;
            save();
        }
    };
}

module.exports = { watch };
