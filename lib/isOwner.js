const settings = require('../settings');
const { isSudo } = require('./index');

// "22890000000:12@s.whatsapp.net" -> "22890000000"
const userOf = (jid) => String(jid || '').split('@')[0].split(':')[0];
const isPhoneJid = (jid) => String(jid || '').endsWith('@s.whatsapp.net');
const isLidJid = (jid) => String(jid || '').endsWith('@lid');
const isOwnerPhone = (jid) => isPhoneJid(jid) && userOf(jid) === settings.ownerNumber;

// Identifiant masqué (@lid) : on le reconnaît seulement si le numéro qu'il cache est connu
async function isOwnerLid(lid, sock, chatId) {
    // le compte relié au bot lui-même
    if (sock?.user?.lid && userOf(sock.user.lid) === userOf(lid)) return true;

    try {
        const pn = await sock?.signalRepository?.lidMapping?.getPNForLID(lid);
        if (pn) return userOf(pn) === settings.ownerNumber;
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

async function isOwnerOrSudo(senderId, sock = null, chatId = null) {
    if (!senderId) return false;
    if (isOwnerPhone(senderId)) return true;
    if (isLidJid(senderId) && await isOwnerLid(senderId, sock, chatId)) return true;

    try {
        return await isSudo(senderId);
    } catch (error) {
        console.error('[isOwner] Liste sudo illisible :', error.message);
        return false;
    }
}

module.exports = isOwnerOrSudo;
