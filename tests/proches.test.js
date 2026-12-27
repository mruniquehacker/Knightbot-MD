// Mes proches (lots 4.6 et 4.9) : phrases, qui ne m'écrit plus, premier et dernier message, réactions et rires, redémarrage, deux utilisateurs.
//
//   node tests/proches.test.js            tout
//   node tests/proches.test.js plus       les essais dont le nom contient ce mot ; DETAIL=1 : les réponses du bot
const { B, pn, SELF, GROUP, AWA, GODWIN, PAUL } = require('./banc');
const { says, asks, onlyMe, run } = require('./lot2');
const { people, posts } = require('./statuts');

const close = (what) => ({ action: 'close_show', what });
const PHRASES = [
    ['qui ne m\'écrit plus ?', close('quiet')], ['qui m\'ecrit plu', close('quiet')], ['qui m\'a oublié', close('quiet')], ['qui a arrêté de m\'écrire', close('quiet')], ['de qui je n\'ai plus de nouvelles', close('quiet')],
    ['mon premier message du matin ?', close('first')], ['à qui j\'écris en premier le matin', close('first')], ['qui m\'écrit en premier le matin', close('firstToMe')], ['à qui je parle le plus tard ?', close('last')], ['mon dernier message du soir', close('last')],
    ['qui réagit le plus à mes messages ?', close('reactions')], ['qui réagi le plus à mes mesages', close('reactions')], ['qui rit le plus à mes blagues', close('laughs')], ['qui me fait le plus rire ?', close('funny')],
    // --- pièges
    ['qui parle le plus', { action: 'command' }], ['qui ne regarde plus mes statuts', { action: 'fans_show' }], ['qui regarde le plus mes statuts', { action: 'fans_show' }], ['joue qui ne m\'écrit plus', { action: 'play' }], ['qui écrit le plus entre Awa et moi', { action: 'bond_show' }]
];

const DAY = 24 * 60;
// avance jusqu'à cette heure (GMT) : aujourd'hui si elle n'est pas passée, sinon demain
const until = (t, hour) => { const now = new Date(Date.now()); t.advance((hour * 60 - now.getUTCHours() * 60 - now.getUTCMinutes() + DAY) % DAY + 0.05); };
const react = (t, text, id, who, chat = who) => t.receive({ reactionMessage: { key: { id, remoteJid: chat, fromMe: true }, text } }, chat === who ? { chat } : { chat, participant: who });

const TESTS = [
    {
        name: 'qui ne m\'écrit plus : trop tôt, puis la bonne personne ; rien n\'est écrit à quelqu\'un',
        lives: [async (t) => {
            await people(t);
            const early = await asks(t, '.bot qui ne m\'écrit plus ?');
            if (!/^Trop tôt pour le dire : je compte depuis le .+\. Redemande-moi après le .+\.$/.test(early)) return early;
            for (let i = 0; i < 4; i++) {
                until(t, 12);
                await says(t, 'salut', AWA);
                await says(t, 'salut', GODWIN);
                if (!i) await says(t, 'une seule fois', PAUL);
                t.advance(60);
            }
            for (let i = 0; i < 3; i++) { t.advance(6 * DAY); await says(t, 'toujours là', GODWIN); }
            const quiet = await asks(t, '.bot qui ne m\'écrit plus ?', AWA);
            return /^💤 \*Plus de message depuis 14 jours ou plus\*\n• Awa : le dernier, le \d+(?:er)? \S+ \d{4} \(avant : 4 jours avec des messages\)\n\n/.test(quiet) && !/Godwin|Paul/.test(quiet) && onlyMe(t) && !posts(t).length || quiet;
        }]
    },
    {
        name: 'premier et dernier message de la journée, dans les deux sens',
        lives: [async (t) => {
            await people(t);
            const none = await asks(t, '.bot mon premier message du matin ?');
            if (!/^Je n'ai compté aucun message privé de toi\. Depuis le /.test(none)) return none;
            for (let i = 0; i < 3; i++) {
                until(t, 7);
                await says(t, 'bonjour toi', GODWIN);
                t.advance(20);
                await t.mine('bonjour', i ? AWA : PAUL);
                until(t, 23);
                await t.mine('bonne nuit', GODWIN);
                t.advance(3 * 60); // 2 h du matin : encore la même journée
                await t.mine('tu dors ?', i ? GODWIN : AWA);
            }
            until(t, 7);
            await t.mine('déjà debout', AWA);
            const first = await asks(t, '.bot mon premier message du matin ?');
            if (!/^🌅 .+\n• Awa : 3 jours sur 4\n• Paul\D* : 1 jour sur 4\n\nD'habitude vers 7 h 2\d \(GMT\)\. Aujourd'hui : Awa, à 7 h 0\d\. Depuis le /.test(first)) return first;
            const them = await asks(t, '.bot qui m\'écrit en premier le matin ?');
            if (!/• Godwin : 3 jours sur 3\n/.test(them)) return them;
            const last = await asks(t, '.bot à qui je parle le plus tard ?');
            return /^🌙 .+\n• Godwin : 2 jours sur 3\n• Awa : 1 jour sur 3\n\nD'habitude vers 2 h 0\d \(GMT\)\. Hier : Godwin, à 2 h 0\d\. /.test(last) && onlyMe(t) || last;
        }]
    },
    {
        name: 'réactions et rires, encore justes après un redémarrage',
        lives: [async (t) => {
            await people(t);
            const none = await asks(t, '.bot qui réagit le plus à mes messages ?');
            if (!/^Je n'ai compté aucune réaction à tes messages\. Depuis le /.test(none)) return none;
            await t.mine('une blague', GROUP, { id: 'B1' });
            await t.mine('une autre', GROUP, { id: 'B2' });
            await t.receive({ conversation: 'pour Awa' }, { chat: AWA, fromMe: true, id: 'B3' });
            await t.receive({ conversation: 'dans le groupe' }, { chat: GROUP, participant: SELF, fromMe: true, id: 'B4' });
            await react(t, '❤️', 'B3', AWA);
            await react(t, '👍', 'B4', AWA, GROUP);
            await react(t, '😂', 'B4', GODWIN, GROUP);
            await says(t, 'raconte', GODWIN);
            await t.mine('mdr 😂', GODWIN);
            return true;
        }, async (t) => {
            await people(t);
            const list = await asks(t, '.bot qui réagit le plus à mes messages ?');
            if (!/^❤️ .+\n1\. Awa : 2 réactions\n2\. Godwin : 1 réaction\n\nDepuis le /.test(list)) return list;
            const laughs = await asks(t, '.bot qui rit le plus à mes messages ?');
            if (!/^😂 .+\n1\. Godwin : 1 rire\n\n/.test(laughs)) return laughs;
            const funny = await asks(t, '.bot qui me fait le plus rire ?');
            return /^🤣 .+\n1\. Godwin : 1 rire\n\n/.test(funny) && onlyMe(t) || funny;
        }]
    },
    {
        name: 'deux utilisateurs : chacun ses proches', both: true,
        lives: [async (t, u) => {
            await people(t);
            await t.mine('bonjour', AWA);
            const other = await asks(u, '.bot mon premier message du matin ?', undefined, pn(B));
            const mine = await asks(t, '.bot mon premier message du matin ?');
            return /^Je n'ai compté aucun message privé de toi/.test(other) && /• Awa : 1 jour sur 1\n/.test(mine) || `${other} // ${mine}`;
        }]
    }
];

run(__filename, TESTS, PHRASES);
