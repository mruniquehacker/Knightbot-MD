// Statut programmé (lot 3.4) : phrases, heure GMT, redémarrage, bot éteint à l'heure prévue, jamais deux fois, deux utilisateurs.
// Aucun vrai statut : WhatsApp est faux, et l'heure est avancée.
//
//   node tests/programme.test.js            tout
//   node tests/programme.test.js éteint     les essais dont le nom contient ce mot ; DETAIL=1 : les réponses du bot
const fs = require('fs');
const { A, B, pn, SELF, AWA, GODWIN, PAUL } = require('./banc');
const { asks, arrives, onlyMe, run } = require('./lot2');
const { posts, to, replying, photo, people, privacy, statusFrom } = require('./statuts');

// les phrases sont lues un dimanche 27/12, à 14 h
const at = (day, hour, minutes = 0, month = 11, year = 2026) => Date.UTC(year, month, day, hour, minutes);
const plan = (when, more) => ({ action: 'plan_add', at: when, refused: undefined, missing: undefined, ...more });
const PHRASES = [
    ['publie ça en statut demain à 7h', plan(at(28, 7))], ['publi sa en statu dmn a 7h', plan(at(28, 7))], ['programme ce statut pour samedi à 18h30', plan(at(2, 18, 30, 0, 2027))], ['programe sa pr dmn 7h', plan(at(28, 7))],
    ['mets ça en statut ce soir à 20h stp', plan(at(27, 20))], ['poste ça demain soir à 8h', plan(at(28, 20))], ['publie ça en statut à 18h', plan(at(27, 18))], ['publie ça en statut à 7h', plan(at(28, 7))],
    ['publie ça en statut dans 2 heures', plan(at(27, 16))], ['publie ça en statut dans 30 min', plan(at(27, 14, 30))], ['publie ça le 30/12 à midi', plan(at(30, 12))],
    ['publie en statut demain à 7:30 : RDV à 9:00 chez moi', plan(at(28, 7, 30), { words: 'RDV à 9:00 chez moi' })], ['publie ça demain à 7h seulement pour Awa et Paul', plan(at(28, 7), { only: [{ name: 'Awa' }, { name: 'Paul' }] })],
    ['publie ça demain à 7h pour tout le monde sauf ma famille', plan(at(28, 7), { except: [{ name: 'famille' }] })], ['publie ça demain à 7h, verrouillé, code 💎', plan(at(28, 7), { lock: { code: '💎' } })],
    ['publie ça en statut demain', { action: 'plan_add', missing: 'words' }], ['programme ce statut', { action: 'plan_add', missing: 'words' }],
    ['publie ça aujourd\'hui à 7h', { refused: 'past' }], ['publie ça le 31/02 à 7h', { refused: 'none' }], ['publie ça tous les jours à 7h', { refused: 'repeat' }], ['publie ça demain à 7h seulement', { action: 'plan_add', refused: 'who' }],
    // jamais publié tout de suite en oubliant « demain »
    ['republie le dernier statut de Paul demain à 7h', { action: 'plan_add', refused: 'other' }],
    ['mes statu programé', { action: 'plan_list' }], ['quels statuts sont programmés ?', { action: 'plan_list' }], ['annule le statut programmé', { action: 'plan_cancel' }], ['annule le statut programmé 2', { action: 'plan_cancel', n: 2 }],
    ['annule tous mes statuts programmés', { action: 'plan_cancel', all: true }], ['publie-le maintenant', { action: 'plan_now' }], ['publie le 2 maintenant', { action: 'plan_now', n: 2 }],
    // --- pièges : ces phrases sont à d'autres fonctions
    ['publie en statut : on se voit demain à 7h', { action: 'command', name: 'signature' }], ['publie ça en statut', { action: 'command', name: 'signature' }], ['republie le dernier statut de Paul', { action: 'repost' }],
    ['publie ça en statut seulement pour Awa', { action: 'post_send' }], ['ne publie pas ça demain', null], ['rapport à 7h', { action: 'report_set' }], ['supprime le dernier repost', { action: 'repost_cancel' }]
];

const reserved = (t, number = A) => { try { return fs.readdirSync(`${t.account.dirOf(number)}/data/reserve`); } catch (_) { return []; } };
const plans = (t) => { try { return t.json('programmes.json').list; } catch (_) { return []; } };
// programme et confirme ; renvoie [question, réponse]
const schedule = async (t, sentence, chat, self) => [await asks(t, sentence, chat, self), await asks(t, 'oui', chat, self)];
const tidy = (t) => !plans(t).length && !reserved(t).length || `reste : ${JSON.stringify(plans(t))} ${reserved(t)}`;

const TESTS = [
    {
        name: 'photo pour Awa et Godwin : rien sans « oui », gardée malgré un redémarrage, publiée à l\'heure, une seule fois, puis supprimée',
        lives: [async (t) => {
            await people(t);
            const [question, done] = await schedule(t, replying('.bot publie ça en statut dans 3 heures seulement pour Awa et Godwin', photo('SOL', { caption: 'Soldes' })));
            if (!/^Publier cette photo (?:aujourd'hui|demain \d\d\/\d\d) à \d+ h(?: \d\d)? \(heure GMT\+0\), pour 2 personnes : (?:Awa et Godwin|Godwin et Awa) \?\n\nRéponds \*oui\*/.test(question)) return question;
            if (!/^✅ Programmé .+ : photo « Soldes », pour Awa et Godwin\.\nPour l'annuler/.test(done)) return done;
            await t.wait(500);
            return posts(t).length === 0 && reserved(t).length === 1 || 'publié trop tôt';
        }, async (t) => {
            await people(t);
            const list = await asks(t, '.bot mes statuts programmés');
            if (!/^⏰ \*Statuts programmés\* \(heure GMT\+0\)\n1\. .+ : photo « Soldes », pour Awa et Godwin\n/.test(list)) return list;
            t.advance(181);
            const told = await arrives(t, /^✅ Statut publié/);
            if (!/^✅ Statut publié pour 2 personnes : .+\.\nIl était programmé pour \d+ h/.test(told || '')) return told || JSON.stringify(plans(t));
            await t.wait(600); // l'horloge passe plusieurs fois
            const [post] = posts(t);
            if (posts(t).length !== 1 || post.text !== 'Soldes' || post.kind !== 'imageMessage' || !to(post, AWA, GODWIN)) return JSON.stringify(posts(t)).slice(0, 600);
            t.keep(post.id);
            return tidy(t) === true && onlyMe(t) || tidy(t);
        }, async (t) => {
            const gone = await asks(t, '.bot supprime le dernier repost');
            return await t.deletes(t.kept()) && /supprimé/.test(gone) && posts(t).length === 0 || gone;
        }]
    },
    {
        name: 'bot éteint à l\'heure prévue : il demande, rien ne part, puis « publie-le maintenant » publie',
        before: [undefined, undefined],
        later: 90,
        lives: [async (t) => {
            await people(t);
            const [, done] = await schedule(t, '.bot publie en statut dans 60 minutes seulement pour Awa : Bonne fête');
            return /^✅ Programmé/.test(done) || done;
        }, async (t) => {
            await t.until(() => t.sent.length > 0);
            await people(t);
            const told = await arrives(t, /^⏰/);
            if (!/^⏰ Statut programmé .+ \(texte « Bonne fête », pour Awa\) : pas publié, je n'étais pas connecté à l'heure prévue\. Je le publie quand même \?\nPour le publier : « \.bot publie-le maintenant »\. Pour l'oublier : « \.bot annule le statut programmé »\.$/.test(told || '')) return told || 'rien demandé';
            await t.wait(500);
            if (posts(t).length || t.sent.filter((s) => /^⏰/.test(s.text)).length !== 1) return 'publié en retard, ou demandé deux fois';
            const done = await asks(t, '.bot publie-le maintenant');
            return /^✅ Statut publié pour 1 personne : Awa\./.test(done) && posts(t).length === 1 && to(posts(t)[0], AWA) && tidy(t) || done;
        }],
        keepStart: true
    },
    {
        name: 'éteint quelques secondes avant l\'heure : même en retard d\'une minute, il demande',
        later: 2,
        keepStart: true,
        lives: [async (t) => {
            await people(t);
            const [, done] = await schedule(t, '.bot publie en statut dans 1 minute : Bonjour');
            return /^✅ Programmé/.test(done) && posts(t).length === 0 || done;
        }, async (t) => {
            const told = await arrives(t, /^⏰/);
            await t.wait(400);
            if (!told || posts(t).length) return told || 'rien demandé';
            const cancelled = await asks(t, '.bot annule le statut programmé');
            return /^🗑️ Annulé : texte « Bonjour », prévu .+\. Il ne sera pas publié\.$/.test(cancelled) && posts(t).length === 0 && tidy(t) || cancelled;
        }]
    },
    {
        name: 'nom introuvable, statut d\'un autre, sans heure, heure passée : rien n\'est programmé',
        lives: [async (t) => {
            await people(t);
            const missing = await asks(t, '.bot publie en statut demain à 7h pour tout le monde sauf Zorblax : coucou');
            if (!/^❌ Rien programmé\. Aucun contact trouvé pour « Zorblax »/.test(missing)) return missing;
            await t.mine('oui');
            const list = await asks(t, '.bot publie en statut demain à 7h pour ma famille : coucou');
            if (!/^❌ Rien programmé\. Tu n'as pas de liste « famille »/.test(list)) return list;
            await t.mine('oui');
            const id = await statusFrom(t, AWA, photo('X'));
            const other = await asks(t, replying('.bot republie ce statut demain à 7h', photo('X'), { id, status: true }));
            if (!/^❌ Rien programmé : c'est le statut de quelqu'un d'autre/.test(other)) return other;
            await t.mine('oui');
            if (plans(t).length || posts(t).length) return 'programmé quand même';
            const hour = await asks(t, '.bot publie en statut demain : coucou');
            if (!/^À quelle heure \?/.test(hour)) return hour;
            const question = await asks(t, '7h30');
            if (!/^Publier ce texte demain \d\d\/\d\d à 7 h 30 \(heure GMT\+0\), pour 6 personnes : /.test(question)) return question;
            const no = await asks(t, 'non');
            if (plans(t).length) return no;
            await asks(t, '.bot publie en statut demain : coucou');
            const lost = await asks(t, 'je sais pas encore');
            return /^Rien programmé : je n'ai pas compris l'heure/.test(lost) && !plans(t).length && posts(t).length === 0 && onlyMe(t) || lost;
        }]
    },
    {
        name: 'une personne exclue sur le téléphone après la programmation ne le reçoit pas',
        lives: [async (t) => {
            await people(t);
            await schedule(t, '.bot publie en statut dans 30 minutes pour tout le monde sauf Paul : coucou');
            await privacy(t, 1, GODWIN);
            t.advance(31);
            const told = await arrives(t, /^✅ Statut publié/);
            const [post] = posts(t);
            return post && !post.jids.some((jid) => ['901@lid', '903@lid'].includes(jid)) && post.jids.length === 5 && !!told || JSON.stringify(post || told);
        }]
    },
    {
        name: 'refus de WhatsApp : la raison est dite, rien n\'est republié tout seul ; arrêt net pendant l\'envoi : il demande de vérifier',
        keepStart: true,
        lives: [async (t) => {
            await people(t);
            await schedule(t, '.bot publie en statut dans 10 minutes : coucou');
            const relay = t.fakeSocket().relayMessage;
            let tries = 0;
            t.fakeSocket().relayMessage = async () => { tries++; throw Object.assign(new Error('Timed out waiting for a message acknowledgement'), { output: { statusCode: 408 } }); };
            t.advance(11);
            const told = await arrives(t, /^⏰/);
            await t.wait(500);
            t.fakeSocket().relayMessage = relay;
            if (!/❓ WhatsApp n'a pas confirmé la réception\. Regarde tes statuts/.test(told || '') || tries !== 1) return `${tries} essais : ${told}`;
            await asks(t, '.bot annule le statut programmé');
            // tué au milieu de l'envoi
            await schedule(t, '.bot publie en statut dans 10 minutes : deuxième');
            t.fakeSocket().relayMessage = () => new Promise(() => { });
            t.advance(11);
            await t.until(() => plans(t)[0]?.keyId);
            return plans(t)[0]?.state === 'sending' || JSON.stringify(plans(t));
        }, async (t) => {
            const told = await arrives(t, /j'ai été coupé/);
            await t.wait(500);
            return /j'ai été coupé pendant l'envoi\. Regarde tes statuts : il y est peut-être déjà\./.test(told || '') && posts(t).length === 0 || told || JSON.stringify(plans(t));
        }]
    },
    {
        name: 'statut verrouillé programmé : l\'image floue à l\'heure, le vrai contenu à qui répond le code',
        lives: [async (t) => {
            await people(t);
            const [question, done] = await schedule(t, '.bot publie en statut verrouillé, code 💎, dans 20 minutes : Le lieu secret');
            if (!/^Publier ce texte, caché, .+ \(heure GMT\+0\), pour 6 personnes/.test(question) || !/verrouillé \(💎\)/.test(done)) return `${question} ${done}`;
            t.advance(21);
            await t.until(() => posts(t).length === 1);
            const [post] = posts(t);
            if (!/Réponds 💎/.test(post?.text) || /lieu secret/.test(post.text)) return post?.text;
            await t.wait(200);
            await t.receive(replying('💎', { conversation: post.text }, { id: post.id, from: SELF, status: true }), { chat: AWA });
            await t.until(() => t.sent.some((s) => s.to === AWA));
            return t.sent.find((s) => s.to === AWA)?.text === 'Le lieu secret' || JSON.stringify(t.sent.slice(-3));
        }]
    },
    {
        name: 'deux utilisateurs : chacun ses statuts programmés, chacun publie le sien',
        both: true,
        lives: [async (t, u) => {
            await people(t);
            await people(u);
            await schedule(t, '.bot publie en statut dans 30 minutes : de A');
            const none = await asks(u, '.bot mes statuts programmés', undefined, pn(B));
            if (!/^Aucun statut programmé/.test(none)) return none;
            await schedule(t, '.bot publie en statut dans 40 minutes : second de A');
            const which = await asks(t, '.bot annule le statut programmé');
            if (!/^Lequel \?\n1\. .+« de A »\n2\. .+« second de A »/.test(which)) return which;
            await asks(t, '.bot annule le statut programmé 2');
            t.advance(31);
            await t.until(() => posts(t).length === 1);
            await t.wait(300);
            return posts(t).length === 1 && posts(t)[0].text === 'de A' && posts(u).length === 0 && tidy(t) || JSON.stringify([posts(t), posts(u)]);
        }]
    }
];

run(__filename, TESTS, PHRASES);
