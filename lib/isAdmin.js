const { identitiesOf, findMember, ownIds } = require('./identity');

const RETRY_MS = 2000;

/**
 * Renvoie { isSenderAdmin, isBotAdmin }, et unknown: true si WhatsApp ne donne pas la liste des
 * membres : dans ce cas on ne sait pas qui est admin, et personne ne doit être puni.
 */
async function isAdmin(sock, chatId, senderId) {
    let members;
    for (let attempt = 1; !members; attempt++) {
        try {
            members = (await sock.groupMetadata(chatId)).participants || [];
        } catch (error) {
            console.error('Liste des membres indisponible :', error.message);
            if (attempt === 2) return { isSenderAdmin: false, isBotAdmin: false, unknown: true };
            await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
        }
    }
    const rank = (ids) => !!findMember(members, ids)?.admin;
    return { isSenderAdmin: rank(await identitiesOf(sock, [senderId])), isBotAdmin: rank(ownIds(sock)) };
}

module.exports = isAdmin;
module.exports.UNKNOWN = '⚠️ WhatsApp ne me donne pas la liste des membres du groupe pour l\'instant. Réessaie dans un moment.';
