// « Préviens-moi dès que Awa me répond » (lot 2.6) : une alerte, puis plus rien ; redémarrage, deux utilisateurs séparés.
//
//   node tests/reponse.test.js            tout
//   node tests/reponse.test.js groupe     les essais dont le nom contient ce mot ; DETAIL=1 : les réponses du bot
const { B, pn, SELF, GROUP, AWA, GODWIN, LIDS, image, inGroup } = require('./banc');
const { says, asks, onlyMe, run, arrives } = require('./lot2');

const add = (target, more) => ({ action: 'radar_add', reply: true, target, place: undefined, refused: undefined, ...more });
const no = (refused) => ({ action: 'radar_add', refused, reply: undefined });
const PHRASES = [
    ['préviens-moi dès que Awa me répond', add('Awa')], ['previen moi dé ke Awa me repon', add('Awa')], ['préviens-moi quand Awa m\'écrit', add('Awa')], ['dès que Awa me répond préviens-moi', add('Awa')],
    ['avertis-moi quand Tata Rose m\'envoie un message', add('Tata Rose')], ['notifie moi dès que Paul m\'a répondu stp', add('Paul')], ['préviens-moi quand j\'ai une réponse de Awa', add('Awa')], ['dis-moi quand Awa répond', add('Awa')],
    ['préviens-moi quand Awa répond dans ce groupe', add('Awa', { place: 'here' })], ['préviens-moi dès qu\'il me répond', { action: 'radar_add', reply: true }], ['préviens moi si elle répond', { action: 'radar_add', reply: true }],
    ['arrête de me prévenir quand Awa me répond', { action: 'radar_off', reply: true, target: 'Awa' }],
    ['préviens-moi quand quelqu\'un me répond', no('one')], ['préviens-moi si Awa ne me répond pas', no('silence')], ['préviens-moi quand Awa est en ligne', no('online')], ['préviens Awa quand je réponds', no('write')],
    // --- pièges
    ['préviens-moi si Awa dit argent', { action: 'radar_add', word: 'argent', reply: undefined }], ['préviens-moi dès que Awa publie un statut', { action: 'radar_add', status: true, reply: undefined }],
    ['arrête de me prévenir pour mawulabs', { action: 'radar_off', word: 'mawulabs' }], ['réponds quand on me mentionne', { action: 'command', name: 'mention' }], ['réponds à Awa', null], ['qui a répondu', { proposed: 'seen_show' }]
];

const alerts = (t) => t.sent.filter((s) => /^🔔 .+(?:répondu|écrit)/.test(s.text || ''));
const count = async (t, wanted) => { await t.wait(400); const list = alerts(t); return list.length === wanted || `${list.length} alertes au lieu de ${wanted} : ${list.map((s) => s.text).join(' // ')}`; };

const TESTS = [
    {
        name: 'en privé : une alerte au premier message, puis plus rien ; pas pour Godwin, pas pour mes messages, pas pour une réaction',
        lives: [async (t) => {
            await t.knows();
            await says(t, 'avant la demande', AWA);
            const set = await asks(t, '.bot préviens-moi dès que Awa me répond');
            if (set !== '✅ Je te préviens ici dès que Awa te répond, une seule fois.') return set;
            const again = await asks(t, '.bot préviens-moi quand Awa m\'écrit');
            if (!/^C'est déjà fait/.test(again)) return again;
            const list = await asks(t, '.bot mes alertes');
            if (!/• la prochaine réponse de Awa/.test(list)) return list;
            await t.wait(1100);
            await says(t, 'coucou', GODWIN);
            await t.mine('tu es là ?', AWA, 'MIEN');
            await t.receive({ reactionMessage: { key: { remoteJid: AWA, fromMe: true, id: 'MIEN' }, text: '👍' } }, { chat: AWA });
            await says(t, 'je parle à tous', inGroup(AWA)); // pas à moi
            let ok = await count(t, 0);
            if (ok !== true) return ok;
            await Promise.all([says(t, 'oui je suis là', LIDS[AWA], 'R1'), says(t, 'et toi ?', LIDS[AWA], 'R2')]); // par son identifiant caché, deux d'un coup
            ok = await count(t, 1);
            if (ok !== true) return ok;
            const [{ text }] = alerts(t);
            if (!/^🔔 Awa t'a répondu en privé, le .+ :\n« oui je suis là »\n\nL'alerte est terminée\.$/.test(text)) return text;
            await says(t, 'encore', AWA);
            ok = await count(t, 1);
            const end = await asks(t, '.bot mes alertes');
            return ok === true ? /Je ne surveille rien/.test(end) && onlyMe(t) || end : ok;
        }]
    },
    {
        name: 'dans un groupe : quand il me répond ou me cite ; un vocal ou une photo compte ; avec un mot surveillé, une seule alerte',
        lives: [async (t) => {
            await t.knows();
            await t.mine('qui vient ?', GROUP, 'M1');
            await asks(t, '.bot préviens-moi dès que Awa me répond');
            await asks(t, '.bot préviens-moi si quelqu\'un dit mawulabs');
            await t.wait(1100);
            await t.receive({ extendedTextMessage: { text: 'moi, avec mawulabs', contextInfo: { stanzaId: 'M1', participant: LIDS[SELF] } } }, inGroup(AWA));
            let ok = await count(t, 1);
            if (ok !== true) return ok;
            if (!/t'a répondu dans Groupe/.test(alerts(t)[0].text) || t.sent.some((s) => /^📡 .+a écrit/.test(s.text || ''))) return t.sent.map((s) => s.text).join(' // ');
            await asks(t, '.bot préviens-moi dès que Awa me répond');
            await t.wait(1100);
            await t.receive(image('PH'), { chat: AWA });
            ok = await count(t, 2);
            if (ok !== true) return ok;
            if (!/^🔔 Awa t'a répondu en privé, le .+ \(photo\)\./.test(alerts(t)[1].text)) return alerts(t)[1].text;
            const here = await asks(t, '.bot préviens-moi quand Awa répond dans ce groupe', GROUP);
            if (here !== '✅ Je te préviens ici dès que Awa écrit dans Groupe, une seule fois.') return here;
            await t.wait(1100);
            await says(t, 'en privé ça ne compte pas', AWA);
            ok = await count(t, 2);
            if (ok !== true) return ok;
            await says(t, 'bonjour tous', inGroup(AWA));
            ok = await count(t, 3);
            return ok === true ? onlyMe(t) : ok;
        }]
    },
    {
        name: 'redémarrage : l\'alerte attend toujours, part une fois, et ne revient pas après un autre redémarrage',
        lives: [async (t) => {
            await t.knows();
            await asks(t, '.bot préviens-moi dès que Awa me répond');
            return onlyMe(t);
        }, async (t) => {
            await t.wait(1100);
            await says(t, 'me voilà', AWA, 'Z1');
            return count(t, 1);
        }, async (t) => {
            await says(t, 'me voilà', AWA, 'Z1');
            await says(t, 'encore moi', AWA, 'Z2');
            return count(t, 0);
        }]
    },
    {
        name: 'arrêt, « il » dans sa discussion, et refus en mots simples',
        lives: [async (t) => {
            await t.knows();
            const him = await asks(t, '.bot préviens-moi dès qu\'il me répond', GODWIN);
            if (!/dès que Godwin te répond/.test(him)) return him;
            const who = await asks(t, '.bot préviens-moi dès qu\'il me répond');
            if (!/^Qui \? Écris son nom/.test(who)) return who;
            await asks(t, '.bot préviens-moi si Godwin dit argent');
            const stop = await asks(t, '.bot arrête de me prévenir quand Godwin me répond');
            if (!/^✅ Je ne surveille plus la prochaine réponse de Godwin\. Il te reste 1 alerte\.$/.test(stop)) return stop;
            await t.wait(1100);
            await says(t, 'salut', GODWIN);
            const ok = await count(t, 0);
            if (ok !== true) return ok;
            for (const [phrase, answer] of [['préviens-moi quand quelqu\'un me répond', /^Donne-moi une personne/], ['préviens-moi si Awa ne me répond pas', /^Je ne sais pas te prévenir d'un silence/], ['préviens-moi quand Awa est en ligne', /^Je ne surveille pas les connexions/]]) {
                const got = await asks(t, `.bot ${phrase}`);
                if (!answer.test(got)) return got;
            }
            return onlyMe(t);
        }]
    },
    {
        name: 'deux utilisateurs : la réponse à l\'un ne prévient pas l\'autre, et n\'éteint pas son alerte',
        both: true,
        lives: [async (t, u) => {
            const other = pn(B);
            await t.knows();
            await u.knows();
            await asks(t, '.bot préviens-moi dès que Awa me répond');
            await asks(u, '.bot préviens-moi dès que Awa me répond', other, other);
            await t.wait(1100);
            await says(t, 'pour A', AWA);
            let ok = await count(t, 1);
            if (ok !== true) return `A : ${ok}`;
            ok = await count(u, 0);
            if (ok !== true) return `B : ${ok}`;
            const list = await asks(u, '.bot mes alertes', other, other);
            if (!/la prochaine réponse de Awa/.test(list)) return `B a perdu son alerte : ${list}`;
            await says(u, 'pour B', AWA);
            ok = await count(u, 1);
            if (ok !== true || !/pour B/.test(alerts(u)[0].text)) return `B : ${ok}`;
            return onlyMe(t) === true ? onlyMe(u, other) : onlyMe(t);
        }]
    }
];

run(__filename, TESTS, PHRASES);
