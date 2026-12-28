// Les messages du bot se reconnaissent à leur numéro : même forme que WhatsApp Web (3EB0 et 18 signes), mais les 6 derniers se
// calculent d'après les autres. Reconnus sans rien garder, même ceux du bot de quelqu'un d'autre relié ici, même dans l'historique.
const crypto = require('crypto');

const WEB = /^3EB0[0-9A-F]{18}$/;
const sign = (start) => crypto.createHash('sha256').update(`mawulabs ${start}`).digest('hex').toUpperCase().slice(0, 6);

const newId = () => { const start = `3EB0${crypto.randomBytes(6).toString('hex').toUpperCase()}`; return start + sign(start); };
const isBots = (id) => WEB.test(id || '') && sign(id.slice(0, 16)) === id.slice(16);
// Écrit depuis un ordinateur, ou par le bot d'avant cette marque : rien ne les distingue
const isUnsure = (id) => String(id || '').startsWith('3EB0');
// « .play titre » : une commande n'est pas une conversation ; « ... bon » en est une
const isCommand = (text) => /^\.\s*\p{L}/u.test(text || '');

module.exports = { newId, isBots, isUnsure, isCommand };
