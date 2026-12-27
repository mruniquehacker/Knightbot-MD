// Connexion ouverte de chaque compte. Après une coupure, lib/connection.js en crée une
// nouvelle : une réponse préparée avant la coupure doit partir sur celle-ci.
const account = require('./account');

const current = account.local(() => ({ socket: null, since: 0 }));
const WAIT_MS = 90000;

let frozen = false; // le bot s'arrête (worker.js) : plus rien de nouveau ne part, tout reprend au retour
const opened = (socket) => { Object.assign(current(), { socket, since: Date.now() }); };
const closed = () => { current().socket = null; };

// "Connection Closed" de Baileys (code 428)
const isCut = (error) => error?.output?.statusCode === 428 || /connection closed/i.test(error?.message || '');

// Attend la connexion qui remplace "dead". null si elle ne revient pas.
async function replacement(dead, timeoutMs = WAIT_MS) {
    const deadline = Date.now() + timeoutMs;
    while (!current().socket || current().socket === dead) {
        if (frozen || Date.now() > deadline) return null;
        await new Promise((resolve) => setTimeout(resolve, 500));
    }
    return current().socket;
}

module.exports = { opened, closed, isCut, replacement, freeze: () => { frozen = true; }, socket: () => (frozen ? null : current().socket), since: () => current().since };
