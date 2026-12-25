// Connexion ouverte de chaque compte. Après une coupure, lib/connection.js en crée une
// nouvelle : une réponse préparée avant la coupure doit partir sur celle-ci.
const account = require('./account');

const current = account.local(() => ({ socket: null }));
const WAIT_MS = 90000;

const opened = (socket) => { current().socket = socket; };
const closed = () => { current().socket = null; };

// "Connection Closed" de Baileys (code 428)
const isCut = (error) => error?.output?.statusCode === 428 || /connection closed/i.test(error?.message || '');

// Attend la connexion qui remplace "dead". null si elle ne revient pas.
async function replacement(dead, timeoutMs = WAIT_MS) {
    const deadline = Date.now() + timeoutMs;
    while (!current().socket || current().socket === dead) {
        if (Date.now() > deadline) return null;
        await new Promise((resolve) => setTimeout(resolve, 500));
    }
    return current().socket;
}

module.exports = { opened, closed, isCut, replacement, socket: () => current().socket };
