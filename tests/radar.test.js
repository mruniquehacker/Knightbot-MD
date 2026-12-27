// Le radar (lot 2.2) : phrases, alertes, une seule par message, reprise après un arrêt, et deux utilisateurs séparés.
//
//   node tests/radar.test.js            tout
//   node tests/radar.test.js statut     les essais dont le nom contient ce mot ; DETAIL=1 : les réponses du bot
const { B, pn, SELF, GROUP, AWA, GODWIN, PAUL, LIDS, image, tagging, statusOf, inGroup } = require('./banc');
const { says, asks, onlyMe, run, arrives } = require('./lot2');

const add = (more) => ({ action: 'radar_add', refused: undefined, missing: undefined, word: undefined, name: undefined, target: undefined, place: undefined, status: undefined, ...more });
const off = (more) => ({ action: 'radar_off', refused: undefined, ...more });
const no = (refused) => ({ action: 'radar_add', refused });

const PHRASES = [
    ['préviens-moi si quelqu\'un dit mon nom', add({ name: true })], ['previen moi si qlqn di mon nom', add({ name: true })], ['préviens-moi si on parle de moi', add({ name: true })],
    ['si quelqu\'un dit mon nom préviens-moi', add({ name: true })], ['surveille mon nom', add({ name: true })], ['préviens-moi si on me cite', add({ name: true })],
    ['préviens-moi si quelqu\'un dit mawulabs', add({ word: 'mawulabs' })], ['avertis moi quand kelkun ecrit iphone 15', add({ word: 'iphone 15' })], ['dis-moi si quelqu\'un parle de promo', add({ word: 'promo' })],
    ['mets une alerte sur mawulabs', add({ word: 'mawulabs' })], ['préviens-moi si Awa dit argent', add({ word: 'argent', target: 'Awa' })],
    ['préviens-moi si quelqu\'un dit promo dans ce groupe', add({ word: 'promo', place: 'here' })], ['préviens-moi si on dit loyer dans le groupe Famille', add({ word: 'loyer', place: 'Famille' })],
    ['préviens-moi dès que Awa publie un statut', add({ status: true, target: 'Awa' })], ['previens moi quand Awa met un nouveau statut', add({ status: true, target: 'Awa' })], ['dès que Awa publie un statut préviens moi', add({ status: true, target: 'Awa' })],
    ['active le radar', { action: 'radar_add', missing: 'words' }],
    ['arrête de me prévenir pour mawulabs', off({ word: 'mawulabs' })], ['ne me préviens plus si quelqu\'un dit mon nom', off({ name: true })], ['arrête de me prévenir', off({ all: true })], ['arrête le radar', off({ all: true })],
    ['ne me préviens plus quand Awa publie un statut', off({ status: true, target: 'Awa' })],
    ['qu\'est-ce que tu surveilles ?', { action: 'radar_list' }], ['mes alertes', { action: 'radar_list' }],
    ['préviens-moi quand Awa est en ligne', no('online')], ['préviens-moi dès que Awa me répond', no('later')], ['préviens-moi quand quelqu\'un quitte le groupe', no('later')], ['préviens Awa si quelqu\'un dit son nom', no('write')],
    ['préviens-moi si quelqu\'un dit ok', no('short')], ['préviens-moi si quelqu\'un publie un statut', no('everyone')], ['préviens-moi si quelqu\'un dit du mal de moi', no('sense')],
    // --- pièges : ces phrases sont à d'autres fonctions
    ['surveille les statuts de Awa', null], ['arrête de surveiller les statuts de Awa', null], ['préviens moi quand on supprime un message', null], ['préviens moi quand Awa supprime un message', null],
    ['ne me préviens plus quand on supprime un message', null], ['quand quelqu\'un modifie son message préviens moi', null], ['préviens moi quand quelqu\'un efface son statut', null], ['préviens quand quelqu\'un quitte le groupe', null],
    ['préviens tout le monde que la réunion est à 8h', null], ['ne préviens pas Awa', null], ['dis bonjour à Awa', null], ['dis-moi quand Awa a dit bonjour', null], ['alerte tout le monde', null]
];

const alerts = (t) => t.sent.filter((s) => /^(?:📡 .+ a écrit|🟢 .+ a publié)/.test(s.text || ''));
const count = async (t, wanted) => { await t.wait(400); const list = alerts(t); return list.length === wanted || `${list.length} alertes au lieu de ${wanted} : ${list.map((s) => s.text).join(' // ')}`; };
const quiet = async (t, words, from, id) => { await says(t, words, from, id); };

const TESTS = [
    {
        name: 'rien au départ ; un mot : une alerte par message, mots entiers, jamais les miens, puis l\'arrêt',
        lives: [async (t) => {
            await t.knows();
            await quiet(t, 'mawulabs avant', inGroup(AWA));
            let ok = await count(t, 0);
            if (ok !== true) return ok;
            const set = await asks(t, '.bot préviens-moi si quelqu\'un dit mawulabs', AWA);
            if (set !== '✅ Je te préviens ici si quelqu\'un écrit « mawulabs ».') return set;
            await t.wait(1100);
            await quiet(t, 'tu connais MawuLabs ?', inGroup(AWA), 'M1');
            const text = await arrives(t, /^📡 .+a écrit/);
            if (!/^📡 Awa a écrit « mawulabs » dans Groupe, le .+ :\n« tu connais MawuLabs \? »$/.test(text)) return `alerte : ${text}`;
            await quiet(t, 'tu connais MawuLabs ?', inGroup(AWA), 'M1'); // reçu deux fois
            await t.edit('M1', 'tu connais vraiment mawulabs ?', { ...inGroup(AWA) });
            await quiet(t, 'mawulabsien', inGroup(AWA));
            await t.mine('mawulabs à moi', GROUP);
            ok = await count(t, 1);
            if (ok !== true) return ok;
            await quiet(t, 'bonjour', GODWIN, 'M2');
            await t.edit('M2', 'bonjour mawulabs', { chat: GODWIN });
            ok = await count(t, 2);
            if (ok !== true) return `modifié : ${ok}`;
            const again = await asks(t, '.bot préviens moi si on parle de Mawulabs');
            if (!/^C'est déjà fait/.test(again)) return again;
            const list = await asks(t, '.bot mes alertes');
            if (!/• « mawulabs »/.test(list)) return list;
            const stop = await asks(t, '.bot arrête de me prévenir pour mawulabs');
            if (stop !== '✅ Je ne surveille plus « mawulabs ».') return stop;
            await quiet(t, 'encore mawulabs', inGroup(AWA));
            ok = await count(t, 2);
            return ok === true ? !!onlyMe(t) && onlyMe(t) : ok;
        }]
    },
    {
        name: 'mon nom : dans les groupes, cité ou écrit ; pas en privé',
        lives: [async (t) => {
            await t.knows();
            const set = await asks(t, '.bot préviens-moi si quelqu\'un dit mon nom');
            if (!/ton nom \(« kofi »\) dans les groupes/.test(set)) return set;
            await t.wait(1100);
            await quiet(t, 'salut Kofi', AWA);
            await quiet(t, 'où est Kofi ?', inGroup(AWA));
            await t.receive(tagging(`@${LIDS[SELF].split('@')[0]} viens`, LIDS[SELF]), inGroup(PAUL));
            const ok = await count(t, 2);
            if (ok !== true) return ok;
            const [first, second] = alerts(t);
            return /Awa a écrit ton nom dans Groupe/.test(first.text) && /« @toi viens »/.test(second.text) && onlyMe(t) || `${first.text} // ${second.text}`;
        }]
    },
    {
        name: 'une seule personne, un seul groupe',
        lives: [async (t) => {
            await t.knows();
            const one = await asks(t, '.bot préviens-moi si Awa dit argent');
            if (one !== '✅ Je te préviens ici si Awa écrit « argent ».') return one;
            const here = await asks(t, '.bot préviens-moi si quelqu\'un dit promo dans ce groupe', GROUP);
            if (!/^✅ Je te préviens ici si quelqu'un écrit « promo », dans Groupe\.$/.test(here)) return here;
            await t.wait(1100);
            await quiet(t, 'mon argent', GODWIN);
            await quiet(t, 'promo en privé', GODWIN);
            let ok = await count(t, 0);
            if (ok !== true) return ok;
            await quiet(t, 'mon argent', AWA);
            await quiet(t, 'promo ici', inGroup(GODWIN));
            ok = await count(t, 2);
            return ok === true ? onlyMe(t) : ok;
        }]
    },
    {
        name: 'un statut de Awa : prévenu, pas pour ceux de Godwin',
        lives: [async (t) => {
            await t.knows();
            const set = await asks(t, '.bot préviens-moi dès que Awa publie un statut');
            if (set !== '✅ Je te préviens ici dès que Awa publie un statut.') return set;
            await t.wait(1100);
            await t.receive({ conversation: 'coucou' }, statusOf(GODWIN));
            await t.receive(image('ST'), statusOf(AWA));
            const ok = await count(t, 1);
            if (ok !== true) return ok;
            return /^🟢 Awa a publié un statut \(photo\)/.test(alerts(t)[0].text) && onlyMe(t) || alerts(t)[0].text;
        }]
    },
    {
        name: 'redémarrage : l\'alerte reste, et un message déjà signalé ne l\'est pas deux fois',
        lives: [async (t) => {
            await t.knows();
            await asks(t, '.bot préviens-moi si quelqu\'un dit mawulabs');
            await t.wait(1100);
            await quiet(t, 'mawulabs un', AWA, 'K1');
            return count(t, 1);
        }, async (t) => {
            await quiet(t, 'mawulabs un', AWA, 'K1');
            await quiet(t, 'mawulabs deux', AWA, 'K2');
            const ok = await count(t, 1);
            return ok === true ? /mawulabs deux/.test(alerts(t)[0].text) || alerts(t)[0].text : ok;
        }]
    },
    {
        name: 'dix envois ratés de suite : l\'alerte n\'est pas abandonnée, elle part quand le réseau revient',
        lives: [async (t) => {
            await t.knows();
            await asks(t, '.bot préviens-moi si quelqu\'un dit mawulabs');
            await t.wait(1100);
            const socket = t.fakeSocket();
            const send = socket.sendMessage;
            let tries = 0;
            socket.sendMessage = async () => { tries++; throw new Error('Timed Out'); };
            await quiet(t, 'mawulabs en panne', AWA, 'P1');
            for (let i = 0; i < 12; i++) { t.advance(31); await t.wait(200); }
            socket.sendMessage = send;
            t.advance(31);
            const text = await arrives(t, /^📡 .+a écrit/);
            return tries >= 6 && /mawulabs en panne/.test(text) || `${tries} essais, alerte : ${text}`;
        }]
    },
    {
        name: 'refus en mots simples, et la question « quel mot ? » posée puis répondue chez moi',
        lives: [async (t) => {
            await t.knows();
            for (const [phrase, answer] of [['préviens-moi quand Awa est en ligne', /^Je ne surveille pas les connexions/], ['préviens Awa si quelqu\'un dit son nom', /^Je ne préviens que toi/],
                ['préviens-moi si quelqu\'un dit ok', /^Trop court/], ['préviens-moi dès que Awa me répond', /^Je ne sais pas encore/]]) {
                const got = await asks(t, `.bot ${phrase}`, GROUP);
                if (!answer.test(got)) return `${phrase} : ${got}`;
            }
            const none = await asks(t, '.bot arrête le radar');
            if (none !== 'Tu n\'as aucune alerte.') return none;
            const question = await asks(t, '.bot active le radar', GROUP);
            if (!/^Quel mot je surveille/.test(question)) return question;
            const set = await asks(t, 'mawulabs');
            return set === '✅ Je te préviens ici si quelqu\'un écrit « mawulabs ».' && onlyMe(t) || set;
        }]
    },
    {
        name: 'deux utilisateurs : l\'alerte de l\'un ne concerne jamais l\'autre',
        both: true,
        lives: [async (t, u) => {
            const other = pn(B);
            await t.knows();
            await asks(t, '.bot préviens-moi si quelqu\'un dit mawulabs');
            await asks(u, '.bot préviens-moi si quelqu\'un dit tomate', other, other);
            await t.wait(1100);
            for (const one of [t, u]) { await quiet(one, 'mawulabs ici', AWA); await quiet(one, 'une tomate', AWA); }
            const a = await count(t, 1), b = await count(u, 1);
            if (a !== true || b !== true) return `A : ${a} ; B : ${b}`;
            if (!/mawulabs/.test(alerts(t)[0].text) || !/tomate/.test(alerts(u)[0].text)) return 'alertes mélangées';
            const list = await asks(u, '.bot mes alertes', other, other);
            if (/mawulabs/.test(list) || !/tomate/.test(list)) return `B voit : ${list}`;
            await asks(u, '.bot arrête le radar', other, other);
            const mine = await asks(t, '.bot mes alertes');
            if (!/mawulabs/.test(mine)) return `A a perdu son alerte : ${mine}`;
            return onlyMe(t) === true ? onlyMe(u, other) : onlyMe(t);
        }]
    }
];

run(__filename, TESTS, PHRASES);
