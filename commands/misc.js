// Montages sur une photo : .heart, .jail, .tweet... Fabriqués par lib/montage.js.
const montage = require('../lib/montage');
const { photoFor } = require('../lib/photo');

const EFFECTS = ['heart', 'circle', 'lgbt', 'tonikawa', 'comrade', 'glass', 'jail', 'passed', 'triggered'];

async function run(c, usage, make) {
    const say = (text) => c.sock.sendMessage(c.chatId, { text }, { quoted: c.message });
    try {
        const image = await make(c.rawArgs.split('|').map((part) => part.trim()));
        if (!image) return say(`Il manque quelque chose. Exemple : ${usage}`);
        await c.sock.sendMessage(c.chatId, { image }, { quoted: c.message });
    } catch (error) {
        console.error(`Montage .${c.command} :`, error);
        await say(`❌ ${/décor/.test(error.message) ? error.message : 'Cette photo n’a pas pu être lue. Essaie avec une autre.'}`);
    }
}
const photo = (c) => photoFor(c.sock, c.message);

module.exports.commands = [
    ...EFFECTS.map((name) => ({
        name, run: (c) => run(c, `.${name} @nom`, async () => (montage.EFFECTS[name] || montage[name])(await photo(c)))
    })),
    ...['oogway', 'oogway2'].map((name) => ({
        name, run: (c) => run(c, `.${name} La patience est une force`, async () => c.rawArgs && montage.oogway(name, c.rawArgs))
    })),
    {
        name: 'namecard',
        run: (c) => run(c, '.namecard Godwin|12/03|Développeur', async ([name, birthday, about]) =>
            name && birthday && montage.namecard(await photo(c), { name, birthday, about }))
    },
    {
        name: 'tweet',
        run: (c) => run(c, '.tweet Godwin|godwin|Salut à tous', async ([name, user, text, theme]) =>
            name && user && text && montage.tweet(await photo(c), { name, user, text, dark: /^(dark|sombre)$/i.test(theme || '') }))
    },
    {
        name: 'ytcomment',
        run: (c) => run(c, '.ytcomment Godwin|Super vidéo', async ([name, text]) => name && text && montage.ytcomment(await photo(c), { name, text }))
    }
];

// Description pour .menu (lib/menu.js)
const part = 'Montages sur une photo';
module.exports.help = [
    { section: 'outils', part, names: EFFECTS, text: 'Applique l’effet du nom choisi à une photo.', example: '.jail @nom', tip: 'Photo utilisée : l’image à laquelle tu réponds, sinon la photo de profil de la personne mentionnée, sinon la tienne. Ta photo reste sur le serveur du bot.' },
    { section: 'outils', part, names: ['oogway', 'oogway2'], text: 'Maître Oogway dit ta phrase.', example: '.oogway La patience est une force' },
    { section: 'outils', part, names: ['namecard'], text: 'Carte de profil.', example: '.namecard Godwin|12/03|Développeur', options: ['nom|date d’anniversaire|description (facultative)'] },
    { section: 'outils', part, names: ['tweet'], text: 'Faux tweet.', example: '.tweet Godwin|godwin|Salut à tous', options: ['nom|pseudo|message|light ou dark (facultatif)'] },
    { section: 'outils', part, names: ['ytcomment'], text: 'Faux commentaire YouTube.', example: '.ytcomment Godwin|Super vidéo', options: ['nom|commentaire'] }
];
