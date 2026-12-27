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

const files = {}; // directPath -> contenu, pour les médias envoyés dans les tests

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
    if (request !== '@whiskeysockets/baileys') return loaded;
    const bytes = (media) => files[media?.directPath] || picture; // le fichier demandé, sinon une photo
    return {
        ...loaded, downloadContentFromMessage: async (media) => [bytes(media)],
        downloadMediaMessage: async ({ message }) => bytes(Object.values(message).find((part) => part?.directPath))
    };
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
async function ask(text, { reply, mention, photo, replyId } = {}) {
    asked = [];
    const sent = [];
    const contextInfo = { ...(reply ? { quotedMessage: reply, participant: AWA, stanzaId: replyId } : {}), mentionedJid: mention ? [mention] : [] };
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

// --- Stickers avec son : de vrais fichiers, et le vrai Baileys pour dire si WhatsApp accepterait
const media = (name, args) => {
    const file = path.join(temp, name);
    if (!fs.existsSync(file)) execFileSync('ffmpeg', ['-v', 'error', '-y', ...args, file]);
    files[name] = fs.readFileSync(file);
    return { directPath: name, mediaKey: Buffer.alloc(32, 7) };
};
const FILM = ['-f', 'lavfi', '-i', 'testsrc=d=3:s=320x240:r=10'], TONE = (seconds) => ['-f', 'lavfi', '-i', `sine=440:d=${seconds}`];
const loudVideo = () => ({ videoMessage: { mimetype: 'video/mp4', seconds: 3, ...media('film.mp4', [...FILM, ...TONE(3), '-pix_fmt', 'yuv420p']) } });
const muteVideo = () => ({ videoMessage: { mimetype: 'video/mp4', seconds: 3, ...media('muet.mp4', [...FILM, '-pix_fmt', 'yuv420p']) } });
const longVoice = () => ({ audioMessage: { mimetype: 'audio/mpeg', seconds: 40, ...media('long.mp3', TONE(40)) } });
const photo = () => { files['photo.jpg'] = picture; return { imageMessage: { mimetype: 'image/jpeg', directPath: 'photo.jpg', mediaKey: Buffer.alloc(32, 7) } }; };
const replying = (content, quoted) => {
    const [type] = Object.keys(content);
    return { [type]: { ...content[type], contextInfo: { quotedMessage: quoted, stanzaId: 'Q', participant: AWA } } };
};
// Un message de moi, tel qu'il arrive : les réponses attendues (.bot) d'abord, puis les commandes
async function write(content, id = 'M') {
    const sent = [];
    const sock = { user: { id: ME }, sendMessage: async (to, what) => { sent.push(what); return { key: {} }; } };
    const message = { key: { remoteJid: GROUP, participant: ME, fromMe: true, id }, message: content, messageTimestamp: 1 };
    if (await require('../commands/langage').handleSentence(sock, message)) return sent;
    const { buildContext, withCommand } = require('../lib/context');
    const context = buildContext(sock, message, ME, true);
    const found = commands.find(context.userMessage);
    if (found) await runCommand(found.command, withCommand(context, found));
    return sent;
}
// Le sticker envoyé, passé dans le vrai Baileys : { animated, seconds } (seconds : 0 sans son), ou la raison du refus
async function stickerOf(sent) {
    const content = sent.find((s) => s.sticker);
    if (!content) return `pas de sticker : ${words(sent)}`;
    const { generateWAMessageContent } = load.call(module, '@whiskeysockets/baileys', module);
    const built = await generateWAMessageContent(content, { upload: async () => ({ mediaUrl: 'https://x', directPath: '/x' }) });
    const inner = built.audioStickerMessage?.message.stickerMessage || built.stickerMessage;
    return { animated: ((await sharp(content.sticker, { animated: true }).metadata()).pages || 1) > 1, seconds: inner.audioMessage?.seconds || 0 };
}
const is = (found, animated, low, high = low) => (typeof found === 'object' && found.animated === animated && found.seconds >= low && found.seconds <= high) || JSON.stringify(found);

const TESTS = {
    'sticker avec son : une vidéo garde son son, « sans son » l’enlève, une vidéo muette marche aussi': async () => {
        const checks = [
            ['.sticker', loudVideo(), 3, 4], ['.s', loudVideo(), 3, 4], ['.sticker sans son', loudVideo(), 0], ['.sticker', muteVideo(), 0], ['.crop', loudVideo(), 3, 4], ['.crop sans son', loudVideo(), 0],
            ['.bot transforme cette vidéo en sticker', loudVideo(), 3, 4], ['.bot fais un sticker sans son', loudVideo(), 0], ['.bot fais un sticker avec cette vidéo sans le son', loudVideo(), 0]
        ];
        const wrong = [];
        await Promise.all([0, 1, 2, 3].map(async () => { // 4 à la fois : convertir une vidéo prend plus d'une seconde
            for (let next; (next = checks.shift());) {
                const [text, quoted, low, high] = next;
                const verdict = is(await stickerOf(await write(replying({ extendedTextMessage: { text } }, quoted))), true, low, high);
                if (verdict !== true) wrong.push(`${text} : ${verdict}`);
            }
        }));
        if (wrong.length) return wrong[0];
        const caption = is(await stickerOf(await write({ videoMessage: { ...loudVideo().videoMessage, caption: '.sticker' } })), true, 3, 4);
        if (caption !== true) return `en légende : ${caption}`;
        const still = is(await stickerOf(await write(replying({ extendedTextMessage: { text: '.sticker' } }, photo()))), false, 0);
        if (still !== true) return `photo : ${still}`;
        const none = words(await write(replying({ extendedTextMessage: { text: '.sticker avec son' } }, muteVideo())));
        return /pas de son/.test(none) || `vidéo muette « avec son » : ${none}`;
    },
    'sticker avec son : une image et un audio, en une fois ou en deux, coupé à 30 secondes': async () => {
        const text = (words) => ({ extendedTextMessage: { text: words } });
        const once = is(await stickerOf(await write(replying({ imageMessage: { ...photo().imageMessage, caption: '.bot fais un sticker avec ce son' } }, longVoice()))), false, 29, 30);
        if (once !== true) return `photo en réponse à l’audio : ${once}`;
        // réponse à l'audio, puis la photo
        let said = words(await write(replying(text('.bot fais un sticker avec ce son'), longVoice())));
        if (!/photo/.test(said)) return `audio d’abord : ${said}`;
        let twice = is(await stickerOf(await write(photo())), false, 29, 30);
        if (twice !== true) return `audio puis photo : ${twice}`;
        if ((await write(photo())).length) return 'une photo suivante devient encore un sticker';
        // réponse à la photo, puis l'audio
        said = words(await write(replying(text('.bot fais un sticker avec du son'), photo())));
        if (!/audio/.test(said)) return `photo d’abord : ${said}`;
        if ((await write({ conversation: 'attends' })).length) return 'un message ordinaire est pris pour la réponse';
        twice = is(await stickerOf(await write(longVoice())), false, 29, 30);
        if (twice !== true) return `photo puis audio : ${twice}`;
        await write(replying(text('.sticker avec son'), photo()));
        await write({ conversation: 'annule' });
        return !(await write(longVoice())).length || '« annule » n’annule pas';
    },
    'sticker : une erreur est dite en français': async () => {
        files.abime = Buffer.from('rien');
        for (const [text, quoted] of [['.sticker', undefined], ['.crop', undefined], ['.take', undefined], ['.sticker', { videoMessage: { mimetype: 'video/mp4', directPath: 'abime', mediaKey: Buffer.alloc(32) } }], ['.take', { stickerMessage: { directPath: 'abime', mediaKey: Buffer.alloc(32) } }]]) {
            const said = words(await write(quoted ? replying({ extendedTextMessage: { text } }, quoted) : { conversation: text }));
            if (!said || /please|failed|error|reply|command/i.test(said)) return `${text} : ${said || 'silence'}`;
        }
        return true;
    },
    'signature sur l’image : petite, dans un coin, le reste intact ; envoyée à moi seulement, jamais publiée': async () => {
        await write({ conversation: '.bot ma signature est mawu<labs> & co' });
        files['fond.jpg'] = await sharp({ create: { width: 900, height: 1600, channels: 3, background: '#3a6ea5' } }).jpeg({ quality: 95 }).toBuffer();
        const background = { imageMessage: { mimetype: 'image/jpeg', directPath: 'fond.jpg', mediaKey: Buffer.alloc(32, 7) } };
        for (const content of [replying({ extendedTextMessage: { text: '.bot mets ma signature sur l’image' } }, background), { imageMessage: { ...background.imageMessage, caption: '.signature image' } }]) {
            const sent = await write(content);
            const image = sent.find((s) => s.image)?.image;
            if (!image) return words(sent);
            const spread = async (box) => Math.max(...(await sharp(await sharp(image).extract(box).toBuffer()).stats()).channels.map((c) => c.stdev));
            const { width, height } = await sharp(image).metadata();
            if (width !== 900 || height !== 1600) return `taille changée : ${width} x ${height}`;
            const corner = await spread({ left: 500, top: 1440, width: 400, height: 160 });
            const rest = await spread({ left: 0, top: 0, width: 900, height: 1400 });
            if (corner < 3 || rest > 2) return `coin ${corner}, reste ${rest}`;
        }
        const said = words(await write(replying({ extendedTextMessage: { text: '.bot mets ma signature sur l’image' } }, loudVideo())));
        return /seulement sur une photo/.test(said) || `vidéo : ${said}`;
    },
    'take : garde le son du sticker, reçu ou envoyé par moi ; « sans son » l’enlève': async () => {
        const made = (await write(replying({ extendedTextMessage: { text: '.sticker' } }, photo())))[0].sticker;
        files['s.webp'] = made;
        const sound = { mimetype: 'audio/ogg; codecs=opus', seconds: 3, ...media('son.ogg', [...TONE(3), '-c:a', 'libopus']) };
        const plain = { mimetype: 'image/webp', directPath: 's.webp', mediaKey: Buffer.alloc(32, 7) };
        const withSound = { audioStickerMessage: { message: { stickerMessage: { ...plain, audioMessage: sound } } } };
        // reçu de quelqu'un : gardé par commands/antidelete.js ; envoyé par moi : lib/lightweight_store.js
        const at = Math.floor(Date.now() / 1000);
        await require('../commands/antidelete').handleUpsert({ user: { id: ME }, sendMessage: async () => ({ key: {} }) }, {
            type: 'notify', messages: [
                { key: { remoteJid: GROUP, participant: AWA, id: 'RECU' }, message: withSound, messageTimestamp: at },
                { key: { remoteJid: GROUP, participant: AWA, id: 'MUET' }, message: { stickerMessage: plain }, messageTimestamp: at }]
        });
        require('../lib/lightweight_store').current().messages[GROUP] = JSON.parse(JSON.stringify([{ key: { remoteJid: GROUP, fromMe: true, id: 'MOI' }, message: withSound }]));
        const take = async (text, id) => {
            const content = replying({ extendedTextMessage: { text } }, { stickerMessage: plain }); // WhatsApp cite toujours sans le son
            content.extendedTextMessage.contextInfo.stanzaId = id;
            const sent = await write(content);
            const name = /sticker-pack-name":"([^"]*)/.exec(String(sent.find((s) => s.sticker)?.sticker))?.[1];
            return { sent, name, seconds: (await stickerOf(sent)).seconds };
        };
        for (const [text, id, seconds, name] of [
            ['.take Kofi', 'RECU', 3, 'Kofi'], ['.take Kofi', 'MOI', 3, 'Kofi'], ['.take Kofi sans son', 'RECU', 0, 'Kofi'], ['.take sans son', 'MOI', 0, require('../settings').packname],
            ['.bot mets ce sticker au nom de Kofi', 'RECU', 3, 'Kofi'], ['.bot mets ce sticker au nom de Kofi sans son', 'RECU', 0, 'Kofi'], ['.bot enlève le son de ce sticker', 'RECU', 0, require('../settings').packname],
            ['.take Kofi', 'MUET', 0, 'Kofi']
        ]) {
            const found = await take(text, id);
            if (Math.abs(found.seconds - seconds) > 1 || (seconds && !found.seconds) || found.name !== name) return `${text} (${id}) : ${found.seconds} s, ${found.name} ${words(found.sent)}`;
            if (id === 'MUET' && found.sent.length > 1) return 'remarque inutile pour un sticker sans son';
        }
        const lost = await take('.take Kofi', 'INCONNU');
        return (/plus le message d’origine/.test(words(lost.sent)) && lost.name === 'Kofi') || `message d'origine perdu : ${words(lost.sent)}`;
    },
    'sans photo de profil : .groupinfo et .staff envoient une image valable': async () => {
        answers = () => null;
        for (const text of ['.groupinfo', '.staff']) if (!await pictureOf(await ask(text, { mention: AWA }))) return text;
        return true;
    },
    'sticker : toujours sous 500 Ko, même pour une vidéo très lourde': async () => {
        const { toSticker, MAX_BYTES } = require('../lib/stickerMedia');
        const video = path.join(temp, 'bruit.mp4'); // du bruit : le pire cas pour la compression
        execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=d=3:s=360x640:r=15,noise=alls=40:allf=t', '-pix_fmt', 'yuv420p', '-preset', 'ultrafast', video]);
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
require('./places').place(() => account.run(account.get('22890000000'), all), { cost: 6 }); // des vidéos converties par ffmpeg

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
