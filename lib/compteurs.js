// Les compteurs par contact : des chiffres, jamais ce qui est écrit. Dans la base de lib/archive.js, qui appelle ce fichier
// à chaque message. Ils restent quand les textes s'effacent, jusqu'à « efface toutes mes données ».
//
//   counters      messages et durée, par jour, heure, discussion, auteur et type
//   contact_days  par jour (de 5 h à 5 h : la nuit appartient à la veille), discussion et auteur : premier et dernier message,
//                 discussions lancées, réponses et leur attente (en privé), rires et réactions à ce que l'autre a écrit
//   emojis        les miens partout, ceux de l'autre en privé ; un message compte une fois par emoji
//   chat_state    qui a écrit en dernier dans une discussion privée, et quand
//   liked         les réactions déjà comptées (30 jours) ; aliases : @lid -> numéro, une seule ligne par personne
//   status_days   combien de statuts chaque contact publie par jour (« qui publie le plus »)
//   history       l'historique donné par WhatsApp à la liaison, sans le texte, le temps de le compter dans l'ordre
//   counted       l'empreinte de chaque message déjà compté, gardée pour toujours : jamais compté deux fois, même relié de nouveau
//
// Jamais comptés : les messages du bot, les commandes de n'importe qui, les réactions (à part), les doublons.
//
// Heures en GMT. Une réponse après plus de 6 heures n'en est plus une : c'est une discussion relancée.
const crypto = require('crypto');
const { isBots, isCommand } = require('./marque');

const DAY = 24 * 3600 * 1000;
const PAUSE = 6 * 3600 * 1000;
const MORNING = 5 * 3600 * 1000;
const SETTLED = 3 * 60 * 1000;    // l'historique arrive en plusieurs morceaux : attendre le dernier

const SCHEMA = `
CREATE TABLE IF NOT EXISTS contact_days (
    day TEXT NOT NULL, chat TEXT NOT NULL, author TEXT NOT NULL, from_me INTEGER NOT NULL, first_at INTEGER, last_at INTEGER,
    starts INTEGER NOT NULL DEFAULT 0, replies INTEGER NOT NULL DEFAULT 0, reply_ms INTEGER NOT NULL DEFAULT 0,
    laughs INTEGER NOT NULL DEFAULT 0, reactions INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, chat, author)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS emojis (
    month TEXT NOT NULL, chat TEXT NOT NULL, from_me INTEGER NOT NULL, emoji TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (month, chat, from_me, emoji)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS chat_state (chat TEXT PRIMARY KEY, last_at INTEGER NOT NULL, last_from_me INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS liked (msg_id TEXT NOT NULL, person TEXT NOT NULL, at INTEGER NOT NULL, laugh INTEGER NOT NULL, PRIMARY KEY (msg_id, person)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS aliases (lid TEXT PRIMARY KEY, pn TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS status_days (day TEXT NOT NULL, author TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, author)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS counted (print INTEGER PRIMARY KEY);
CREATE TABLE IF NOT EXISTS history (
    chat TEXT NOT NULL, msg_id TEXT NOT NULL, author TEXT NOT NULL, from_me INTEGER NOT NULL, time INTEGER NOT NULL, type TEXT NOT NULL,
    seconds INTEGER NOT NULL, laugh INTEGER NOT NULL, to_me INTEGER NOT NULL, emojis TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (chat, msg_id)
) WITHOUT ROWID;`;

const isGroup = (chat) => chat.endsWith('@g.us');
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const lifeDay = (ms) => dayOf(ms - MORNING); // 2 h du matin : encore la veille

const LAUGH = /[😂🤣😹]|(?<![\p{L}])(?:mdr+|lol+|p?tdr+|mort(?:e)? de rire|h?(?:ha){2,}h?|(?:hi){2,}|(?:h[eé]){3,}|kiak+(?:iak)*|wkwk\w*)(?![\p{L}])/iu;
const isLaugh = (text) => LAUGH.test(text || '');
// 👍🏽 et 👍 : le même. Un emoji répété dans un message compte une fois.
const emojisIn = (text) => [...new Set((String(text || '').match(/\p{RGI_Emoji}/gv) || []).map((one) => one.replace(/[\p{Emoji_Modifier}\uFE0F]/gu, '')))].filter((one) => /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(one)).slice(0, 10);

// ---------------------------------------------------------------------------
// Écrire. q : { all, one, run } de la base en cours (lib/archive.js)
// ---------------------------------------------------------------------------

const canon = (q, id) => (id?.endsWith('@lid') && q.one('SELECT pn FROM aliases WHERE lid = ?', id)?.pn) || id;

// Vrai la première fois seulement. En privé, la discussion n'entre pas dans l'empreinte : numéro ou @lid, c'est le même message.
const printOf = ({ id, chat, fromMe }) => crypto.createHash('sha1').update(`${isGroup(chat) ? chat : ''}|${fromMe ? 1 : 0}|${id}`).digest().readUIntBE(0, 6);
const firstTime = (q, message) => q.run('INSERT OR IGNORE INTO counted VALUES (?)', printOf(message)).changes > 0;

function bump(q, { day, chat, author, fromMe }, { time = null, start = 0, reply = null, laugh = 0, reaction = 0 }) {
    q.run(`INSERT INTO contact_days VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6, ?7, ?8, ?9, ?10) ON CONFLICT DO UPDATE SET
        first_at = MIN(COALESCE(first_at, excluded.first_at), COALESCE(excluded.first_at, first_at)), last_at = MAX(COALESCE(last_at, excluded.last_at), COALESCE(excluded.last_at, last_at)),
        starts = starts + excluded.starts, replies = replies + excluded.replies, reply_ms = reply_ms + excluded.reply_ms,
        laughs = MAX(0, laughs + excluded.laughs), reactions = MAX(0, reactions + excluded.reactions)`,
    day, chat, author, fromMe ? 1 : 0, time, start, reply === null ? 0 : 1, reply ?? 0, laugh, reaction);
}

// Un message de plus : { chat, author, fromMe, time, type, seconds, laugh, emojis, toMe }. volume : false, déjà dans « counters ».
function add(q, message, { volume = true } = {}) {
    const { fromMe, time, type, seconds = 0, laugh, emojis = [], toMe } = message;
    const chat = canon(q, message.chat), author = canon(q, message.author);
    const day = dayOf(time);
    if (volume) {
        q.run('INSERT INTO counters VALUES (?, ?, ?, ?, ?, ?, 1, ?) ON CONFLICT DO UPDATE SET n = n + 1, seconds = seconds + excluded.seconds',
            day, new Date(time).getUTCHours(), chat, author, fromMe ? 1 : 0, type, seconds);
    }
    const more = { time, laugh: 0, start: 0, reply: null };
    if (isGroup(chat)) more.laugh = laugh && toMe && !fromMe ? 1 : 0;
    else {
        const state = q.one('SELECT last_at, last_from_me FROM chat_state WHERE chat = ?', chat);
        const gap = state ? time - state.last_at : null; // null : rien avant, donc rien à dire ; négatif : arrivé en retard
        if (gap >= 0) {
            const answers = gap !== null && !!state.last_from_me !== !!fromMe && gap <= PAUSE;
            if (gap > PAUSE) more.start = 1;
            if (answers) more.reply = gap;
            if (answers && laugh) more.laugh = 1;
            q.run('INSERT INTO chat_state VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET last_at = excluded.last_at, last_from_me = excluded.last_from_me', chat, time, fromMe ? 1 : 0);
        }
    }
    bump(q, { day: lifeDay(time), chat, author, fromMe }, more);
    if (fromMe || !isGroup(chat)) {
        for (const emoji of emojis) q.run('INSERT INTO emojis VALUES (?, ?, ?, ?, 1) ON CONFLICT DO UPDATE SET n = n + 1', day.slice(0, 7), chat, fromMe ? 1 : 0, emoji);
    }
}

// Un contact publie un statut : compté, jamais gardé ici
function published(q, { id, author, time }) {
    if (!firstTime(q, { id, chat: 'status', fromMe: false })) return;
    q.run('INSERT INTO status_days VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET n = n + 1', dayOf(time), canon(q, author));
}

// Quelqu'un réagit à mon message, ou moi au sien. Une seule fois par message ; text vide : réaction retirée.
function react(q, { id, chat, author, fromMe, text, at }) {
    [chat, author] = [canon(q, chat), canon(q, author)];
    const before = q.one('SELECT at, laugh FROM liked WHERE msg_id = ? AND person = ?', id, author);
    const laugh = isLaugh(text) ? 1 : 0;
    const count = (time, sign, funny) => bump(q, { day: lifeDay(time), chat, author, fromMe }, { reaction: sign, laugh: sign * funny });
    if (before) {
        q.run('DELETE FROM liked WHERE msg_id = ? AND person = ?', id, author);
        count(before.at, -1, before.laugh);
    }
    if (!text) return;
    q.run('INSERT INTO liked VALUES (?, ?, ?, ?)', id, author, at, laugh);
    count(at, 1, laugh);
}

// Le numéro d'un @lid vient d'être appris : ses compteurs rejoignent ceux du numéro
function learn(q, lid, pn) {
    if (!lid?.endsWith('@lid') || !pn?.endsWith('@s.whatsapp.net') || q.one('SELECT 1 AS yes FROM aliases WHERE lid = ?', lid)) return;
    q.run('INSERT INTO aliases VALUES (?, ?)', lid, pn);
    const as = (column) => `CASE ${column} WHEN ?1 THEN ?2 ELSE ${column} END`;
    const either = 'FROM $ WHERE (chat = ?1 OR author = ?1)';
    q.run(`INSERT INTO counters SELECT day, hour, ${as('chat')}, ${as('author')}, from_me, type, n, seconds ${either.replace('$', 'counters')}
        ON CONFLICT DO UPDATE SET n = n + excluded.n, seconds = seconds + excluded.seconds`, lid, pn);
    q.run('DELETE FROM counters WHERE chat = ?1 OR author = ?1', lid);
    q.run(`INSERT INTO contact_days SELECT day, ${as('chat')}, ${as('author')}, from_me, first_at, last_at, starts, replies, reply_ms, laughs, reactions ${either.replace('$', 'contact_days')}
        ON CONFLICT DO UPDATE SET first_at = MIN(COALESCE(first_at, excluded.first_at), COALESCE(excluded.first_at, first_at)), last_at = MAX(COALESCE(last_at, excluded.last_at), COALESCE(excluded.last_at, last_at)),
        starts = starts + excluded.starts, replies = replies + excluded.replies, reply_ms = reply_ms + excluded.reply_ms, laughs = laughs + excluded.laughs, reactions = reactions + excluded.reactions`, lid, pn);
    q.run('DELETE FROM contact_days WHERE chat = ?1 OR author = ?1', lid);
    q.run(`INSERT INTO emojis SELECT month, ?2, from_me, emoji, n FROM emojis WHERE chat = ?1 ON CONFLICT DO UPDATE SET n = n + excluded.n`, lid, pn);
    q.run('DELETE FROM emojis WHERE chat = ?1', lid);
    q.run(`INSERT INTO chat_state SELECT ?2, last_at, last_from_me FROM chat_state WHERE chat = ?1
        ON CONFLICT DO UPDATE SET last_from_me = CASE WHEN excluded.last_at > last_at THEN excluded.last_from_me ELSE last_from_me END, last_at = MAX(last_at, excluded.last_at)`, lid, pn);
    q.run('DELETE FROM chat_state WHERE chat = ?1', lid);
    q.run('INSERT INTO status_days SELECT day, ?2, n FROM status_days WHERE author = ?1 ON CONFLICT DO UPDATE SET n = n + excluded.n', lid, pn);
    q.run('DELETE FROM status_days WHERE author = ?1', lid);
}

// ---------------------------------------------------------------------------
// Avant ces compteurs : les textes encore dans l'archive, puis l'historique de la liaison
// ---------------------------------------------------------------------------

const meta = (q, key) => { const row = q.one('SELECT value FROM meta WHERE key = ?', key); return row ? Number(row.value) : null; };
const setMeta = (q, key, value) => q.run('INSERT INTO meta VALUES (?, ?) ON CONFLICT DO UPDATE SET value = excluded.value', key, String(value));

// Une seule fois, à la première ouverture. numbers_since : depuis quand tout est compté.
function begin(q, now = Date.now()) {
    if (meta(q, 'numbers_since') !== null) return;
    const rows = q.all('SELECT chat, chat_alt, author, author_alt, from_me, time, type, text, reply_to FROM messages ORDER BY time, id');
    const mine = new Set(q.all('SELECT msg_id FROM messages WHERE from_me = 1').map((row) => row.msg_id));
    for (const row of rows) {
        if (isCommand(row.text)) continue;
        learn(q, [row.chat, row.chat_alt].find((id) => id?.endsWith('@lid')), [row.chat, row.chat_alt].find((id) => id?.endsWith('@s.whatsapp.net')));
        learn(q, [row.author, row.author_alt].find((id) => id?.endsWith('@lid')), [row.author, row.author_alt].find((id) => id?.endsWith('@s.whatsapp.net')));
        add(q, { chat: row.chat, author: row.author, fromMe: row.from_me, time: row.time, type: row.type, laugh: isLaugh(row.text), emojis: emojisIn(row.text), toMe: mine.has(row.reply_to) }, { volume: false });
    }
    const since = meta(q, 'since') ?? now;
    // des textes déjà effacés n'ont pas pu être relus : ne compter qu'à partir du plus ancien qui reste
    const older = q.one('SELECT MIN(day) AS day FROM counters')?.day;
    const missing = older && (!rows.length || older < dayOf(rows[0].time));
    setMeta(q, 'numbers_since', missing ? rows[0]?.time ?? now : since);
}

// Une seule fois : ce qui est déjà compté reçoit son empreinte, et ce qui n'aurait jamais dû l'être (commandes des autres,
// doublons) est retiré des compteurs.
function tidy(q) {
    if (meta(q, 'counted_once') !== null) return;
    const rows = q.all('SELECT msg_id AS id, chat, author, from_me AS fromMe, time, type, text FROM messages ORDER BY id');
    for (const row of rows) {
        if (firstTime(q, row) && !isCommand(row.text)) continue;
        const [chat, author, date] = [canon(q, row.chat), canon(q, row.author), new Date(row.time)];
        q.run('UPDATE counters SET n = n - 1 WHERE day = ? AND hour = ? AND chat = ? AND author = ? AND type = ?', dayOf(row.time), date.getUTCHours(), chat, author, row.type);
        for (const emoji of emojisIn(row.text)) q.run('UPDATE emojis SET n = n - 1 WHERE month = ? AND chat = ? AND from_me = ? AND emoji = ?', dayOf(row.time).slice(0, 7), chat, row.fromMe, emoji);
    }
    q.run('DELETE FROM counters WHERE n <= 0');
    q.run('DELETE FROM emojis WHERE n <= 0');
    for (const row of q.all('SELECT msg_id AS id, chat, from_me AS fromMe FROM history')) firstTime(q, row);
    q.run('DELETE FROM history WHERE done = 1');
    setMeta(q, 'counted_once', 1);
}

// Un message de l'historique, gardé sans son texte. Renvoie false s'il est déjà connu.
function keepOld(q, { id, chat, author, fromMe, time, type, seconds, text, toMe }) {
    [chat, author] = [canon(q, chat), canon(q, author)];
    if (!firstTime(q, { id, chat, fromMe })) return false;
    return !!q.run('INSERT OR IGNORE INTO history (chat, msg_id, author, from_me, time, type, seconds, laugh, to_me, emojis) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        chat, id, author, fromMe ? 1 : 0, time, type, seconds, isLaugh(text) ? 1 : 0, toMe ? 1 : 0, emojisIn(text).join(' ')).changes;
}

// Compte l'historique, une discussion à la fois et dans l'ordre. force : sans attendre le dernier morceau. Renvoie s'il en reste.
function fold(q, { force = false, now = Date.now() } = {}) {
    const last = meta(q, 'history_at');
    if (last === null || (!force && now - last < SETTLED)) return false;
    const next = q.one('SELECT chat FROM history WHERE done = 0 LIMIT 1');
    if (!next) return false;
    const rows = q.all('SELECT * FROM history WHERE chat = ? AND done = 0 ORDER BY time, msg_id', next.chat);
    const chat = canon(q, next.chat);
    const live = q.one('SELECT last_at, last_from_me FROM chat_state WHERE chat = ?', chat);
    q.run('DELETE FROM chat_state WHERE chat = ?', chat);
    for (const row of rows) add(q, { chat: row.chat, author: row.author, fromMe: row.from_me, time: row.time, type: row.type, seconds: row.seconds, laugh: row.laugh, emojis: row.emojis.split(' ').filter(Boolean), toMe: row.to_me });
    if (live) q.run('INSERT INTO chat_state VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET last_from_me = CASE WHEN excluded.last_at >= last_at THEN excluded.last_from_me ELSE last_from_me END, last_at = MAX(last_at, excluded.last_at)', chat, live.last_at, live.last_from_me);
    q.run('DELETE FROM history WHERE chat = ? AND done = 0', next.chat);
    setMeta(q, 'history_counted', 1);
    return !!q.one('SELECT 1 AS yes FROM history WHERE done = 0 LIMIT 1');
}

const purge = (q, before) => q.run('DELETE FROM liked WHERE at < ?', before);

// ---------------------------------------------------------------------------
// Lire. from, to : des jours AAAA-MM-JJ, compris
// ---------------------------------------------------------------------------

// { at, history } : depuis quand tout est compté ; history : avant, seulement ce que WhatsApp a donné à la liaison
const since = (q) => ({ at: meta(q, 'numbers_since'), history: meta(q, 'history_counted') !== null });
// Le jour du plus ancien message compté ; null : aucun
const oldest = (q, from = '0000', to = '9999') => q.one('SELECT MIN(day) AS day FROM counters WHERE day >= ? AND day <= ?', from, to).day;

const PRIVATE = 'chat NOT LIKE \'%@g.us\'';
const IN = 'day >= ? AND day <= ?';

function totals(q, from, to) {
    const one = (sql) => q.one(sql, from, to);
    return {
        ...one(`SELECT COALESCE(SUM(n * from_me), 0) AS mine, COALESCE(SUM(n * (1 - from_me)), 0) AS theirs, COUNT(DISTINCT CASE WHEN from_me THEN day END) AS days,
            COALESCE(SUM(CASE WHEN from_me AND type = 'voice' THEN n END), 0) AS voices, COALESCE(SUM(CASE WHEN from_me AND type = 'voice' THEN seconds END), 0) AS voiceSeconds,
            COALESCE(SUM(CASE WHEN from_me AND type = 'sticker' THEN n END), 0) AS stickers, COALESCE(SUM(CASE WHEN from_me AND (hour >= 22 OR hour < 5) THEN n END), 0) AS night,
            COUNT(DISTINCT CASE WHEN ${PRIVATE} THEN chat END) AS people, MIN(day) AS firstDay, MIN(CASE WHEN from_me THEN day END) AS myFirstDay FROM counters WHERE ${IN}`),
        ...one(`SELECT COALESCE(SUM(CASE WHEN from_me THEN replies END), 0) AS replies, COALESCE(SUM(CASE WHEN from_me THEN reply_ms END), 0) AS replyMs,
            COALESCE(SUM(CASE WHEN NOT from_me THEN laughs END), 0) AS laughs FROM contact_days WHERE ${IN}`)
    };
}
// Discussions privées, ou groupes, de la plus active à la moins active
// byMine : d'abord là où J'ÉCRIS le plus (un groupe très bavard où je me tais n'est pas « mon » groupe)
const top = (q, from, to, { groups = false, limit = 5, byMine = false } = {}) => q.all(`SELECT chat, SUM(n) AS n, SUM(n * from_me) AS mine FROM counters WHERE ${IN} AND ${groups ? 'chat LIKE \'%@g.us\'' : PRIVATE} GROUP BY chat ORDER BY ${byMine ? 'mine DESC, ' : ''}n DESC, chat LIMIT ?`, from, to, limit);
const hours = (q, from, to, chat = null) => {
    const list = Array(24).fill(0);
    for (const { hour, n } of q.all(`SELECT hour, SUM(n) AS n FROM counters WHERE ${IN} AND (CASE WHEN ?3 IS NULL THEN from_me = 1 ELSE chat = ?3 END) GROUP BY hour`.replace(IN, 'day >= ?1 AND day <= ?2'), from, to, chat)) list[hour] = n;
    return list;
};
const bestEmoji = (q, from, to, { chat = null, mine = true } = {}) => q.one(`SELECT emoji, SUM(n) AS n FROM emojis WHERE month >= ?1 AND month <= ?2 AND from_me = ?3 AND (?4 IS NULL OR chat = ?4)
    GROUP BY emoji ORDER BY n DESC, emoji LIMIT 1`, from.slice(0, 7), to.slice(0, 7), mine ? 1 : 0, chat) || null;

const emojiTop = (q, from, to, limit = 5) => q.all('SELECT emoji, SUM(n) AS n FROM emojis WHERE month >= ? AND month <= ? AND from_me = 1 GROUP BY emoji ORDER BY n DESC, emoji LIMIT ?', from.slice(0, 7), to.slice(0, 7), limit);

// Les miens, dans une période trop courte pour les compteurs du mois
function weekEmojis(q, from, to, limit = 5) {
    const n = new Map();
    for (const { text } of q.all('SELECT text FROM messages WHERE from_me = 1 AND time >= ? AND time < ?', Date.parse(from), Date.parse(to) + DAY)) for (const emoji of emojisIn(text)) n.set(emoji, (n.get(emoji) || 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, limit).map(([emoji, count]) => ({ emoji, n: count }));
}
const weekEmoji = (q, from, to) => weekEmojis(q, from, to, 1)[0] || null;

// Mes messages, jour par jour : [{ day, n }]
const myDays = (q, from, to) => q.all(`SELECT day, SUM(n) AS n FROM counters WHERE ${IN} AND from_me = 1 GROUP BY day ORDER BY day`, from, to);
const groupCount = (q, from, to) => q.one(`SELECT COUNT(DISTINCT chat) AS n FROM counters WHERE ${IN} AND from_me = 1 AND chat LIKE '%@g.us'`, from, to).n;
const publishers = (q, from, to, limit = 3) => q.all(`SELECT author, SUM(n) AS n FROM status_days WHERE ${IN} GROUP BY author ORDER BY n DESC, author LIMIT ?`, from, to, limit);

// Ce que chaque personne fait avec moi, en privé : [{ chat, replies, replyMs, laughs, starts, voiceSeconds, night }]
function habits(q, from, to) {
    const heard = new Map(q.all(`SELECT chat, COALESCE(SUM(CASE WHEN type = 'voice' AND NOT from_me THEN seconds END), 0) AS voiceSeconds, COALESCE(SUM(CASE WHEN hour < 5 THEN n END), 0) AS night
        FROM counters WHERE ${IN} AND ${PRIVATE} GROUP BY chat`, from, to).map((row) => [row.chat, row]));
    return q.all(`SELECT chat, SUM(replies) AS replies, SUM(reply_ms) AS replyMs, SUM(laughs) AS laughs, SUM(starts) AS starts
        FROM contact_days WHERE ${IN} AND ${PRIVATE} AND from_me = 0 GROUP BY chat ORDER BY chat`, from, to).map((row) => ({ voiceSeconds: 0, night: 0, ...heard.get(row.chat), ...row }));
}

// Une discussion privée : { me, them } avec messages, vocaux, discussions lancées, réponses, rires
function between(q, chat, from, to) {
    const side = (mine) => ({
        ...q.one(`SELECT COALESCE(SUM(n), 0) AS n, COALESCE(SUM(CASE WHEN type = 'voice' THEN n END), 0) AS voices, COALESCE(SUM(CASE WHEN type = 'voice' THEN seconds END), 0) AS voiceSeconds
            FROM counters WHERE ${IN} AND chat = ? AND from_me = ?`, from, to, chat, mine),
        ...q.one(`SELECT COALESCE(SUM(starts), 0) AS starts, COALESCE(SUM(replies), 0) AS replies, COALESCE(SUM(reply_ms), 0) AS replyMs, COALESCE(SUM(laughs), 0) AS laughs, COALESCE(SUM(reactions), 0) AS reactions
            FROM contact_days WHERE ${IN} AND chat = ? AND from_me = ?`, from, to, chat, mine)
    });
    return { me: side(1), them: side(0), firstDay: q.one(`SELECT MIN(day) AS day FROM counters WHERE ${IN} AND chat = ?`, from, to, chat).day };
}

// Les jours où nous avons écrit tous les deux, par discussion privée : Map(chat -> [jours, dans l'ordre])
function sharedDays(q, from, to) {
    const rows = q.all(`SELECT chat, day FROM counters WHERE ${IN} AND ${PRIVATE} GROUP BY chat, day HAVING MIN(from_me) = 0 AND MAX(from_me) = 1 ORDER BY chat, day`, from, to);
    return new Map([...Map.groupBy(rows, (row) => row.chat)].map(([chat, list]) => [chat, list.map(({ day }) => day)]));
}
const before = (day, n = 1) => dayOf(Date.parse(day) - n * DAY);
// La plus longue suite de jours : { days, from, to }
function longest(days) {
    let best = { days: 0, from: null, to: null }, run = 0;
    days.forEach((day, i) => {
        run = i && days[i - 1] === before(day) ? run + 1 : 1;
        if (run > best.days) best = { days: run, from: before(day, run - 1), to: day };
    });
    return best;
}
// La suite en cours : { days, today }. today : tous les deux aujourd'hui ; sinon elle s'éteint à minuit.
function running(days, today) {
    const all = new Set(days);
    const done = all.has(today);
    let day = done ? today : before(today), count = 0;
    while (all.has(day)) { count++; day = before(day); }
    return { days: count, today: done };
}
const wroteOn = (q, chat, day) => { const row = q.one('SELECT MAX(from_me) AS me, MIN(from_me) AS them FROM counters WHERE chat = ? AND day = ?', chat, day); return { me: row.me === 1, them: row.them === 0 }; };

// Par personne, ce qu'elle m'a écrit en privé chaque jour : [{ chat, day, n }]
const received = (q, from, to) => q.all(`SELECT chat, day, SUM(n) AS n FROM counters WHERE ${IN} AND ${PRIVATE} AND from_me = 0 GROUP BY chat, day ORDER BY chat, day`, from, to);
const lastDay = (q, chat, mine) => q.one('SELECT MAX(day) AS day FROM counters WHERE chat = ? AND from_me = ?', chat, mine ? 1 : 0).day;
// Le premier (ou le dernier) message privé de chaque journée : [{ day, chat, from_me, at }]
const edges = (q, from, to, { last = false, mine }) => q.all(`SELECT day, chat, ${last ? 'MAX(last_at)' : 'MIN(first_at)'} AS at FROM contact_days WHERE ${IN} AND ${PRIVATE} AND from_me = ? AND first_at IS NOT NULL GROUP BY day`, from, to, mine ? 1 : 0);
// what : 'reactions' ou 'laughs'. mine : ceux que j'ai donnés, en privé ; sinon, par personne, partout
const givers = (q, from, to, what, { mine = false } = {}) => q.all(`SELECT ${mine ? 'chat' : 'author'} AS person, SUM(${what === 'laughs' ? 'laughs' : 'reactions'}) AS n FROM contact_days
    WHERE ${IN} AND from_me = ? ${mine ? `AND ${PRIVATE}` : ''} GROUP BY person HAVING SUM(${what === 'laughs' ? 'laughs' : 'reactions'}) > 0 ORDER BY 2 DESC, person`, from, to, mine ? 1 : 0);

const lids = (q) => q.all('SELECT DISTINCT chat AS id FROM counters WHERE chat LIKE \'%@lid\' UNION SELECT DISTINCT author FROM counters WHERE author LIKE \'%@lid\' UNION SELECT DISTINCT author FROM contact_days WHERE author LIKE \'%@lid\' UNION SELECT DISTINCT author FROM status_days WHERE author LIKE \'%@lid\'').map(({ id }) => id);

module.exports = {
    SCHEMA, SETTLED, isLaugh, emojisIn, isGroup, dayOf, lifeDay, before, canon, add, react, published, learn, begin, tidy, firstTime, keepOld, fold, setMeta, purge,
    since, oldest, totals, top, hours, bestEmoji, emojiTop, weekEmoji, weekEmojis, myDays, groupCount, publishers, habits, between, sharedDays, longest, running, wroteOn, received, lastDay, edges, givers, lids
};
