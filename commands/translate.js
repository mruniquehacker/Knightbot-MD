// .translate / .trt <texte> <langue>, ou .trt <langue> en réponse à un message. Sans langue : en français.
// Une erreur d'un service n'est jamais envoyée comme si c'était la traduction.
const LANGUAGES = {
    fr: 'français francais', en: 'anglais', es: 'espagnol', de: 'allemand', it: 'italien', pt: 'portugais', nl: 'néerlandais neerlandais',
    ru: 'russe', ar: 'arabe', zh: 'chinois', ja: 'japonais', ko: 'coréen coreen', hi: 'hindi', tr: 'turc', pl: 'polonais', sw: 'swahili',
    ee: 'ewe éwé', yo: 'yoruba', ha: 'haoussa', ln: 'lingala', wo: 'wolof', bm: 'bambara', ig: 'igbo', ak: 'twi', am: 'amharique',
    uk: 'ukrainien', ro: 'roumain', el: 'grec', he: 'hébreu hebreu', sv: 'suédois suedois', vi: 'vietnamien', th: 'thaï thai', id: 'indonésien', fa: 'persan', la: 'latin', ht: 'créole creole'
};
const languageOf = (word) => {
    const w = String(word || '').toLowerCase();
    return Object.keys(LANGUAGES).find((code) => code === w || LANGUAGES[code].split(' ').includes(w));
};

async function ask(url) {
    const response = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`réponse ${response.status}`);
    return response.json();
}

// Chaque service renvoie la traduction complète, ou échoue
const SERVICES = {
    google: async (text, to) => {
        const data = await ask(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${to}&dt=t&q=${encodeURIComponent(text)}`);
        return data[0].map((part) => part[0] || '').join(''); // une partie par phrase
    },
    'google (dictionnaire)': async (text, to) => {
        const data = await ask(`https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=${to}&q=${encodeURIComponent(text)}`);
        return [].concat(data[0])[0];
    },
    mymemory: async (text, to) => {
        if (Buffer.byteLength(text) > 500) throw new Error('texte trop long pour ce service');
        const data = await ask(`https://api.mymemory.translated.net/get?langpair=Autodetect%7C${to}&q=${encodeURIComponent(text)}`);
        const translated = data.responseData?.translatedText;
        // ce service écrit ses erreurs à la place de la traduction
        if (Number(data.responseStatus) !== 200 || /MYMEMORY WARNING|INVALID (SOURCE|TARGET) LANGUAGE|QUERY LENGTH LIMIT/i.test(translated)) throw new Error(`refus : ${String(data.responseDetails || translated).slice(0, 80)}`);
        return translated;
    }
};

async function translate(text, to) {
    for (const [name, service] of Object.entries(SERVICES)) {
        try {
            const translated = await service(text, to);
            if (typeof translated === 'string' && translated.trim()) return translated.trim();
        } catch (error) {
            console.error(`Traduction, ${name} : ${error.message}`);
        }
    }
    return null;
}

async function translateCommand(c) {
    const say = (text) => c.sock.sendMessage(c.chatId, { text }, { quoted: c.message });
    const quoted = c.quoted;
    let text = quoted?.conversation || quoted?.extendedTextMessage?.text || quoted?.imageMessage?.caption || quoted?.videoMessage?.caption || '';
    let to = 'fr';
    if (text) {
        if (c.rawArgs && !(to = languageOf(c.rawArgs))) return say(`Je ne connais pas la langue « ${c.rawArgs} ». Exemples : fr, en, es, de, pt, ar.`);
    } else {
        const words = c.rawArgs.split(/\s+/).filter(Boolean);
        const last = words.length > 1 && languageOf(words[words.length - 1]);
        text = c.rawArgs;
        if (last) { to = last; text = c.rawArgs.replace(/\s+\S+$/, ''); }
    }
    if (!text) return say('*Traduire*\n\n.trt Bonjour tout le monde en\n.trt es : en réponse à un message\nSans langue, je traduis en français.\n\nLangues : fr, en, es, de, it, pt, ar, ru, zh, ee (éwé)...');
    if (text.length > 3000) return say('❌ Ce texte est trop long. Le maximum est 3000 signes.');
    return say(await translate(text, to) || '❌ Les services de traduction refusent de répondre pour le moment. Réessaie plus tard.');
}

module.exports = { translate };

module.exports.commands = [{ name: 'translate', aliases: ['trt'], react: false, run: translateCommand }];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    { section: 'outils', part: 'Utile', names: ['translate'], text: 'Traduit un texte.', example: '.trt Bonjour en', options: ['En réponse à un message : .trt <langue>', '.trt <texte> <langue> : fr, en, es…', 'Sans langue : en français'] }
];
