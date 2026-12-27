// « .bot garde ça dans mon coffre sous le nom recettes », « ouvre mon coffre », « sors recettes ».
// Phrases : lib/langageCoffre.js ; fichiers : lib/reserve.js. Rien ne s'efface tout seul, et le coffre a une taille limite
// par utilisateur (COFFRE_MAX_MB dans .env, 200 Mo sinon). Tout reste dans ma discussion avec moi-même.
//   coffre.json : { items: [{ id, name, type, text, extra, file, size, at, from }] }   from : le message gardé, pas deux fois
const crypto = require('crypto');
const fs = require('fs');
const account = require('../lib/account');
const archive = require('../lib/archive');
const jsonFile = require('../lib/jsonFile');
const nameSearch = require('../lib/nameSearch');
const reserve = require('../lib/reserve');
const { unwrap } = require('../lib/messageContent');
const { getOwnerJid, toNumber } = require('./viewonce');
const { describeContent, myStatuses, statusStore } = require('./antidelete');
const { download, quotedIn } = require('./sticker');

const MB = 1024 * 1024;
const maxBytes = () => (Number(process.env.COFFRE_MAX_MB) || 200) * MB;
const PER_NAME = 20; // « sors recettes » envoie tout ce qui porte ce nom
const NAME_MAX = 60;
const SHOWN = 40;
const TYPES = { text: 'texte', image: 'photo', video: 'vidéo', ptv: 'vidéo', audio: 'audio', voice: 'vocal', document: 'document', sticker: 'sticker' };
const HOW = 'Réponds à une photo, une vidéo, un vocal, un document ou un texte avec « .bot garde ça dans mon coffre sous le nom recettes ».';
const { normalize } = nameSearch;

const file = () => account.dataPath('coffre.json');
const items = () => jsonFile.read(file(), {}).items || [];
const save = (list) => jsonFile.write(file(), { items: list });
const used = (list) => list.reduce((total, { size }) => total + size, 0);
const mb = (bytes) => (bytes >= 10 * MB || !bytes ? `${Math.round(bytes / MB)}` : `${Math.max(0.1, Math.round((bytes / MB) * 10) / 10)}`.replace('.', ','));
const room = (list) => `${mb(used(list))} Mo sur ${mb(maxBytes())} Mo`;
const things = (n) => `${n} chose${n > 1 ? 's' : ''}`;
// « 2 photos, 1 texte »
const kinds = (list) => [...Map.groupBy(list, ({ type }) => TYPES[type])].map(([kind, all]) => `${all.length} ${kind}${all.length > 1 ? (/al$/.test(kind) ? '' : 's') : ''}`.replace(/(\d+) vocal$/, (_, n) => `${n} ${n > 1 ? 'vocaux' : 'vocal'}`)).join(', ');
const byName = (list) => [...Map.groupBy(list, ({ name }) => normalize(name)).values()].sort((a, b) => a[0].name.localeCompare(b[0].name, 'fr'));
const names = () => [...new Set(items().map(({ name }) => name))];

// « recete » pour « recettes » : { list } ou { error }
function find(name, all) {
    const key = normalize(name);
    const groups = byName(all);
    const exact = groups.find(([one]) => normalize(one.name) === key);
    if (exact) return { list: exact };
    const near = key.length >= 4 ? groups.filter(([one]) => {
        const other = normalize(one.name);
        return other.length >= 4 && (nameSearch.distance(other, key) <= (key.length >= 7 ? 2 : 1) || ` ${other} `.includes(` ${key} `));
    }) : [];
    if (near.length === 1) return { list: near[0] };
    if (near.length) return { error: `Plusieurs noms ressemblent à « ${name} » : ${near.map(([one]) => one.name).join(', ')}. Écris le nom en entier.` };
    return { error: `Il n'y a rien sous le nom « ${name} » dans ton coffre.${groups.length ? ` Tes noms : ${groups.slice(0, SHOWN).map(([one]) => one.name).join(', ')}.` : ' Il est vide.'}` };
}

// ---------------------------------------------------------------------------
// Ranger
// ---------------------------------------------------------------------------

// Ce que je veux garder : dans ce message (la phrase est alors sa légende), sinon le message cité
function sourceOf(message) {
    const own = describeContent(message.message);
    if (own?.media) return { described: { ...own, text: '' }, place: message.key, from: message.key.id };
    const quoted = quotedIn(message);
    if (!quoted) return {};
    const { content, wrappers } = unwrap(quoted.message);
    if (wrappers.some((name) => /viewOnce/i.test(name)) || Object.values(content || {}).some((part) => part?.viewOnce)) return { secret: true };
    return { described: describeContent(quoted.message), place: quoted, from: quoted.id };
}

// Le fichier : demandé à WhatsApp, sinon la copie que j'ai déjà (statuts et messages récents)
async function bytesOf(sock, message, { type, media }, { id, participant }) {
    const wire = { voice: 'audio' }[type] || type;
    try {
        return await download(sock, message.key.remoteJid, { type: wire, media }, { id, participant });
    } catch (error) {
        const status = statusStore.all().find(({ name }) => name === statusStore.nameOf(id));
        const mine = !status && myStatuses.find(id);
        if (status) await statusStore.ensureMedia(status.name, status.entry);
        const path = status ? statusStore.file(status.name) : mine ? await myStatuses.file(mine) : null;
        if (path && fs.existsSync(path)) return fs.readFileSync(path);
        throw error;
    }
}

const full = (list, size) => `❌ Rien gardé : il n'y a plus assez de place dans ton coffre (${room(list)}, il faut ${mb(size)} Mo). Fais de la place : « .bot supprime recettes de mon coffre ».`;

async function put(sock, message, said) {
    const { secret, described, place, from } = sourceOf(message);
    if (secret) return '❌ Rien gardé : c\'est une vue unique.';
    if (!described) return HOW;
    const { type, text = '', media, extra = {} } = described;
    if (!TYPES[type] || (type === 'text' ? !text : !media)) return '❌ Rien gardé : je sais garder une photo, une vidéo, un vocal, un document, un sticker ou un texte.';
    const name = String(said || '').replace(/\s+/g, ' ').trim();
    if (!normalize(name)) return '❌ Rien gardé : ce nom ne contient aucune lettre. Choisis un mot, par exemple « recettes ».';
    if (name.length > NAME_MAX) return `❌ Rien gardé : ce nom est trop long (${NAME_MAX} lettres au plus).`;

    // vérifié avant de télécharger, puis encore avant d'écrire
    const refusal = (size) => {
        const all = items(), same = all.filter((one) => normalize(one.name) === normalize(name));
        if (same.some((one) => one.from === from)) return `C'est déjà dans ton coffre, sous le nom « ${same[0].name} ».`;
        if (same.length >= PER_NAME) return `❌ Rien gardé : il y a déjà ${PER_NAME} choses sous le nom « ${same[0].name} ». Choisis un autre nom.`;
        return used(all) + size > maxBytes() ? full(all, size) : null;
    };
    const early = refusal(media ? toNumber(media.fileLength) : Buffer.byteLength(text));
    if (early) return early;
    let bytes = null;
    if (media) {
        try {
            bytes = await bytesOf(sock, message, described, place);
            if (!bytes?.length) throw new Error('fichier vide');
        } catch (error) {
            console.error('Coffre, fichier non lu :', error.message);
            return '❌ Rien gardé : ce fichier n\'est plus disponible chez WhatsApp. Demande qu\'on te le renvoie.';
        }
    }
    const size = bytes ? bytes.length : Buffer.byteLength(text);
    const late = refusal(size);
    if (late) return late;

    const id = crypto.randomBytes(8).toString('hex');
    const all = items();
    const shown = all.find((one) => normalize(one.name) === normalize(name))?.name || name;
    const { mimetype, fileName, seconds, gif } = extra;
    const item = { id, name: shown, type, text, extra: { mimetype, fileName, seconds, gif }, file: bytes ? `coffre-${id}` : null, size, at: Date.now(), from };
    if (bytes) reserve.put(item.file, bytes);
    try {
        save([...all, item]);
    } catch (error) {
        if (bytes) reserve.remove(item.file);
        throw error;
    }
    // relu sur le disque avant de dire « gardé »
    const kept = items().filter((one) => one.name === shown);
    if (!kept.some((one) => one.id === id) || (bytes && !reserve.file(item.file))) throw new Error('le coffre n\'a pas pu être relu');
    return `🔐 Gardé dans ton coffre sous le nom « ${shown} »${kept.length > 1 ? ` : ${kinds(kept)}` : ` (${TYPES[type]})`}.\nPour le retrouver : « .bot sors ${shown} ».`;
}

// ---------------------------------------------------------------------------
// Ouvrir, sortir, enlever
// ---------------------------------------------------------------------------

function show() {
    const all = items();
    if (!all.length) return `🔐 Ton coffre est vide. ${HOW}`;
    const groups = byName(all);
    return [
        `🔐 *Mon coffre* : ${things(all.length)}, ${room(all)}`, '', ...groups.slice(0, SHOWN).map((list) => `• ${list[0].name} : ${kinds(list)}`),
        ...(groups.length > SHOWN ? [`… et ${groups.length - SHOWN} autres noms`] : []), '', `Pour en sortir : « .bot sors ${groups[0][0].name} ».`
    ].join('\n');
}

// Tout ce qui porte ce nom, dans l'ordre où je l'ai rangé. Rien n'est enlevé du coffre.
async function get(sock, name) {
    const { list, error } = find(name, items());
    if (error) return error;
    const failed = [];
    for (const item of list) {
        try {
            await sock.sendMessage(getOwnerJid(sock), reserve.contentOf(item, item.file));
        } catch (failure) {
            console.error('Coffre, envoi impossible :', failure.message);
            failed.push(TYPES[item.type]);
        }
    }
    return failed.length ? `❌ « ${list[0].name} » : ${things(failed.length)} non envoyée${failed.length > 1 ? 's' : ''} (${failed.join(', ')}). ${list.some(({ file: one }) => one && !reserve.file(one)) ? 'Le fichier a disparu du serveur.' : 'Réessaie dans un moment : tout est encore dans ton coffre.'}` : null;
}

// La question avant d'effacer, ou { text } s'il n'y a rien à effacer. ids : exactement ce qui a été montré.
function ask({ action, name }) {
    const all = items();
    if (!all.length) return { text: 'Ton coffre est déjà vide.' };
    const { list, error } = action === 'vault_empty' ? { list: all } : find(name, all);
    if (error) return { text: error };
    const what = action === 'vault_empty' ? `Vider ton coffre (${things(all.length)} : ${kinds(all)})` : `Effacer « ${list[0].name} » de ton coffre (${kinds(list)})`;
    return { question: `⚠️ ${what} ?\nC'est pour toujours.\n\nRéponds *oui* (5 minutes).`, ids: list.map(({ id }) => id) };
}
function drop({ action, ids }) {
    const gone = items().filter(({ id }) => ids.includes(id));
    if (!gone.length) return 'C\'est déjà effacé.';
    save(items().filter(({ id }) => !ids.includes(id)));
    for (const item of gone) if (item.file) reserve.remove(item.file);
    if (gone.some((item) => item.file && reserve.file(item.file))) throw new Error('un fichier est encore sur le disque');
    const left = items();
    return action === 'vault_empty' && !left.length ? '🗑️ Ton coffre est vide.' : `🗑️ « ${gone[0].name} » est effacé de ton coffre. Il reste ${things(left.length)}.`;
}

async function run(sock, message, intent) {
    try {
        if (intent.action === 'vault_put') return await put(sock, message, intent.args);
        if (intent.action === 'vault_get') return await get(sock, intent.name);
        return intent.ids ? drop(intent) : show();
    } catch (error) {
        console.error('Coffre :', error.message);
        return `❌ Ça n'a pas marché : ${archive.reasonOf(error)}.`;
    }
}

module.exports = { run, ask, names, usage: () => { const all = items(); return { count: all.length, room: room(all) }; } };

// Description pour .menu (lib/menu.js)
module.exports.help = [{
    section: 'statuts', names: ['bot'], title: 'Mon coffre',
    phrases: ['garde ça dans mon coffre sous le nom recettes', 'ouvre mon coffre', 'sors recettes de mon coffre', 'supprime recettes de mon coffre'],
    text: 'Garde pour toujours un statut, une photo, une vidéo, un vocal, un document ou un texte, sous le nom de ton choix. Toi seul peux l’ouvrir.',
    options: ['Plusieurs choses peuvent porter le même nom', '« sors recettes » suffit, si ce nom est dans ton coffre', '« vide mon coffre » : tout effacer, après ton « oui »'],
    tip: 'Réponds au statut ou au message à garder. Rien ne s’efface tout seul ; quand le coffre est plein, je te le dis.'
}];
