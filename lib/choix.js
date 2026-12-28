// La règle des choix, pour tout le bot :
//   - sans risque (chanson, vidéo, TikTok) : le bot envoie le meilleur résultat et se tait. Aucune liste, aucune question ;
//   - publier, supprimer, bloquer : il demande d'abord (commands/langage.js, confirm).
//
// Et si le meilleur n'était pas le bon : je réponds « pas le bon », « non » ou « autre » au média. Le suivant part,
// le mauvais est supprimé. Ce qui a été envoyé (24 h) et refusé (30 jours) est sur disque, par compte.
//
//   register(sorte, suivant)        suivant(sock, message, envoi) -> 'sent', 'none' (rien d'autre) ou 'failed' (panne). Il dit lui-même ce qui ne va pas
//   sent(sorte, message, clé, envoi)   un média vient de partir ; clé : celle du message WhatsApp ; asked : la demande, réduite à ses mots
//   refused(sorte, demande)         ce que j'ai déjà refusé pour cette demande : { items, songs }
const savedState = require('./savedState');
const { pending, pack, inSelfChat } = require('./questions');
const viewonce = require('../commands/viewonce');

const DAY = 24 * 3600 * 1000;
const RECENT_MS = 10 * 60 * 1000; // sans citer le média, dans ma discussion avec moi-même
const sends = savedState('envois.json', { maxAge: DAY });
const refusals = savedState('refus.json', { maxAge: 30 * DAY });
const nexts = {};

const NO = /^(?:non|(?:un |une |l')?autres?|(?:c'?est |ce n'est |c )?pas (?:le|la|les) bon(?:ne)?s?|(?:c'?est |ce n'est )?pas (?:ça|ca|celle?-?(?:ci|là|la)|celui-?(?:ci|là|la)))[\s.!]*$/i;

const register = (kind, next) => { nexts[kind] = next; };
const keyOf = (kind, query) => `${kind}|${query}`;
const refused = (kind, query) => refusals.get(keyOf(kind, query)) || { items: [], songs: [] };

// Une ligne pour moi seul, jamais chez les autres
const tellMe = (sock, text) => sock.sendMessage(viewonce.getOwnerJid(sock), { text });
const notFound = (sock, query, why = '') => tellMe(sock, `Je n'ai pas trouvé « ${query} »${why ? ` : ${why}` : '.'}`);

function sent(kind, message, key, { query, asked, item, song, ...more }) {
    if (key?.id) sends.set(key.id, { kind, key, at: Date.now(), message: pack(message), query, asked, item, song, ...more });
}

// Le média auquel je réponds. Dans ma discussion, « pas le bon » tout seul vise le dernier envoyé, si aucune question n'attend.
function targetOf(sock, message, quotedId) {
    if (quotedId) return sends.get(quotedId);
    if (!inSelfChat(sock, message) || pending.get('moi')) return null;
    const last = sends.values().filter(({ key }) => inSelfChat(sock, { key })).sort((a, b) => b.at - a.at)[0];
    return last && Date.now() - last.at < RECENT_MS ? last : null;
}

const isRefusal = (text, quotedId) => !!quotedId && NO.test(text) && !!sends.get(quotedId);

/** « non » à une chanson ? Renvoie true si ce message en parlait ; sinon il reste un message ordinaire. */
async function takeRefusal(sock, message, text, quotedId) {
    if (!NO.test(text)) return false;
    const wrong = targetOf(sock, message, quotedId);
    if (!wrong || !nexts[wrong.kind]) return false;
    sends.delete(wrong.key.id); // un second « non » n'en envoie pas deux

    const { kind, asked, item, song } = wrong;
    const before = refused(kind, asked);
    refusals.set(keyOf(kind, asked), { items: [...new Set([...before.items, item])], songs: [...new Set([...before.songs, ...(song ? [song] : [])])] });
    const answer = await nexts[kind](sock, message, wrong);
    if (answer === 'failed') { // panne : je peux redire « non » plus tard
        sends.set(wrong.key.id, wrong);
        return true;
    }
    if (answer === 'none') refusals.delete(keyOf(kind, asked)); // tout a été refusé : la prochaine demande repart du début
    try {
        await sock.sendMessage(wrong.key.remoteJid, { delete: wrong.key });
    } catch (error) {
        console.error('Mauvais résultat non supprimé :', error.message);
        await tellMe(sock, '❌ Je n\'ai pas pu supprimer le mauvais résultat.');
    }
    return true;
}

const count = () => ({ sent: sends.values().length, refused: refusals.values().length });
const erase = () => { sends.clear(); refusals.clear(); };

module.exports = { isRefusal, register, sent, refused, takeRefusal, tellMe, notFound, count, erase };
