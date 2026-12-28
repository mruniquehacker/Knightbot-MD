// .signature : « 🔁 <mon nom> » tout en bas de MES statuts publiés avec le bot, pour rester quand quelqu'un les reposte.
// Rien à voir avec .credit, qui agit seulement quand un utilisateur du bot republie mon statut avec le bot.
// Publication, confidentialité et suppression : celles de .repost (commands/repost.js). Réponses dans ma discussion avec moi-même.
const sharp = require('sharp');
const account = require('../lib/account');
const jsonFile = require('../lib/jsonFile');
const { unwrap } = require('../lib/messageContent');
const { getOwnerJid } = require('./viewonce');
const { validName } = require('./credit');
const { download, quotedIn, mediaIn } = require('./sticker');
const repost = require('./repost');

const LINES = 15;
// WhatsApp peut retirer les lignes vides : chacune porte ce caractère invisible, qui n'est pas une espace
const INVISIBLE = '\u200e';
const HOW = 'Choisis-la d\'abord, par exemple : « .bot ma signature est mawulabs ».';
const ONLY = 'ℹ️ Seuls les statuts publiés avec le bot sont signés, pas ceux que tu publies directement depuis WhatsApp.';

const file = () => account.dataPath('signature.json');
function read() {
    const { name, all } = jsonFile.read(file(), {});
    return { name: typeof name === 'string' && name ? name : null, all: all === true };
}
const save = (changes) => {
    const next = { ...read(), ...changes };
    jsonFile.write(file(), next);
    return next;
};

const lineOf = (name) => `🔁 ${name}`;
// La signature tout en bas, après 15 lignes d'apparence vide. Un texte déjà signé ne l'est pas deux fois.
function sign(caption, name) {
    if (caption?.endsWith(`\n${lineOf(name)}`)) return caption;
    return `${caption ? `${caption}\n` : ''}${`${INVISIBLE}\n`.repeat(LINES)}${lineOf(name)}`;
}

const escape = (text) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
// Le nom, petit et transparent, dans le coin en bas à droite de la photo
async function stamp(photo, name) {
    const { data, info: { width, height } } = await sharp(photo).rotate().flatten({ background: '#ffffff' }).toBuffer({ resolveWithObject: true });
    const side = Math.min(width, height);
    const size = Math.max(10, Math.round(Math.min(side * 0.04, (width * 0.9) / ([...name].length * 0.65))));
    const margin = Math.round(side * 0.03);
    const strip = Math.min(height, Math.round(size * 1.6));
    const text = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${strip}">
        <text x="${width - margin}" y="${Math.round(size * 1.15)}" text-anchor="end" font-family="DejaVu Sans, Arial, sans-serif" font-size="${size}"
            fill="#fff" fill-opacity="0.6" stroke="#000" stroke-opacity="0.3" stroke-width="${size / 14}">${escape(name)}</text></svg>`)).png().toBuffer();
    // sans police sur le serveur, le texte serait vide : on ne dit pas « fait »
    if (!(await sharp(text).stats()).channels[3]?.max) throw new Error('aucune police pour écrire la signature');
    return sharp(data).composite([{ input: text, left: 0, top: Math.max(0, height - strip - margin) }]).jpeg({ quality: 92 }).toBuffer();
}

// La photo, la vidéo ou le texte visé : dans ce message (légende), sinon dans le message cité
function sourceOf(message) {
    const quoted = quotedIn(message);
    const own = mediaIn(message.message, ['image', 'video', 'document']);
    if (own) return { found: own, place: message.key };
    if (!quoted) return {};
    const { content, wrappers } = unwrap(quoted.message);
    if (wrappers.some((name) => /viewOnce/i.test(name)) || content?.imageMessage?.viewOnce || content?.videoMessage?.viewOnce) return { secret: true };
    const found = mediaIn(quoted.message, ['image', 'video', 'document']);
    // une image que le bot m'a préparée : sa légende est une explication, pas la mienne
    const mine = found && /^(?:✅ « .+ » est écrit en bas à droite|📬 .+ sans les noms|🪞 )/su.test(found.media.caption || '');
    const words = mine ? undefined : found ? found.media.caption : content?.conversation || content?.extendedTextMessage?.text;
    return { found, place: quoted, words, other: !found && !words };
}
const isPhoto = ({ type, media }) => type === 'image' || /^image\//.test(media.mimetype || '');

const isMine = (sock, jid) => [getOwnerJid(sock), sock.user?.lid].filter(Boolean).some((own) => own.replace(/:\d+@/, '@') === String(jid || '').replace(/:\d+@/, '@'));

/**
 * Le statut à publier : { entry, bytes, note, what }, { other } (celui de quelqu'un d'autre, à republier tel quel) ou { refused }.
 * signed : ajouter la signature même si « signe tous mes statuts » est coupé. onImage : l'écrire aussi sur la photo.
 * words : la légende (ou le texte) à publier à la place de celle d'origine. check : seulement vérifier, sans télécharger.
 */
async function prepare(sock, message, { signed, onImage, words, check }) {
    const { name, all } = read();
    const refuse = (refused) => ({ refused });
    const quotedInfo = Object.values(message.message || {}).find((part) => part?.contextInfo?.quotedMessage)?.contextInfo;
    const source = sourceOf(message);
    if (quotedInfo?.remoteJid === 'status@broadcast' && source.place !== message.key && !isMine(sock, quotedInfo.participant)) {
        if (!signed && !onImage) return { other: true };
        return refuse('❌ Rien publié : c\'est le statut de quelqu\'un d\'autre, je n\'y mets pas ta signature. Pour le republier tel quel : « .bot republie ce statut ».');
    }
    if (source.secret) return refuse('❌ Rien publié : c\'est une vue unique.');
    if (source.other) return refuse('❌ Rien publié : je sais publier une photo, une vidéo ou un texte.');
    const text = words || source.words;
    if (!source.found && !text) return refuse('Réponds à la photo, à la vidéo ou au texte à publier, ou écris la phrase en légende.');
    if ((signed || onImage) && !name) return refuse(`❌ Rien publié : tu n'as pas encore de signature. ${HOW}`);
    if (onImage && !(source.found && isPhoto(source.found))) return refuse('❌ Rien publié : je sais écrire la signature seulement sur une photo.');

    const line = name && (signed || all);
    const caption = line ? sign(text, name) : text;
    const note = line && onImage ? ` avec ta signature « ${lineOf(name)} », aussi sur l'image` : line ? ` avec ta signature « ${lineOf(name)} »` : onImage ? ' avec ta signature sur l\'image' : '';
    if (!source.found) return { entry: { type: 'text', text: caption, extra: {} }, bytes: null, note, what: 'ce texte' };

    const { media } = source.found;
    const photo = isPhoto(source.found);
    const what = photo ? 'cette photo' : 'cette vidéo';
    if (check) return { note, what };
    let bytes;
    try {
        bytes = await download(sock, message.key.remoteJid, source.found, source.place);
        if (onImage) bytes = await stamp(bytes, name);
    } catch (error) {
        console.error('Statut non préparé :', error);
        return refuse('❌ Rien publié : je n\'arrive pas à lire ce fichier. Il n\'est plus disponible, ou il est abîmé.');
    }
    return {
        note, what, bytes, thumbnail: media.jpegThumbnail,
        entry: {
            type: photo ? 'image' : 'video', text: caption,
            extra: photo ? { mimetype: onImage ? 'image/jpeg' : media.mimetype } : { mimetype: media.mimetype, seconds: media.seconds, width: media.width, height: media.height, gif: !!media.gifPlayback }
        }
    };
}

async function publish(sock, message, options) {
    const { refused, other, entry, bytes, note } = await prepare(sock, message, options);
    if (other) return repost.repostQuoted(sock, message);
    return refused || repost.publishOwn(sock, entry, bytes, note);
}

// « mets ma signature sur l'image » : la photo signée m'est envoyée, rien n'est publié
async function onPhoto(sock, message) {
    const { name } = read();
    const source = sourceOf(message);
    if (source.secret) return '❌ C\'est une vue unique : je ne la recopie pas.';
    if (!source.found) return 'Réponds à la photo avec « .bot mets ma signature sur l\'image », ou écris-le en légende.';
    if (!isPhoto(source.found)) return '❌ Je sais écrire la signature seulement sur une photo.';
    if (!name) return `❌ Tu n'as pas encore de signature. ${HOW}`;
    let image;
    try {
        image = await stamp(await download(sock, message.key.remoteJid, source.found, source.place), name);
    } catch (error) {
        console.error('Signature sur la photo impossible :', error);
        return '❌ Je n\'ai pas pu écrire ta signature sur cette photo : le fichier n\'est plus disponible, ou il est abîmé.';
    }
    await sock.sendMessage(getOwnerJid(sock), {
        image, caption: `✅ « ${name} » est écrit en bas à droite. Rien n'est publié : pour le faire, réponds à cette photo avec « .bot publie ça en statut ».`
    });
    return null;
}

function setName(text) {
    const { name, error } = validName(text);
    if (error) return error;
    const { all } = save({ name });
    return `✅ Ta signature : « ${lineOf(name)} »\n` + (all ? ONLY : 'Pour signer tous tes statuts : « .bot signe tous mes statuts ». Pour un seul : « .bot publie ça en statut avec ma signature ».');
}

function setAll(on) {
    if (!on) {
        save({ all: false });
        return '❌ Je ne signe plus tes statuts. « .bot publie ça en statut avec ma signature » marche toujours, pour un seul statut.';
    }
    const { name } = read();
    if (!name) return `❌ Tu n'as pas encore de signature. ${HOW}`;
    save({ all: true });
    return `✅ Je signe tous tes statuts : « ${lineOf(name)} », tout en bas de la légende.\n${ONLY}\nPour en publier un : réponds à une photo, une vidéo ou un texte avec « .bot publie ça en statut ».`;
}

function showState() {
    const { name, all } = read();
    return [
        '✍️ *Ta signature sur tes statuts*', `Signature : ${name ? `« ${lineOf(name)} »` : 'pas encore choisie'}`, `Signer tous mes statuts : ${all ? '✅ activé' : '❌ coupé'}`, ONLY, '',
        '.bot ma signature est mawulabs', '.bot publie ça en statut avec ma signature', '.bot signe tous mes statuts', '.bot arrête de signer mes statuts', '.bot mets ma signature sur l\'image'
    ].join('\n');
}

async function signatureCommand(sock, message, args) {
    const order = /^publie(?=\s|:|$)((?:\s+(?:normal|image))*)\s*(?::\s*([\s\S]+))?$/i.exec(args);
    if (order) {
        const options = order[1].toLowerCase();
        const onImage = /image/.test(options);
        return repost.respond(sock, () => publish(sock, message, { signed: !onImage && !/normal/.test(options), onImage, words: order[2]?.trim() }));
    }
    let reply;
    try {
        if (!args) reply = showState();
        else if (/^(on|off)$/i.test(args)) reply = setAll(/^on$/i.test(args));
        else if (/^image$/i.test(args)) reply = await onPhoto(sock, message);
        else reply = setName(args.replace(/^nom(?=\s|$)/i, '').trim());
    } catch (error) {
        console.error('Commande .signature échouée :', error);
        reply = '⚠️ Réglage non enregistré. Regarde le terminal du bot.';
    }
    if (reply) await sock.sendMessage(getOwnerJid(sock), { text: reply });
}

module.exports = { sign, prepare };
// pour le menu
module.exports.isOn = () => read().all;
module.exports.setGeneral = (on) => {
    if (on && !read().name) throw new Error('écris d\'abord ta signature, par exemple « bot ma signature est mawulabs »');
    save({ all: on });
};
module.exports.commands = [{ name: 'signature', run: (c) => signatureCommand(c.sock, c.message, c.rawArgs) }];

// Description pour .menu (lib/menu.js)
module.exports.help = [{
    section: 'statuts', names: ['signature'],
    phrases: ['ma signature est mawulabs', 'publie ça en statut avec ma signature', 'signe tous mes statuts', 'arrête de signer mes statuts', 'mets ma signature sur l’image', 'publie ça en statut avec ma signature sur l’image'],
    text: 'Met « 🔁 <ta signature> » tout en bas de tes statuts, pour rester quand quelqu’un les reposte. Coupé au départ.',
    example: '.signature mawulabs',
    options: ['.signature publie : publie en signant', '.signature on / .signature off : signer tous mes statuts', '.signature image : ton nom dans un coin de la photo', '.signature : voir le réglage'],
    tip: 'Réponds à une photo, une vidéo ou un texte, ou écris la phrase en légende. Seuls les statuts publiés avec le bot sont signés. Pour en supprimer un : .bot supprime le dernier repost.',
    who: 'owner'
}];
