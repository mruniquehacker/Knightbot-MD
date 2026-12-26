// .crop : comme .sticker, recadré en carré (voir commands/sticker.js). Accepte aussi un sticker.
const { run } = require('./sticker');

module.exports.commands = [{ name: 'crop', run: run(true) }];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        section: 'stickers', names: ['crop'], phrases: ['fais un sticker carré', 'fais un sticker carré sans son'],
        text: 'Fait un sticker recadré en carré. Une vidéo garde son son.', example: '.crop',
        options: ['.crop sans son : enlève le son'],
        tip: 'Réponds à une image, une vidéo ou un sticker.'
    }
];
