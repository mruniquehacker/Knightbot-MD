// Messages, statuts et vues uniques gardés sur disque, par compte (data/sup-store/<genre>/).
// Un élément = plusieurs fichiers du même nom :
//   .json   fiche            .raw    message brut (protobuf), pour retélécharger le média
//   .bin    média            .audio  son d'un sticker
const account = require('./account');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Transform } = require('stream');
const { pipeline } = require('stream/promises');
const { downloadContentFromMessage, proto } = require('@whiskeysockets/baileys');

const HOUR = 3600 * 1000;
const MB = 1024 * 1024;
// ttl : compté depuis la publication, jamais depuis le redémarrage
const KINDS = {
    messages: { ttl: 72 * HOUR, maxBytes: 500 * MB },
    statuses: { ttl: 24 * HOUR, maxBytes: 500 * MB },
    mine: { ttl: 24 * HOUR, maxBytes: 200 * MB }, // MES statuts, à part : ni .statutsave, ni .statutsup, ni .repost ne les voient
    deleted: { ttl: 72 * HOUR, maxBytes: 200 * MB }, // messages supprimés, déjà traités par .sup (dossier des supprimés)
    viewonce: { ttl: 14 * 24 * HOUR, maxBytes: 200 * MB } // pas encore envoyées, ou reçues pendant .vv off
};
const MAX_MEDIA_BYTES = 100 * MB; // au-delà, seul le texte est gardé
const DOWNLOADS_AT_ONCE = 6;      // par compte : un rattrapage peut en demander des centaines
const DOWNLOAD_LIMIT_MS = 3 * 60 * 1000;

const MEDIA_FILES = ['bin', 'audio'];
const EXTENSIONS = ['json', 'raw', ...MEDIA_FILES];

const memory = account.local(() => ({ indexes: {}, active: new Map(), running: 0, waiting: [] }));

const storeDir = () => account.dataPath('sup-store');
const nameOf = (id) => crypto.createHash('sha1').update(String(id)).digest('hex');
const fileOf = (kind, name, ext) => path.join(storeDir(), kind, `${name}.${ext}`);
const sizeOf = (file) => { try { return fs.statSync(file).size; } catch (_) { return 0; } };
const sizes = (kind, name, list) => list.reduce((total, ext) => total + sizeOf(fileOf(kind, name, ext)), 0);

// Un arrêt brutal ne laisse jamais une fiche à moitié écrite
function save(file, data) {
    const part = `${file}.part`;
    fs.writeFileSync(part, data);
    fs.renameSync(part, file);
}

// Ce qu'il faut savoir d'une fiche sans la relire
const summary = (kind, name, entry) => ({
    time: entry.time,
    size: sizes(kind, name, EXTENSIONS),
    gone: !!entry.gone,
    // statut visible et utilisable
    active: !entry.gone && !entry.alias && !entry.revoked && !entry.deletion && entry.type !== 'album',
    // travail interrompu par un arrêt : envoi d'une suppression ou d'une sauvegarde
    todo: !entry.gone && (!!entry.deletion || (!!entry.toSave && !entry.saved)),
    wants: entry.gone ? [] : [entry.source && 'bin', entry.soundSource && 'audio'].filter(Boolean)
});

function indexOf(kind) {
    const { indexes } = memory(); // kind -> Map(nom -> résumé)
    if (indexes[kind]) return indexes[kind];
    const dir = path.join(storeDir(), kind);
    fs.mkdirSync(dir, { recursive: true });
    const index = new Map();
    for (const file of fs.readdirSync(dir)) {
        if (!file.endsWith('.json')) continue;
        const name = file.slice(0, -5);
        try {
            index.set(name, summary(kind, name, JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'))));
        } catch (_) {
            fs.rmSync(path.join(dir, file), { force: true });
        }
    }
    // fichiers partiels, ou sans fiche (arrêt brutal)
    for (const file of fs.readdirSync(dir)) {
        if (file.endsWith('.part') || !index.has(file.split('.')[0])) fs.rmSync(path.join(dir, file), { force: true });
    }
    indexes[kind] = index;
    return index;
}

function removeEntry(kind, name) {
    for (const ext of EXTENSIONS) fs.rmSync(fileOf(kind, name, ext), { force: true });
    indexOf(kind).delete(name);
}

// Efface ce qui a expiré. Au-delà de la limite de taille, les médias les plus anciens partent
// d'abord (la fiche et le message brut permettent de les retélécharger), les fiches ensuite.
// keep : média qui vient d'être demandé, à ne pas retirer aussitôt
function prune(kind, now = Date.now(), limits = KINDS[kind], keep = null) {
    const index = indexOf(kind);
    let total = 0;
    for (const [name, info] of [...index]) {
        if (now - info.time > limits.ttl) removeEntry(kind, name);
        else total += info.size;
    }
    if (total <= limits.maxBytes) return;
    const oldest = [...index].filter(([name]) => name !== keep).sort((a, b) => a[1].time - b[1].time);
    for (const [name, info] of oldest) {
        const freed = sizes(kind, name, MEDIA_FILES);
        for (const ext of MEDIA_FILES) fs.rmSync(fileOf(kind, name, ext), { force: true });
        info.size -= freed;
        total -= freed;
        if (total <= limits.maxBytes) return;
    }
    for (const [name, info] of oldest) {
        removeEntry(kind, name);
        total -= info.size;
        if (total <= limits.maxBytes) break;
    }
}

function writeEntry(kind, name, entry) {
    const index = indexOf(kind);
    save(fileOf(kind, name, 'json'), JSON.stringify(entry));
    index.set(name, summary(kind, name, entry));
    prune(kind);
}

function readEntry(kind, name) {
    const info = indexOf(kind).get(name);
    if (!info || info.gone) return null;
    if (Date.now() - info.time > KINDS[kind].ttl) {
        removeEntry(kind, name);
        return null;
    }
    try {
        return JSON.parse(fs.readFileSync(fileOf(kind, name, 'json'), 'utf8'));
    } catch (_) {
        return null;
    }
}

// Change quelques champs d'une fiche, relue juste avant : une autre tâche a pu la modifier
function update(kind, name, changes) {
    const entry = readEntry(kind, name);
    if (!entry) return null;
    Object.assign(entry, changes);
    writeEntry(kind, name, entry);
    return entry;
}

// Traité et effacé, mais on s'en souvient : le même message reçu une seconde fois est ignoré
function forget(kind, name) {
    const time = indexOf(kind).get(name)?.time;
    removeEntry(kind, name);
    if (time) writeEntry(kind, name, { time, gone: true });
}
// Copie un élément sous un autre genre, avec ses fichiers et la même durée restante. Un second nom pour
// le même fichier : ni temps de copie, ni place en plus.
function copyTo(kind, name, other, entry) {
    indexOf(other); // crée le dossier
    for (const ext of ['raw', ...MEDIA_FILES]) {
        const from = fileOf(kind, name, ext);
        const to = fileOf(other, name, ext);
        fs.rmSync(to, { force: true });
        if (fs.existsSync(from)) fs.linkSync(from, to);
    }
    writeEntry(other, name, entry);
}
const isGone = (kind, name) => !!indexOf(kind).get(name)?.gone;

// ---------------------------------------------------------------------------
// Message brut
// ---------------------------------------------------------------------------

function encode(message) {
    try {
        return Buffer.from(proto.Message.encode(message).finish());
    } catch (error) {
        console.error('Message brut non enregistré :', error.message);
        return null;
    }
}

function writeRaw(kind, name, raw) {
    indexOf(kind); // crée le dossier
    if (raw) save(fileOf(kind, name, 'raw'), raw);
}

function readRaw(kind, name) {
    try {
        return proto.Message.decode(fs.readFileSync(fileOf(kind, name, 'raw')));
    } catch (_) {
        return null; // élément enregistré avant l'ajout du message brut
    }
}

// ---------------------------------------------------------------------------
// Médias
// ---------------------------------------------------------------------------

async function slot(task) {
    const state = memory();
    if (state.running >= DOWNLOADS_AT_ONCE) await new Promise((resolve) => state.waiting.push(resolve));
    else state.running++;
    try {
        return await task();
    } finally {
        const next = state.waiting.shift(); // la place passe directement au suivant
        if (next) next(); else state.running--;
    }
}

async function fetchTo(media, type, file) {
    if (Number(media.fileLength || 0) > MAX_MEDIA_BYTES) throw new Error('fichier trop volumineux');
    let size = 0;
    const limit = new Transform({
        transform(chunk, _encoding, done) {
            size += chunk.length;
            done(size > MAX_MEDIA_BYTES ? new Error('fichier trop volumineux') : null, chunk);
        }
    });
    const part = `${file}.part`;
    const signal = AbortSignal.timeout(DOWNLOAD_LIMIT_MS); // sinon un téléchargement bloqué garde sa place
    try {
        const stream = await downloadContentFromMessage(media, type === 'voice' ? 'audio' : type, { options: { signal } });
        await pipeline(stream, limit, fs.createWriteStream(part), { signal });
        fs.renameSync(part, file);
    } finally {
        fs.rmSync(part, { force: true });
    }
}

// Télécharge un média à côté de sa fiche. Un même fichier : un téléchargement après l'autre.
function download(kind, name, ext, media, type) {
    const { active } = memory();
    const file = fileOf(kind, name, ext);
    const task = (active.get(file) || Promise.resolve()).catch(() => { })
        .then(() => slot(() => fetchTo(media, type, file)))
        .then(() => {
            const info = indexOf(kind).get(name);
            if (!info || info.gone) return fs.rmSync(file, { force: true }); // effacé entre-temps
            info.size = sizes(kind, name, EXTENSIONS);
            prune(kind, Date.now(), KINDS[kind], name);
        })
        .finally(() => { if (active.get(file) === task) active.delete(file); });
    active.set(file, task);
    return task;
}

// Attend le téléchargement en cours, s'il y en a un. Ne lève jamais d'erreur.
async function settled(kind, name, ext) {
    await memory().active.get(fileOf(kind, name, ext))?.catch(() => { });
}

const hasFile = (kind, name, ext) => fs.existsSync(fileOf(kind, name, ext));

// Ce qui reste à faire après un arrêt : { todo: noms, missing: noms dont un média manque, du plus récent au plus ancien }
function unfinished(kind) {
    prune(kind);
    const index = [...indexOf(kind)];
    const total = index.reduce((sum, [, info]) => sum + info.size, 0);
    return {
        todo: index.filter(([, info]) => info.todo).map(([name]) => name),
        // disque plein : les médias retirés faute de place ne reviennent pas d'eux-mêmes
        missing: total > KINDS[kind].maxBytes * 0.8 ? [] : index
            .filter(([name, info]) => info.wants.some((ext) => !hasFile(kind, name, ext)))
            .sort((a, b) => b[1].time - a[1].time)
            .map(([name]) => name)
    };
}

// Combien d'éléments sont gardés, et leur poids
function usage() {
    const total = { bytes: 0 };
    for (const kind of Object.keys(KINDS)) {
        prune(kind);
        const list = [...indexOf(kind).values()];
        total[kind] = { count: list.filter((info) => !info.gone).length };
        total.bytes += list.reduce((sum, info) => sum + info.size, 0);
    }
    return total;
}

// Efface tout. Un téléchargement en cours s'efface de lui-même en arrivant (voir download).
function clear() {
    for (const kind of Object.keys(KINDS)) {
        for (const name of [...indexOf(kind).keys()]) removeEntry(kind, name);
        const dir = path.join(storeDir(), kind);
        for (const file of fs.readdirSync(dir)) if (!file.endsWith('.part')) fs.rmSync(path.join(dir, file), { force: true });
        if (fs.readdirSync(dir).some((file) => !file.endsWith('.part'))) throw new Error('il reste des fichiers sur le disque');
    }
}

setInterval(() => account.forEach(() => {
    for (const kind of Object.keys(KINDS)) {
        try { prune(kind); } catch (error) { console.error('Nettoyage .sup échoué :', error.message); }
    }
}), 10 * 60 * 1000).unref();

module.exports = {
    KINDS, nameOf, fileOf, indexOf, prune, writeEntry, readEntry, removeEntry, update, forget, copyTo, isGone,
    encode, writeRaw, readRaw, save, download, settled, hasFile, unfinished, usage, clear
};
