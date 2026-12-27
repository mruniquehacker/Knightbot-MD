// Statut verrouillé (lot 3.5) : phrases, aperçu flou, le vrai contenu une seule fois à qui répond à CE statut, places,
// redémarrage, suppression, deux utilisateurs séparés. Aucun vrai statut : WhatsApp est faux.
//
//   node tests/verrouille.test.js            tout
//   node tests/verrouille.test.js place      les essais dont le nom contient ce mot ; DETAIL=1 : les réponses du bot
const crypto = require('crypto');
const { B, pn, SELF, GROUP, STATUS, AWA, GODWIN, PAUL, LIDS } = require('./banc');
const { asks, run, arrives } = require('./lot2');
const { posts, to, replying, photo, clip, people } = require('./statuts');

const send = (code, limit, more) => ({ action: 'post_send', lock: { code, ...(limit && { limit }) }, refused: undefined, ...more });
const PHRASES = [
    ['publie ça en statut verrouillé, code 🔥', send('🔥')], ['publie ça en statut verrouillé, code 🔥, seulement pour les 10 premiers', send('🔥', 10)], ['publi sa en statu verouillé code 🔥 pr les dix premiers', send('🔥', 10)],
    ['publie ça en statut verrouillé', send('🔥')], ['publie ça en statut avec le code 🎁', send('🎁')], ['mets ça en statut varouillé code ❤️ max 5', send('❤️', 5)], ['publie ça en statut verrouillé, code : 🔥', send('🔥')], ['publie ça en statut flouté, code 1234, les 3 premiers', send('1234', 3)],
    ['publie ça verrouillé avec le code amour pour ma famille', send('amour', 0, { only: [{ name: 'famille' }] })], ['poste un statut verrouillé code 🎁 seulement pour Awa et Paul', send('🎁', 0, { only: [{ name: 'Awa' }, { name: 'Paul' }] })],
    ['publie ça en statut verrouillé code 🔥 sauf Paul, 10 places', send('🔥', 10, { except: [{ name: 'Paul' }] })], ['publie en statut verrouillé code 🔥 : je me marie', send('🔥', 0, { words: 'je me marie' })], ['publie ça en statut verrouillé, code 🔥, pour le premier', send('🔥', 1)],
    ['publie ça en statut pour les 10 premiers', { action: 'post_send', refused: 'limit' }],
    ['combien de places il reste ?', { action: 'lock_show' }], ['cb de place il reste', { action: 'lock_show' }], ['il reste combien de places', { action: 'lock_show' }], ['qui a débloqué mon statut', { action: 'lock_show' }], ['où en est mon statut verrouillé', { action: 'lock_show' }],
    ['arrête le statut verrouillé', { action: 'lock_stop' }], ['stop le statut verouillé', { action: 'lock_stop' }],
    // --- pièges : ces phrases sont à d'autres fonctions
    ['ferme le groupe', { action: 'command' }], ['combien de membres dans le groupe', null], ['publie ça en statut', { action: 'command', name: 'signature' }], ['débloque Paul', null]
];

const reply = (t, id, from, text = '🔥', key = {}) => t.receive({ extendedTextMessage: { text, contextInfo: { stanzaId: id, participant: LIDS[SELF], remoteJid: STATUS, quotedMessage: { imageMessage: { mimetype: 'image/jpeg' } } } } }, { chat: from, id: t.id(), ...key });
// ce qui est parti chez les autres
const given = (t) => t.sent.filter((s) => ![SELF, STATUS].includes(s.to) && !s.to.endsWith('@g.us'));
const publish = async (t, words, content) => {
    const question = await asks(t, replying(words, content));
    if (!/^Publier .*, caché, pour /.test(question)) return { bad: question };
    const done = await asks(t, 'oui');
    if (!/^✅ Statut publié verrouillé/.test(done)) return { bad: done };
    return { question, post: posts(t).at(-1) };
};

const TESTS = [
    {
        name: 'places : aperçu sans le contenu, puis le vrai contenu une seule fois aux deux premiers, et le compte rendu',
        lives: [async (t) => {
            await people(t);
            const { bad, question, post } = await publish(t, '.bot publie ça en statut verrouillé, code 🔥, seulement pour les 2 premiers', { ...photo('PH'), imageMessage: { ...photo('PH').imageMessage, caption: 'ma vraie légende' } });
            if (bad) return bad;
            if (!/🔒 Le statut montrera une image floue et « Réponds 🔥 pour voir la suite »\. J'enverrai le vrai contenu en privé, une seule fois, aux 2 premières personnes qui répondent 🔥 à ce statut\./.test(question)) return question;
            if (post.kind !== 'imageMessage' || post.text !== '🔒 Photo verrouillée. Réponds 🔥 à ce statut pour voir la suite.\nLes 2 premiers seulement.') return JSON.stringify(post.text);
            // ce qui est publié n'est pas la photo d'origine
            const real = Buffer.concat([require('fs').readFileSync('assets/bot_image.jpg'), Buffer.from('MEDIA-PH;')]);
            if (Buffer.from(post.message.imageMessage.fileSha256).equals(crypto.createHash('sha256').update(real).digest())) return 'la vraie photo est publiée';
            await reply(t, post.id, AWA, 'jolie photo');         // pas le code
            await reply(t, 'AUTRE-STATUT', AWA);                 // le code, mais sur un autre statut
            await t.receive({ conversation: '🔥' }, { chat: AWA, id: t.id() }); // le code, sans répondre au statut
            await reply(t, post.id, GROUP, '🔥', { participant: AWA });
            await t.wait(400);
            if (given(t).length) return `envoyé à tort : ${JSON.stringify(given(t))}`;
            const none = await asks(t, '.bot combien de places il reste ?');
            if (none !== '🔒 Statut verrouillé 🔥 : personne ne l\'a encore débloqué sur 2. Plus que 2 places.') return none;
            await reply(t, post.id, AWA, 'oh 🔥🔥');
            await reply(t, post.id, AWA);
            if (!await t.gets(AWA, 'PH') || given(t)[0].caption !== 'ma vraie légende') return 'Awa n\'a rien reçu';
            const one = await asks(t, '.bot il reste combien de places');
            if (!/^🔒 Statut verrouillé 🔥 : 1 personne l'a débloqué sur 2\. Plus que 1 place\.\nPremier : Awa, .+\.$/.test(one)) return one;
            // une réaction 🔥 sur le statut est une réponse
            await t.receive({ reactionMessage: { key: { remoteJid: STATUS, id: post.id, fromMe: false }, text: '🔥' } }, { chat: GODWIN, id: t.id() });
            await reply(t, post.id, PAUL);
            if (!await t.gets(GODWIN, 'PH')) return 'Godwin n\'a rien reçu';
            const end = await arrives(t, /terminé/, 0, 4000);
            if (!/^🔓 Statut verrouillé 🔥 terminé : toutes les places sont prises\.\n2 personnes l'ont débloqué\. Premier : Awa, .+\./.test(end)) return end || 'pas de compte rendu';
            await t.wait(400);
            const last = await asks(t, '.bot combien ont débloqué');
            if (!/1 personne a répondu trop tard/.test(last)) return last;
            return given(t).length === 2 && !given(t).some((s) => s.to === PAUL) || `${given(t).length} envois`;
        }]
    },
    {
        name: 'redémarrage : réponse reçue juste avant l\'arrêt, puis pendant l\'arrêt ; chacun servi une seule fois',
        keepStart: true, // l'envoi en attente part dès la connexion
        lives: [async (t) => {
            await people(t);
            const { bad, post } = await publish(t, '.bot publie ça en statut verrouillé, code amour', { conversation: 'le vrai message' });
            if (bad) return bad;
            if (post.text !== '🔒 Message verrouillé. Réponds amour à ce statut pour voir la suite.') return post.text;
            await reply(t, post.id, AWA, 'Amour !');
            await t.until(() => given(t).length);
            if (given(t)[0]?.text !== 'le vrai message') return JSON.stringify(given(t));
            t.cut();
            await reply(t, post.id, GODWIN, 'amour');
            await t.wait(300);
            t.keep(post.id);
            return true;
        }, async (t) => {
            const id = t.kept();
            await t.until(() => given(t).length);
            t.emit('messages.upsert', { type: 'append', messages: [{ key: { remoteJid: PAUL, fromMe: false, id: 'HORSLIGNE' }, messageTimestamp: Math.floor(Date.now() / 1000), message: { extendedTextMessage: { text: 'amour', contextInfo: { stanzaId: id } } } }] });
            await reply(t, id, AWA, 'amour');
            await t.until(() => given(t).length >= 2);
            await t.wait(500);
            const who = given(t).map((s) => s.to).sort().join();
            if (who !== [GODWIN, PAUL].sort().join()) return who;
            t.advance(25 * 60);
            const end = await arrives(t, /terminé/, 0, 4000);
            return /les 24 heures sont passées\.\n3 personnes l'ont débloqué\. Premier : Awa/.test(end) || end || 'pas de compte rendu';
        }]
    },
    {
        name: 'WhatsApp ne confirme pas : nouvel essai avec le même message, jamais deux',
        lives: [async (t) => {
            await people(t);
            const { bad, post } = await publish(t, '.bot publie ça en statut verrouillé, code 🔥', { conversation: 'secret' });
            if (bad) return bad;
            t.world.nack[AWA] = 'silence';
            await reply(t, post.id, AWA);
            await t.wait(1600);
            t.advance(2);
            delete t.world.nack[AWA];
            await t.until(() => given(t).length >= 2);
            await t.wait(600);
            const ids = new Set(given(t).map((s) => s.options.messageId));
            return given(t).length === 2 && ids.size === 1 || `${given(t).length} envois, ${ids.size} messages`;
        }]
    },
    ...[['photo', photo('PH')], ['vidéo', clip('VI')], ['texte', { conversation: 'secret' }]].map(([kind, content]) => ({
        name: `suppression (${kind}) : après un redémarrage, par phrase et depuis le téléphone ; plus rien ne part`,
        lives: [async (t) => {
            await people(t);
            const ids = [];
            for (const code of ['🔥', '🎁']) {
                const { bad, post } = await publish(t, `.bot publie ça en statut verrouillé, code ${code}, seulement pour Awa et Paul`, content);
                if (bad) return bad;
                if (!to(post, AWA, PAUL)) return JSON.stringify(post.jids);
                ids.push(post.id);
                t.advance(1);
            }
            t.keep(ids);
            return true;
        }, async (t) => {
            const [first, second] = t.kept();
            await t.mine('.bot supprime le dernier repost');
            if (!await t.deletes(second)) return 'pas supprimé par phrase';
            await t.revoke(first, { chat: STATUS, fromMe: true, participant: SELF });
            if (!await t.deletes(first)) return 'pas supprimé depuis le téléphone';
            await reply(t, first, AWA);
            await reply(t, second, AWA, '🎁');
            const end = await arrives(t, /🎁 terminé : le statut est supprimé\.\nPersonne ne l'a débloqué/, 0, 4000);
            return !!end && !given(t).length || `${end} ${given(t).length}`;
        }]
    })),
    {
        name: 'un nom introuvable, le statut de quelqu\'un d\'autre : rien n\'est publié ; arrêter',
        lives: [async (t) => {
            await people(t);
            const missing = await asks(t, replying('.bot publie ça en statut verrouillé, code 🔥, sauf Zorblax', { conversation: 'secret' }));
            if (!/^❌ Rien publié\. Aucun contact trouvé/.test(missing)) return missing;
            await t.mine('oui');
            const other = await asks(t, replying('.bot publie ça en statut verrouillé, code 🔥', { conversation: 'x' }, { status: true }));
            if (!/^❌ Rien publié : c'est le statut de quelqu'un d'autre/.test(other) || posts(t).length) return other;
            const { bad, post } = await publish(t, '.bot publie ça en statut verrouillé, code 🔥', { conversation: 'secret' });
            if (bad) return bad;
            const stop = await asks(t, '.bot arrête le statut verrouillé');
            await reply(t, post.id, AWA);
            await t.wait(400);
            return /^✅ C'est arrêté/.test(stop) && !given(t).length || stop;
        }]
    },
    {
        name: 'deux utilisateurs : le même code, chacun son statut et ses réponses',
        both: true,
        lives: [async (t, u) => {
            await people(t);
            await people(u);
            const { bad, post } = await publish(t, '.bot publie ça en statut verrouillé, code 🔥', { conversation: 'secret de A' });
            if (bad) return bad;
            const other = await asks(u, '.bot combien de places il reste ?', undefined, pn(B));
            if (!/^Tu n'as pas de statut verrouillé/.test(other)) return other;
            await reply(u, post.id, AWA);
            await t.wait(400);
            if (u.sent.some((s) => s.to === AWA) || given(t).length) return 'la réponse reçue par B a servi A';
            await reply(t, post.id, AWA);
            await t.until(() => given(t).length);
            return given(t).length === 1 && !u.sent.some((s) => s.to === AWA) || 'mauvais compte';
        }]
    }
];

run(__filename, TESTS, PHRASES);
