const mute = require('./mute');

async function unmuteCommand(sock, chatId) {
    await sock.groupSettingUpdate(chatId, 'not_announcement'); // Unmute the group
    mute.cancel(chatId); // la réouverture prévue par .mute <minutes> n'a plus lieu d'être
    await sock.sendMessage(chatId, { text: 'The group has been unmuted.' });
}

module.exports = unmuteCommand;

module.exports.commands = [
    { name: 'unmute', noArgs: true, botAdmin: true, senderAdmin: true, run: (c) => unmuteCommand(c.sock, c.chatId, c.senderId) }
];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "groupes",
        "names": [
            "unmute"
        ],
        "phrases": ["rouvre le groupe"],
        "text": "Rouvre le groupe à tout le monde.",
        "example": ".unmute",
        "part": "Discussion"
    }
];
