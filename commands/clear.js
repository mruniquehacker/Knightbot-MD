async function clearCommand(sock, chatId) {
    try {
        const message = await sock.sendMessage(chatId, { text: 'Clearing bot messages...' });
        const messageKey = message.key; // Get the key of the message the bot just sent
        
        // Now delete the bot's message
        await sock.sendMessage(chatId, { delete: messageKey });
        
    } catch (error) {
        console.error('Error clearing messages:', error);
        await sock.sendMessage(chatId, { text: 'An error occurred while clearing messages.' });
    }
}

module.exports = { clearCommand };

module.exports.commands = [
    { name: 'clear', noArgs: true, run: (c) => c.isGroup && clearCommand(c.sock, c.chatId) }
];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "groupes",
        "names": [
            "clear"
        ],
        "text": "Envoie un message du bot puis le supprime aussitôt. Ne vide pas la discussion.",
        "example": ".clear",
        "part": "Discussion"
    }
];
