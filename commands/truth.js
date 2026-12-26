// .truth : une question « vérité » au hasard.
const { pick } = require('../lib/textes');

module.exports.commands = [{
    name: 'truth', noArgs: true,
    run: (c) => c.sock.sendMessage(c.chatId, { text: `🤔 ${pick('verites')}` }, { quoted: c.message })
}];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    { section: 'jeux', part: 'Jeux', names: ['truth'], text: 'Une question « vérité ».', example: '.truth' }
];
