// .dare : un défi « action » au hasard.
const { pick } = require('../lib/textes');

module.exports.commands = [{
    name: 'dare', noArgs: true,
    run: (c) => c.sock.sendMessage(c.chatId, { text: `🔥 ${pick('actions')}` }, { quoted: c.message })
}];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    { section: 'jeux', part: 'Jeux', names: ['dare'], text: 'Un défi « action ».', example: '.dare' }
];
