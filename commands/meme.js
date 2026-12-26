// .meme : un mème en français au hasard, pris sur r/FrenchMemes par meme-api.com (sans clé).
const FileType = require('file-type');

const LIST = 'https://meme-api.com/gimme/FrenchMemes/20';
const get = async (url) => {
    const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error(`${new URL(url).hostname} répond ${response.status}`);
    return response;
};

async function memeCommand({ sock, chatId, message }) {
    try {
        const { memes = [] } = await (await get(LIST)).json();
        const good = memes.filter((m) => !m.nsfw && !m.spoiler && /\.(jpe?g|png)$/i.test(m.url)).sort(() => Math.random() - 0.5);
        // une image peut avoir été supprimée : on en essaie trois
        for (const meme of good.slice(0, 3)) {
            const image = await get(meme.url).then(async (r) => Buffer.from(await r.arrayBuffer())).catch(() => null);
            if (image && /^image\/(jpeg|png)$/.test((await FileType.fromBuffer(image))?.mime || ''))
                return await sock.sendMessage(chatId, { image, caption: `😄 ${meme.title}` }, { quoted: message });
        }
        throw new Error('aucune image utilisable');
    } catch (error) {
        console.error('Mème :', error.message);
        await sock.sendMessage(chatId, { text: '❌ Le service de mèmes ne répond pas pour le moment. Réessaie plus tard, ou écris .joke pour une blague.' }, { quoted: message });
    }
}

module.exports.commands = [{ name: 'meme', noArgs: true, run: memeCommand }];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    { section: 'jeux', part: 'Textes', names: ['meme'], text: 'Un mème en français au hasard.', example: '.meme' }
];
