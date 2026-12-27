// « Qui a lu mon message sans répondre ? » (lot 2.4) : phrases, lectures, réponses, redémarrage, deux utilisateurs séparés.
//
//   node tests/vu.test.js            tout
//   node tests/vu.test.js groupe     les essais dont le nom contient ce mot ; DETAIL=1 : les réponses du bot
const { B, pn, SELF, GROUP, AWA, GODWIN, PAUL, LIDS, inGroup } = require('./banc');
const { says, replies, onlyMe, run } = require('./lot2');

const seen = (more) => ({ action: 'seen_show', all: undefined, refused: undefined, place: undefined, ...more });
const PHRASES = [
    ['qui a lu mon message sans répondre ?', seen()], ['ki a vu mon msg sans repondre', seen()], ['qui a lu sans me répondre', seen()], ['qui a lu mais n\'a pas répondu', seen()],
    ['qui a vu mon message et n\'a rien dit', seen()], ['qui m\'a mis en vu', seen()], ['ki ma laissé en vu', { proposed: 'seen_show' }], ['c\'est qui qui m\'a mis en vue', seen()], ['qui n\'a pas répondu à mon message', seen()],
    ['montre-moi ceux qui ont lu sans répondre', seen()], ['qui a écouté mon vocal sans répondre stp', seen()], ['qui a lu mon message sans répondre ici', seen()],
    ['qui a lu mon message sans répondre dans le groupe Famille', seen({ place: 'Famille' })], ['qui a lu mon message', seen({ all: true })], ['qui a vu ce message', seen({ all: true })],
    ['qui n\'a pas lu mon message', seen({ refused: 'unread' })], ['qui a vu mon statut', { action: 'fans_show', what: 'one' }],
    // --- pièges
    ['récupère cette vue unique', null], ['réponds à mon message', null], ['joue qui a vu', null], ['publie en statut : qui a lu mon message', null],
    ['traduis en anglais : qui a lu mon message', null], ['ignore Awa', null], ['montre-moi les messages supprimés de Awa', null], ['qui me doit quoi', { action: 'promise_list' }]
];

// ma phrase, en réponse à un de mes messages
const quote = (words, id) => ({ extendedTextMessage: { text: words, contextInfo: { stanzaId: id, participant: SELF, quotedMessage: { conversation: 'on se voit à 18h ?' } } } });
const ask = async (t, words, chat, self = SELF) => {
    const list = await replies(t, words, chat);
    if (list.length !== 1 || list[0].to !== self) return `[${list.length} réponses] ${list.map((s) => `${s.to} ${s.text}`).join(' // ')}`;
    if (/undefined|null|NaN|@lid|@s\.whatsapp|jid/i.test(list[0].text)) return `[mot technique] ${list[0].text}`;
    return list[0].text;
};
const reacts = (t, id, person, emoji) => t.receive({ reactionMessage: { key: { remoteJid: GROUP, fromMe: true, id }, text: emoji } }, inGroup(person));

const TESTS = [
    {
        name: 'groupe : ceux qui ont lu sans rien écrire ; pas celui qui a répondu, pas celui qui a réagi ; après un redémarrage aussi',
        lives: [async (t) => {
            await t.knows();
            await t.mine('on se voit à 18h ?', GROUP, 'Q1');
            await t.read('Q1', GROUP, LIDS[AWA]); // connue par son identifiant caché
            await t.read('Q1', GROUP, AWA);       // puis par son numéro : une seule personne
            await t.read('Q1', GROUP, GODWIN);
            await t.read('Q1', GROUP, PAUL);
            await t.read('Q1', GROUP, LIDS[SELF]); // un autre de mes téléphones
            await says(t, 'oui je viens', inGroup(GODWIN));
            await reacts(t, 'Q1', PAUL, '👍');
            const text = await ask(t, quote('.bot qui a lu mon message sans répondre ?', 'Q1'), GROUP);
            if (!/^👀 \*1 a lu sans répondre\*\n« on se voit à 18h \? », Groupe, le .+\n\n• Awa, lu à \d\d:\d\d\n\n2 autres ont lu puis écrit ou réagi\.\n\nCeux qui ont coupé/.test(text)) return text;
            await reacts(t, 'Q1', PAUL, ''); // réaction retirée
            return onlyMe(t);
        }, async (t) => {
            const text = await ask(t, quote('.bot qui m\'a mis en vu', 'Q1'), GROUP);
            if (!/2 ont lu sans répondre/.test(text) || !/• Awa/.test(text) || /Godwin/.test(text)) return text;
            const all = await ask(t, quote('.bot qui a lu mon message', 'Q1'), GROUP);
            return /Awa/.test(all) && /1 a lu et écrit ou réagi depuis\*\n• Godwin/.test(all) && onlyMe(t) || all;
        }]
    },
    {
        name: 'sans citer : mon dernier message ici ; personne n\'a lu ; en privé ; refus en mots simples',
        lives: [async (t) => {
            await t.knows();
            const lost = await ask(t, '.bot qui a lu sans répondre');
            if (!/^Quel message \?/.test(lost)) return lost;
            const none = await ask(t, '.bot qui a lu mon message', GROUP);
            if (!/aucun message de toi/.test(none)) return none;
            await t.mine('premier', GROUP, 'D1');
            await t.mine('le dernier', GROUP, 'D2');
            await t.read('D1', GROUP, AWA);
            const nobody = await ask(t, '.bot qui a lu sans répondre', GROUP);
            if (!/^👀 Personne ne l'a lu, d'après WhatsApp\.\n« le dernier »/.test(nobody)) return nobody;
            await t.mine('tu dors ?', AWA, 'D3');
            await t.read('D3', AWA, AWA);
            const alone = await ask(t, '.bot qui a lu sans répondre', AWA);
            if (!/1 a lu sans répondre\*\n« tu dors \? », en privé[^]*• Awa/.test(alone)) return alone;
            await says(t, 'non', AWA);
            const answered = await ask(t, '.bot qui a lu sans répondre', AWA);
            if (!/^👀 Tous ceux qui l'ont lu ont répondu/.test(answered)) return answered;
            const unread = await ask(t, '.bot qui n\'a pas lu mon message', GROUP);
            if (!/^Je ne peux pas te dire qui n'a PAS lu/.test(unread)) return unread;
            const foreign = await ask(t, quote('.bot qui a lu mon message', 'INCONNU'), GROUP);
            return /^Je n'ai pas ce message parmi les tiens/.test(foreign) && onlyMe(t) || foreign;
        }]
    },
    {
        name: 'message d\'avant cette fonction : dit que des lectures manquent ; « efface mes données » efface les lectures',
        lives: [async (t) => {
            await t.knows();
            await t.mine('vieux', GROUP, 'V1');
            await t.read('V1', GROUP, AWA);
            const { DatabaseSync } = require('node:sqlite');
            const db = new DatabaseSync(t.file('archive.db'));
            db.exec(`UPDATE meta SET value = '${Date.now() + 5000}' WHERE key = 'seen_since'`);
            const text = await ask(t, quote('.bot qui a lu mon message', 'V1'), GROUP);
            if (!/Je note les lectures depuis le .+ seulement : il en manque peut-être/.test(text)) return text;
            db.close();
            await t.ask('.bot efface toutes mes données');
            await t.ask('oui');
            const left = new DatabaseSync(t.file('archive.db'));
            const { n } = left.prepare('SELECT COUNT(*) AS n FROM seen').get();
            left.close();
            return n === 0 || `${n} lectures restent`;
        }]
    },
    {
        name: 'deux utilisateurs : les lectures de l\'un restent invisibles pour l\'autre',
        both: true,
        lives: [async (t, u) => {
            const other = pn(B);
            await t.knows();
            await u.knows();
            await t.mine('message de A', GROUP, 'X1');
            await u.receive({ conversation: 'message de A' }, { ...inGroup(SELF), id: 'X1' }); // B le reçoit
            await t.read('X1', GROUP, AWA);
            await u.receive({ conversation: 'message de B' }, { chat: GROUP, participant: other, fromMe: true, id: 'X2' });
            await u.read('X2', GROUP, GODWIN);
            const spy = await ask(u, quote('.bot qui a lu mon message', 'X1'), GROUP, other);
            if (!/^Je n'ai pas ce message parmi les tiens/.test(spy)) return `B voit : ${spy}`;
            const theirs = await ask(u, quote('.bot qui a lu mon message', 'X2'), GROUP, other);
            if (!/Godwin/.test(theirs) || /Awa|message de A/.test(theirs)) return `B voit : ${theirs}`;
            const ours = await ask(t, quote('.bot qui a lu mon message', 'X1'), GROUP);
            if (!/Awa/.test(ours) || /Godwin/.test(ours)) return `A voit : ${ours}`;
            return onlyMe(t) === true ? onlyMe(u, other) : onlyMe(t);
        }]
    }
];

run(__filename, TESTS, PHRASES);
