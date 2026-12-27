// Publication d'un statut avec la réponse du serveur.
// sendMessage rend la main dès que le paquet est parti : un refus de WhatsApp (ack error)
// passe alors inaperçu. relayMessage avec awaitServerAck attend la réponse.
const { generateWAMessage, generateMessageIDV2 } = require('@whiskeysockets/baileys');
const encours = require('./encours');

// Traduit l'erreur, et écrit la vraie dans le terminal
function failure(error) {
    // un <error> dans la réponse met son code dans data, un ack refusé dans statusCode
    const code = Number(error.data) || error.output?.statusCode;
    console.error(`[repost] envoi non confirmé : ${error.message} (code ${code ?? '?'})`);
    let text = error.message;
    let refused = false;
    if (/waiting for a message acknowledgement/i.test(error.message)) {
        text = 'WhatsApp n\'a pas confirmé la réception. Regarde tes statuts avant de réessayer';
    } else if (error.message === 'Server rejected the message' || Number(error.data) > 0) {
        text = `WhatsApp a refusé le statut (erreur ${code})`;
        refused = true; // certainement pas publié
    }
    const result = new Error(text, { cause: error });
    result.output = error.output;
    result.refused = refused;
    result.stop = true; // les statuts suivants auraient le même sort
    return result;
}

// textArgb : couleur d'un texte, que Baileys ne permet pas de choisir
// track : prévenu avant l'envoi (sending) puis, si le serveur refuse, de l'abandon (refused)
async function postStatus(sock, content, jids, { textArgb, ...options } = {}, track) {
    const message = await generateWAMessage('status@broadcast', content, {
        userJid: sock.user.id,
        upload: sock.waUploadToServer,
        messageId: generateMessageIDV2(sock.user.id),
        ...options
    });
    if (textArgb && message.message.extendedTextMessage) message.message.extendedTextMessage.textArgb = textArgb;
    track?.sending(message.key); // noté avant : un envoi sans réponse a peut-être abouti
    try {
        await sock.relayMessage('status@broadcast', message.message,
            { messageId: message.key.id, statusJidList: jids, awaitServerAck: true });
    } catch (error) {
        const result = failure(error);
        if (result.refused) track?.refused(message.key);
        throw result;
    }
    // comme sendMessage : le bot garde le message, pour le renvoyer si un appareil le redemande
    Promise.resolve(sock.upsertMessage?.(message, 'append'))
        .catch((error) => console.error('Statut publié non mémorisé :', error.message));
    return message;
}

// Suppressions envoyées par le bot : à ne pas confondre avec celles faites sur le téléphone
const sentRevokes = new Set();
const isOwnRevoke = (id) => sentRevokes.has(id);

// Envoie un message et attend la réponse du serveur, que sendMessage n'attend pas : un refus passerait inaperçu.
// what : ce qui est envoyé, pour dire pourquoi ça échoue
// suivi jusqu'à la réponse de WhatsApp : le bot ne s'arrête pas entre les deux
const sendConfirmed = (...args) => encours.during(confirmed(...args));
async function confirmed(sock, to, content, { messageId = generateMessageIDV2(sock.user.id), limit = 20000, what = 'le message', ...options } = {}) {
    let listener;
    let timer;
    const ack = new Promise((resolve, reject) => {
        listener = (node) => {
            if (node.attrs?.id !== messageId) return;
            if (node.attrs.error) reject(new Error(`WhatsApp a refusé ${what} (erreur ${node.attrs.error})`));
            else resolve();
        };
    });
    ack.catch(() => { }); // lu plus bas, après l'envoi
    sock.ws.on('CB:ack,class:message', listener);
    try {
        const sent = await sock.sendMessage(to, content, { ...options, messageId });
        // le délai ne court qu'après l'envoi, qui prend à lui seul une vingtaine de secondes sur une grande liste
        await Promise.race([ack, new Promise((_, reject) => {
            timer = setTimeout(() => reject(Object.assign(new Error(`WhatsApp n'a pas confirmé ${what}`), { unsure: true })), limit); // peut-être parti
        })]);
        return sent;
    } finally {
        clearTimeout(timer);
        sock.ws.off('CB:ack,class:message', listener);
    }
}

// Supprime un statut publié, pour les mêmes destinataires
async function revokeStatus(sock, key, jids, limit = 20000) {
    const messageId = generateMessageIDV2(sock.user.id);
    sentRevokes.add(messageId);
    await sendConfirmed(sock, 'status@broadcast', { delete: key }, { statusJidList: jids, messageId, limit, what: 'la suppression' });
}

module.exports = { postStatus, revokeStatus, isOwnRevoke, sendConfirmed };
