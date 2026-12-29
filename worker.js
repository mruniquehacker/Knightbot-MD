// Un processus : quelques dizaines de comptes. Lancé par index.js, pas à la main.
const settings = require('./settings');
const account = require('./lib/account');
const { startAccount } = require('./lib/connection');
const neverLinked = require('./lib/neverLinked');
const live = require('./lib/live');
const archive = require('./lib/archive');
const encours = require('./lib/encours');
const envois = require('./lib/envois');
const tellParent = (message) => { if (process.connected) process.send(message); }; // index.js

const START_DELAY_MS = Number(process.env.START_DELAY_MS ?? 3000); // entre deux comptes
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

global.botname = settings.botName;
global.themeemoji = '•';

process.on('uncaughtException', (error) => console.error('Uncaught Exception:', error));
process.on('unhandledRejection', (error) => console.error('Unhandled Rejection:', error));

// Libère la mémoire (avec node --expose-gc) et signale un usage élevé sans couper le bot
setInterval(() => global.gc?.(), 60_000);
const memoryWarningMb = Number(process.env.MEMORY_WARNING_MB) || 400;
let memoryWarningActive = false;
setInterval(() => {
    const used = process.memoryUsage().rss / 1024 / 1024;
    if (used > memoryWarningMb && !memoryWarningActive) {
        console.warn(`RAM usage is high (${Math.round(used)} MB; warning threshold ${memoryWarningMb} MB).`);
    }
    memoryWarningActive = used > memoryWarningMb;
}, 30_000);

const PAIR_ANSWER_MS = Number(process.env.PAIR_ANSWER_MS ?? 45000); // sans code ni connexion : on le dit

const running = new Map(); // numéro -> connexion
const queues = new Map();  // numéro -> ouvertures en cours, une à la fois
const closings = new Map(); // numéro -> base de session en train de se refermer
let stopping = false;
let started = false;
let busy = 0;

// Arrêt demandé : les envois commencés finissent, tout est écrit, puis les connexions se ferment.
// quick : index.js est mort, un autre bot peut démarrer d'un instant à l'autre. Ce qui est coupé reprend au retour.
async function shutdown(quick) {
    if (quick) setTimeout(() => process.exit(0), 5000);
    if (stopping) return;
    stopping = true;
    live.freeze();
    try {
        const cut = quick ? [] : await encours.finish();
        // jamais dit à la personne : elle ne doit pas savoir que le bot redémarre
        if (cut.length) console.error(`Arrêt : ${cut.length} travail(s) coupé(s) avant la fin (${[...new Set(cut.map(({ number }) => number || '?'))].join(', ')}).`);
    } catch (error) {
        console.error('Arrêt :', error);
    }
    // stop() écrit les derniers messages, puis referme la session une fois les écritures de WhatsApp passées
    await Promise.allSettled([...[...running.values()].map((connection) => connection.stop()), ...closings.values()]);
    account.forEach(() => { try { archive.close(); } catch (error) { console.error('Archive non refermée :', error.message); } });
    process.exit(0);
}
process.on('SIGINT', () => shutdown());
process.on('SIGTERM', () => shutdown());
process.on('disconnect', () => shutdown(true)); // index.js s'est arrêté

// plus aucune connexion ni demande en cours : le processus n'a plus rien à faire
const idle = () => started && !stopping && !running.size && !busy;
function checkIdle() {
    if (idle()) setTimeout(() => { if (idle()) process.exit(0); }, 2500);
}

// Ouvre la connexion d'un compte, après avoir fermé celle qui existe déjà
function open(number, { onStopped, ...options }) {
    busy++;
    const task = (queues.get(number) || Promise.resolve()).then(async () => {
        await running.get(number)?.stop();
        running.delete(number);
        await closings.get(number);
        let connection = null;
        let stoppedEarly = false;
        connection = await startAccount(number, {
            ...options,
            onOpen: () => { tellParent({ type: 'opened', number }); options.onOpen?.(); },
            onClosed: () => { if (!stopping) tellParent({ type: 'closed', number }); },
            onStopped: (why, reason, closing) => {
                stoppedEarly = true;
                // jamais liée : le dossier s'en va dès que la base est refermée
                busy++;
                closings.set(number, Promise.resolve(closing)
                    .then(() => (why === 'stopped' ? null : neverLinked.clean(number)))
                    .finally(() => { busy--; checkIdle(); }));
                if (running.get(number) === connection) running.delete(number);
                // déjà dit à qui a fait .pair : pas d'autre avertissement (lib/coupures.js)
                const answered = onStopped?.(why, reason) === true;
                if (!stopping) tellParent({ type: 'gone', number, ...(!answered && { why }) });
                checkIdle();
            }
        });
        if (connection && !stoppedEarly) running.set(number, connection);
        if (!connection && !stoppedEarly) {
            tellParent({ type: 'gone', number });
            await neverLinked.clean(number);
        }
    }).finally(() => { busy--; checkIdle(); });
    queues.set(number, task.catch(() => { }));
    return task;
}

// .pair : reconnecte sans code si la session est encore valable, sinon demande un code
async function pair(number, report, fresh = false) {
    const sheet = account.info(number);
    if (!fresh && running.get(number)?.isOpen()) return report({ event: 'already' });
    if (fresh || account.isSessionDead(sheet?.disabled)) {
        await running.get(number)?.stop();
        running.delete(number);
        // jamais pendant que la base est ouverte : sa fermeture abîmerait la nouvelle
        await closings.get(number);
        account.setAside(number);
    }
    await closings.get(number); // un dossier en train d'être effacé
    neverLinked.log(number, '.pair demandé.');
    account.prepare(number, { disabled: null });

    let coded = false;
    let done = false;
    let timer = null;
    let stage = null; // null : déjà liée, simple reconnexion
    let late = null;  // pourquoi on a abandonné
    const finish = (event) => {
        clearTimeout(timer);
        if (done) return;
        done = true;
        report(event);
    };
    const seconds = Math.round(PAIR_ANSWER_MS / 1000);
    timer = setTimeout(() => {
        if (!stage || stage === 'linked') {
            return finish({ event: 'failed', reason: `ce compte est bien lié, mais sa connexion ne s'est pas rouverte en ${seconds} secondes. Je continue d'essayer` });
        }
        late = stage === 'connecting'
            ? `la connexion à WhatsApp ne s'est pas ouverte en ${seconds} secondes. Vérifie Internet sur le serveur, puis refais .pair`
            : `WhatsApp n'a pas donné de code en ${seconds} secondes. Refais .pair dans quelques minutes`;
        finish({ event: 'failed', reason: late });
        running.get(number)?.abandon(late, 'unfinished');
    }, PAIR_ANSWER_MS);

    await open(number, {
        link: true, pairingCode: true,
        onStep: (name) => { stage = name; },
        onCode: (code) => {
            clearTimeout(timer);
            coded = true;
            if (!done) report({ event: 'code', code });
        },
        onOpen: () => finish({ event: 'open', coded }),
        onStopped: (why, reason) => {
            clearTimeout(timer);
            if (done) return;
            if (why === 'stopped') { finish({ event: 'cancelled' }); return true; } // .unpair, ou nouveau .pair
            // l'appareil a été retiré sur le téléphone : la session gardée ne vaut plus rien
            if (why === 'loggedOut' && !fresh) {
                done = true;
                busy++; // le processus reste là pendant la nouvelle liaison
                pair(number, report, true)
                    .catch((error) => report({ event: 'failed', reason: error.message }))
                    .finally(() => { busy--; checkIdle(); });
                return true;
            }
            finish(why === 'expired' ? { event: 'expired' } : { event: 'failed', reason });
            return true;
        }
    });
    if (late) running.get(number)?.abandon(late, 'unfinished'); // la connexion n'était pas encore prête à être arrêtée
    if (!coded && !running.has(number)) finish({ event: 'failed', reason: 'connexion impossible' });
}

// Demandes du superviseur
process.on('message', (message) => {
    if (message?.type === 'stop') {
        busy++;
        (queues.get(message.number) || Promise.resolve())
            .then(async () => {
                await running.get(message.number)?.stop();
                running.delete(message.number);
                tellParent({ type: 'event', id: message.id, event: 'stopped' });
            })
            .catch((error) => {
                console.error(`[${message.number}] Arrêt impossible :`, error.message);
                tellParent({ type: 'event', id: message.id, event: 'failed', reason: error.message });
            })
            .finally(() => { busy--; checkIdle(); });
    }
    // un mot du gardien (« ✅ Redémarré... »), sur disque avant de partir : dit une seule fois
    if (message?.type === 'tell' && account.isLoaded(settings.ownerNumber)) {
        try {
            account.run(account.get(settings.ownerNumber), () => envois.add(message.key, message.text));
            tellParent({ type: 'told', key: message.key });
        } catch (error) {
            console.error('Message du gardien non gardé :', error.message); // redonné à la prochaine connexion d'un compte
        }
    }
    if (message?.type === 'pair') {
        const report = (event) => {
            if (process.connected) process.send({ type: 'event', id: message.id, ...event });
        };
        busy++;
        pair(message.number, report)
            .catch((error) => {
                console.error(`[${message.number}] Liaison impossible :`, error.message);
                report({ event: 'failed', reason: error.message });
            })
            .finally(() => { busy--; checkIdle(); });
    }
});

async function main() {
    const { numbers, linkNumber, pairingCode, delayMs } = JSON.parse(process.argv[2]);
    await sleep(delayMs || 0);

    for (const [position, number] of numbers.entries()) {
        if (stopping) return;
        if (position) await sleep(START_DELAY_MS + Math.random() * 1000); // démarrage progressif
        try {
            // coupé (.unpair) ou déjà pris en charge par une demande
            const sheet = account.info(number);
            if (!sheet || sheet.disabled || running.has(number) || queues.has(number)) continue;
            const link = linkNumber ? number === linkNumber : account.get(number).main;
            await open(number, { link, pairingCode });
        } catch (error) {
            console.error(`[${number}] Démarrage impossible :`, error.message); // les autres continuent
        }
    }
    started = true;
    checkIdle();
}

main();
