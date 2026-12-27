// Mes demandes écrites pendant une coupure ou un arrêt du bot. Elles ne sont jamais faites en retard, sauf celles de moins
// d'une minute et sans risque (option « late » d'une commande, lib/commandLoader.js : musique, menu, recherche). Rien n'est dit.
//   isRecent(message)   écrite il y a moins d'une minute
//   claim(id)           note cette demande comme faite ; false si elle l'était déjà, même avant un redémarrage
//   keep(message)       reçue pendant que le bot s'arrête ; takeKept() la rend au retour
const savedState = require('./savedState');
const { pack, unpack } = require('./questions');
const { toNumber } = require('../commands/viewonce');

const LATE_MS = 60 * 1000;
const done = savedState('demandes-faites.json', { maxAge: 3 * LATE_MS });
const kept = savedState('demandes-arret.json', { maxAge: LATE_MS });

const isRecent = (message) => Math.abs(Date.now() - toNumber(message.messageTimestamp) * 1000) < LATE_MS;

function claim(id) {
    if (done.get(id)) return false;
    done.set(id, true);
    return true;
}

const keep = (message) => kept.set(message.key.id, pack(message));

function takeKept() {
    const list = kept.values().map(unpack);
    if (list.length) kept.clear();
    return list;
}

module.exports = { isRecent, claim, keep, takeKept };
