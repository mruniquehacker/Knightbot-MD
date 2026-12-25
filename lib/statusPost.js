// Publication d'un statut avec la réponse du serveur.
// sendMessage rend la main dès que le paquet est parti : un refus de WhatsApp (ack error)
// passe alors inaperçu. relayMessage avec awaitServerAck attend la réponse.
const { generateWAMessage, generateMessageIDV2 } = require('@whiskeysockets/baileys');

// Traduit l'erreur, et écrit la vraie dans le terminal
function failure(error) {
    // un <error> dans la réponse met son code dans data, un ack refusé dans statusCode
    const code = Number(error.data) || error.output?.statusCode;
    console.error(`[repost] envoi non confirmé : ${error.message} (code ${code ?? '?'})`);
    let text = error.message;
    if (/waiting for a message acknowledgement/i.test(error.message)) {
        text = 'WhatsApp n\'a pas confirmé la réception. Regarde tes statuts avant de réessayer';
    } else if (error.message === 'Server rejected the message' || error.data) {
        text = `WhatsApp a refusé le statut (erreur ${code})`;
    }
    const result = new Error(text, { cause: error });
    result.output = error.output;
    result.stop = true; // les statuts suivants auraient le même sort
    return result;
}

async function postStatus(sock, content, jids, options = {}) {
    const message = await generateWAMessage('status@broadcast', content, {
        userJid: sock.user.id,
        upload: sock.waUploadToServer,
        messageId: generateMessageIDV2(sock.user.id),
        ...options
    });
    try {
        await sock.relayMessage('status@broadcast', message.message,
            { messageId: message.key.id, statusJidList: jids, awaitServerAck: true });
    } catch (error) {
        throw failure(error);
    }
    // comme sendMessage : le bot garde le message, pour le renvoyer si un appareil le redemande
    Promise.resolve(sock.upsertMessage?.(message, 'append'))
        .catch((error) => console.error('Statut publié non mémorisé :', error.message));
    return message;
}

module.exports = { postStatus };
