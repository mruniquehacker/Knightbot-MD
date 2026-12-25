const settings = require('../settings');
const account = require('./account');

// "22890000000:12@s.whatsapp.net" -> "22890000000"
const userOf = (jid) => String(jid || '').split('@')[0].split(':')[0];
const isPhoneJid = (jid) => String(jid || '').endsWith('@s.whatsapp.net');
const isLidJid = (jid) => String(jid || '').endsWith('@lid');
// Le propriétaire d'un compte est son numéro. Sur le compte principal, settings.ownerNumber aussi :
// personne d'autre n'a de droit sur le compte d'un utilisateur.
function isOwnerNumber(number) {
    const me = account.current();
    return number === me.number || (me.main && number === settings.ownerNumber);
}
const isOwnerPhone = (jid) => isPhoneJid(jid) && isOwnerNumber(userOf(jid));

// Identifiant masqué (@lid) : on le reconnaît seulement si le numéro qu'il cache est connu
async function isOwnerLid(lid, sock, chatId) {
    // le compte relié au bot lui-même
    if (sock?.user?.lid && userOf(sock.user.lid) === userOf(lid)) return true;

    try {
        const pn = await sock?.signalRepository?.lidMapping?.getPNForLID(lid);
        if (pn) return isOwnerNumber(userOf(pn));
    } catch (error) {
        console.error('[isOwner] Correspondance @lid indisponible :', error.message);
    }

    if (!sock || !String(chatId || '').endsWith('@g.us')) return false;
    try {
        const { participants = [] } = await sock.groupMetadata(chatId);
        const participant = participants.find((p) => [p.id, p.lid].some((id) => isLidJid(id) && userOf(id) === userOf(lid)));
        return !!participant && [participant.id, participant.phoneNumber].some(isOwnerPhone);
    } catch (error) {
        console.error('[isOwner] Membres du groupe indisponibles :', error.message);
        return false;
    }
}

async function isAccountOwner(senderId, sock = null, chatId = null) {
    if (!senderId) return false;
    if (isOwnerPhone(senderId)) return true;
    return isLidJid(senderId) && isOwnerLid(senderId, sock, chatId);
}

module.exports = isAccountOwner;
