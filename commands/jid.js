async function jidCommand(sock, chatId, message) {
    const groupJid = message.key.remoteJid;
    if (!groupJid.endsWith('@g.us')) {
        return sock.sendMessage(chatId, { text: '❌ This command can only be used in a group.' });
    }
    return sock.sendMessage(chatId, { text: `✅ Group JID: ${groupJid}` }, { quoted: message });
}

module.exports = jidCommand;
module.exports.commands = [
    { name: 'jid', noArgs: true, run: (c) => jidCommand(c.sock, c.chatId, c.message) }
];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "groupes",
        "names": [
            "jid"
        ],
        "text": "Affiche l’identifiant technique de la discussion.",
        "example": ".jid",
        "part": "Informations"
    }
];
