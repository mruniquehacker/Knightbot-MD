// « .bot publie ça en statut verrouillé, code 🔥, seulement pour les 10 premiers » : le statut montre une image floue ;
// le vrai contenu part en privé, une seule fois, à qui répond 🔥 à CE statut. Phrases : lib/langagePublier.js.
// Publication, destinataires et suppression : commands/publier.js et commands/repost.js.
//   verrous.json : { locks: [{ id (du statut), code, limit, at, entry, file, people: [{ ids, name, chat, msg, at, state, tries }], late, ended, told }] }
//        state : 'wait' (à envoyer), 'sent', 'failed'. msg : l'identifiant du message, choisi avant l'envoi ; un nouvel essai
//        garde le même, WhatsApp ne l'affiche donc qu'une fois.
const sharp = require('sharp');
const { generateMessageIDV2 } = require('@whiskeysockets/baileys');
const account = require('../lib/account');
const envois = require('../lib/envois');
const horloge = require('../lib/horloge');
const jsonFile = require('../lib/jsonFile');
const live = require('../lib/live');
const reserve = require('../lib/reserve');
const { normalize } = require('../lib/nameSearch');
const { unwrap } = require('../lib/messageContent');
const { identitiesOf, senderOf } = require('../lib/identity');
const { sendConfirmed } = require('../lib/statusPost');
const { toNumber } = require('./viewonce');
const memoire = require('./memoire');
const repost = require('./repost');

const DAY = 24 * 3600 * 1000;
const KEEP_MS = 3 * DAY;     // ensuite, le compte rendu est oublié
const PAUSE_MS = 5000;       // entre deux envois, plus un peu de hasard
const RETRY_MS = 60 * 1000;
const MAX_TRIES = 5;

const file = () => account.dataPath('verrous.json');
const memory = account.local(() => ({ locks: null, running: null, queue: Promise.resolve() }));
// lu une fois : chaque message reçu passe ici
const locks = () => (memory().locks ||= jsonFile.read(file(), {}).locks || []);
function save(list = locks()) {
    jsonFile.write(file(), { locks: list });
    memory().locks = list;
}

const plural = (n, one, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;
const taken = (lock) => lock.people.filter(({ state }) => state !== 'failed');
const isFull = (lock) => !!lock.limit && taken(lock).length >= lock.limit;

// ---------------------------------------------------------------------------
// Ce que tout le monde voit
// ---------------------------------------------------------------------------

const LOCKED = { image: 'Photo verrouillée', video: 'Vidéo verrouillée', text: 'Message verrouillé' };
const caption = (type, { code, limit }) => `🔒 ${LOCKED[type]}. Réponds ${code} à ce statut pour voir la suite.${limit ? `\n${limit > 1 ? `Les ${limit} premiers seulement.` : 'Le premier seulement.'}` : ''}`;

// Réduite à quelques points avant d'être agrandie : l'original ne peut pas être retrouvé
const PADLOCK = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="240"><path d="M55 110V75a45 45 0 0 1 90 0v35" fill="none" stroke="#fff" stroke-width="18"/><rect x="25" y="105" width="150" height="115" rx="18" fill="#fff"/><circle cx="100" cy="155" r="14" fill="#333"/><rect x="94" y="160" width="12" height="32" fill="#333"/></svg>');
async function blurred(picture) {
    const base = picture && picture.length ? sharp(picture).rotate().flatten({ background: '#ffffff' }) : sharp({ create: { width: 90, height: 160, channels: 3, background: '#33475b' } });
    const small = await base.resize(20, 20, { fit: 'inside' }).png().toBuffer({ resolveWithObject: true });
    const scale = 720 / Math.max(small.info.width, small.info.height);
    const [width, height] = [small.info.width, small.info.height].map((side) => Math.max(240, Math.round(side * scale)));
    return sharp(small.data).resize(width, height, { fit: 'fill', kernel: 'cubic' }).blur(12).composite([{ input: PADLOCK, gravity: 'center' }]).jpeg({ quality: 80 }).toBuffer();
}

/**
 * Le statut à publier à la place du vrai. status : { entry, bytes, thumbnail } de commands/signature.js.
 * track : le verrou est écrit sur disque avant l'envoi ; une réponse peut arriver tout de suite.
 */
async function disguise(status, { code, limit }) {
    const { type } = status.entry;
    const text = caption(type, { code, limit });
    const preview = type === 'text' ? { entry: { type: 'text', text, extra: {} }, bytes: null }
        : { entry: { type: 'image', text, extra: { mimetype: 'image/jpeg' } }, bytes: await blurred(type === 'image' ? status.bytes : status.thumbnail && Buffer.from(status.thumbnail)) };
    const track = {
        sending: ({ id }) => {
            const name = status.bytes ? reserve.put(`verrou-${id}`, status.bytes) : null;
            save([...locks(), { id, code, limit: limit || null, at: Date.now(), entry: status.entry, file: name, people: [], late: [], ended: null, told: false }]);
        },
        refused: ({ id }) => drop(id)
    };
    return { ...preview, track };
}
function drop(id) {
    const lock = locks().find((one) => one.id === id);
    if (!lock) return;
    if (lock.file) reserve.remove(lock.file);
    save(locks().filter((one) => one !== lock));
}

// ---------------------------------------------------------------------------
// Les réponses
// ---------------------------------------------------------------------------

// Un cœur avec ou sans sa forme colorée, une main de n'importe quelle couleur : le même emoji
const bareEmoji = (text) => String(text || '').replace(/[\uFE0E\uFE0F\u{1F3FB}-\u{1F3FF}]/gu, '');
function isCode(text, code) {
    const word = normalize(code);
    if (!word) return bareEmoji(text).includes(bareEmoji(code));
    return ` ${normalize(text)} `.includes(` ${word} `);
}

// Le statut auquel ce message répond, et ce qu'il dit. Une réaction 🔥 sur le statut est aussi une réponse.
function answerOf(message) {
    const { content } = unwrap(message.message);
    if (!content) return {};
    if (content.reactionMessage) return { id: content.reactionMessage.key?.id, text: content.reactionMessage.text };
    const part = Object.values(content).find((value) => value?.contextInfo?.stanzaId);
    return { id: part?.contextInfo.stanzaId, text: part?.text || part?.caption };
}

function handleUpsert(sock, { messages }) {
    if (!locks().some((lock) => !lock.ended)) return Promise.resolve();
    const state = memory();
    for (const message of messages || []) {
        const { key } = message || {};
        if (!message?.message || key.fromMe || !/@(?:s\.whatsapp\.net|lid)$/.test(String(key.remoteJid))) continue;
        const { id, text } = answerOf(message); // lu tout de suite : Baileys modifie le message ensuite
        const lock = id && locks().find((one) => one.id === id);
        if (!lock || lock.ended || !isCode(text, lock.code)) continue;
        const at = Math.min(toNumber(message.messageTimestamp) * 1000 || Date.now(), Date.now());
        // l'une après l'autre : la dixième et la onzième ne prennent pas la même place
        state.queue = state.queue.then(() => register(sock, lock.id, { key, at, pushName: message.pushName }))
            .catch((error) => console.error('Réponse à un statut verrouillé non traitée :', error.message));
    }
    return state.queue;
}

async function register(sock, id, { key, at, pushName }) {
    const ids = await identitiesOf(sock, senderOf(key));
    const lock = locks().find((one) => one.id === id);
    if (!lock || lock.ended || at > lock.at + DAY || !repost.isPublished(id)) return;
    const known = (person) => person.ids.some((one) => ids.includes(one));
    if (lock.people.some(known) || lock.late.some(known)) return;
    const name = nameOf(ids, pushName);
    if (isFull(lock)) lock.late.push({ ids, name });
    else lock.people.push({ ids, name, chat: key.remoteJid, msg: generateMessageIDV2(sock.user.id), at, state: 'wait', tries: 0 });
    save();
    deliver();
}
const nameOf = (ids, pushName) => { const name = memoire.nameOf(ids); return /^\+|numéro masqué|^un contact$/.test(name) && pushName ? pushName : name; };

// Envoie à chacun son tour, avec une pause. Une seule boucle par compte.
function deliver() {
    const state = memory();
    state.running ||= sendAll().catch((error) => console.error('Statut verrouillé, envois arrêtés :', error.message)).finally(() => { state.running = null; });
    return state.running;
}
async function sendAll() {
    for (;;) {
        const lock = locks().find((one) => !isGone(one) && one.people.some(isWaiting));
        const sock = live.socket();
        if (!lock || !sock) return settle();
        const person = lock.people.find(isWaiting);
        try {
            await sendConfirmed(sock, person.chat, reserve.contentOf(lock.entry, lock.file), { messageId: person.msg, what: 'la suite de ton statut' });
            person.state = 'sent';
        } catch (error) {
            if (live.isCut(error)) return; // repris à la prochaine connexion, avec le même identifiant
            console.error('Suite d\'un statut verrouillé non envoyée :', error.message);
            person.tries++;
            person.next = Date.now() + RETRY_MS;
            // sans réponse de WhatsApp, elle est peut-être arrivée : sa place reste prise
            if (person.tries >= MAX_TRIES) Object.assign(person, error.unsure ? { state: 'sent', unsure: true } : { state: 'failed' });
        }
        save();
        await new Promise((resolve) => setTimeout(resolve, PAUSE_MS + Math.random() * 3000));
    }
}
// supprimé : plus rien ne part. Après 24 h, le bot ne garde plus la trace du statut : ceux qui ont répondu à temps sont servis.
const isGone = (lock) => lock.ended === 'deleted' || (Date.now() - lock.at < DAY && !repost.isPublished(lock.id));
const isWaiting = (person) => person.state === 'wait' && (person.next || 0) <= Date.now();

// ---------------------------------------------------------------------------
// La fin, et où ça en est
// ---------------------------------------------------------------------------

// À chaque passage de l'horloge : fini si toutes les places sont prises, après 24 h, ou si le statut est supprimé
function settle() {
    let changed = false;
    for (const lock of locks()) {
        const waiting = lock.people.some(({ state }) => state === 'wait');
        const over = Date.now() - lock.at >= DAY;
        const reason = isGone(lock) ? 'deleted' : lock.ended || (isFull(lock) ? 'full' : over ? 'time' : null);
        if (!reason || (waiting && reason !== 'deleted')) continue;
        if (lock.told) continue;
        lock.ended = reason;
        if (reason !== 'stopped') envois.add(`verrou:${lock.id}`, report(lock)); // arrêté : déjà dit
        lock.told = true;
        changed = true;
        if (lock.file) reserve.remove(lock.file);
        lock.file = null;
    }
    if (changed || locks().some(isOld)) save(locks().filter((lock) => !isOld(lock)));
}
const isOld = (lock) => lock.told && Date.now() - lock.at > KEEP_MS;
horloge.every(() => { if (locks().length) deliver(); });

const firstOf = (lock) => { const [first] = taken(lock).sort((a, b) => a.at - b.at); return first && `Premier : ${first.name}, ${memoire.when(first.at)}.`; };
const notes = (lock) => [
    lock.late.length && `${plural(lock.late.length, 'personne a', 'personnes ont')} répondu trop tard.`,
    ...lock.people.filter(({ state }) => state === 'failed').map(({ name }) => `⚠️ ${name} n'a rien reçu : WhatsApp a refusé l'envoi.`),
    ...lock.people.filter(({ unsure }) => unsure).map(({ name }) => `❓ Pas sûr que ${name} l'ait reçu : WhatsApp n'a pas confirmé.`)
];
const WHY = { full: 'toutes les places sont prises', time: 'les 24 heures sont passées', deleted: 'le statut est supprimé', stopped: 'tu l\'as arrêté' };
function report(lock) {
    const n = taken(lock).filter(({ state }) => state === 'sent').length;
    return [`🔓 Statut verrouillé ${lock.code} terminé : ${WHY[lock.ended]}.`, n ? `${plural(n, 'personne l\'a', 'personnes l\'ont')} débloqué. ${firstOf(lock)}` : 'Personne ne l\'a débloqué.', ...notes(lock)].filter(Boolean).join('\n');
}

function describe(lock) {
    if (lock.ended) return report(lock);
    const n = taken(lock).length, waiting = lock.people.filter(({ state }) => state === 'wait').length;
    const left = lock.limit && lock.limit - n;
    return [
        `🔒 Statut verrouillé ${lock.code} : ${n ? plural(n, 'personne l\'a', 'personnes l\'ont') : 'personne ne l\'a encore'} débloqué${lock.limit ? ` sur ${lock.limit}` : ''}.${left ? ` Plus que ${plural(left, 'place')}.` : left === 0 ? ' Plus de place.' : ''}`,
        firstOf(lock), waiting && `${plural(waiting, 'envoi')} en cours.`, ...notes(lock)
    ].filter(Boolean).join('\n');
}

// « combien de places il reste ? », « arrête le statut verrouillé »
function run({ action }) {
    const open = locks().filter((lock) => !lock.ended && repost.isPublished(lock.id));
    if (action === 'lock_stop') {
        if (!open.length) return 'Tu n\'as pas de statut verrouillé en cours.';
        for (const lock of open) lock.ended = 'stopped';
        save();
        deliver();
        return ['✅ C\'est arrêté : une nouvelle réponse ne reçoit plus rien. Le statut reste visible ; pour l\'enlever : « .bot supprime le dernier repost ».', ...open.map(report)].join('\n\n');
    }
    const list = open.length ? open : locks().slice(-1);
    if (!list.length) return 'Tu n\'as pas de statut verrouillé. Pour en publier un, réponds à une photo : « .bot publie ça en statut verrouillé, code 🔥 ».';
    return list.map(describe).join('\n\n');
}

module.exports = { disguise, handleUpsert, run };

// Description pour .menu (lib/menu.js)
module.exports.help = [{
    section: 'statuts', names: ['bot'], title: 'Statut verrouillé',
    phrases: ['publie ça en statut verrouillé, code 🔥', 'publie ça en statut verrouillé, code 🔥, seulement pour les 10 premiers', 'combien de places il reste ?', 'arrête le statut verrouillé'],
    text: 'Le statut montre une image floue et « Réponds 🔥 pour voir la suite ». Le vrai contenu part en privé, une seule fois, à qui répond 🔥 à ce statut.',
    options: ['Le code : un emoji ou un mot', '« seulement pour Awa et Paul » marche aussi', 'À la fin, je te dis combien l’ont débloqué et qui a été le premier'],
    tip: 'Supprimer le statut arrête les envois, mais ce qui est déjà parti en privé reste chez les personnes.'
}];
