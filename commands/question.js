// « .bot demande en statut : c'est quoi mon meilleur défaut ? » : les réponses à CE statut sont rassemblées en un seul
// message, dans ma discussion avec moi-même. « fais-en une image » les écrit sans les noms ; rien n'est publié.
// Phrases : lib/langageQuestion.js ; publication, destinataires et suppression : commands/publier.js et commands/repost.js.
//   questions-statut.json (questions.json est aux questions en attente, lib/questions.js) : { list: [{ id (du statut), question, at, told, answers: [{ ids, name, items: [{ msg, type, text, at }] }] }] }
const sharp = require('sharp');
const account = require('../lib/account');
const archive = require('../lib/archive');
const envois = require('../lib/envois');
const horloge = require('../lib/horloge');
const jsonFile = require('../lib/jsonFile');
const live = require('../lib/live');
const nameSearch = require('../lib/nameSearch');
const { REFUSALS } = require('../lib/langageQuestion');
const { answerOf } = require('../lib/messageContent');
const { identitiesOf, senderOf } = require('../lib/identity');
const { describeContent } = require('./antidelete');
const { getOwnerJid, toNumber } = require('./viewonce');
const memoire = require('./memoire');
const repost = require('./repost');

const DAY = 24 * 3600 * 1000;
const KEEP_MS = 30 * DAY;
const CATCH_UP_MS = 2 * 60 * 1000; // après une connexion, WhatsApp livre d'abord ce qui est arrivé sans moi
const ANSWER_MAX = 300;
const TEXT_MAX = 50000;            // un message WhatsApp ne peut pas être plus long que 65 000 caractères

const file = () => account.dataPath('questions-statut.json');
const memory = account.local(() => ({ list: null, queue: Promise.resolve() }));
// lu une fois : chaque message reçu passe ici
const questions = () => (memory().list ||= jsonFile.read(file(), {}).list || []);
function save(list = questions()) {
    jsonFile.write(file(), { list });
    memory().list = list;
}
const plural = (n, one, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;
const count = () => questions().reduce((total, { answers }) => total + answers.length, 0);

// Écrite sur disque avant l'envoi : une réponse peut arriver tout de suite (commands/publier.js)
const track = (question) => ({
    sending: ({ id }) => save([...questions(), { id, question, at: Date.now(), told: false, answers: [] }]),
    refused: ({ id }) => save(questions().filter((one) => one.id !== id))
});

// ---------------------------------------------------------------------------
// Les réponses
// ---------------------------------------------------------------------------

const KINDS = { image: '📷 photo', video: '🎬 vidéo', ptv: '🎬 vidéo', audio: '🎵 audio', voice: '🎤 vocal', sticker: 'sticker', document: '📄 document' };

function handleUpsert(sock, { messages }) {
    if (!questions().some(({ at }) => Date.now() - at < KEEP_MS)) return Promise.resolve();
    const state = memory();
    for (const message of messages || []) {
        const { key } = message || {};
        if (!message?.message || key.fromMe || !/@(?:s\.whatsapp\.net|lid)$/.test(String(key.remoteJid))) continue;
        // lu tout de suite : Baileys modifie le message ensuite
        const { id, text, reaction } = answerOf(message);
        const asked = id && questions().find((one) => one.id === id);
        const at = Math.min(toNumber(message.messageTimestamp) * 1000 || Date.now(), Date.now());
        if (!asked || at > asked.at + DAY || (reaction && !text)) continue;
        const described = reaction ? { type: 'text', text } : describeContent(message.message);
        if (!described) continue;
        const item = { msg: key.id, type: described.type, text: described.text || '', at };
        state.queue = state.queue.then(() => register(sock, id, key, item, message.pushName))
            .catch((error) => console.error('Réponse à une question non gardée :', error.message));
    }
    return state.queue;
}

async function register(sock, id, key, item, pushName) {
    const ids = await identitiesOf(sock, senderOf(key));
    const asked = questions().find((one) => one.id === id);
    if (!asked || !ids.length || asked.answers.some(({ items }) => items.some(({ msg }) => msg === item.msg))) return;
    const known = asked.answers.find((one) => one.ids.some((jid) => ids.includes(jid)));
    if (known) known.items.push(item);
    else asked.answers.push({ ids, name: memoire.nameOf(ids, pushName), items: [item] });
    save();
}

// ---------------------------------------------------------------------------
// Un seul message, pour moi
// ---------------------------------------------------------------------------

const flat = (text, max) => { const one = text.replace(/\s+/g, ' ').trim(); return one.length > max ? `${one.slice(0, max)}…` : one; };
const sayItem = ({ type, text }) => (type === 'text' ? flat(text, ANSWER_MAX) : `${KINDS[type] || 'message'} à ouvrir dans votre discussion${text ? ` : ${flat(text, ANSWER_MAX)}` : ''}`);
const isOpen = ({ id, at }) => Date.now() - at < DAY && repost.isPublished(id);

function report(asked) {
    const { question, at, answers } = asked;
    const left = Math.ceil((at + DAY - Date.now()) / 3600000);
    const state = isOpen(asked) ? `encore ${left} h` : Date.now() - at < DAY ? 'statut supprimé' : 'terminée';
    const head = `📬 *${flat(question, 200)}*\n${answers.length ? plural(answers.length, 'réponse') : 'Aucune réponse pour l\'instant'}, posée le ${memoire.when(at)} (${state})`;
    if (!answers.length) return head;
    const lines = [];
    let size = 0;
    for (const { name, items } of answers) {
        const line = `• ${name} : ${items.map(sayItem).join(' / ')}`;
        if ((size += line.length) > TEXT_MAX) { lines.push(`… et ${plural(answers.length - lines.length, 'autre réponse', 'autres réponses')}, à lire dans tes discussions`); break; }
        lines.push(line);
    }
    return `${head}\n\n${lines.join('\n')}\n\n« .bot fais-en une image » : les réponses, sans les noms.`;
}

// À la fin des 24 heures, ou quand je supprime le statut : le résumé, une fois, sans que je le demande encore
async function tick() {
    const old = questions().filter(({ at }) => Date.now() - at > KEEP_MS);
    if (old.length) save(questions().filter((one) => !old.includes(one)));
    for (const asked of questions()) {
        const over = Date.now() - asked.at >= DAY;
        if (asked.told || isOpen(asked) || (over && Date.now() - live.since() < CATCH_UP_MS)) continue;
        if (asked.answers.length || over) {
            envois.add(`question:${asked.id}`, asked.answers.length ? report(asked) : `📬 *${flat(asked.question, 200)}*\nPersonne n'a répondu à ta question en 24 heures.`);
        }
        asked.told = true;
        save();
    }
}
horloge.every(tick);

// ---------------------------------------------------------------------------
// L'image, sans les noms
// ---------------------------------------------------------------------------

const WIDTH = 1080, HEIGHT = 1920, MARGIN = 70, SIZE = 38, LINE = 52;
const PER_LINE = Math.floor((WIDTH - 2 * MARGIN - 80) / (SIZE * 0.6));
const LINES_MAX = 6;
const escape = (text) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
// aucune police du serveur ne sait dessiner les emojis
const drawable = (text) => text.replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\u{1F1E6}-\u{1F1FF}\u200D\uFE0E\uFE0F\u20E3]/gu, '').replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim();

// Les noms écrits dans une réponse, les @mentions et les numéros sont cachés aussi
function masker(answers) {
    const own = answers.flatMap(({ name }) => nameSearch.normalize(name).split(' '));
    const contacts = nameSearch.getContacts().flatMap(({ name }) => nameSearch.normalize(name).split(' '));
    const always = new Set(own.filter((word) => word.length >= 3 && !/^\d+$/.test(word)));
    const written = new Set(contacts.filter((word) => word.length >= 3)); // « rose » est un mot, « Rose » un nom
    return (text) => text.replace(/@[^\s,;:.!?]+/g, '•••').replace(/\+?\d(?:[\s.-]?\d){6,}/g, '•••')
        .replace(/[\p{L}\p{M}]{3,}/gu, (word) => (always.has(nameSearch.normalize(word)) || (/^\p{Lu}/u.test(word) && written.has(nameSearch.normalize(word))) ? '•••' : word));
}

function wrap(text, width, max = LINES_MAX) {
    const lines = [''];
    for (let word of text.split(' ')) {
        for (; word.length > width; word = word.slice(width)) lines.push(word.slice(0, width));
        if (!lines.at(-1)) lines[lines.length - 1] = word;
        else if (lines.at(-1).length + 1 + word.length <= width) lines[lines.length - 1] += ` ${word}`;
        else lines.push(word);
    }
    const kept = lines.filter(Boolean);
    return kept.length > max ? [...kept.slice(0, max - 1), `${kept[max - 1].slice(0, width - 1)}…`] : kept;
}

// { image, shown } : combien de réponses y sont ; null si aucune ne peut être écrite
async function draw({ question, answers }) {
    const mask = masker(answers);
    const written = answers.map(({ items }) => drawable(mask(items.map(({ text }) => text).filter(Boolean).join(' / ')))).filter((text) => /[\p{L}\p{N}]/u.test(text));
    const title = wrap(drawable(question) || 'Vos réponses', Math.floor((WIDTH - 2 * MARGIN) / (54 * 0.64)), 5);
    const parts = title.map((line, i) => `<text x="${MARGIN}" y="${150 + i * 72}" font-size="54" font-weight="bold" fill="#fff">${escape(line)}</text>`);
    let y = 150 + title.length * 72 + 20, shown = 0;
    for (const text of written) {
        const lines = wrap(text, PER_LINE);
        const height = lines.length * LINE + 44;
        if (y + height > HEIGHT - 60) break;
        parts.push(`<rect x="${MARGIN}" y="${y}" width="${WIDTH - 2 * MARGIN}" height="${height}" rx="28" fill="#fff" fill-opacity="0.94"/>`,
            ...lines.map((line, i) => `<text x="${MARGIN + 40}" y="${y + 58 + i * LINE}" font-size="${SIZE}" fill="#1f2c34">${escape(line)}</text>`));
        y += height + 24;
        shown++;
    }
    if (!shown) return null;
    const height = Math.max(WIDTH, Math.min(HEIGHT, y + 40));
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" font-family="DejaVu Sans, Arial, sans-serif">
        <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5b2a86"/><stop offset="1" stop-color="#c0496b"/></linearGradient></defs>
        <rect width="${WIDTH}" height="${height}" fill="url(#g)"/>${parts.join('')}</svg>`;
    return { image: await sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer(), shown };
}

// ---------------------------------------------------------------------------

const HOW = 'Pour en poser une : « .bot demande en statut : c\'est quoi mon meilleur défaut ? ».';

// quoted : le message auquel je réponds, si c'est l'une de mes questions
async function run(sock, { action }, quoted) {
    try {
        await memory().queue; // une réponse en cours d'écriture
        const list = questions();
        if (!list.length) return `Tu n'as pas posé de question en statut ces 30 derniers jours. ${HOW}`;
        const asked = list.find(({ id }) => id === quoted) || list.at(-1);
        if (action === 'survey_show') return report(asked);
        const drawn = asked.answers.length ? await draw(asked) : null;
        if (!drawn) return `Pas d'image : ${asked.answers.length ? 'aucune réponse n\'est un texte que je peux écrire (vocaux, photos ou emojis seulement)' : 'personne n\'a encore répondu à ta question'}.`;
        const missing = asked.answers.length - drawn.shown;
        await sock.sendMessage(getOwnerJid(sock), {
            image: drawn.image,
            caption: `📬 ${plural(drawn.shown, 'réponse')}, sans les noms.${missing ? ` ${missing} n'y ${missing > 1 ? 'sont' : 'est'} pas : vocal, photo, emoji seul ou plus de place.` : ''}\n` +
                'Rien n\'est publié. Relis-la d\'abord ; pour la publier, réponds-lui avec « .bot publie ça en statut ».'
        });
        return null;
    } catch (error) {
        console.error('Question en statut :', error.message);
        return `❌ Ça n'a pas marché : ${archive.reasonOf(error)}.`;
    }
}

// « efface toutes mes données » : une question encore en ligne continue, sans ses anciennes réponses
function erase() {
    save(questions().filter(isOpen).map((asked) => ({ ...asked, answers: [] })));
    if (count()) throw new Error('des réponses sont encore là');
}

module.exports = { REFUSALS, track, handleUpsert, run, erase, count, any: () => questions().length > 0, _internal: { masker, draw } };

// Description pour .menu (lib/menu.js)
module.exports.help = [{
    section: 'statuts', names: ['bot'], title: 'Question en statut',
    phrases: ['demande en statut : c\'est quoi mon meilleur défaut ?', 'les réponses à ma question', 'fais une image des réponses'],
    text: 'Pose ta question en statut, puis rassemble les réponses en un seul message, visible par toi seul. Après 24 h, je te l’envoie.',
    options: ['« demande en statut seulement pour Awa et Paul : … »', '« fais-en une image » : les réponses sans les noms, pour toi ; rien n’est publié'],
    tip: 'Les personnes répondent au statut, comme d’habitude. Elles ne voient pas les réponses des autres.'
}];
