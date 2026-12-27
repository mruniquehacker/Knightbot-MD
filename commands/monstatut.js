// « .bot envoie mon dernier statut à Josias » : MES statuts des dernières 24 h (lib/messageStore.js, genre « mine »),
// envoyés en privé. La phrase est comprise par lib/langageStatuts.js, les personnes sont trouvées par commands/langage.js.
// Un message neuf : le fichier ou le texte et sa légende, sans carte, sans « transféré », sans rien d'ajouté.
// Toutes les réponses vont dans ma discussion avec moi-même.
const nameSearch = require('../lib/nameSearch');
const live = require('../lib/live');
const savedState = require('../lib/savedState');
const { sendConfirmed } = require('../lib/statusPost');
const { REFUSALS } = require('../lib/langageStatuts');
const { myStatuses } = require('./antidelete');
const { select } = require('./repost');
const { getOwnerJid, isPhoneJid, digitsOf } = require('./viewonce');

const NOTHING = 'Je n\'ai pas de statut récent de toi.';
const PAUSE_MS = 1000;  // entre deux envois
const MAX_STATUSES = 30; // d'un coup
const KIND_OF = { voice: 'audio', ptv: 'video' };
const KIND_NAMES = { image: 'photo', video: 'vidéo', text: 'texte', audio: 'audio' };

const pause = () => new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
const andList = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} et ${names.at(-1)}`);

// Les envois en cours, sur disque : un arrêt au milieu est dit au redémarrage. Rien n'est renvoyé tout seul.
const jobs = savedState('envois-statuts.json', { maxAge: 24 * 3600 * 1000 });
const running = new Set();

// Les statuts demandés : { list } ou { error }. quoted : le contextInfo de ma phrase.
function pick(intent, quoted) {
    const cited = myStatuses.find(quoted?.stanzaId);
    if (intent.mode === 'reply' || (intent.orQuoted && cited)) {
        if (cited) return { list: [cited] };
        const fromStatus = quoted?.remoteJid === 'status@broadcast';
        const own = myStatuses.all().length;
        if (fromStatus && quoted.participant && !isOwn(quoted.participant)) return { error: REFUSALS.other };
        return { error: fromStatus ? 'Rien envoyé : je n\'ai pas ce statut. Il a plus de 24 h, tu l\'as supprimé, ou il a été publié avant que je garde tes statuts.'
            : `Rien envoyé : ce message n'est pas un de tes statuts.${own ? ' Écris « .bot envoie mon dernier statut à … ».' : ''}` };
    }
    const all = myStatuses.all();
    if (!all.length) return { error: NOTHING };
    const { period, kind, selection: { type, count, index } } = intent;
    const pool = all.filter(({ entry }) => (!kind || (KIND_OF[entry.type] || entry.type) === kind)
        && (!period || (entry.time >= period.from && (period.to === null || entry.time < period.to))));
    if (!pool.length) return { error: `Je n'ai pas de statut de toi pour : ${[kind && KIND_NAMES[kind], period?.label].filter(Boolean).join(', ')}. Je garde les 24 dernières heures.` };
    const list = select(pool, type === 'index' ? { kind: 'index', n: index } : { kind: type, n: count });
    if (!list.length) return { error: `Je n'ai que ${pool.length} statut${pool.length > 1 ? 's' : ''} de toi.` };
    return { list: list.slice(-MAX_STATUSES) };
}

const isOwn = (jid) => {
    const socket = live.socket();
    const bare = (id) => String(id || '').replace(/:\d+@/, '@');
    return !!socket && [getOwnerJid(socket), socket.user?.lid].some((own) => own && bare(own) === bare(jid));
};

// Le contenu d'un statut, comme un message ordinaire
async function contentOf(status) {
    const { type, text, extra = {} } = status.entry;
    if (type === 'text') return { text };
    if (!['image', 'video', 'ptv', 'audio', 'voice', 'sticker', 'document'].includes(type)) throw new Error('je ne sais pas envoyer ce genre de statut');
    const url = await myStatuses.file(status);
    if (!url) throw new Error('le fichier de ce statut n\'a pas pu être récupéré');
    const caption = text || undefined;
    const { mimetype, seconds } = extra;
    if (type === 'image') return { image: { url }, caption, ...(mimetype && { mimetype }) };
    if (type === 'video') return { video: { url }, caption, mimetype: mimetype || 'video/mp4', gifPlayback: !!extra.gif, ...(seconds && { seconds }) };
    if (type === 'ptv') return { video: { url }, ptv: true };
    if (type === 'sticker') return { sticker: { url } };
    if (type === 'document') return { document: { url }, caption, mimetype: mimetype || 'application/octet-stream', fileName: extra.fileName || 'document' };
    return { audio: { url }, mimetype: mimetype || 'audio/ogg; codecs=opus', ptt: type === 'voice', ...(seconds && { seconds }) };
}

// « Josias », comme dans mon carnet ; sinon son numéro
function nameOf({ ids, label }) {
    const saved = nameSearch.getContacts().find((contact) => contact.ids.some((id) => ids.includes(id)));
    const phone = ids.find(isPhoneJid);
    return saved?.name || (phone ? `+${digitsOf(phone)}` : nameSearch.nameOfLabel(label));
}

// Combien sont partis chez cette personne, et ce qui a arrêté l'envoi
async function sendAll(sock, to, list, onSent = () => { }) {
    let sent = 0;
    for (const status of list) {
        if (sent) await pause();
        try {
            const message = await sendConfirmed(sock, to, await contentOf(status));
            sent++;
            onSent(status, message);
        } catch (error) {
            console.error('Envoi de mon statut échoué :', error.message);
            const cut = live.isCut(error);
            return { sent, cut, unsure: cut || error.unsure, reason: cut ? 'connexion à WhatsApp coupée' : error.message };
        }
    }
    return { sent };
}

// targets : les personnes trouvées. Renvoie la réponse à m'écrire.
async function send(sock, list, targets) {
    const people = targets.map((target) => ({ name: nameOf(target), jid: target.ids.find(isPhoneJid) || target.ids[0] }))
        .filter(({ jid }, i, all) => all.findIndex((other) => other.jid === jid) === i);
    const id = String(Date.now());
    const done = [], failed = [];
    const note = () => jobs.set(id, { done, names: people.map(({ name }) => name) });
    running.add(id);
    note();
    try {
        for (const [i, { name, jid }] of people.entries()) {
            if (i) await pause();
            // un numéro sans WhatsApp ne donne aucune erreur à l'envoi
            const found = isPhoneJid(jid) && await sock.onWhatsApp(digitsOf(jid)).catch((error) => console.error('Numéro non vérifié :', error.message));
            if (found && !found[0]?.exists) { failed.push(`❌ Pas envoyé à ${name} : ce numéro n'est pas sur WhatsApp.`); continue; }
            const { sent, reason, cut, unsure } = await sendAll(sock, jid, list);
            if (!reason) { done.push(name); note(); continue; }
            failed.push(`${unsure ? `❓ Pas sûr pour ${name}` : `❌ Pas envoyé à ${name}`} : ${sent ? `${sent} statut${sent > 1 ? 's' : ''} sur ${list.length}, puis ` : ''}${reason}.${unsure ? ' Regarde sa discussion avant de recommencer.' : ''}`);
            const left = people.slice(i + 1).map((person) => person.name);
            if (cut) {
                if (left.length) failed.push(`Rien n'est parti chez ${andList(left)}.`);
                break;
            }
        }
    } finally {
        jobs.delete(id);
        running.delete(id);
    }
    const line = done.length && (list.length > 1 ? `✅ ${list.length} statuts envoyés à ${andList(done)}.` : `✅ Envoyé à ${andList(done)}.`);
    return [line, ...failed].filter(Boolean).join('\n');
}

// « envoie-moi mes statuts » : une copie dans ma discussion, à laquelle je peux répondre « .bot envoie ça à Josias »
async function sendToMe(sock, list) {
    const { sent, reason } = await sendAll(sock, getOwnerJid(sock), list, ({ name }, message) => myStatuses.copied(name, message.key.id));
    if (reason) return `❌ ${sent} statut(s) sur ${list.length} envoyé(s) dans ta discussion : ${reason}.`;
    return `✅ ${sent > 1 ? `Tes ${sent} statuts sont` : 'Ton statut est'} dans ta discussion. Pour en envoyer un : réponds-lui « .bot envoie ça à Josias ».`;
}

// À chaque connexion : un envoi coupé par un arrêt du bot
async function resume(sock) {
    for (const [id, { done, names }] of jobs.entries()) {
        if (running.has(id)) continue; // simple coupure : l'envoi continue
        const left = names.filter((name) => !done.includes(name));
        jobs.delete(id);
        await sock.sendMessage(getOwnerJid(sock), {
            text: `⚠️ Je me suis arrêté pendant l'envoi de tes statuts.${done.length ? `\n✅ Envoyé à ${andList(done)}.` : ''}\n❓ Pas sûr pour ${andList(left)} : regarde la discussion avant de recommencer.`
        });
    }
}

module.exports = { pick, send, sendToMe, resume };

// Description pour .menu (lib/menu.js)
module.exports.help = [{
    section: 'statuts', names: ['bot'], title: 'Envoyer mon statut à quelqu\'un',
    phrases: ['envoie mon dernier statut à Josias', 'envoie mes 3 derniers statuts à Josias et Awa', 'envoie tous mes statuts d\'aujourd\'hui à Kevin', 'envoie ça à Josias'],
    text: 'Envoie TES statuts des dernières 24 heures en privé, avec leur légende. « de Josias » : le statut de Josias. « à Josias » : c\'est Josias qui le reçoit.',
    options: ['« envoie ça à Josias » : en réponse à ton statut', '« envoie-moi mes statuts » : les recevoir ici, pour répondre au bon', '5 personnes au plus par demande'],
    tip: 'Le résultat arrive dans ta discussion avec toi-même. Je n\'envoie pas les statuts des autres.'
}];
