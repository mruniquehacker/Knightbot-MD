// L'archive : le texte des messages, dans une base SQLite par compte (data/archive.db).
// À part du stockage de .sup (lib/messageStore.js) et de tous les réglages : rien ne l'arrête.
//
// N'y vont pas : les statuts, ma discussion avec moi-même, mes commandes, les réponses du bot.
// Le texte reste 7, 30 ou 90 jours ; les compteurs, sans contenu, restent jusqu'à « efface toutes mes données ».
// Jamais de texte de message dans le terminal.
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { proto } = require('@whiskeysockets/baileys');
const account = require('./account');
const alerts = require('./alerts');
const compteurs = require('./compteurs');
const jsonFile = require('./jsonFile');
const { isBots, isUnsure, isCommand } = require('./marque');
const { unwrap } = require('./messageContent');
const { read: readMove } = require('./mouvements');
const { normalizeJid, identitiesOf, ownIds, senderOf } = require('./identity');
const { describeContent, isOtherVersion, albumOf, GROUP_STATUS } = require('../commands/antidelete');

const DAY = 24 * 3600 * 1000;
const CHOICES = [7, 30, 90];
const DEFAULT_DAYS = 30;
const VIEW_DAYS = 30; // mes statuts et leurs vues, quelle que soit la durée choisie pour les textes
const STATUS = 'status@broadcast';
const REVOKE = proto.Message.ProtocolMessage.Type.REVOKE;
const SENT_BY_BOT = proto.WebMessageInfo.Status.PENDING; // envoyé par ce programme, pas par mon téléphone

// chat, author : numéro (ou groupe) de préférence ; *_alt : l'autre identifiant (@lid).
// text : version actuelle. versions : toutes les versions d'un message modifié, la première comprise
// (text NULL : première version jamais reçue). album : photo ou vidéo d'un album, supprimée avec lui.
// once : vue unique. departures : qui a quitté un groupe ; by : l'admin qui l'a retiré, NULL s'il est parti seul.
// group_changes : nouvel admin (person), nouveau nom (detail), photo ; by : qui l'a fait.
// seen : qui a lu mes messages, ou y a réagi (accusés de WhatsApp).
// my_statuses : mes statuts (by_bot : publiés par le bot ; limited : pour certaines personnes seulement), sans leur contenu.
// status_likes : qui y a réagi, quand WhatsApp me le dit.
// status_views : qui les a vus. person '' : WhatsApp a envoyé au moins un accusé pour ce statut, reçu ou vu.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY, msg_id TEXT NOT NULL, chat TEXT NOT NULL, chat_alt TEXT,
    author TEXT NOT NULL, author_alt TEXT, from_me INTEGER NOT NULL, name TEXT,
    time INTEGER NOT NULL, type TEXT NOT NULL, text TEXT NOT NULL, reply_to TEXT, album TEXT,
    edited INTEGER NOT NULL DEFAULT 0, deleted_at INTEGER, deleted_by TEXT, deleted_by_alt TEXT, once INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS messages_msg ON messages (msg_id);
CREATE INDEX IF NOT EXISTS messages_album ON messages (album) WHERE album IS NOT NULL;
CREATE INDEX IF NOT EXISTS messages_time ON messages (time);
CREATE TABLE IF NOT EXISTS versions (
    id INTEGER PRIMARY KEY, message INTEGER NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
    at INTEGER NOT NULL, text TEXT, waiting INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS versions_message ON versions (message);
CREATE TABLE IF NOT EXISTS departures (
    msg_id TEXT NOT NULL, chat TEXT NOT NULL, person TEXT NOT NULL, person_alt TEXT,
    by TEXT, by_alt TEXT, time INTEGER NOT NULL, PRIMARY KEY (msg_id, chat, person)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS group_changes (
    msg_id TEXT NOT NULL, chat TEXT NOT NULL, kind TEXT NOT NULL, person TEXT NOT NULL, person_alt TEXT,
    by TEXT, by_alt TEXT, detail TEXT, time INTEGER NOT NULL, PRIMARY KEY (msg_id, chat, kind, person)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS seen (
    msg_id TEXT NOT NULL, chat TEXT NOT NULL, person TEXT NOT NULL,
    read_at INTEGER, reacted_at INTEGER, time INTEGER NOT NULL, PRIMARY KEY (msg_id, chat, person)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS my_statuses (
    msg_id TEXT PRIMARY KEY, type TEXT NOT NULL, by_bot INTEGER NOT NULL, limited INTEGER NOT NULL, time INTEGER NOT NULL
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS status_views (
    msg_id TEXT NOT NULL, person TEXT NOT NULL, time INTEGER NOT NULL, PRIMARY KEY (msg_id, person)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS status_likes (
    msg_id TEXT NOT NULL, person TEXT NOT NULL, time INTEGER NOT NULL, PRIMARY KEY (msg_id, person)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS counters (
    day TEXT NOT NULL, hour INTEGER NOT NULL, chat TEXT NOT NULL, author TEXT NOT NULL,
    from_me INTEGER NOT NULL, type TEXT NOT NULL, n INTEGER NOT NULL, seconds INTEGER NOT NULL,
    PRIMARY KEY (day, hour, chat, author, type)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);`;

const fileOf = () => account.dataPath('archive.db');
const settingsFile = () => account.dataPath('archive.json');
const memory = account.local(() => ({ db: null, statements: new Map() }));
const q = { all: (...args) => all(...args), one: (...args) => one(...args), run: (...args) => run(...args) }; // pour lib/compteurs.js

// ---------------------------------------------------------------------------
// La base
// ---------------------------------------------------------------------------

function open() {
    const file = fileOf();
    // droits posés avant d'écrire : les fichiers voisins (-wal, -shm) les reprennent
    fs.closeSync(fs.openSync(file, 'a', 0o600));
    fs.chmodSync(file, 0o600);
    const db = new DatabaseSync(file);
    try {
        // secure_delete : ce qui est effacé est vraiment écrasé dans le fichier
        db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA secure_delete = ON; PRAGMA foreign_keys = ON');
        db.exec(SCHEMA);
        db.exec(compteurs.SCHEMA);
        // une archive d'avant le rapport du matin
        if (!db.prepare('PRAGMA table_info(messages)').all().some(({ name }) => name === 'once')) db.exec('ALTER TABLE messages ADD COLUMN once INTEGER NOT NULL DEFAULT 0');
        // seen_since, moves_since : une archive plus ancienne n'a ni les premières lectures, ni les premiers départs
        for (const key of ['since', 'seen_since', 'moves_since', 'views_since', 'published_since']) db.prepare('INSERT OR IGNORE INTO meta VALUES (?, ?)').run(key, String(Date.now()));
        beginCounting(db);
    } catch (error) {
        db.close();
        throw error;
    }
    return db;
}

// Les compteurs d'une archive plus ancienne : complétés d'après les textes encore là, et corrigés
function beginCounting(db) {
    const ready = new Map();
    const sql = (text) => ready.get(text) || ready.set(text, db.prepare(text)).get(text);
    db.exec('BEGIN IMMEDIATE');
    try {
        const quick = { all: (text, ...values) => sql(text).all(...values), one: (text, ...values) => sql(text).get(...values), run: (text, ...values) => sql(text).run(...values) };
        compteurs.begin(quick);
        compteurs.tidy(quick);
        db.exec('COMMIT');
    } catch (error) {
        db.exec('ROLLBACK');
        throw error;
    }
}

function close() {
    const state = memory();
    try { state.db?.close(); } catch (_) { /* déjà fermée */ }
    state.db = null;
    state.statements.clear();
}

const isDamaged = (error) => [11, 26].includes(error?.errcode & 255); // base abîmée, ou autre chose qu'une base

// Une base abîmée est mise de côté, jamais effacée, et une neuve prend la suite
function setAside() {
    close();
    const suffix = `.abime-${Date.now()}`;
    for (const end of ['', '-wal', '-shm']) {
        const file = fileOf() + end;
        if (fs.existsSync(file)) fs.renameSync(file, `${fileOf()}${suffix}${end}`);
    }
    alerts.tell('⚠️ L\'archive de tes messages était abîmée : elle repart de zéro. L\'ancien fichier est gardé de côté sur le serveur.');
}

function use(task) {
    const state = memory();
    try {
        return task(state.db ||= open());
    } catch (error) {
        if (!isDamaged(error)) throw error;
        setAside();
        return task(state.db = open());
    }
}

function prepare(db, sql) {
    const { statements } = memory();
    if (!statements.has(sql)) statements.set(sql, db.prepare(sql));
    return statements.get(sql);
}
const all = (sql, ...values) => use((db) => prepare(db, sql).all(...values));
const one = (sql, ...values) => use((db) => prepare(db, sql).get(...values));
const run = (sql, ...values) => use((db) => prepare(db, sql).run(...values));

function transaction(task) {
    return use((db) => {
        db.exec('BEGIN IMMEDIATE');
        try {
            const result = task();
            db.exec('COMMIT');
            return result;
        } catch (error) {
            try { db.exec('ROLLBACK'); } catch (_) { /* déjà annulée par SQLite */ }
            throw error;
        }
    });
}

const REASONS = { 8: 'le fichier est protégé contre l\'écriture', 10: 'le disque du serveur ne répond pas bien', 13: 'le disque du serveur est plein', 14: 'le fichier ne s\'ouvre pas' };
const reasonOf = (error) => REASONS[error?.errcode & 255] || (error?.code === 'ENOSPC' ? REASONS[13] : error?.message || 'raison inconnue');

// Une panne de l'archive ne touche aucune autre fonction, mais je suis prévenu (au plus une fois par heure)
function safely(task) {
    try {
        return task();
    } catch (error) {
        alerts.tell(`⚠️ Je n'arrive pas à garder tes messages dans l'archive : ${reasonOf(error)}. Le reste du bot marche.`, 'archive');
        return null;
    }
}

// ---------------------------------------------------------------------------
// Réception
// ---------------------------------------------------------------------------

const toNumber = (value) => (typeof value?.toNumber === 'function' ? value.toNumber() : Number(value) || 0);
const known = (jids) => [...new Set(jids.map(normalizeJid).filter(Boolean))];
const common = (a, b) => a.some((id) => id && b.includes(id));
// [identifiant préféré, l'autre]
function pair(ids) {
    const first = ids.find((id) => !id.endsWith('@lid')) || ids[0];
    return [first, ids.find((id) => id !== first) || null];
}

function partiesOf(sock, key) {
    const chat = known([key.remoteJid, String(key.remoteJid).endsWith('@g.us') ? null : key.remoteJidAlt]);
    return { chat, author: key.fromMe ? known(ownIds(sock)) : known(senderOf(key)) };
}

// Une discussion entre personnes ou un groupe : ni statut, ni chaîne, ni ma discussion avec moi-même
function isArchived(sock, key) {
    if (!key?.id || !/@(s\.whatsapp\.net|lid|g\.us)$/.test(String(key.remoteJid))) return false;
    return !common(known([key.remoteJid, key.remoteJidAlt]), ownIds(sock));
}

// « .play titre », ou « bot joue titre »
const isRequest = (sock, message, text) => isCommand(text) || require('../commands/langage').isBareDemand(sock, message, text);

function insert(sock, message, described, link) {
    const { key } = message;
    const time = Math.min(toNumber(message.messageTimestamp) * 1000 || Date.now(), Date.now());
    if (Date.now() - time > days() * DAY) return;
    const parties = partiesOf(sock, key);
    if (!parties.author.length) return;
    // version HD d'une photo : le même message que la version normale
    const id = isOtherVersion(link) ? link.parentId : key.id;
    const same = all('SELECT chat, chat_alt FROM messages WHERE msg_id = ?', id);
    if (same.some((row) => common([row.chat, row.chat_alt], parties.chat))) return; // reçu une seconde fois

    const [chat, chatAlt] = pair(parties.chat);
    const [author, authorAlt] = pair(parties.author);
    const { content, wrappers } = unwrap(message.message);
    const once = wrappers.some((wrapper) => wrapper.startsWith('viewOnce')) || Object.values(content || {}).some((value) => value?.viewOnce);
    const reply = Object.values(content || {}).find((value) => value?.contextInfo?.stanzaId)?.contextInfo.stanzaId || null;
    const seconds = toNumber(described.extra?.seconds);
    const fromMe = key.fromMe ? 1 : 0;
    const request = isRequest(sock, message, described.text) || isBots(id); // avant la transaction : lire une phrase prend du temps
    const row = transaction(() => {
        for (const [one, other] of [[chat, chatAlt], [author, authorAlt]]) compteurs.learn(q, other, one);
        // gardé, mais pas compté : les commandes et le bot des autres, et ce qui l'est déjà (historique de la liaison)
        if (compteurs.firstTime(q, { id, chat, fromMe }) && !request) {
            const toMe = reply && one('SELECT 1 AS yes FROM messages WHERE msg_id = ? AND from_me = 1', reply);
            compteurs.add(q, { chat, author, fromMe, time, type: described.type, seconds, laugh: compteurs.isLaugh(described.text), emojis: compteurs.emojisIn(described.text), toMe });
        }
        return prepare(memory().db, `INSERT INTO messages (msg_id, chat, chat_alt, author, author_alt, from_me, name, time, type, text, reply_to, album, once)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
            .run(id, chat, chatAlt, author, authorAlt, fromMe, (message.pushName || '').trim() || null, time, described.type, described.text || '', reply, albumOf(link), once ? 1 : 0)
            .lastInsertRowid;
    });
    if (!chatAlt || !authorAlt) complete(sock, row, parties);
}

// Numéro ET @lid : la personne est retrouvée même si WhatsApp ne donne ensuite que l'un des deux
async function complete(sock, row, parties) {
    const [chat, chatAlt] = pair(await identitiesOf(sock, parties.chat));
    const [author, authorAlt] = pair(await identitiesOf(sock, parties.author));
    if (chatAlt || authorAlt) {
        safely(() => run('UPDATE messages SET chat = ?, chat_alt = ?, author = ?, author_alt = ? WHERE id = ?', chat, chatAlt, author, authorAlt, row));
        safely(() => transaction(() => { compteurs.learn(q, chatAlt, chat); compteurs.learn(q, authorAlt, author); }));
    }
}

const sameChat = (row, { chat }) => common([row.chat, row.chat_alt], chat);
const sameAuthor = (row, { author }) => common([row.author, row.author_alt], author);

// Cherche d'abord avec les identifiants reçus, puis avec ceux que WhatsApp connaît en plus
async function matching(sock, key, sql, values, test) {
    const parties = partiesOf(sock, key);
    const found = all(sql, ...values).filter((row) => test(row, parties));
    if (found.length) return { found, parties };
    const wide = { chat: await identitiesOf(sock, parties.chat), author: await identitiesOf(sock, parties.author) };
    return { found: all(sql, ...values).filter((row) => test(row, wide)), parties: wide };
}

// Ce qui change dans un groupe (lib/mouvements.js). Écrit tout de suite, puis complété : un arrêt ne perd rien.
async function recordMove(sock, { kind, id, chat, people, actor, alone, detail, time }) {
    const none = alone ? [null, null] : ['', null]; // '' : fait par quelqu'un, WhatsApp ne dit pas qui
    for (const person of people.length ? people : [['']]) {
        const save = (who, by) => {
            const other = who.find((one) => one !== person[0]) || null;
            if (kind === 'left') run('INSERT OR REPLACE INTO departures VALUES (?, ?, ?, ?, ?, ?, ?)', id, chat, person[0], other, ...by, time);
            else run('INSERT OR REPLACE INTO group_changes VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', id, chat, kind, person[0], other, ...by, detail, time);
        };
        save(person, actor.length && !alone ? pair(actor) : none);
        save(person[0] ? await identitiesOf(sock, person) : person, actor.length && !alone ? pair(await identitiesOf(sock, actor)) : none);
    }
}

// En privé, seul l'auteur supprime son message ; dans un groupe, un admin aussi (WhatsApp l'a déjà vérifié)
async function recordDeletion(sock, message, target) {
    const { key } = message;
    const isGroup = key.remoteJid.endsWith('@g.us');
    const { found, parties } = await matching(sock, key, 'SELECT * FROM messages WHERE msg_id = ? OR album = ?', [target.id, target.id],
        (row, who) => sameChat(row, who) && (isGroup || sameAuthor(row, who)));
    const [by, byAlt] = pair(parties.author);
    const at = toNumber(message.messageTimestamp) * 1000 || Date.now();
    for (const row of found) {
        if (!row.deleted_at) run('UPDATE messages SET deleted_at = ?, deleted_by = ?, deleted_by_alt = ? WHERE id = ?', at, by || row.author, byAlt, row.id);
    }
}

// key : le message modifié, dans sa discussion. Renvoie le numéro de la nouvelle version, ou null.
async function recordEdit(sock, key, content, at) {
    const described = describeContent(content);
    if (!described) return null;
    const text = described.text || '';
    const { found: [row], parties } = await matching(sock, key, 'SELECT * FROM messages WHERE msg_id = ?', [key.id],
        (r, who) => sameChat(r, who) && sameAuthor(r, who));
    const others = row ? [] : all('SELECT chat, chat_alt FROM messages WHERE msg_id = ?', key.id).filter((r) => sameChat(r, parties));
    if (others.length) return null; // le message existe, mais il est d'un autre
    if (!row && key.fromMe) return null; // une réponse du bot, ou un message d'avant l'archive

    return transaction(() => {
        const { db } = memory();
        let id = row?.id;
        if (!row) { // première version jamais reçue : on garde au moins la nouvelle
            const [chat, chatAlt] = pair(parties.chat);
            const [author, authorAlt] = pair(parties.author);
            id = prepare(db, `INSERT INTO messages (msg_id, chat, chat_alt, author, author_alt, from_me, time, type, text, edited)
                VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, 0)`).run(key.id, chat, chatAlt, author, authorAlt, at, described.type, '').lastInsertRowid;
        }
        const versions = prepare(db, 'SELECT at, text FROM versions WHERE message = ? ORDER BY at, id').all(id);
        const current = versions.length ? versions.at(-1).text : row ? row.text : null;
        // la même modification reçue deux fois, ou rien de changé dans le texte (aperçu d'un lien)
        if (current === text || versions.some((v) => v.at === at && v.text === text)) return null;
        const add = prepare(db, 'INSERT INTO versions (message, at, text, waiting) VALUES (?, ?, ?, ?)');
        if (!versions.length) add.run(id, Math.min(row?.time ?? at, at), row ? row.text : null, 0);
        const version = add.run(id, at, text, key.fromMe ? 0 : 1).lastInsertRowid;
        prepare(db, 'UPDATE messages SET edited = 1, text = (SELECT text FROM versions WHERE message = ?1 ORDER BY at DESC, id DESC LIMIT 1) WHERE id = ?1').run(id);
        return version;
    });
}

// Un accusé de lecture de WhatsApp (message-receipt.update), ou une réaction : at null, réaction retirée
function recordSeen(id, chat, person, column, at) {
    run(`INSERT INTO seen (msg_id, chat, person, ${column}, time) VALUES (?1, ?2, ?3, ?4, ?5)
        ON CONFLICT DO UPDATE SET ${column} = ${column === 'read_at' ? 'MIN(COALESCE(read_at, ?4), ?4)' : '?4'}`, id, chat, person, at, at ?? Date.now());
}

// Mon statut, publié par le bot ou depuis le téléphone. Son texte n'est pas gardé ici.
function recordStatus(message) {
    const { content } = unwrap(message.message);
    const described = content?.protocolMessage || content?.reactionMessage ? null : describeContent(message.message);
    if (!described || ['unknown', 'album'].includes(described.type)) return;
    const { byBot, limited, at } = require('../commands/repost').originOf(message.key.id);
    run('INSERT OR IGNORE INTO my_statuses VALUES (?, ?, ?, ?, ?)', message.key.id, described.type, byBot ? 1 : 0, limited ? 1 : 0, at || Math.min(toNumber(message.messageTimestamp) * 1000 || Date.now(), Date.now()));
}
// Quelqu'un réagit à mon statut ; texte vide : réaction retirée
function recordStatusLike(key, reaction) {
    if (key.fromMe || ![key.remoteJid, reaction.key.remoteJid].includes(STATUS)) return;
    const person = pair(known(senderOf(key)))[0];
    if (!person || !one('SELECT 1 AS yes FROM my_statuses WHERE msg_id = ?', reaction.key.id)) return;
    if (reaction.text) run('INSERT OR REPLACE INTO status_likes VALUES (?, ?, ?)', reaction.key.id, person, Date.now());
    else run('DELETE FROM status_likes WHERE msg_id = ? AND person = ?', reaction.key.id, person);
}
// Le statut d'un contact : un de plus pour cette personne, rien d'autre
function countPublished(message) {
    const { content, association } = unwrap(message.message);
    const described = content?.protocolMessage || content?.reactionMessage || isOtherVersion(association) ? null : describeContent(message.message);
    if (!described || ['unknown', 'album'].includes(described.type)) return;
    const author = pair(known(senderOf(message.key)))[0];
    if (author) transaction(() => compteurs.published(q, { id: message.key.id, author, time: Math.min(toNumber(message.messageTimestamp) * 1000 || Date.now(), Date.now()) }));
}
// Un accusé peut arriver avant que le statut soit noté : les deux sont rapprochés à la lecture
function recordView(id, person, at) {
    run('INSERT OR IGNORE INTO status_views VALUES (?, ?, ?)', id, '', Date.now());
    if (at) run('INSERT INTO status_views VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET time = MIN(time, excluded.time)', id, person, at);
}

// Qui a lu mes messages (groupes et discussions privées), et qui a vu mes statuts.
async function handleReceipts(sock, updates) {
    for (const { key, receipt } of updates || []) {
        const at = toNumber(receipt?.readTimestamp || receipt?.playedTimestamp) * 1000;
        const person = normalizeJid(receipt?.userJid);
        if (key?.remoteJid === STATUS && key.id && person && !ownIds(sock).includes(person)) {
            safely(() => recordView(key.id, person, at && Math.min(at, Date.now())));
            continue;
        }
        if (!at || !person || !key?.fromMe || !isArchived(sock, key) || ownIds(sock).includes(person)) continue;
        safely(() => recordSeen(key.id, normalizeJid(key.remoteJid), person, 'read_at', Math.min(at, Date.now())));
    }
}

// Les deux fonctions suivantes sont appelées par lib/connection.js AVANT le tampon de Baileys.
// L'écriture est immédiate : un arrêt juste après ne perd rien.
async function handleUpsert(sock, { messages }) {
    const jobs = [];
    for (const message of messages || []) {
        const key = message?.key;
        jobs.push(attempt(() => { const move = readMove(message); return move && recordMove(sock, move); }));
        if (message?.message && key?.id && key.fromMe && key.remoteJid === STATUS) safely(() => recordStatus(message));
        if (message?.message && key?.id && !key.fromMe) {
            const liked = unwrap(message.message).content?.reactionMessage;
            if (liked?.key?.id) safely(() => recordStatusLike(key, liked));
            else if (key.remoteJid === STATUS) safely(() => countPublished(message));
        }
        if (!message?.message || !isArchived(sock, key)) continue;
        if (key.fromMe && (message.status === SENT_BY_BOT || isBots(key.id))) continue;
        const { content, association, wrappers } = unwrap(message.message);
        if (wrappers.some((wrapper) => GROUP_STATUS.includes(wrapper))) continue; // un statut, même reçu dans un groupe
        const protocol = content?.protocolMessage;
        if (protocol) { // les modifications arrivent par handleUpdate
            if (protocol.type === REVOKE && protocol.key?.id) jobs.push(attempt(() => recordDeletion(sock, message, protocol.key)));
            continue;
        }
        // réagir à mon message, c'est y répondre un peu
        const reaction = content?.reactionMessage;
        if (reaction?.key?.id && !key.fromMe) {
            safely(() => one('SELECT 1 AS yes FROM messages WHERE msg_id = ? AND from_me = 1', reaction.key.id) &&
                recordSeen(reaction.key.id, normalizeJid(key.remoteJid), known(senderOf(key))[0], 'reacted_at', reaction.text ? toNumber(message.messageTimestamp) * 1000 || Date.now() : null));
        }
        if (reaction?.key?.id) safely(() => countReaction(sock, message, reaction));
        const described = describeContent(message.message);
        if (!described || described.type === 'album' || (described.type === 'unknown' && !described.text)) continue;
        if (key.fromMe && isRequest(sock, message, described.text)) { // une commande n'est pas une conversation, même redonnée plus tard dans l'historique
            safely(() => compteurs.firstTime(q, { id: key.id, chat: pair(partiesOf(sock, key).chat)[0], fromMe: 1 }));
            continue;
        }
        safely(() => insert(sock, message, described, association));
    }
    return Promise.all(jobs);
}

// Une réaction à mon message, ou la mienne à celui d'un autre : un compteur, sans l'emoji
function countReaction(sock, { key, messageTimestamp }, { key: { id }, text }) {
    if (!one('SELECT 1 AS yes FROM messages WHERE msg_id = ? AND from_me = ?', id, key.fromMe ? 0 : 1)) return;
    const { chat, author } = partiesOf(sock, key);
    if (author.length) transaction(() => compteurs.react(q, { id, chat: pair(chat)[0], author: pair(author)[0], fromMe: key.fromMe, text, at: Math.min(toNumber(messageTimestamp) * 1000 || Date.now(), Date.now()) }));
}

// L'historique que WhatsApp donne à la liaison, en plusieurs morceaux. Seulement compté : aucun texte n'en est gardé.
const HISTORY_SLICE = 500;
async function handleHistory(sock, { messages }) {
    for (let from = 0; from < (messages || []).length; from += HISTORY_SLICE) {
        if (from) await new Promise(setImmediate); // le bot répond pendant ce temps
        await attempt(() => transaction(() => {
            for (const message of messages.slice(from, from + HISTORY_SLICE)) {
                const key = message?.key;
                const time = toNumber(message?.messageTimestamp) * 1000;
                if (!message?.message || !time || time > Date.now() || !isArchived(sock, key)) continue;
                const { content, association, wrappers } = unwrap(message.message);
                if (content?.protocolMessage || isOtherVersion(association) || wrappers.some((wrapper) => GROUP_STATUS.includes(wrapper))) continue;
                const described = describeContent(message.message);
                if (!described || described.type === 'album' || (described.type === 'unknown' && !described.text)) continue;
                // dans le doute (ordinateur, ou bot d'avant sa marque), un message de moi n'est pas compté
                if (isCommand(described.text) || isBots(key.id) || (key.fromMe && isUnsure(key.id))) continue;
                const parties = partiesOf(sock, { ...key, participant: key.participant || message.participant });
                if (!parties.author.length) continue;
                const quoted = Object.values(content || {}).find((value) => value?.contextInfo?.stanzaId)?.contextInfo;
                compteurs.keepOld(q, {
                    id: key.id, chat: pair(parties.chat)[0], author: pair(parties.author)[0], fromMe: key.fromMe, time, type: described.type,
                    seconds: toNumber(described.extra?.seconds), text: described.text, toMe: ownIds(sock).includes(normalizeJid(quoted?.participant))
                });
            }
            compteurs.setMeta(q, 'history_at', Date.now());
        }));
    }
}

// Une discussion de l'historique à la fois ; appelé par l'horloge, et avant de lire des chiffres (force)
async function countHistory(force = false) {
    while (transaction(() => compteurs.fold(q, { force }))) await new Promise(setImmediate);
}

// Les chiffres, à jour : historique compté, et chaque personne sous un seul identifiant
async function numbers(sock) {
    await countHistory(true);
    for (const lid of compteurs.lids(q)) {
        const [pn, other] = pair(await identitiesOf(sock, [lid]));
        if (other) transaction(() => compteurs.learn(q, other, pn));
    }
    return q;
}

// Renvoie les nouvelles versions à annoncer
async function handleUpdate(sock, updates) {
    const versions = [];
    for (const { key, update } of updates || []) {
        const content = update?.message?.editedMessage?.message;
        if (!content || !isArchived(sock, key)) continue;
        const at = toNumber(update.messageTimestamp) * 1000 || Date.now();
        const version = await attempt(() => recordEdit(sock, key, content, at));
        if (version) versions.push(version);
    }
    return versions;
}

async function attempt(task) {
    try {
        return await task();
    } catch (error) {
        return safely(() => { throw error; });
    }
}

// ---------------------------------------------------------------------------
// Durée, compte, effacement
// ---------------------------------------------------------------------------

function days() {
    const saved = jsonFile.read(settingsFile(), {}).days;
    return CHOICES.includes(saved) ? saved : DEFAULT_DAYS;
}
const oldest = (count = days()) => Date.now() - count * DAY;

const countOlder = (count) => one('SELECT COUNT(*) AS n FROM messages WHERE time < ?', oldest(count)).n;

function setDays(count) {
    jsonFile.write(settingsFile(), { days: count });
    purge();
}

function purge() {
    run('DELETE FROM departures WHERE time < ?', oldest());
    run('DELETE FROM group_changes WHERE time < ?', oldest());
    run('DELETE FROM seen WHERE time < ?', oldest());
    compteurs.purge(q, oldest());
    for (const table of ['my_statuses', 'status_views', 'status_likes']) run(`DELETE FROM ${table} WHERE time < ?`, oldest(VIEW_DAYS));
    if (!run('DELETE FROM messages WHERE time < ?', oldest()).changes) return;
    use((db) => db.exec('PRAGMA wal_checkpoint(TRUNCATE)')); // le journal contient encore l'ancien texte
}

function stats() {
    const row = one(`SELECT COUNT(*) AS messages, COALESCE(SUM(edited), 0) AS edited, COUNT(deleted_at) AS deleted
        FROM messages WHERE time >= ?`, oldest());
    return { ...row, counters: one('SELECT COUNT(*) AS n FROM counters').n, since: Number(one('SELECT value FROM meta WHERE key = \'since\'').value), days: days() };
}

// ---------------------------------------------------------------------------
// Lecture
// ---------------------------------------------------------------------------

// De la première à la dernière ; vide si le message n'a jamais été modifié
const versionsOf = (message) => all('SELECT id, at, text FROM versions WHERE message = ? ORDER BY at, id', message);

// who : { ids } l'auteur ; place : { ids } la discussion (une personne : notre discussion privée) ; mine : écrits par moi ;
// period : { from, to } ; types : ['image'...] ; edited : modifiés. Absent : pas de limite.
const CHANGED = '(SELECT MAX(at) FROM versions WHERE message = messages.id)';
function conditions({ who, place, mine, period, types, edited }) {
    const where = ['time >= ?'];
    const values = [oldest()];
    const add = (sql, ...list) => { where.push(sql); values.push(...list); };
    const list = (ids) => [JSON.stringify(ids), JSON.stringify(ids)];
    const among = (column) => `(${column} IN (SELECT value FROM json_each(?)) OR ${column}_alt IN (SELECT value FROM json_each(?)))`;
    if (who) add(among('author'), ...list(who.ids));
    if (place) add(among('chat'), ...list(place.ids));
    if (mine) add('from_me = 1');
    if (types) add('type IN (SELECT value FROM json_each(?))', JSON.stringify(types));
    if (edited) add('edited = 1');
    const date = edited ? CHANGED : 'time'; // pour un message modifié, la date qui compte est celle du changement
    if (period) add(`${date} >= ?`, period.from);
    if (period?.to) add(`${date} < ?`, period.to);
    return { where: where.join(' AND '), values, date };
}

// Du plus récent au plus ancien
function select(filter) {
    const { where, values, date } = conditions(filter);
    return all(`SELECT * FROM messages WHERE ${where} ORDER BY ${date} DESC, id DESC`, ...values);
}

// Ce que quelqu'un a supprimé (son message ou, admin, celui d'un autre) ou modifié. changed : quand.
// Sans who ni mine : tout le monde sauf moi.
function changes({ who, mine, place, period }) {
    const ids = who && JSON.stringify(who.ids);
    const is = (column) => `(${column} IN (SELECT value FROM json_each(?)) OR ${column}_alt IN (SELECT value FROM json_each(?)))`;
    const { where, values } = conditions({ place });
    const by = who ? `(deleted_at IS NOT NULL AND ${is('deleted_by')}) OR (edited = 1 AND ${is('author')})`
        : `(deleted_at IS NOT NULL OR edited = 1) AND from_me = ${mine ? 1 : 0}`;
    return all(`SELECT * FROM (SELECT *, MAX(COALESCE(deleted_at, 0), COALESCE(${CHANGED}, 0)) AS changed FROM messages WHERE ${where} AND (${by}))
        WHERE changed >= ? AND changed < ? ORDER BY changed DESC, id DESC`,
    ...values, ...(who ? [ids, ids, ids, ids] : []), period?.from ?? 0, period?.to ?? Number.MAX_SAFE_INTEGER);
}

const departures = ({ from, to }) => all('SELECT * FROM departures WHERE time >= ? AND time < ? ORDER BY time', from, to ?? Number.MAX_SAFE_INTEGER);

// Pour commands/sorties.js : départs et changements, du plus récent au plus ancien. chats : un groupe, sinon tous.
const moves = ({ chats, from, to }) => all(`SELECT 'left' AS kind, msg_id, chat, person, person_alt, by, by_alt, NULL AS detail, time FROM departures
    UNION ALL SELECT kind, msg_id, chat, person, person_alt, by, by_alt, detail, time FROM group_changes ORDER BY time DESC`)
    .filter((row) => row.time >= (from ?? 0) && row.time < (to ?? Infinity) && (!chats || chats.includes(row.chat)));

// Ce qu'on m'a adressé dans un groupe : on me cite, ou on répond à l'un de mes messages
function forMe(sock, { from, to }) {
    const me = ownIds(sock).map((id) => id.split('@')[0]);
    return all(`SELECT * FROM messages WHERE time >= ? AND time < ? AND from_me = 0 AND chat LIKE '%@g.us' AND (text LIKE '%@%'
        OR reply_to IN (SELECT msg_id FROM messages WHERE from_me = 1)) ORDER BY time DESC, id DESC`, from, to ?? Number.MAX_SAFE_INTEGER)
        .filter((row) => me.some((id) => new RegExp(`@${id}(?!\\d)`).test(row.text)) || (row.reply_to && one('SELECT 1 AS yes FROM messages WHERE msg_id = ? AND from_me = 1', row.reply_to)));
}

const viewOnces = ({ from, to }) => all('SELECT * FROM messages WHERE once = 1 AND from_me = 0 AND time >= ? AND time < ? ORDER BY time DESC, id DESC', from, to ?? Number.MAX_SAFE_INTEGER);

// Pour commands/fans.js : mes statuts des 30 derniers jours, du plus récent au plus ancien, et leurs vues dans l'ordre.
// heard : WhatsApp a envoyé au moins un accusé pour ce statut.
function myStatuses() {
    const views = Map.groupBy(all('SELECT * FROM status_views WHERE time >= ? ORDER BY time', oldest(VIEW_DAYS)), (row) => row.msg_id);
    return all('SELECT * FROM my_statuses WHERE time >= ? ORDER BY time DESC', oldest(VIEW_DAYS)).map((row) => {
        const list = views.get(row.msg_id) || [];
        return { id: row.msg_id, type: row.type, byBot: !!row.by_bot, limited: !!row.limited, time: row.time, heard: list.length > 0, views: list.filter(({ person }) => person) };
    });
}

// Combien de réponses et de réactions à ces statuts. Les réponses : des messages privés encore gardés.
function statusEchoes(ids) {
    const list = JSON.stringify(ids), IN = 'IN (SELECT value FROM json_each(?))';
    return {
        replies: one(`SELECT COUNT(*) AS n FROM messages WHERE from_me = 0 AND reply_to ${IN}`, list).n,
        likes: one(`SELECT COUNT(*) AS n FROM status_likes WHERE msg_id ${IN}`, list).n
    };
}

// Pour commands/vu.js : les lectures d'un de mes messages, et ce qui a été écrit après lui dans la discussion
const mineById = (id) => one('SELECT * FROM messages WHERE msg_id = ? AND from_me = 1', id);
const seenOf = ({ msg_id: id }) => all('SELECT * FROM seen WHERE msg_id = ? ORDER BY COALESCE(read_at, reacted_at)', id);
const writersAfter = ({ chat, chat_alt: alt, time }) => all('SELECT DISTINCT author, author_alt FROM messages WHERE (chat IN (?1, ?2) OR chat_alt IN (?1, ?2)) AND from_me = 0 AND time >= ?3', chat, alt, time);
const nameSeen = (ids) => one(`SELECT name FROM messages WHERE name IS NOT NULL AND (author IN (SELECT value FROM json_each(?1)) OR author_alt IN (SELECT value FROM json_each(?1)))
    ORDER BY id DESC LIMIT 1`, JSON.stringify(ids))?.name || null;
const metaTime = (key) => Number(one('SELECT value FROM meta WHERE key = ?', key).value);

// Ceux avec qui j'échange le plus en privé, depuis 30 jours
const closest = (count) => all(`SELECT chat, SUM(n) AS total FROM counters WHERE chat NOT LIKE '%@g.us' AND day >= ? GROUP BY chat ORDER BY total DESC LIMIT ?`,
    new Date(Date.now() - 30 * DAY).toISOString().slice(0, 10), count).map(({ chat }) => chat);

// Pour lib/recherche.js : une part de messages, après le numéro « after »
function texts(filter, after, limit) {
    const { where, values } = conditions(filter);
    return all(`SELECT id, time, text, edited FROM messages WHERE ${where} AND id < ? ORDER BY id DESC LIMIT ?`, ...values, after ?? Number.MAX_SAFE_INTEGER, limit);
}

// Les fichiers de l'archive, ceux mis de côté compris
const files = () => fs.readdirSync(path.dirname(fileOf())).filter((name) => name.startsWith('archive.db'));

// Efface les fichiers, puis repart d'une base vide. Lève une erreur s'il en reste.
function erase() {
    close();
    for (const name of files()) fs.rmSync(account.dataPath(name), { force: true });
    if (files().length) throw new Error('l\'archive est encore sur le disque');
    open().close();
}

setInterval(() => account.forEach(() => safely(purge)), 3600 * 1000).unref();

module.exports = {
    CHOICES, DAY, handleUpsert, handleUpdate, handleReceipts, handleHistory, countHistory, numbers, start: () => safely(purge), close,
    days, setDays, countOlder, oldest, stats, erase, reasonOf, all, one, run, versionsOf, select, changes, texts, departures, moves, forMe, mineById, myStatuses, statusEchoes, seenOf, writersAfter, nameSeen, metaTime, viewOnces, closest
};
