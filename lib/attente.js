// ⏳ sur mon message pendant que le bot cherche, enlevé à la fin, que ça ait marché ou non.
async function react(sock, message, text) {
    try {
        await sock.sendMessage(message.key.remoteJid, { react: { text, key: message.key } });
    } catch (error) {
        console.error('Réaction impossible :', error.message); // la chanson part quand même
    }
}

async function hourglass(sock, message, task) {
    await react(sock, message, '⏳');
    try {
        return await task();
    } finally {
        await react(sock, message, '');
    }
}

module.exports = { hourglass, react };
