// Les compteurs par contact (lib/compteurs.js, lot 4.0) : des chiffres, jamais le contenu. Réponses, rires, réactions, emojis, jours
// partagés, historique donné à la liaison, archive plus ancienne, deux utilisateurs, redémarrage.
//
//   node tests/compteurs.test.js            tout
//   node tests/compteurs.test.js rires      les essais dont le nom contient ce mot
const path = require('path');
const { A, B, pn, SELF, GROUP, AWA, GODWIN, PAUL, LIDS, inGroup } = require('./banc');
const { says, asks, run, onDisk } = require('./lot2');
const { people } = require('./statuts');

const lib = (name) => require(path.join(process.cwd(), 'lib', name));
// Les chiffres du compte, lus comme le font les commandes
const read = async (t, task, number = A) => t.account.run(t.account.get(number), async () => task(await lib('archive').numbers(t.fakeSocket()), lib('compteurs')));
const ALL = ['2000-01-01', '2100-01-01'];
const react = (t, text, id, who, chat = who) => t.receive({ reactionMessage: { key: { id, remoteJid: chat, fromMe: false }, text } }, chat === who ? { chat, ...(who === SELF && { fromMe: true }) } : { chat, participant: who });
const equal = (got, want, what) => { const [a, b] = [got, want].map((x) => JSON.stringify(x)); return a === b || `${what} : ${a}, attendu ${b}`; };
const old = (id, chat, text, time, { me = false, participant, message, reactions } = {}) => ({ key: { id, remoteJid: chat, fromMe: me, ...(participant && { participant }) }, message: message || { conversation: text }, messageTimestamp: Math.floor(time / 1000), ...(reactions && { reactions }) });
const HOUR = 3600000, DAY = 24 * HOUR;

const TESTS = [
    {
        name: 'réponses, discussions lancées et rires : seulement en privé, une pause de 6 heures en relance une ; gardés après un redémarrage',
        lives: [async (t) => {
            await people(t);
            await says(t, 'coucou', AWA);
            t.advance(10);
            await t.mine('salut 😂', AWA);              // ma réponse : 10 minutes, et un rire
            await t.mine('mdr mdr', AWA);               // la suite de ma réponse : ni réponse ni rire de plus
            t.advance(4);
            await says(t, 'ptdr 😂😂', AWA);            // sa réponse : 4 minutes, un rire
            t.advance(7 * 60);
            await t.mine('tu es là ?', AWA);            // je relance
            await t.mine('.ping', AWA);                 // une commande n'est pas une conversation
            return true;
        }, async (t) => read(t, (q, c) => {
            const { me, them } = c.between(q, AWA, ...ALL);
            const pick = ({ n, starts, replies, replyMs, laughs }) => [n, starts, replies, Math.round(replyMs / 60000), laughs];
            const one = equal([pick(me), pick(them)], [[3, 1, 1, 10, 1], [2, 0, 1, 4, 1]], 'moi, elle');
            if (one !== true) return one;
            const { n } = c.bestEmoji(q, ...ALL);
            return equal([c.bestEmoji(q, ...ALL).emoji, n, c.bestEmoji(q, ...ALL, { chat: AWA, mine: false })], ['😂', 1, { emoji: '😂', n: 1 }], 'emojis');
        })]
    },
    {
        name: 'réactions et rires dans un groupe : une fois par message, changée ou retirée, jamais celles aux messages des autres',
        lives: [async (t) => {
            await people(t);
            await t.mine('blague', GROUP, 'BLAGUE');
            await says(t, 'pas à moi', inGroup(PAUL), 'AUTRE');
            await react(t, '👍', 'BLAGUE', AWA, GROUP);
            await react(t, '😂', 'BLAGUE', AWA, GROUP);     // elle change d'avis : toujours une seule réaction, devenue un rire
            await react(t, '❤️', 'BLAGUE', GODWIN, GROUP);
            await react(t, '', 'BLAGUE', GODWIN, GROUP);    // retirée
            await react(t, '😂', 'AUTRE', AWA, GROUP);
            await t.receive({ extendedTextMessage: { text: 'mdr', contextInfo: { stanzaId: 'BLAGUE', participant: SELF, quotedMessage: { conversation: 'blague' } } } }, { ...inGroup(PAUL), id: t.id() });
            await says(t, 'mdr', inGroup(PAUL));            // à personne en particulier
            return read(t, (q, c) => equal([c.givers(q, ...ALL, 'reactions'), c.givers(q, ...ALL, 'laughs')],
                [[{ person: AWA, n: 1 }], [{ person: AWA, n: 1 }, { person: PAUL, n: 1 }]], 'réactions, rires'));
        }]
    },
    {
        name: 'une personne connue par son numéro puis par son identifiant caché : une seule ligne',
        lives: [async (t) => {
            await people(t);
            await says(t, 'un', AWA);
            await says(t, 'deux', LIDS[AWA]);
            await t.mine('trois', LIDS[AWA]);
            await t.wait(100);
            return read(t, (q, c) => equal([c.top(q, ...ALL), c.lids(q)], [[{ chat: AWA, n: 3, mine: 1 }], []], 'discussions'));
        }]
    },
    {
        name: 'historique de la liaison : compté une fois, dans l\'ordre, même reçu deux fois et après un arrêt net ; son texte n\'est nulle part',
        lives: [async (t) => {
            await people(t);
            const base = Date.now() - 3 * DAY;
            const messages = [
                old('H3', AWA, 'mdr 😂 SECRETHISTOIRE', base + 20 * 60000), old('H2', AWA, 'réponse', base + 10 * 60000, { me: true }), old('H1', AWA, 'premier', base),
                old('H4', AWA, '', base + DAY, { message: { audioMessage: { ptt: true, seconds: 40, mimetype: 'audio/ogg' } } }),
                old('G1', GROUP, 'groupe', base, { participant: PAUL }), old('C1', AWA, '.play titre', base, { me: true }),
                { key: { id: 'V', remoteJid: AWA }, messageTimestamp: 1 }, old('S', 'status@broadcast', 'statut', base, { participant: AWA })
            ];
            t.emit('messaging-history.set', { chats: [], contacts: [], messages: messages.slice(0, 5), syncType: 0 });
            t.emit('messaging-history.set', { chats: [], contacts: [], messages, syncType: 3 });
            await t.wait(200);
            await t.receive({ conversation: 'premier' }, { chat: AWA, id: 'H1' }); // renvoyé ensuite comme un message ordinaire
            return true;
        }, async (t) => {
            const found = await read(t, (q, c) => {
                const { me, them } = c.between(q, AWA, ...ALL);
                return equal([me.n, me.replies, me.replyMs / 60000, them.n, them.voiceSeconds, them.starts, them.replies, them.laughs, c.top(q, ...ALL, { groups: true }).length, c.since(q).history],
                    [1, 1, 10, 3, 40, 1, 1, 1, 1, true], 'historique');
            });
            const leaks = onDisk(t, A, 'SECRETHISTOIRE');
            return found === true ? !leaks.length || `le texte est dans ${leaks}` : found;
        }]
    },
    {
        name: 'ni bot, ni commande de personne, ni réaction, ni doublon ; la date est celle du plus ancien message compté',
        lives: [async (t) => {
            await people(t);
            t.emit('messages.upsert', { type: 'append', messages: [{ key: { remoteJid: AWA, fromMe: true, id: 'BOT1' }, message: { conversation: 'réponse du bot' }, status: 1, messageTimestamp: Math.floor(Date.now() / 1000) }] });
            await says(t, 'réponse du bot de Awa', AWA, lib('marque').newId());   // elle aussi est reliée
            await says(t, '.play titre', AWA);
            await says(t, '. menu', inGroup(PAUL));
            await t.mine('.ping', GROUP);
            await says(t, '... bon', AWA, 'M1');          // trois points : une vraie phrase
            await says(t, '... bon', AWA, 'M1');          // reçu deux fois
            await t.receive({ conversation: '... bon' }, { chat: LIDS[AWA], id: 'M1' }); // et sous son autre identifiant
            await react(t, '👍', 'M1', SELF, AWA);
            await react(t, '😂', 'M1', AWA);
            await says(t, 'oui', inGroup(PAUL));
            // écrit il y a 5 jours, reçu maintenant : compté le bon jour, et c'est lui qui donne la date
            t.emit('messages.upsert', { type: 'append', messages: [{ key: { remoteJid: AWA, fromMe: false, id: 'VIEUX' }, message: { conversation: 'ancien' }, messageTimestamp: Math.floor((Date.now() - 5 * DAY) / 1000) }] });
            await t.wait(100);
            return read(t, (q, c) => {
                const { mine, theirs } = c.totals(q, ...ALL);
                const { day, line } = lib('miroir').coverage(q, '2000-01-01');
                const wanted = c.dayOf(Date.now() - 5 * DAY);
                return equal([mine, theirs, c.oldest(q), day, line], [0, 3, wanted, wanted, `Depuis le ${lib('miroir').longDate(wanted)}`], 'comptés');
            });
        }]
    },
    {
        name: 'compte relié de nouveau 40 jours après : l\'historique redonné ne compte rien deux fois', later: 40 * 24 * 60,
        lives: [async (t) => {
            await people(t);
            const base = Date.now() - 3 * DAY;
            t.emit('messaging-history.set', { chats: [], contacts: [], syncType: 3, messages: [old('V1', AWA, 'avant', base), old('V2', AWA, 'avant', base + 1000, { me: true })] });
            await t.wait(100);
            await says(t, 'en direct', AWA, 'D1');
            await t.mine('bot mes flammes', AWA, 'DEM');
            await read(t, () => { });
            t.advance(8 * 24 * 60); // les numéros de l'historique sont oubliés
            await read(t, () => { });
            return true;
        }, async (t) => {
            await people(t);
            const now = Date.now(), base = now - 43 * DAY;
            t.emit('messaging-history.set', { chats: [], contacts: [], syncType: 3, messages: [
                old('V1', AWA, 'avant', base), old('V2', AWA, 'avant', base + 1000, { me: true }), old('D1', AWA, 'en direct', now - 40 * DAY - 60000), old('3EB0AAAAAAAAAAAAAAAAAA', AWA, 'réponse du bot', now - 40 * DAY - 90000, { me: true }),
                old('DEM', AWA, 'bot mes flammes', now - 40 * DAY - 30000, { me: true }), old('TROU', AWA, 'pendant la coupure', now - 2 * DAY)] });
            await t.wait(200);
            return read(t, (q, c) => { const { mine, theirs } = c.totals(q, ...ALL); return equal([mine, theirs], [1, 3], 'après'); });
        }]
    },
    {
        name: 'jours partagés : la suite en cours tient jusqu\'à minuit, la plus longue est retrouvée',
        lives: [async (t) => {
            await people(t);
            for (let day = 0; day < 3; day++) { await says(t, 'jour', AWA); await t.mine('jour', AWA); await says(t, 'seul', PAUL); t.advance(24 * 60); }
            return read(t, (q, c) => {
                const shared = c.sharedDays(q, ...ALL), today = c.dayOf(Date.now());
                const now = c.running(shared.get(AWA), today), later = c.running(shared.get(AWA), c.dayOf(Date.now() + DAY));
                return equal([[...shared.keys()], now, later.days, c.longest(shared.get(AWA)).days, c.longest(['2026-01-01', '2026-01-02', '2026-01-05']).days], [[AWA], { days: 3, today: false }, 0, 3, 2], 'suites');
            });
        }]
    },
    {
        name: 'une archive d\'avant ces compteurs : relue une fois, sans rien compter en double',
        lives: [async (t) => {
            await people(t);
            await says(t, 'coucou', AWA);
            t.advance(5);
            await t.mine('oui ❤️', AWA);
            await t.account.run(t.account.get(A), async () => { // comme si ces tables n'avaient jamais existé
                const { run: sql } = lib('archive');
                for (const table of ['contact_days', 'emojis', 'chat_state', 'liked', 'aliases', 'history']) sql(`DROP TABLE ${table}`);
                sql('DELETE FROM meta WHERE key = \'numbers_since\'');
            });
            return true;
        }, async (t) => read(t, (q, c) => {
            const { me, them } = c.between(q, AWA, ...ALL);
            const { at } = c.since(q);
            return at > Date.now() - DAY && at <= Date.now() && equal([me.n, me.replies, Math.round(me.replyMs / 60000), them.n, c.bestEmoji(q, ...ALL).emoji], [1, 1, 5, 1, '❤'], 'relue') || `depuis ${at}`;
        })]
    },
    {
        name: 'chiffres déjà faux avant la correction : commandes des autres et doublons retirés, une seule fois',
        lives: [async (t) => {
            await people(t);
            await says(t, 'coucou', AWA, 'M1');
            await t.mine('oui', AWA);
            await says(t, '.play titre', AWA, 'C1');
            await t.wait(100);
            await t.account.run(t.account.get(A), async () => { // comme le comptait l'ancien code
                const { run: sql } = lib('archive');
                sql('INSERT INTO messages (msg_id, chat, chat_alt, author, author_alt, from_me, time, type, text) SELECT msg_id, chat, NULL, author, NULL, from_me, time, type, text FROM messages WHERE msg_id = \'M1\'');
                sql('UPDATE counters SET n = 3 WHERE from_me = 0');
                sql('DELETE FROM counted');
                sql('DELETE FROM meta WHERE key = \'counted_once\'');
            });
            return true;
        }, ...[0, 0].map(() => async (t) => read(t, (q, c) => { const { mine, theirs } = c.totals(q, ...ALL); return equal([mine, theirs], [1, 1], 'corrigés'); }))]
    },
    {
        name: 'deux utilisateurs : chacun ses chiffres ; « efface toutes mes données » les efface', both: true,
        lives: [async (t, u) => {
            await people(t);
            await says(t, 'à moi 😂', AWA);
            await t.mine('oui', AWA);
            const other = await u.account.run(u.account.get(B), async () => lib('compteurs').top(await lib('archive').numbers(u.fakeSocket()), ...ALL));
            if (other.length) return `l'autre voit ${JSON.stringify(other)}`;
            const shown = await asks(t, '.bot qu\'est-ce que tu gardes sur moi ?');
            if (!/Des compteurs, .*Jamais ce qui est écrit/.test(shown)) return shown;
            await asks(t, '.bot efface toutes mes données');
            await asks(t, 'oui');
            return read(t, (q, c) => equal([c.top(q, ...ALL), c.bestEmoji(q, ...ALL), c.sharedDays(q, ...ALL).size], [[], null, 0], 'après effacement'));
        }]
    },
    {
        name: 'un gros historique (20 000 messages) est compté en moins de 10 secondes',
        lives: [async (t) => {
            await people(t);
            const from = Date.now() - 200 * DAY;
            const messages = Array.from({ length: 20000 }, (_, i) => old(`X${i}`, pn(`2289100${1000 + (i % 40)}`), `message ${i} 😂`, from + i * 12 * 60000, { me: i % 80 < 40 }));
            const start = process.cpuUsage(); // le temps de calcul, pas l'attente : les autres essais tournent en même temps
            t.emit('messaging-history.set', { chats: [], contacts: [], messages, syncType: 3 });
            return read(t, (q, c) => {
                const { mine, theirs } = c.totals(q, ...ALL);
                const { user, system } = process.cpuUsage(start), s = (user + system) / 1e6;
                return mine + theirs === 20000 && s < 10 || `${mine + theirs} messages en ${s.toFixed(1)} s`;
            });
        }]
    }
];

run(__filename, TESTS, []);
