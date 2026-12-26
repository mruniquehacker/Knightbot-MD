// .8ball <question> : réponse au hasard.
const { pick } = require('../lib/textes');

module.exports.commands = [{
    name: '8ball',
    run: (c) => c.sock.sendMessage(c.chatId, {
        text: c.args ? `🎱 ${pick('reponses8')}` : 'Pose une question. Exemple : .8ball Est-ce que je vais réussir ?'
    }, { quoted: c.message })
}];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    { section: 'jeux', part: 'Jeux', names: ['8ball'], text: 'Réponse au hasard à ta question.', example: '.8ball Est-ce que je vais réussir ?' }
];
