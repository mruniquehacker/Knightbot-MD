const { handleAntiBadwordCommand } = require('../lib/antibadword');
const isAdminHelper = require('../lib/isAdmin');

async function antibadwordCommand(sock, chatId, message, senderId, isSenderAdmin) {
    try {
        if (!isSenderAdmin) {
            await sock.sendMessage(chatId, { text: '```For Group Admins Only!```' }, { quoted: message });
            return;
        }

        // Extract match from message
        const text = message.message?.conversation || 
                    message.message?.extendedTextMessage?.text || '';
        const match = text.split(' ').slice(1).join(' ');

        await handleAntiBadwordCommand(sock, chatId, message, match);
    } catch (error) {
        console.error('Error in antibadword command:', error);
        await sock.sendMessage(chatId, { text: '*Error processing antibadword command*' }, { quoted: message });
    }
}

module.exports = antibadwordCommand;

module.exports.commands = [{
    name: 'antibadword', groupOnly: true,
    run: async (c) => {
        const { isSenderAdmin, isBotAdmin } = await require('../lib/isAdmin')(c.sock, c.chatId, c.senderId);
        if (!isBotAdmin) {
            return c.sock.sendMessage(c.chatId, { text: '*Bot must be admin to use this feature*' }, { quoted: c.message });
        }
        await antibadwordCommand(c.sock, c.chatId, c.message, c.senderId, isSenderAdmin);
    }
}];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "groupes",
        "names": [
            "antibadword"
        ],
        "phrases": ["bloque les gros mots", "exclus ceux qui disent des gros mots", "autorise les gros mots"],
        "text": "Agit quand un membre écrit un gros mot.",
        "example": ".antibadword on",
        "options": [
            "on / off",
            "set delete | kick | warn"
        ],
        "part": "Protection",
        "who": "admin"
    }
];
