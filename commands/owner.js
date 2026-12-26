const settings = require('../settings');

async function ownerCommand(sock, chatId) {
    const vcard = `
BEGIN:VCARD
VERSION:3.0
FN:${settings.botOwner}
TEL;waid=${settings.ownerNumber}:${settings.ownerNumber}
END:VCARD
`;

    await sock.sendMessage(chatId, {
        contacts: { displayName: settings.botOwner, contacts: [{ vcard }] },
    });
}

module.exports = ownerCommand;

module.exports.commands = [
    { name: 'owner', noArgs: true, run: (c) => ownerCommand(c.sock, c.chatId) }
];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "outils",
        "names": [
            "owner"
        ],
        "phrases": ["qui est ton propriétaire ?"],
        "text": "Envoie le contact du propriétaire du bot.",
        "example": ".owner",
        "part": "Le bot"
    }
];
