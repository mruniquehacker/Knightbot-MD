// .fact : un fait insolite au hasard.
const { pick } = require('../lib/textes');

module.exports.commands = [{
    name: 'fact', noArgs: true,
    run: (c) => c.sock.sendMessage(c.chatId, { text: `💡 ${pick('faits')}` }, { quoted: c.message })
}];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    { section: 'jeux', part: 'Textes', names: ['fact'], text: 'Un fait insolite.', example: '.fact' }
];
