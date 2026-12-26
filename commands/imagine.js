// .imagine / .flux / .dalle <description> : crée une image avec Pollinations (gratuit, sans clé).
// Ce service donne une image toutes les 45 secondes pour tout le serveur : les demandes passent l'une après l'autre.
const MAX_WAITING = 3;
const TRIES = 4;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let line = Promise.resolve();
let waiting = 0;

async function create(prompt) {
    const seed = Math.floor(Math.random() * 1e6); // une image différente à chaque fois
    const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt.slice(0, 800))}?width=1024&height=1024&nologo=true&safe=true&seed=${seed}`;
    for (let attempt = 1; ; attempt++) {
        const response = await fetch(url, { signal: AbortSignal.timeout(90000) });
        if (response.ok && /^image\//.test(response.headers.get('content-type') || '')) return Buffer.from(await response.arrayBuffer());
        const limited = response.status === 402 || response.status === 429;
        if (!limited || attempt === TRIES) throw Object.assign(new Error(`réponse ${response.status}`), { limited });
        const seconds = Number((await response.text()).match(/retry after (\d+)/i)?.[1]) || 45;
        await wait((Math.min(seconds, 60) + 1) * 1000);
    }
}

async function imagineCommand(sock, chatId, message, prompt) {
    const say = (text) => sock.sendMessage(chatId, { text }, { quoted: message });
    if (!prompt) return say('Décris l’image voulue. Exemple : .imagine un coucher de soleil sur la mer');
    if (waiting >= MAX_WAITING) return say('⏳ Trop de personnes demandent une image en ce moment. Réessaie dans 2 ou 3 minutes.');
    waiting++;
    const mine = line.then(() => create(prompt));
    line = mine.catch(() => { });
    try {
        await say(`🎨 Je crée ton image. Cela peut prendre ${waiting > 1 ? 'quelques minutes' : 'une minute'}.`);
        await sock.sendMessage(chatId, { image: await mine, caption: `🎨 ${prompt}` }, { quoted: message });
    } catch (error) {
        console.error('Erreur .imagine :', error);
        await say(error.limited ? '❌ Le service gratuit a atteint sa limite (une image toutes les 45 secondes pour tout le bot). Réessaie dans quelques minutes.'
            : '❌ Le service d’images ne répond pas. Réessaie plus tard.');
    } finally {
        waiting--;
    }
}

module.exports = imagineCommand;

module.exports.commands = [
    { name: 'imagine', aliases: ['flux', 'dalle'], run: (c) => imagineCommand(c.sock, c.chatId, c.message, c.rawArgs) }
];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    { section: 'outils', part: 'IA', names: ['imagine'], phrases: ['génère une image de coucher de soleil', 'dessine un lion avec une couronne'], text: 'Crée une image à partir d’une description.', example: '.imagine un coucher de soleil sur la mer' }
];
