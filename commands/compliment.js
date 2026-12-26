// .compliment @nom : un compliment au hasard.
const { pick } = require('../lib/textes');
const { targetOf } = require('../lib/photo');

module.exports.commands = [{
    name: 'compliment',
    run: (c) => {
        const who = targetOf(c.message);
        if (!who) return c.sock.sendMessage(c.chatId, { text: 'Mentionne une personne ou réponds à son message. Exemple : .compliment @nom' }, { quoted: c.message });
        return c.sock.sendMessage(c.chatId, { text: `💐 @${who.split('@')[0]}, ${pick('compliments')}`, mentions: [who] });
    }
}];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    { section: 'jeux', part: 'Entre membres', names: ['compliment'], text: 'Fait un compliment.', example: '.compliment @nom', tip: 'Mentionne la personne ou réponds à son message.' }
];
