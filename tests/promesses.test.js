// Promesses et dettes (lot 2.3) : phrases, notes, rappels, « je te rends ça vendredi » retrouvé dans l'archive.
//
//   node tests/promesses.test.js            tout
//   node tests/promesses.test.js rappel     les essais dont le nom contient ce mot ; DETAIL=1 : les réponses du bot
const { A, B, pn, SELF, GROUP, AWA, GODWIN, PAUL, inGroup } = require('./banc');
const { says, asks, onlyMe, run, arrives, onDisk } = require('./lot2');
const { detect } = require('../lib/langagePromesses');

const LIST = { action: 'promise_list', target: undefined };
const of = (target) => ({ action: 'promise_list', target });
const add = (target, what, day, more) => ({ action: 'promise_add', target, what, day, refused: undefined, missing: undefined, ...more });
const done = (target, what) => ({ action: 'promise_done', target, what });
const refused = (why) => ({ action: 'promise_add', refused: why });

const PHRASES = [
    ['qui me doit quoi ?', LIST], ['ki me doi koi', LIST], ['QUI ME DOIT DE L\'ARGENT', LIST], ['stp qui me dois', LIST], ['les gens qui me doivent', LIST],
    ['on me doit combien', LIST], ['combien on me doit frère', LIST], ['rappelle-moi ce qu\'on m\'a promis', LIST], ['kes on ma promis', LIST], ['qui m\'a pas encore remboursé', LIST],
    ['mon argent est chez qui', { proposed: 'promise_list' }], ['ya ki ki me doit', { proposed: 'promise_list' }],
    ['Jonathan me doit combien ?', of('Jonathan')], ['cb Jonathan me doit', of('Jonathan')], ['qu\'est-ce que Awa m\'a promis ?', of('Awa')], ['Paul ma tjrs pas payé', of('Paul')],
    ['Jonathan me doit 5000 le 30', add('Jonathan', '5000', '2026-12-30')],
    ['jonathan me doi 5000f pr vandredi', add('jonathan', '5000f', '2027-01-01')],
    ['Jonathan mdoit 5k dmn', add('Jonathan', '5k', '2026-12-28')],
    ['note que Awa me doit 2 000 F avant le 15 janvier', add('Awa', '2 000 F', '2027-01-15')],
    ['rappelle-moi que Paul me doit mon chargeur vendredi à 18h', add('Paul', 'mon chargeur', '2027-01-01', { time: 1080 })],
    ['j\'ai prêté 5000 à Paul pour le 30', add('Paul', '5000', '2026-12-30')],
    ['Awa doit me rendre 2000 dans 3 jours', add('Awa', '2000', '2026-12-30')],
    ['Tata Rose me doit 10000 fin du mois', add('Tata Rose', '10000', '2026-12-31')],
    ['Paul me doit 2500 le 5 du mois prochain', add('Paul', '2500', '2027-01-05')],
    ['Paul me doit 2500 le 25', add('Paul', '2500', '2027-01-25')],
    ['Jonathan me doit 30', add('Jonathan', '30', undefined)],
    ['Jonathan me doit 5000 depuis lundi', add('Jonathan', '5000 depuis lundi', undefined)],
    ['il me doit 5000', { action: 'promise_add', missing: 'target', what: '5000' }],
    ['Paul me doit le 30', { action: 'promise_add', missing: 'words', day: '2026-12-30' }],
    ['Jonathan me doit 5000 le 31 février', refused('none')], ['Jonathan me doit 5000 le 01/01/2025', refused('past')], ['Paul me doit 5000 le 30 et 2000 le 5 janvier', refused('two')],
    ['Jonathan m\'a remboursé', done('Jonathan')], ['c bon Jonathan ma rendu 2000', done('Jonathan', '2000')], ['Jonathan ne me doit plus rien', done('Jonathan')], ['efface la dette de Awa', done('Awa')],
    // --- pièges : ni l'inverse, ni quelqu'un d'autre, ni une autre fonction
    ['Jonathan ne m\'a pas remboursé', of('Jonathan')], ['je dois 5000 à Jonathan', refused('mine')], ['à qui je dois de l\'argent', refused('mine')],
    ['dis à Jonathan qu\'il me doit 5000', refused('write')], ['relance Paul pour mon argent', refused('write')], ['demande à Awa de me rembourser', refused('write')],
    ['joue qui me doit quoi', null], ['joue la chanson Tu me dois', null], ['pourquoi Jonathan me doit 5000', null], ['si Paul me doit 5000', null],
    ['traduis je te dois 5000 en anglais', null], ['republie le dernier statut de Paul', null], ['Paul doit partir', null], ['personne ne doit m\'appeler', null]
];

// Un message reçu : est-ce une promesse ? Pour quel jour ?
const MONDAY = Date.UTC(2026, 11, 21, 9);
const MESSAGES = [
    ['je te rembourse vendredi', '2026-12-25'], ['jte rend sa dmn', '2026-12-22'], ['je t\'envoie ça demain', '2026-12-22'], ['je te dois 5000', null], ['jte doi 5000 mon frère', null],
    ['T\'inquiète pas, je te rembourse vendredi', '2026-12-25'], ['Slt. Je passe te donner ça samedi. Bonne nuit', '2026-12-26'], ['tu auras ton argent le 30', '2026-12-30'], ['tkt jte rembourse', null]
];
const NOT_PROMISES = ['je te rends visite demain', 'je te rends ça vendredi ?', 'je ne te dois rien', 'je te dois combien ?', 'je te dois des excuses', 'je t\'envoie des bisous', 'si je gagne je te rembourse',
    'je te rembourserai pas', 'je t\'appelle demain', 'tu me dois 5000', 'rends-moi mon argent vendredi', 'je te rends heureux', 'il fait beau demain'];

const TESTS = [
    {
        name: 'noter, lister, régler : une réponse chaque fois, rien chez les autres',
        lives: [async (t) => {
            await t.knows();
            const none = await asks(t, '.bot qui me doit quoi ?');
            if (!/^💰 Personne ne te doit rien/.test(none) || none.includes('\n')) return none;
            const noted = await asks(t, '.bot jonathan me doi 5000 dmn', AWA); // écrit ailleurs : la réponse reste chez moi
            if (!/^✅ Noté : Jonathan te doit 5000, pour demain .*Je te le rappelle demain .* à 8 h\.$/.test(noted)) return noted;
            await asks(t, '.bot Awa me doit mon chargeur');
            const list = await asks(t, '.bot ki me doit koi');
            if (!/1\. Jonathan : 5000, pour demain[^]*2\. Awa : mon chargeur/.test(list)) return list;
            const part = await asks(t, '.bot Jonathan m\'a rendu 2000');
            if (part !== '✅ Noté : Jonathan te doit encore 3000.') return part;
            const paid = await asks(t, '2 payé');
            if (paid !== '✅ C\'est réglé avec Awa.') return paid;
            const over = await asks(t, '.bot Jonathan m\'a remboursé');
            if (over !== '✅ C\'est réglé avec Jonathan.') return over;
            const empty = await asks(t, '.bot qui me doit quoi');
            return /Personne ne te doit rien/.test(empty) ? onlyMe(t) : empty;
        }]
    },
    {
        name: 'ce qui manque est demandé, ce qui est impossible est dit, et rien n\'est noté',
        lives: [async (t) => {
            const past = await asks(t, '.bot Jonathan me doit 5000 le 31 février');
            if (!/n'existe pas/.test(past)) return past;
            const write = await asks(t, '.bot dis à Awa qu\'elle me doit 5000');
            if (!/Je n'écris jamais à la personne/.test(write)) return write;
            const who = await asks(t, '.bot il me doit 5000 demain', GODWIN);
            if (!/Qui te doit ça/.test(who)) return who;
            const noted = await asks(t, 'Godwin');
            if (!/Godwin te doit 5000, pour demain/.test(noted)) return noted;
            const what = await asks(t, '.bot Paul me doit');
            if (!/Paul te doit quoi/.test(what)) return what;
            const then = await asks(t, '3000 vendredi');
            if (!/Paul te doit 3000, pour .*vendredi|Paul te doit 3000, pour (demain|aujourd)/.test(then)) return then;
            const items = t.json('promesses.json').items;
            return items.length === 2 ? onlyMe(t) : JSON.stringify(items);
        }]
    },
    {
        name: 'dans les messages reçus : proposé, jamais affirmé ; « 1 » le rappelle, « non » l\'oublie, après un redémarrage aussi',
        lives: [async (t) => {
            await t.knows();
            const from = t.sent.length;
            await says(t, 'jte rembourse demain promis', AWA, 'P1');
            await says(t, 'je te rends visite demain', AWA, 'P2');
            await says(t, 'je te dois 700', GODWIN, 'P3');
            await says(t, 'je te rembourse demain', inGroup(PAUL), 'P4'); // dans un groupe, à quelqu'un d'autre
            await t.mine('je te rembourse demain', AWA, 'P5');            // moi
            await t.wait(400);
            if (t.sent.length > from) return `le bot a parlé sans être demandé : ${t.sent.at(-1).text}`;
            const list = await asks(t, '.bot rappelle-moi ce qu\'on m\'a promis');
            if (!/à toi de voir/.test(list) || !/Awa, aujourd'hui : « jte rembourse demain promis »/.test(list) || !/Godwin, aujourd'hui : « je te dois 700 »/.test(list) || /visite|3\./.test(list)) return list;
            return onlyMe(t);
        }, async (t) => {
            const list = await asks(t, '.bot qui me doit quoi');
            const number = /(\d)\. Awa/.exec(list)?.[1], other = /(\d)\. Godwin/.exec(list)?.[1];
            if (!number || !other) return list;
            const yes = await asks(t, number);
            if (!/^✅ D'accord\. Je te le rappelle demain/.test(yes)) return yes;
            const day = await asks(t, other); // sans date : demandée, pas inventée
            if (!/Pas de date/.test(day)) return day;
            const no = await asks(t, `${other} non`);
            if (no !== '✅ Oublié.') return no;
            const after = await asks(t, '.bot qui me doit quoi');
            return /1\. Awa : « jte rembourse demain promis », pour demain/.test(after) && !/Godwin/.test(after) ? onlyMe(t) : after;
        }]
    },
    {
        name: 'rappel : une seule fois, à moi, le jour dit, même si le bot était éteint',
        later: 2 * 24 * 60, keepStart: true,
        lives: [async (t) => {
            await asks(t, '.bot Jonathan me doit 5000 demain');
            await t.wait(400);
            return !t.sent.some((s) => /^⏰/.test(s.text || '')) || 'rappel trop tôt';
        }, async (t) => {
            const text = await arrives(t, /^⏰/);
            if (!/^⏰ Jonathan te doit 5000, c'était pour hier/.test(text)) return String(text);
            await t.reconnect();
            await t.wait(600);
            return !t.sent.some((s) => /^⏰/.test(s.text || '')) && onlyMe(t) || 'rappelé deux fois';
        }, async (t) => {
            await t.wait(600);
            return !t.sent.some((s) => /^⏰/.test(s.text || '')) || 'rappelé encore après un redémarrage';
        }]
    },
    {
        name: 'rappel pendant une coupure : il part à la reconnexion',
        lives: [async (t) => {
            await asks(t, '.bot Awa me doit 2000 demain à 10h');
            t.world.cut = true;
            t.advance(48 * 60);
            await t.wait(500);
            if (t.sent.some((s) => /^⏰/.test(s.text || ''))) return 'parti pendant la coupure';
            t.world.cut = false;
            await t.reconnect();
            return !!await arrives(t, /⏰ Awa te doit 2000/) || 'jamais arrivé';
        }]
    },
    {
        name: 'deux utilisateurs : l\'un ne voit rien de l\'autre',
        both: true,
        lives: [async (t, u) => {
            const other = pn(B);
            await asks(t, '.bot Jonathan me doit 5000 demain');
            await says(t, 'je te rembourse demain', AWA);
            const list = await asks(u, '.bot qui me doit quoi', other, other);
            if (!/Personne ne te doit rien/.test(list)) return `B voit : ${list}`;
            const paid = await asks(u, '.bot Jonathan m\'a remboursé', other, other);
            if (paid !== 'Rien de noté pour Jonathan.') return `B agit chez A : ${paid}`;
            await asks(u, '.bot Kossi me doit 900 demain', other, other);
            t.advance(48 * 60);
            if (!await arrives(t, /⏰ Jonathan/) || !await arrives(u, /⏰ Kossi/)) return 'un rappel manque';
            if (t.sent.some((s) => /Kossi/.test(s.text || '')) || u.sent.some((s) => /Jonathan te doit|Awa/.test(s.text || ''))) return 'rappel chez le mauvais utilisateur';
            if (onDisk(t, B, '5000').length || onDisk(t, A, 'Kossi').length) return 'écrit dans le dossier de l\'autre';
            const mine = await asks(t, '.bot qui me doit quoi');
            return /Jonathan : 5000/.test(mine) ? onlyMe(t) === true && onlyMe(u, other) : mine;
        }]
    },
    {
        name: 'quelqu\'un d\'autre qui écrit la phrase n\'obtient rien',
        lives: [async (t) => {
            await asks(t, '.bot Jonathan me doit 5000 demain');
            const from = t.sent.length;
            await says(t, '.bot qui me doit quoi', AWA);
            await says(t, '.bot qui me doit quoi', inGroup(GODWIN));
            await t.wait(300);
            return t.sent.length === from || t.sent.at(-1).text;
        }]
    },
    {
        name: '« efface toutes mes données » efface aussi les promesses et leurs rappels',
        lives: [async (t) => {
            await asks(t, '.bot Zoubida me doit 5000 demain');
            const shown = await asks(t, '.bot qu\'est-ce que tu gardes sur moi');
            if (!/1 promesse ou dette notée/.test(shown)) return shown;
            await asks(t, '.bot efface toutes mes données');
            const gone = await asks(t, 'oui');
            if (!/C'est effacé/.test(gone)) return gone;
            const left = onDisk(t, A, 'Zoubida');
            t.advance(48 * 60);
            await t.wait(400);
            return !left.length && !t.sent.some((s) => /^⏰/.test(s.text || '')) || `reste : ${left}`;
        }]
    }
];

if (process.argv[2] !== '--phase') {
    const iso = (found) => (found?.day ? new Date(found.day).toISOString().slice(0, 10) : null);
    const wrong = [...MESSAGES.filter(([message, day]) => { const found = detect(message, MONDAY); return !found || iso(found) !== day; }).map(([message]) => message), ...NOT_PROMISES.filter((message) => detect(message, MONDAY))];
    console.log(wrong.length ? `ÉCHEC  messages mal lus : ${wrong.join(' / ')}` : `OK     ${MESSAGES.length + NOT_PROMISES.length} messages reçus : promesse ou non`);
    if (wrong.length) process.exitCode = 1;
}
run(__filename, TESTS, PHRASES);
