// Demandes d'un processus au superviseur (index.js) : ajouter ou couper un compte à chaud, redémarrer le bot.
const waiting = new Map(); // demande -> suivi
let lastId = 0;

process.on('message', (message) => {
    if (message?.type !== 'event') return;
    const onEvent = waiting.get(message.id);
    if (!onEvent) return;
    if (message.event !== 'code') waiting.delete(message.id); // « code » est suivi d'une autre réponse
    onEvent(message);
});

// action : 'pair', 'unpair' (number : le compte), 'online' (qui est connecté) ou 'restart' (number : l'identifiant du message, pour ne pas le faire deux fois). Renvoie false si le bot n'a pas été lancé par index.js.
function request(action, number, onEvent) {
    if (!process.connected) return false;
    const id = ++lastId;
    waiting.set(id, onEvent);
    process.send({ type: 'request', id, action, number });
    return true;
}

module.exports = { request };
