// Les questions et les listes qui attendent ma réponse, une par discussion. Sur disque aussi : « 2 » marche
// encore après un redémarrage. Posées par .bot et .tiktok ; commands/langage.js (takeAnswer) lit la réponse.
const { proto } = require('@whiskeysockets/baileys');
const savedState = require('./savedState');
const { encode } = require('./messageStore');
const viewonce = require('../commands/viewonce');

const WAIT_MS = 5 * 60 * 1000;
const pending = savedState('questions.json', { maxAge: WAIT_MS });

// le message d'origine, sous une forme qui tient dans un fichier
const pack = ({ key, message, pushName, messageTimestamp }) => ({
    key, pushName, messageTimestamp: viewonce.toNumber(messageTimestamp), raw: encode(message)?.toString('base64') || ''
});
const unpack = ({ raw, ...rest }) => ({ ...rest, message: proto.Message.decode(Buffer.from(raw, 'base64')) });

const bare = (jid) => {
    const [user, server] = String(jid || '').split('@');
    return user && server ? `${user.split(':')[0]}@${server}` : null;
};
function inSelfChat(sock, message) {
    const own = [viewonce.getOwnerJid(sock), bare(sock.user?.lid)];
    return [message.key.remoteJid, message.key.remoteJidAlt].map(bare).some((jid) => jid && own.includes(jid));
}
// la discussion avec moi-même a deux adresses (numéro et @lid)
const chatOf = (sock, message) => (inSelfChat(sock, message) ? 'moi' : message.key.remoteJid);

module.exports = { pending, pack, unpack, inSelfChat, chatOf };
