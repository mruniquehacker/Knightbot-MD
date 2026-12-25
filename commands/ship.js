async function shipCommand(sock, chatId, msg, groupMetadata) {
    try {
        // Get all participants from the group
        const participants = await sock.groupMetadata(chatId);
        const ps = participants.participants.map(v => v.id);
        
        // Deux membres différents (un groupe d'une seule personne bouclait sans fin)
        if (ps.length < 2) {
            await sock.sendMessage(chatId, { text: '❌ Il faut au moins deux membres dans le groupe.' });
            return;
        }
        const first = Math.floor(Math.random() * ps.length);
        const second = (first + 1 + Math.floor(Math.random() * (ps.length - 1))) % ps.length;
        const firstUser = ps[first];
        const secondUser = ps[second];

        // Format the mentions
        const formatMention = id => '@' + id.split('@')[0];

        // Create and send the ship message
        await sock.sendMessage(chatId, {
            text: `${formatMention(firstUser)} ❤️ ${formatMention(secondUser)}\nCongratulations 💖🍻`,
            mentions: [firstUser, secondUser]
        });

    } catch (error) {
        console.error('Error in ship command:', error);
        await sock.sendMessage(chatId, { text: '❌ Failed to ship! Make sure this is a group.' });
    }
}

module.exports = shipCommand;

module.exports.commands = [
    { name: 'ship', noArgs: true, groupOnly: true, run: (c) => shipCommand(c.sock, c.chatId, c.message) }
];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "jeux",
        "names": [
            "ship"
        ],
        "text": "Forme un couple au hasard dans le groupe.",
        "example": ".ship",
        "part": "Entre membres"
    }
];
