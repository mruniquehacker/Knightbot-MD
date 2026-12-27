// Question en statut (lot 3.6) : phrases, « oui » avant de publier, réponses à CE statut pour moi seul, image sans les noms,
// redémarrage, 24 heures, suppression, deux utilisateurs. Aucun vrai statut : WhatsApp est faux.
//
//   node tests/question.test.js            tout
//   node tests/question.test.js image      les essais dont le nom contient ce mot ; DETAIL=1 : les réponses du bot
const fs = require('fs');
const { B, pn, SELF, STATUS, GROUP, AWA, GODWIN, PAUL, LIDS } = require('./banc');
const { asks, replies, arrives, onlyMe, run } = require('./lot2');
const { posts, to, people, privacy } = require('./statuts');

const DEFAULT = 'c\'est quoi mon meilleur défaut ?';
const ask = (survey, more) => ({ action: 'post_send', survey, words: `❓ ${survey}\n\n💬 Réponds à ce statut.`, refused: undefined, ...more });
const PHRASES = [
    [`demande en statut : ${DEFAULT}`, ask(DEFAULT, { everyone: true })], ['dmd en statu : koi mon defaut', ask('koi mon defaut')], [`demande en statut ${DEFAULT}`, ask(DEFAULT)], ['pose une question en statut : riz ou pâtes ? 🍚', ask('riz ou pâtes ? 🍚')],
    ['stp demande à tout le monde en statut : ça va ?', ask('ça va ?', { everyone: true })], ['sondage en statut : on sort samedi ?', ask('on sort samedi ?')],
    ['demande en statut seulement pour Awa et Paul : on sort ?', ask('on sort ?', { only: [{ name: 'Awa' }, { name: 'Paul' }] })], ['demande en statut pour tout le monde sauf Paul : quel cadeau pour Paul ?', ask('quel cadeau pour Paul ?', { except: [{ name: 'Paul' }] })],
    ['demande en statut demain à 7h : bien dormi ?', { action: 'plan_add', survey: 'bien dormi ?', at: Date.UTC(2026, 11, 28, 7) }], ['demande en statut à 7:30 : prêts ?', { action: 'plan_add', survey: 'prêts ?' }],
    ['demande en statut', { action: 'post_send', refused: 'question' }], ['demande à mes amis en statut : ça va ?', { action: 'post_send', refused: 'who' }], ['demande en statut verrouillé : secret ?', { action: 'post_send', refused: 'lock' }],
    ['les réponses à ma question', { action: 'survey_show' }], ['montre moi les reponse', { action: 'survey_show' }], ['qui a répondu à ma question ?', { action: 'survey_show' }], ['j\'ai cb de réponses', { action: 'survey_show' }], ['ils ont répondu quoi à ma question', { proposed: 'survey_show' }],
    ['fais-en une image', { action: 'survey_image' }], ['fait en une image stp', { action: 'survey_image' }], ['fais une image des réponses', { action: 'survey_image' }], ['mets les reponses en image', { action: 'survey_image' }],
    // --- pièges : ces phrases sont à d'autres fonctions
    ['fais une image de chat', { action: 'command', name: 'imagine' }], ['qui a répondu à mon message', null], ['publie en statut : qui vient ?', { action: 'command', name: 'signature' }], ['demande à Paul de venir', null], ['préviens-moi dès que Awa me répond', { action: 'radar_add' }]
];

const context = (id) => ({ stanzaId: id, participant: LIDS[SELF], remoteJid: STATUS, quotedMessage: { conversation: '❓' } });
const answer = (t, id, from, text, more = {}) => t.receive({ extendedTextMessage: { text, contextInfo: context(id) } }, { chat: from, id: t.id(), ...more });
const vocal = (t, id, from) => t.receive({ audioMessage: { mimetype: 'audio/ogg; codecs=opus', ptt: true, directPath: 'VOC', mediaKey: 'KEY', contextInfo: context(id) } }, { chat: from, id: t.id() });
const pose = async (t, sentence, self) => {
    const question = await asks(t, sentence, undefined, self);
    const done = await asks(t, 'oui', undefined, self);
    return { question, done, id: posts(t).at(-1)?.id };
};
const show = (t, self) => asks(t, '.bot les réponses à ma question', undefined, self);

const TESTS = [
    {
        name: 'question publiée après « oui », réponses à CE statut seulement, un seul message pour moi, encore là après un redémarrage',
        lives: [async (t) => {
            await people(t);
            const none = await show(t);
            if (!/^Tu n'as pas posé de question en statut/.test(none)) return none;
            const question = await asks(t, `.bot demande en statut : ${DEFAULT}`);
            if (!/^Publier cette question pour 6 personnes : .+ \?\n❓ c'est quoi mon meilleur défaut \?\n💬 Réponds à ce statut\.\nLes réponses n'arrivent que chez toi\.\n\nRéponds \*oui\*/.test(question) || posts(t).length) return question;
            const done = await asks(t, 'oui');
            const [post] = posts(t);
            if (!/^✅ Statut publié avec ta question pour 6 personnes/.test(done) || post.text !== `❓ ${DEFAULT}\n\n💬 Réponds à ce statut.`) return `${done} ${post?.text}`;
            await answer(t, post.id, AWA, 'Tu es trop gentil');
            await answer(t, post.id, AWA, 'et têtu aussi');
            await vocal(t, post.id, GODWIN);
            await answer(t, 'AUTRE-STATUT', PAUL, 'joli');
            await t.receive({ conversation: 'salut' }, { chat: PAUL, id: t.id() });
            await answer(t, post.id, GROUP, 'dans un groupe', { participant: PAUL });
            t.keep(post.id);
            return onlyMe({ sent: t.sent });
        }, async (t) => {
            await t.receive({ reactionMessage: { key: { remoteJid: STATUS, id: t.kept(), fromMe: false }, text: '😂' } }, { chat: PAUL, id: t.id() });
            const list = await show(t);
            const right = /^📬 \*c'est quoi mon meilleur défaut \?\*\n3 réponses, posée le .+ \(encore 24 h\)\n\n• Awa : Tu es trop gentil \/ et têtu aussi\n• Godwin : 🎤 vocal à ouvrir dans votre discussion\n• Paul : 😂\n\n« \.bot fais-en une image » : les réponses, sans les noms\.$/;
            return right.test(list) && onlyMe(t) || list;
        }]
    },
    {
        name: 'une autre question du bot, puis un redémarrage : les réponses à mon statut sont toujours là',
        lives: [async (t) => {
            await people(t);
            const { id } = await pose(t, `.bot demande en statut : ${DEFAULT}`);
            await answer(t, id, AWA, 'trop gentil');
            await replies(t, '.bot joue'); // il demande le titre, et note sa question sur le disque
            return true;
        }, async (t) => {
            const list = await show(t);
            return /• Awa : trop gentil/.test(list) || list;
        }]
    },
    {
        name: 'image : aucun nom, rien n\'est publié ; publiée ensuite, sans mon explication en légende',
        lives: [async (t) => {
            await people(t);
            const { id } = await pose(t, `.bot demande en statut : ${DEFAULT}`);
            const nobody = await asks(t, '.bot fais-en une image');
            if (!/^Pas d'image : personne n'a encore répondu/.test(nobody)) return nobody;
            await answer(t, id, AWA, 'Moi Awa je dis : trop gentil <3 & "drôle", demande à @22890000003 ou au +228 90 00 00 04');
            await answer(t, id, PAUL, 'Tu parles beaucoup, mais Godwin aussi');
            await vocal(t, id, GODWIN);
            const { masker } = require(`${process.cwd()}/commands/question`)._internal;
            let hidden;
            t.account.run(t.account.get?.('22890000000') ?? '22890000000', () => { hidden = masker([{ name: 'Awa', items: [] }])('Moi Awa je dis à @22890000003, au +228 90 00 00 04 et à Godwin : une rose'); });
            if (hidden !== 'Moi ••• je dis à •••, au ••• et à ••• : une rose') return hidden;
            const from = posts(t).length;
            const [image, ...more] = await replies(t, '.bot fais-en une image', undefined, 600);
            if (more.length || image.to !== SELF || !image.image || !/^📬 2 réponses, sans les noms\. 1 n'y est pas : vocal/.test(image.caption) || /Awa|Paul|Godwin/.test(image.caption)) return JSON.stringify(image).slice(0, 500);
            if (posts(t).length !== from) return 'publié sans demande';
            await t.mine({ extendedTextMessage: { text: '.bot publie ça en statut', contextInfo: { stanzaId: 'IMG', participant: SELF, quotedMessage: { imageMessage: { mimetype: 'image/jpeg', directPath: 'IMG', mediaKey: 'KEY', caption: image.caption } } } } });
            await t.until(() => posts(t).length > from);
            return posts(t).at(-1).kind === 'imageMessage' && posts(t).at(-1).text === '' || JSON.stringify(posts(t).at(-1)).slice(0, 300);
        }]
    },
    {
        name: 'après 24 heures : le résumé arrive tout seul, une fois, avec ce qui a été répondu pendant que le bot était éteint',
        later: 25 * 60,
        keepStart: true,
        lives: [async (t) => {
            await people(t);
            const { id } = await pose(t, '.bot demande en statut seulement pour Awa et Paul : on sort ?');
            if (!to(posts(t)[0], AWA, PAUL)) return JSON.stringify(posts(t)[0].jids);
            await answer(t, id, AWA, 'oui samedi');
            t.keep(id);
            return true;
        }, async (t) => {
            await t.wait(500);
            if (t.sent.some((s) => /^📬/.test(s.text))) return 'résumé envoyé avant ce qui est arrivé pendant l\'arrêt';
            // livré à la connexion, écrit 2 heures plus tôt
            t.emit('messages.upsert', { type: 'append', messages: [{ key: { remoteJid: PAUL, fromMe: false, id: 'TARD' }, pushName: 'P', messageTimestamp: Math.floor(Date.now() / 1000) - 7200, message: { extendedTextMessage: { text: 'pas moi', contextInfo: context(t.kept()) } } }] });
            await t.wait(100);
            t.advance(3);
            const told = await arrives(t, /^📬/);
            await t.wait(500);
            if (!/\(terminée\)\n\n• Awa : oui samedi\n• (?:Paul|P) : pas moi/.test(told || '')) return told || 'pas de résumé';
            return t.sent.filter((s) => /^📬/.test(s.text)).length === 1 && onlyMe(t) || 'résumé répété';
        }]
    },
    {
        name: 'supprimée après un redémarrage, ou depuis le téléphone : enlevée partout, et le résumé arrive',
        lives: [async (t) => {
            await people(t);
            const { id } = await pose(t, '.bot demande en statut : première ?');
            await answer(t, id, AWA, 'un');
            const second = await pose(t, '.bot demande en statut : deuxième ?');
            await answer(t, second.id, PAUL, 'deux');
            t.keep({ first: id, second: second.id });
            return true;
        }, async (t) => {
            const { first, second } = t.kept();
            await t.mine('.bot supprime le dernier repost');
            if (!await t.deletes(second)) return 'pas supprimée partout';
            const told = await arrives(t, /^📬 \*deuxième/);
            if (!/\(statut supprimé\)\n\n• Paul : deux/.test(told || '')) return told || 'pas de résumé';
            // supprimée sur le téléphone : le bot la supprime chez tous ceux qui l'ont reçue
            await t.receive({ protocolMessage: { type: 0, key: { remoteJid: STATUS, id: first, fromMe: true } } }, { chat: STATUS, fromMe: true, participant: LIDS[SELF], id: t.id() });
            if (!await t.deletes(first)) return 'suppression du téléphone non suivie';
            return !!await arrives(t, /^📬 \*première/) || 'pas de second résumé';
        }]
    },
    {
        name: 'question programmée : posée à l\'heure, ses réponses sont rassemblées aussi ; exclue sur le téléphone, une personne ne la voit pas',
        lives: [async (t) => {
            await people(t);
            const question = await asks(t, '.bot demande en statut dans 20 minutes : bien dormi ?');
            if (!/^Publier cette question .+ \(heure GMT\+0\), pour 6 personnes/.test(question)) return question;
            const done = await asks(t, 'oui');
            if (!/^✅ Programmé .+ : texte « ❓ bien dormi \? »/.test(done) || posts(t).length) return done;
            await privacy(t, 1, GODWIN);
            t.advance(21);
            await t.until(() => posts(t).length === 1);
            const [post] = posts(t);
            if (!post || post.jids.includes(LIDS[GODWIN])) return 'pas posée, ou visible par Godwin';
            await answer(t, post.id, AWA, 'comme un bébé');
            const list = (await replies(t, '.bot les réponses à ma question', undefined, 500)).map((s) => s.text).join('\n');
            return /bien dormi \?[^]+• Awa : comme un bébé/.test(list) || list;
        }]
    },
    {
        name: 'deux utilisateurs : chacun ses réponses ; « efface toutes mes données » les efface, la question continue',
        both: true,
        lives: [async (t, u) => {
            await people(t);
            await people(u);
            const { id } = await pose(t, '.bot demande en statut : à moi ?');
            await answer(t, id, AWA, 'réponse pour A');
            const other = await show(u, pn(B));
            if (!/^Tu n'as pas posé de question/.test(other)) return other;
            const about = await asks(t, '.bot qu\'est-ce que tu gardes sur moi');
            if (!/📬 1 réponse à tes questions en statut/.test(about)) return about;
            await asks(t, '.bot efface toutes mes données');
            await asks(t, 'oui');
            if (/réponse pour A/.test(fs.readFileSync(t.file('questions-statut.json'), 'utf8'))) return 'réponse encore sur le disque';
            await answer(t, id, PAUL, 'après');
            const list = await show(t);
            return /1 réponse, .+\n\n• Paul : après/.test(list) || list;
        }]
    }
];

run(__filename, TESTS, PHRASES);
