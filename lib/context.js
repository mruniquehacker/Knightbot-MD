// Tout ce qu'une commande peut utiliser, tiré du message qui la contient (main.js), ou de la phrase
// « .bot … » traduite en commande (commands/langage.js).
function buildContext(sock, message, senderId, isSenderOwner) {
    const chatId = message.key.remoteJid;
    const content = message.message;
    const rawText = (content.conversation?.trim() ||
        content.extendedTextMessage?.text?.trim() ||
        content.imageMessage?.caption?.trim() ||
        content.videoMessage?.caption?.trim() ||
        '');
    const contextInfo = content.extendedTextMessage?.contextInfo;

    return {
        sock, message, chatId, senderId,
        isGroup: chatId.endsWith('@g.us'),
        rawText,
        userMessage: rawText.toLowerCase().replace(/\.\s+/g, '.').trim(),
        fromMe: !!message.key.fromMe,
        isOwner: !!(message.key.fromMe || isSenderOwner),
        isSenderAdmin: false,
        isBotAdmin: false,
        quoted: contextInfo?.quotedMessage,
        mentioned: contextInfo?.mentionedJid || []
    };
}

// Ajoute la commande trouvée par lib/commandLoader.js et ce qui la suit
const withCommand = (ctx, { name, rest }) => Object.assign(ctx, {
    command: name,
    rest,
    args: rest.trim(),
    rawArgs: ctx.rawText.replace(/^\.\s*[\p{L}\p{N}_-]+/u, '').trim()
});

module.exports = { buildContext, withCommand };
