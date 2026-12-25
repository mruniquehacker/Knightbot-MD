// Un processus : quelques dizaines de comptes. Lancé par index.js, pas à la main.
const settings = require('./settings');
const account = require('./lib/account');
const { startAccount } = require('./lib/connection');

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

const running = new Map(); // numéro -> connexion
let stopping = false;

function shutdown() {
    stopping = true;
    for (const connection of running.values()) connection.stop();
    setTimeout(() => process.exit(0), 2500);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('disconnect', shutdown); // index.js s'est arrêté

async function main() {
    const { numbers, linkNumber, pairingCode, delayMs } = JSON.parse(process.argv[2]);
    await sleep(delayMs || 0);
    let started = false;
    // plus aucune connexion : le processus n'a plus rien à faire
    const checkIdle = () => { if (started && !stopping && !running.size) setTimeout(() => process.exit(0), 2500); };

    for (const [position, number] of numbers.entries()) {
        if (stopping) return;
        if (position) await sleep(START_DELAY_MS + Math.random() * 1000); // démarrage progressif
        let stoppedEarly = false;
        try {
            const link = linkNumber ? number === linkNumber : account.get(number).main;
            const connection = await startAccount(number, {
                link, pairingCode,
                onStopped: () => { stoppedEarly = true; running.delete(number); checkIdle(); }
            });
            if (connection && !stoppedEarly) running.set(number, connection);
        } catch (error) {
            console.error(`[${number}] Démarrage impossible :`, error.message); // les autres continuent
        }
    }
    started = true;
    checkIdle();
}

main();
