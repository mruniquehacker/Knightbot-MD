// Exclure, nommer ou retirer un admin. WhatsApp répond pour chaque personne : le bot n'annonce
// que ce qui a été accepté, et dit pourquoi le reste ne l'a pas été.
const live = require('./live');
const { normalizeJid } = require('./identity');

const REASONS = {
    401: 'cette personne m\'a bloqué',
    403: 'WhatsApp refuse, je ne suis sans doute plus admin',
    404: 'cette personne n\'est pas dans le groupe',
    406: 'WhatsApp refuse, c\'est peut-être le créateur du groupe',
    408: 'WhatsApp n\'a pas répondu à temps',
    429: 'WhatsApp me demande de ralentir, réessaie dans quelques minutes'
};

// La vraie raison d'un échec, en mots simples
function reasonOf(error) {
    if (live.isCut(error)) return 'la connexion à WhatsApp a été coupée';
    const code = [error?.data, error?.output?.statusCode].find((value) => REASONS[value]);
    return code ? REASONS[code] : error?.message || 'raison inconnue';
}

/** Renvoie { done: [jid], refused: [{ jid, reason }] }. Ne lève jamais d'erreur. */
async function changeMembers(sock, chatId, jids, action) {
    let answers;
    try {
        answers = await sock.groupParticipantsUpdate(chatId, jids, action) || [];
    } catch (error) {
        console.error(`Groupe, ${action} :`, error.message);
        return { done: [], refused: jids.map((jid) => ({ jid, reason: reasonOf(error) })) };
    }
    const done = [], refused = [];
    jids.forEach((jid, i) => {
        const answer = answers.find((a) => [a.jid, a.phoneNumber].map(normalizeJid).includes(normalizeJid(jid))) ||
            (answers.length === jids.length ? answers[i] : null);
        const status = String(answer?.status || '');
        if (status === '200') done.push(jid);
        else refused.push({ jid, reason: REASONS[status] || (status ? `WhatsApp refuse (code ${status})` : 'WhatsApp n\'a pas confirmé') });
    });
    return { done, refused };
}

const tag = (jid) => `@${String(jid).split('@')[0].split(':')[0]}`;
// « ❌ Je n'ai pas pu exclure @228... : WhatsApp refuse, ... »
const refusals = (refused, verb) => refused.map(({ jid, reason }) => `❌ Je n'ai pas pu ${verb} ${tag(jid)} : ${reason}.`);

module.exports = { changeMembers, refusals, reasonOf, tag };
