// Le rapport du matin (lot 2.1) : phrases, contenu, heure, une seule fois par jour, et l'archive d'avant.
//
//   node tests/rapport.test.js          tout
//   node tests/rapport.test.js 7h       les essais dont le nom contient ce mot ; DETAIL=1 : les réponses du bot
const path = require('path');
const { A, B, pn, SELF, GROUP, AWA, GODWIN, PAUL, LIDS, image, viewOnce, tagging, statusOf, inGroup } = require('./banc');
const { says, asks, onlyMe, run, arrives } = require('./lot2');

const now = (period) => ({ action: 'report_now', period, refused: undefined });
const on = (time, more) => ({ action: 'report_set', on: true, time, unsure: undefined, ...more });
const OFF = { action: 'report_set', on: false };

const PHRASES = [
    ['qu\'est-ce que j\'ai raté cette nuit ?', now('cette nuit')], ['kes jai raté cet nuit', now('cette nuit')], ['j\'ai loupé koi', now(undefined)], ['g raté quoi stp', { proposed: 'report_now' }],
    ['dis-moi ce que j\'ai raté pendant que je dormais', now('cette nuit')], ['il s\'est passé quoi cette nuit', now('cette nuit')], ['quoi de neuf cette nuit', now('cette nuit')],
    ['donne le rapport de la nuit', now('cette nuit')], ['résume ma nuit', now('cette nuit')], ['qu\'est-ce que j\'ai manqué hier soir', now('hier soir')], ['j\'ai raté quoi depuis hier', now('depuis hier')], ['fais-moi un raport', now(undefined)],
    ['envoie-moi un rapport tous les matins à 7h', on(420)], ['envoi moi un raport chaque matin a 6h30', on(390)], ['tous les matins à 8 heures dis-moi ce que j\'ai raté', on(480)],
    ['active le rapport du matin', on(420)], ['change l\'heure du rapport à 8h', on(480)], ['envoie-moi un rapport à 7h', on(420, { unsure: true })],
    ['arrête le rapport du matin', OFF], ['n\'envoie plus le rapport', OFF], ['jveux plus de rapport', OFF], ['stop rapport', OFF],
    ['le rapport est à quelle heure ?', { action: 'report_state' }], ['n\'arrête pas le rapport du matin', { action: 'report_state' }],
    ['envoie-moi un rapport tous les soirs à 20h', { action: 'report_set', refused: 'morning' }], ['qu\'est-ce que j\'ai raté dans ce groupe', { action: 'report_now', refused: 'place' }],
    // --- pièges
    ['publie le rapport en statut', null], ['envoie le rapport à Paul', { action: 'report_now', refused: 'mine' }], ['phrases ratées', null], ['joue j\'ai raté', null], ['envoie-moi le rapport de stage', null],
    ['tu m\'as manqué', null], ['résume ce document', null], ['montre-moi les messages supprimés de Awa', null]
];

// WhatsApp annonce un départ comme un message sans contenu
const leaves = (t, person, by, id = t.id()) => {
    t.emit('messages.upsert', {
        type: 'append', messages: [{
            key: { remoteJid: GROUP, fromMe: false, participant: by, id }, messageStubType: by === person ? 32 : 28,
            messageStubParameters: [JSON.stringify({ id: LIDS[person], phoneNumber: person, admin: null })], messageTimestamp: Math.floor(Date.now() / 1000)
        }]
    });
    return t.wait(60);
};
// avance l'horloge jusqu'à cette heure (GMT) : aujourd'hui si elle n'est pas passée, sinon demain
const until = (t, hour, minute = 0) => {
    const day = 24 * 60, wanted = hour * 60 + minute, current = (Date.now() / 60000) % day;
    t.advance((wanted - current + day) % day + 0.05);
};
const REPORT = /Rien à signaler|raté/;
const reports = (t) => t.sent.filter((s) => REPORT.test(s.text || '') && !/^✅/.test(s.text));

// Une nuit ordinaire
async function aNight(t) {
    await t.mine('salut à tous', GROUP, 'MOI1');
    await says(t, 'le code est 4512', AWA, 'N1');
    await t.revoke('N1', { chat: AWA });
    await says(t, 'je viens à 8h', GODWIN, 'N2');
    await t.edit('N2', 'je viens à 10h', { chat: GODWIN });
    await t.receive(viewOnce('VU'), { chat: PAUL, id: 'N3' });
    await t.receive(tagging(`@${LIDS[SELF].split('@')[0]} tu es où ?`, LIDS[SELF]), { ...inGroup(AWA), id: 'N4' });
    await t.receive({ extendedTextMessage: { text: 'bien dit', contextInfo: { stanzaId: 'MOI1', participant: SELF } } }, { ...inGroup(PAUL), id: 'N5' });
    await says(t, 'rien pour toi', inGroup(PAUL), 'N6');
    await leaves(t, PAUL, PAUL);
    await leaves(t, GODWIN, AWA);
    await t.receive({ conversation: 'mon statut' }, statusOf(AWA));
    await t.wait(200);
}

const TESTS = [
    {
        name: 'une nuit : tout dans un seul message, puis « le 1 », sans rien écrire à personne ; après un redémarrage aussi',
        lives: [async (t) => {
            await t.knows();
            await aNight(t);
            t.sent.splice(0); // .sup, .vv et les messages modifiés ont leurs propres envois : pas touchés
            return true;
        }, async (t) => {
            const text = await asks(t, '.bot qu\'est-ce que j\'ai raté ?', GODWIN);
            const wanted = [/1 message supprimé\*\n1\. Awa : « le code est 4512 »/, /1 message modifié\*\n2\. Godwin : « je viens à 8h » → « je viens à 10h »/, /1 vue unique\*\n3\. \S.* : Photo/,
                /2 messages pour toi dans des groupes/, /Awa dans Groupe : « @toi tu es où \? »/, /« bien dit »/, /2 départs de groupe/, /a quitté Groupe/, /Awa a retiré Godwin de Groupe/, /Statuts de tes proches\*\nAwa : 1/];
            const missing = wanted.filter((pattern) => !pattern.test(text));
            if (missing.length || /rien pour toi|salut à tous/.test(text)) return `manque ${missing.join(' ')} dans :\n${text}`;
            const one = await asks(t, 'le 1');
            return /le code est 4512/.test(one) ? onlyMe(t) : one;
        }]
    },
    {
        name: 'rien à signaler : une ligne ; trois lignes au plus par partie',
        lives: [async (t) => {
            const none = await asks(t, '.bot j\'ai raté quoi ?');
            if (!/^🌙 Rien à signaler/.test(none) || none.includes('\n')) return none;
            for (let i = 1; i <= 5; i++) { await says(t, `mot ${i}`, AWA, `R${i}`); await t.revoke(`R${i}`, { chat: AWA }); }
            await t.wait(200);
            const many = await asks(t, '.bot j\'ai raté quoi ?');
            return /5 messages supprimés[^]*3\. [^]*… et 2 de plus/.test(many) && !/\n4\./.test(many) || many;
        }]
    },
    {
        name: '7h : chaque matin, une seule fois, même après un redémarrage ; coupé, plus rien',
        lives: [async (t) => {
            t.advance(1);
            await t.wait(400);
            if (reports(t).length) return 'rapport envoyé sans être demandé';
            const set = await asks(t, '.bot envoie-moi un rapport tous les matins à 7h', AWA);
            if (!/^✅ Un rapport chaque matin à 7 h \(heure GMT\), le premier (demain|aujourd'hui)\./.test(set)) return set;
            await t.wait(400);
            if (reports(t).length) return 'parti avant l\'heure';
            until(t, 6, 58);
            await says(t, 'secret de la nuit', AWA, 'S1');
            await t.revoke('S1', { chat: AWA });
            await t.wait(400);
            if (reports(t).length) return 'parti avant 7 h';
            t.advance(3);
            await t.until(() => reports(t).length, 2500);
            await t.wait(600);
            const [first, second] = reports(t);
            if (!first || second) return `${reports(t).length} rapports`;
            if (!/☀️ \*Bonjour ! Ce que tu as raté\* \(cette nuit\)[^]*secret de la nuit/.test(first.text) || /En retard/.test(first.text)) return first.text;
            const one = await asks(t, 'le 1');
            if (!/secret de la nuit/.test(one)) return `« le 1 » : ${one}`;
            await t.reconnect();
            t.advance(5);
            await t.wait(600);
            if (reports(t).length) return 'deuxième rapport le même jour';
            t.advance(24 * 60);
            await t.until(() => reports(t).length, 2500);
            if (reports(t).length !== 1) return 'pas de rapport le lendemain';
            const off = await asks(t, '.bot arrête le rapport du matin');
            if (off !== '✅ Plus de rapport du matin.') return off;
            t.advance(24 * 60);
            await t.wait(600);
            return reports(t).length === 1 && onlyMe(t) || 'encore un rapport après l\'arrêt';
        }]
    },
    {
        name: 'bot éteint à 7 h : le rapport part au retour, en le disant ; le réglage survit',
        lives: [async (t) => {
            until(t, 5);
            const set = await asks(t, '.bot envoie moi un rapport chaque matin a 6h30');
            return /6 h 30 \(heure GMT\), le premier aujourd'hui/.test(set) || set;
        }, async (t) => {
            until(t, 8); // connecté depuis assez longtemps pour avoir reçu la nuit
            await t.until(() => reports(t).length, 2500);
            const [first] = reports(t);
            if (!/En retard : je n'étais pas connecté à 6 h 30/.test(first?.text)) return String(first?.text);
            const state = await asks(t, '.bot le rapport est à quelle heure ?');
            return /chaque matin à 6 h 30/.test(state) || state;
        }]
    },
    {
        name: '« un rapport à 7h » : rien d\'automatique avant un oui',
        lives: [async (t) => {
            const question = await asks(t, '.bot envoie-moi un rapport à 7h');
            const other = await asks(t, '.bot envoie le rapport à Awa', AWA);
            if (!/^Rien envoyé : /.test(other)) return other;
            if (question !== 'Un rapport chaque matin à 7 h ? Réponds *oui* (5 minutes).') return question;
            const state = await asks(t, '.bot le rapport est activé ?');
            if (!/coupé/.test(state)) return state;
            await asks(t, '.bot envoie-moi un rapport à 7h');
            const yes = await asks(t, 'oui');
            return /^✅ Un rapport chaque matin à 7 h/.test(yes) || yes;
        }]
    },
    {
        name: 'une archive d\'avant cette fonction s\'ouvre et garde ses messages',
        lives: [async (t) => {
            await says(t, 'un vieux message', AWA, 'OLD1');
            return true;
        }, async (t) => {
            const { DatabaseSync } = require('node:sqlite');
            const archive = require(path.join(process.cwd(), 'lib/archive'));
            const me = t.account.get(A);
            t.account.run(me, () => archive.close());
            const db = new DatabaseSync(t.file('archive.db'));
            db.exec('ALTER TABLE messages DROP COLUMN once; DROP TABLE departures');
            db.close();
            await t.receive(viewOnce('NEUF'), { chat: AWA, id: 'NEW1' });
            await t.wait(200);
            const text = await asks(t, '.bot j\'ai raté quoi');
            const found = await asks(t, '.bot cherche vieux message');
            return /1 vue unique/.test(text) && /un vieux message/.test(found) || `${text}\n${found}`;
        }]
    },
    {
        name: 'deux utilisateurs : ni le rapport, ni le réglage de l\'un chez l\'autre',
        both: true,
        lives: [async (t, u) => {
            const other = pn(B);
            await t.knows();
            await aNight(t);
            await says(u, 'mot de B', AWA, 'B1');
            await u.revoke('B1', { chat: AWA });
            await u.wait(200);
            t.sent.splice(0); u.sent.splice(0);
            const theirs = await asks(u, '.bot j\'ai raté quoi', other, other);
            if (!/mot de B/.test(theirs) || /4512|Godwin|bien dit|départ|Statuts/.test(theirs)) return `B voit : ${theirs}`;
            const ours = await asks(t, '.bot j\'ai raté quoi');
            if (/mot de B/.test(ours) || !/4512/.test(ours)) return `A voit : ${ours}`;
            until(t, 6); // la même horloge pour les deux
            await asks(t, '.bot active le rapport du matin');
            t.advance(62);
            await t.until(() => reports(t).length > 1, 2500);
            await t.wait(400);
            if (reports(t).length !== 2 || reports(u).length !== 1) return `A : ${reports(t).length}, B : ${reports(u).length}`;
            return onlyMe(t) === true && onlyMe(u, other);
        }]
    }
];

run(__filename, TESTS, PHRASES);
