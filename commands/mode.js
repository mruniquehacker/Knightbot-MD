const account = require('../lib/account');
const fs = require('fs');

const file = () => account.dataPath('messageCount.json');
const USAGE = 'Usage: .mode public/private\n\nExample:\n.mode public - Allow everyone to use bot\n.mode private - Restrict to owner only';

// .mode public : tout le monde peut utiliser le bot ; .mode private : le propriétaire seul
async function modeCommand(c) {
    const reply = (text) => c.sock.sendMessage(c.chatId, { text }, { quoted: c.message });
    let data;
    try {
        data = JSON.parse(fs.readFileSync(file()));
    } catch (error) {
        console.error('Error reading access mode:', error);
        c.skipReaction = true;
        return reply('Failed to read bot mode status');
    }

    const action = c.userMessage.split(' ')[1];
    if (action !== 'public' && action !== 'private') {
        c.skipReaction = true;
        return reply(action ? USAGE : `Current bot mode: *${data.isPublic ? 'public' : 'private'}*\n\n${USAGE}`);
    }

    try {
        data.isPublic = action === 'public';
        fs.writeFileSync(file(), JSON.stringify(data, null, 2));
        await c.sock.sendMessage(c.chatId, { text: `Bot is now in *${action}* mode` });
    } catch (error) {
        console.error('Error updating access mode:', error);
        await c.sock.sendMessage(c.chatId, { text: 'Failed to update bot access mode' });
    }
}

module.exports = modeCommand;
module.exports.commands = [{ name: 'mode', access: 'owner', run: modeCommand }];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "reglages",
        "names": [
            "mode"
        ],
        "text": "Choisit qui peut utiliser le bot.",
        "example": ".mode private",
        "options": [
            "private : toi seul",
            "public : tout le monde"
        ]
    }
];
