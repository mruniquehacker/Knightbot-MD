// .joke : une blague au hasard.
const { pick } = require('../lib/textes');

module.exports.commands = [{
    name: 'joke', noArgs: true,
    run: (c) => c.sock.sendMessage(c.chatId, { text: `😄 ${pick('blagues')}` }, { quoted: c.message })
}];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    { section: 'jeux', part: 'Textes', names: ['joke'], text: 'Une blague.', example: '.joke' }
];
