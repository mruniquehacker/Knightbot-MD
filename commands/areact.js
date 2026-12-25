const { handleAreactCommand } = require('../lib/reactions');

module.exports.commands = [
    { name: 'areact', aliases: ['autoreact', 'autoreaction'], access: 'owner', run: (c) => handleAreactCommand(c.sock, c.chatId, c.message, c.isOwner) }
];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "reglages",
        "names": [
            "areact"
        ],
        "text": "Réagit avec un émoji aux commandes.",
        "example": ".areact on",
        "options": [
            "on / off"
        ]
    }
];
