// La photo dont une commande a besoin, sans passer par un hébergeur :
// l'image du message ou celle à laquelle on répond, sinon la photo de profil, sinon une image neutre.
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const fs = require('fs');
const path = require('path');

const NEUTRAL = path.join(__dirname, '..', 'assets', 'photo_neutre.png');
const neutralPhoto = () => fs.readFileSync(NEUTRAL);

const contextOf = (message) => {
    const content = message.message || {};
    return (content.extendedTextMessage || content.imageMessage || content.videoMessage)?.contextInfo || {};
};

// La personne visée : celle qui est mentionnée, sinon l'auteur du message auquel on répond
const targetOf = (message) => contextOf(message).mentionedJid?.[0] || contextOf(message).participant || null;

// Photo de profil d'une personne ou d'un groupe ; image neutre s'il n'y en a pas ou si elle est cachée
async function profilePhoto(sock, jid) {
    try {
        const url = await sock.profilePictureUrl(jid, 'image');
        const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
        if (response.ok) return Buffer.from(await response.arrayBuffer());
    } catch { /* pas de photo, ou photo cachée */ }
    return neutralPhoto();
}

async function photoFor(sock, message) {
    const content = message.message || {};
    const quoted = contextOf(message).quotedMessage || {};
    const [media, type] = quoted.imageMessage ? [quoted.imageMessage, 'image']
        : content.imageMessage ? [content.imageMessage, 'image']
            : quoted.stickerMessage ? [quoted.stickerMessage, 'sticker'] : [];
    if (media) {
        const chunks = [];
        for await (const chunk of await downloadContentFromMessage(media, type)) chunks.push(chunk);
        return Buffer.concat(chunks);
    }
    return profilePhoto(sock, targetOf(message) || message.key.participant || message.key.remoteJid);
}

module.exports = { photoFor, profilePhoto, neutralPhoto, targetOf };
