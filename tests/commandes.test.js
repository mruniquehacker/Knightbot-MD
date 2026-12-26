// Les commandes réparées le 26/12/2026, sans Internet : les réponses des services sont fausses, le reste est vrai.
//
//   node tests/commandes.test.js            toutes
//   node tests/commandes.test.js translate  celles dont le nom contient ce mot
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const { execFileSync } = require('child_process');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'mawulabs-commandes-'));
process.env.ACCOUNTS_DIR = temp;
process.on('exit', () => fs.rmSync(temp, { recursive: true, force: true }));
const project = path.join(__dirname, '..');
const picture = fs.readFileSync(path.join(project, 'assets/bot_image.jpg'));

// Faux service de voix et fausses photos WhatsApp
const voices = [];
class FakeVoice {
    constructor(text, language) { voices.push(language); if (language === 'xx') throw new Error('Language not supported: xx'); this.text = text; }
    save(file, done) { fs.writeFileSync(file, FakeVoice.broken ? '<html>Sorry' : Buffer.from([0xFF, 0xF3, 0, 0])); done(); }
}
const load = Module._load;
Module._load = function (request, ...rest) {
    if (request === 'gtts') return FakeVoice;
    const loaded = load.call(this, request, ...rest);
    return request === '@whiskeysockets/baileys' ? { ...loaded, downloadContentFromMessage: async () => [picture] } : loaded;
};
console.error = () => { };

const { loadCommands, runCommand } = require('../lib/commandLoader');
const commands = loadCommands();
const FileType = require('file-type');
const sharp = require('sharp');

const GROUP = '1203630000001@g.us', ME = '22890000000@s.whatsapp.net', AWA = '22890000002@s.whatsapp.net';
let asked = []; // adresses demandées à Internet
let answers = () => null;
global.fetch = async (url) => {
    asked.push(String(url));
    const answer = answers(String(url));
    if (answer === null) throw new Error('Internet coupé pour le test');
    const { status = 200, type = 'application/json', body } = answer;
    return new Response(Buffer.isBuffer(body) ? body : typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': type } });
};

// Écrit une commande et renvoie ce que le bot envoie
async function ask(text, { reply, mention, photo } = {}) {
    asked = [];
    const sent = [];
    const contextInfo = { ...(reply ? { quotedMessage: reply, participant: AWA } : {}), mentionedJid: mention ? [mention] : [] };
    const message = { key: { remoteJid: GROUP, participant: ME, fromMe: true, id: 'X' }, message: { extendedTextMessage: { text, contextInfo } } };
    const sock = {
        sendMessage: async (to, content) => { sent.push(content); return { key: {} }; },
        profilePictureUrl: async () => { if (!photo) throw new Error('item-not-found'); return 'https://pps.whatsapp.net/photo'; },
        groupMetadata: async () => ({ id: GROUP, subject: 'Famille', participants: [{ id: ME, admin: 'superadmin' }, { id: AWA }] }),
        presenceSubscribe: async () => { }, sendPresenceUpdate: async () => { }
    };
    const { command, name, rest } = commands.find(text.toLowerCase());
    await runCommand(command, {
        sock, message, chatId: GROUP, senderId: ME, isGroup: true, isOwner: true, fromMe: true, command: name, rest, args: rest.trim(),
        rawText: text, userMessage: text.toLowerCase(), rawArgs: text.replace(/^\.\S+/, '').trim(), quoted: reply, mentioned: contextInfo.mentionedJid
    });
    return sent;
}
const words = (sent) => sent.map((s) => s.text || s.caption || '').join('\n');
const pictureOf = async (sent) => {
    const image = sent.find((s) => s.image)?.image;
    return Buffer.isBuffer(image) && /^image\//.test((await FileType.fromBuffer(image))?.mime || '');
};

const MONTAGES = ['.heart', '.circle', '.lgbt', '.jail', '.glass', '.comrade', '.passed', '.triggered', '.simp', '.wasted @awa',
    '.namecard Awa|1 mai|Prof', '.tweet Awa|awa|Bonjour <b> & "tous"', '.ytcomment Awa|Super'];
const HOSTS = /qu\.ax|telegra|imgur|uguu/;
const TESTS = {
    'montages : marchent sans photo de profil, sans Internet': async () => {
        answers = () => null;
        for (const text of MONTAGES) if (!await pictureOf(await ask(text, { mention: AWA }))) return text;
        return true;
    },
    'montages : marchent en réponse à une image, sans hébergeur': async () => {
        answers = () => null;
        for (const text of MONTAGES) {
            if (!await pictureOf(await ask(text, { reply: { imageMessage: {} } }))) return text;
            if (asked.length) return `${text} a contacté ${asked}`;
        }
        return true;
    },
    'montages : .tonikawa et .stupid collent la photo sur le décor, en réponse aussi': async () => {
        const decor = await sharp({ create: { width: 900, height: 512, channels: 3, background: '#0f0' } }).png().toBuffer();
        answers = () => ({ type: 'image/png', body: decor });
        for (const text of ['.tonikawa', '.stupid il a oublié']) {
            if (!await pictureOf(await ask(text, { reply: { imageMessage: {} } }))) return text;
            if (asked.some((url) => HOSTS.test(url))) return `${text} a contacté ${asked}`;
        }
        answers = () => null;
        return /décor/.test(words(await ask('.stupid'))) || 'panne du décor non expliquée';
    },
    'sans photo de profil : .groupinfo, .staff et .character envoient une image valable': async () => {
        answers = () => null;
        for (const text of ['.groupinfo', '.staff', '.character']) if (!await pictureOf(await ask(text, { mention: AWA }))) return text;
        return true;
    },
    'sticker : toujours sous 500 Ko, même pour une vidéo très lourde': async () => {
        const { toSticker, MAX_BYTES } = require('../lib/stickerMedia');
        const video = path.join(temp, 'bruit.mp4'); // du bruit : le pire cas pour la compression
        execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=d=6:s=720x1280:r=30,noise=alls=40:allf=t', '-pix_fmt', 'yuv420p', '-preset', 'ultrafast', video]);
        const image = await toSticker(picture);
        const [whole, cropped] = await Promise.all([false, true].map((crop) => toSticker(fs.readFileSync(video), { animated: true, crop })));
        for (const sticker of [image, whole, cropped]) {
            if (sticker.length >= MAX_BYTES) return `${Math.round(sticker.length / 1024)} Ko`;
            if ((await FileType.fromBuffer(sticker))?.mime !== 'image/webp') return 'pas un sticker';
        }
        return (await sharp(whole, { animated: true }).metadata()).pages > 5 || 'sticker vidéo pas animé';
    },
    'imagine : .flux et .dalle gardent tout le texte': async () => {
        answers = () => ({ type: 'image/jpeg', body: picture });
        for (const name of ['imagine', 'flux', 'dalle']) {
            const sent = await ask(`.${name} red apple`);
            if (!/\/prompt\/red%20apple\?/.test(asked[0]) || !await pictureOf(sent)) return `.${name} : ${asked[0]}`;
        }
        answers = () => ({ type: 'text/html', body: 'panne', status: 500 });
        return /❌/.test(words(await ask('.imagine chat'))) || 'panne non dite';
    },
    'imagine : attend son tour quand le service limite, et le dit si trop de monde attend': async () => {
        let refusals = 2;
        answers = () => (refusals-- > 0 ? { status: 402, body: { error: { message: 'Free limit reached. Retry after 0s' } } } : { type: 'image/jpeg', body: picture });
        const realTimeout = global.setTimeout;
        global.setTimeout = (task, ms, ...args) => realTimeout(task, ms / 100, ...args);
        try {
            const all = await Promise.all(['un', 'deux', 'trois', 'quatre'].map((word) => ask(`.imagine ${word}`)));
            for (const sent of all.slice(0, 3)) if (!await pictureOf(sent)) return words(sent);
            return /Trop de personnes/.test(words(all[3])) || words(all[3]);
        } finally {
            global.setTimeout = realTimeout;
        }
    },
    'translate : jamais une erreur à la place de la traduction': async () => {
        const refusal = { responseData: { translatedText: "'AUTO' IS AN INVALID SOURCE LANGUAGE . EXAMPLE: LANGPAIR=EN|IT" }, responseStatus: '403' };
        const warning = { responseData: { translatedText: 'MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY' }, responseStatus: 200 };
        for (const body of [refusal, warning, {}, 'Sorry...']) {
            answers = (url) => (/mymemory/.test(url) ? { body } : { status: 429, type: 'text/html', body: 'Sorry...' });
            const said = words(await ask('.trt Bonjour en'));
            if (!/^❌ Les services de traduction/.test(said)) return said;
        }
        return true;
    },
    'translate : toutes les phrases, et le service de secours': async () => {
        answers = (url) => (/translate\.googleapis/.test(url) ? { body: [[['Hello. ', 'Bonjour.'], ['I am fine.', 'Je vais bien.']], null, 'fr'] } : null);
        if (words(await ask('.trt Bonjour. Je vais bien. en')) !== 'Hello. I am fine.') return 'phrases perdues';
        answers = (url) => (/mymemory/.test(url) ? { body: { responseData: { translatedText: 'Hello' }, responseStatus: 200 } } : null);
        if (words(await ask('.trt en', { reply: { conversation: 'Bonjour' } })) !== 'Hello') return 'secours non utilisé';
        await ask('.trt How are you');
        return /tl=fr&.*How%20are%20you/.test(asked[0]) || asked[0];
    },
    'weather : en français, sans clé': async () => {
        answers = (url) => ({
            body: /geocoding/.test(url) ? { results: [{ name: 'Lomé', country: 'Togo', latitude: 6.1, longitude: 1.2 }] }
                : { current: { temperature_2m: 31.7, apparent_temperature: 37, relative_humidity_2m: 63, weather_code: 1, wind_speed_10m: 4 }, daily: { temperature_2m_max: [32], temperature_2m_min: [25], precipitation_probability_max: [10] } }
        });
        const said = words(await ask('.weather Lomé'));
        if (!/Lomé, Togo[\s\S]*Plutôt dégagé[\s\S]*32 °C/.test(said)) return said;
        if (asked.some((url) => /openweather|appid|key=/i.test(url))) return asked.join(' ');
        answers = () => ({ body: {} });
        return /ne trouve pas la ville/.test(words(await ask('.weather Zzzz'))) || 'ville inconnue non dite';
    },
    'textes : au moins 50 par liste, sans doublon, et sans Internet': async () => {
        const { listOf, pick } = require('../lib/textes');
        for (const name of ['verites', 'actions', 'blagues', 'citations', 'faits', 'culture', 'reponses8', 'compliments']) {
            const list = listOf(name).map((x) => JSON.stringify(x));
            if (list.length < 50 || new Set(list).size !== list.length) return `${name} : ${list.length}`;
            if (new Set(list.map(() => JSON.stringify(pick(name)))).size !== list.length) return `${name} : répétition avant la fin de la liste`;
        }
        if (listOf('culture').some((q) => q.pieges.length !== 3 || q.pieges.includes(q.reponse))) return 'question mal écrite';
        answers = () => null;
        for (const text of ['.truth', '.dare', '.joke', '.quote', '.fact', '.8ball Vais-je réussir ?', '.compliment @awa']) {
            const said = words(await ask(text, { mention: AWA }));
            if (asked.length || said.length < 5 || /undefined|error|sorry/i.test(said)) return `${text} : ${said}`;
        }
        return true;
    },
    'trivia : bonne et mauvaise réponse, par numéro ou par mot, sans accents': async () => {
        const file = require('../lib/account').dataPath('trivia.json');
        const game = () => JSON.parse(fs.readFileSync(file, 'utf8'))[GROUP]; // sur le disque : survit à un redémarrage
        await ask('.trivia');
        if (!/attend déjà/.test(words(await ask('.trivia')))) return 'deux questions à la fois';
        if (!/pas dans la liste/.test(words(await ask('.answer zzz')))) return 'réponse hors liste acceptée';
        const word = game().answer.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase();
        if (!/Bravo/.test(words(await ask(`.answer ${word}`)))) return `bon mot refusé : ${word}`;
        for (let i = 0; i < 60; i++) {
            await ask('.trivia');
            const { choices, answer } = game();
            const right = i % 2 === 0;
            const wanted = right ? answer : choices.find((x) => x !== answer);
            const byNumber = !choices.includes(String(choices.indexOf(wanted) + 1));
            const said = words(await ask(`.answer ${byNumber ? choices.indexOf(wanted) + 1 : wanted}`));
            if (right !== /Bravo/.test(said)) return `${JSON.stringify(choices)} ${wanted} : ${said}`;
        }
        return /Aucune question/.test(words(await ask('.answer 1'))) || 'question pas terminée';
    },
    'meme : jamais une image sensible ni un fichier abîmé, et panne dite': async () => {
        const meme = (url, more) => ({ url, title: 'Titre', nsfw: false, spoiler: false, ...more });
        const memes = [meme('https://i.redd.it/a.jpg', { nsfw: true }), meme('https://i.redd.it/b.jpg', { spoiler: true }), meme('https://i.redd.it/c.gif'),
            meme('https://i.redd.it/mort.jpg'), meme('https://i.redd.it/bon.jpg')];
        answers = (url) => /meme-api/.test(url) ? { body: { memes } } : /bon/.test(url) ? { type: 'image/jpeg', body: picture } : { type: 'text/html', body: '<html>' };
        for (let i = 0; i < 10; i++) {
            const sent = await ask('.meme');
            if (!await pictureOf(sent)) return words(sent) || 'pas une image';
            if (asked.some((url) => /[abc]\.(jpg|gif)$/.test(url))) return `image sensible demandée : ${asked}`;
        }
        answers = () => ({ status: 503, body: 'panne' });
        return /ne répond pas/.test(words(await ask('.meme'))) || 'panne non dite';
    },
    'tts : voix française par défaut, et panne dite': async () => {
        voices.length = 0;
        if (!(await ask('.tts Bonjour'))[0].audio) return 'pas de son';
        await ask('.tts /en Hello');
        if (voices.join() !== 'fr,en') return voices.join();
        if (!/pas de voix/.test(words(await ask('.tts /xx Hello')))) return 'langue inconnue non dite';
        FakeVoice.broken = true;
        const said = words(await ask('.tts Bonjour'));
        FakeVoice.broken = false;
        return /❌ Le service de voix/.test(said) || said;
    }
};

const account = require('../lib/account');
account.prepare('22890000000', { main: true });
account.run(account.get('22890000000'), all);

async function all() {
    const wanted = process.argv.slice(2).map((w) => w.toLowerCase());
    let failed = 0, passed = 0;
    for (const [name, test] of Object.entries(TESTS)) {
        if (wanted.length && !wanted.some((w) => name.toLowerCase().includes(w))) continue;
        let verdict;
        try { verdict = await test(); } catch (error) { verdict = error.stack.split('\n').slice(0, 3).join(' | '); }
        if (verdict === true) passed++;
        else failed++;
        console.log(verdict === true ? `OK     ${name}` : `ÉCHEC  ${name} : ${String(verdict).slice(0, 300)}`);
    }
    console.log(`\ntotal : ${passed} réussis, ${failed} échecs`);
    process.exit(failed ? 1 : 0);
}
