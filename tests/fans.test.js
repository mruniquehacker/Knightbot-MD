// Mes fans (lot 3.2) : phrases, classement, ceux qui ne regardent plus, vues qui manquent, redémarrage, deux utilisateurs.
//
//   node tests/fans.test.js            tout
//   node tests/fans.test.js plus       les essais dont le nom contient ce mot ; DETAIL=1 : les réponses du bot
const { B, pn, SELF, STATUS, AWA, GODWIN, PAUL, LIDS } = require('./banc');
const { asks, onlyMe, run } = require('./lot2');
const { posts, replying, people } = require('./statuts');

const fans = (what, more) => ({ action: 'fans_show', what, refused: undefined, ...more });
const PHRASES = [
    ['qui regarde le plus mes statuts ?', fans('top')], ['ki regarde le plus mes statu', fans('top')], ['c\'est qui mes fans', fans('top')], ['mes plus grands fans stp', fans('top')], ['qui mate mes stories', fans('top')], ['qui regarde mes statuts tous les jours', fans('top')],
    ['qui ne regarde plus mes statuts ?', fans('gone')], ['ki regarde plu mes statuts', fans('gone')], ['qui a arrêté de regarder mes statuts', fans('gone')],
    ['qui est toujours le premier à voir mes statuts', fans('first')], ['qui regarde mes statuts en premier', fans('first')],
    ['qui a vu mon statut', fans('one')], ['qui a vu ma story', fans('one')], ['cb de vues sur mon statut', fans('one')], ['combien de personnes ont vu mon dernier statut', fans('one')],
    ['est-ce que Awa regarde mes statuts', fans('person', { target: 'Awa' })], ['Paul regarde encore mes statuts ?', fans('person', { target: 'Paul' })], ['qui n\'a pas vu mon statut', { action: 'fans_show', refused: 'unseen' }],
    // --- pièges : ces phrases sont à d'autres fonctions
    ['qui a vu mon message', { action: 'seen_show' }], ['envoie-moi mes statuts', { action: 'status_send' }], ['enregistre les statuts de Paul', { action: 'status_save' }], ['préviens-moi dès que Awa publie un statut', { action: 'radar_add' }],
    ['qui a débloqué mon statut', { action: 'lock_show' }], ['joue mes fans', { action: 'play' }]
];

const DAY = 24 * 60;
// un statut publié avec le bot ; renvoie son identifiant
const byBot = async (t, words, more = '') => {
    const from = posts(t).length;
    await t.mine(`.bot publie en statut${more} : ${words}`);
    if (more) { await t.until(() => t.sent.some((s) => /^Publier/.test(s.text || ''))); await t.wait(100); await t.mine('oui'); }
    await t.until(() => posts(t).length > from);
    await t.wait(120);
    return posts(t).at(-1).id;
};
const byPhone = async (t, words) => {
    const id = t.id();
    await t.receive({ conversation: words }, { chat: STATUS, fromMe: true, participant: SELF, id });
    return id;
};
const watch = async (t, id, ...who) => { for (const [i, one] of who.entries()) await t.read(id, STATUS, one, Date.now() + i * 1000 - 5000); };

const TESTS = [
    {
        name: 'classement : une vue par personne et par statut, numéro et identifiant caché réunis, encore juste après un redémarrage',
        lives: [async (t) => {
            await people(t);
            const none = await asks(t, '.bot qui regarde le plus mes statuts ?');
            if (!/^Je n'ai encore noté aucun de tes statuts/.test(none)) return none;
            const one = await byBot(t, 'un'), two = await byBot(t, 'deux'), three = await byBot(t, 'trois');
            await watch(t, one, LIDS[AWA], AWA, GODWIN);
            await watch(t, two, GODWIN, LIDS[AWA]);
            await watch(t, three, AWA, SELF);
            await watch(t, 'STATUT-DE-QUELQU-UN', PAUL); // pas un de mes statuts
            t.emit('message-receipt.update', [{ key: { remoteJid: STATUS, id: three, fromMe: true, participant: PAUL }, receipt: { userJid: PAUL, receiptTimestamp: Math.floor(Date.now() / 1000) } }]); // reçu, pas vu
            return true;
        }, async (t) => {
            const top = await asks(t, '.bot qui regarde le plus mes statuts ?');
            if (!/^🏆 \*Tes fans\*\n3 statuts suivis, 30 derniers jours\n\n1\. Awa : 3 vus, 2 fois en premier\n2\. Godwin : 2 vus, 1 fois en premier\n\nCeux qui ont coupé leurs confirmations de lecture n'apparaissent pas\.\nJe compte depuis le .+\.$/.test(top)) return top;
            const first = await asks(t, '.bot qui regarde mes statuts en premier');
            if (!/1\. Awa : 2 fois en premier\n2\. Godwin : 1 fois en premier/.test(first)) return first;
            const awa = await asks(t, '.bot est-ce que Awa regarde mes statuts');
            if (!/^👀 Awa a vu 3 statuts sur 3 en 30 jours, 2 fois en premier\. Dernière fois : /.test(awa)) return awa;
            const paul = await asks(t, '.bot est-ce que Paul regarde mes statuts');
            if (!/^Paul : aucune vue reçue sur 3 statuts suivis\./.test(paul)) return paul;
            const last = await asks(t, '.bot qui a vu mon dernier statut ?');
            return /^👀 \*1 personne a vu ton dernier statut \(texte, .+\)\*\n\n1\. Awa, à \d\d:\d\d/.test(last) && onlyMe(t) || last;
        }]
    },
    {
        name: 'statuts publiés depuis le téléphone : sans vues reçues, c\'est dit et rien n\'est inventé ; reçues, elles comptent',
        lives: [async (t) => {
            await people(t);
            const phone = await byPhone(t, 'depuis le téléphone');
            t.advance(20);
            const top = await asks(t, '.bot qui regarde le plus mes statuts ?');
            if (!/^Je n'ai reçu aucune vue pour tes 1 dernier statut/.test(top) || !/⚠️ WhatsApp ne m'a envoyé aucune vue pour 1 statut publié depuis ton téléphone : il n'est pas compté/.test(top)) return top;
            const one = await asks(t, '.bot qui a vu mon dernier statut ?');
            if (!/^Je ne peux pas te dire qui a vu ton dernier statut \(texte, .+\) : tu l'as publié depuis ton téléphone, et WhatsApp ne m'envoie pas ses vues/.test(one)) return one;
            const bot = await byBot(t, 'avec le bot');
            await watch(t, bot, AWA);
            const mixed = await asks(t, '.bot qui regarde le plus mes statuts ?');
            if (!/1 statut suivi, 30 derniers jours\n\n1\. Awa : 1 vu, 1 fois en premier\n\n⚠️ WhatsApp ne m'a envoyé aucune vue pour 1 statut publié depuis ton téléphone/.test(mixed)) return mixed;
            await watch(t, phone, AWA, GODWIN);
            const both = await asks(t, '.bot qui regarde le plus mes statuts ?');
            if (!/2 statuts suivis/.test(both) || /⚠️/.test(both) || !/1\. Awa : 2 vus/.test(both)) return both;
            // en réponse à un statut précis
            const cited = await asks(t, replying('.bot qui a vu ce statut', { conversation: 'depuis le téléphone' }, { id: phone, from: SELF }));
            return /^👀 \*2 personnes ont vu ce statut/.test(cited) || cited;
        }]
    },
    {
        name: 'ne regardent plus : seulement avec assez de statuts, sans accuser ceux que j\'ai exclus',
        lives: [async (t) => {
            await people(t);
            for (let i = 0; i < 3; i++) await watch(t, await byBot(t, `avant ${i}`), AWA, GODWIN, PAUL);
            t.advance(9 * DAY);
            const few = await asks(t, '.bot qui ne regarde plus mes statuts ?');
            if (!/^Pas encore assez de statuts pour comparer : il m'en faut 3 de cette semaine et 3 d'avant\. J'en ai 0 et 3\./.test(few)) return few;
            for (let i = 0; i < 2; i++) await watch(t, await byBot(t, `après ${i}`), AWA);
            // réservé à Paul : il l'a vu, et ce statut ne prouve rien contre Godwin
            await watch(t, await byBot(t, 'pour Paul', ' seulement pour Paul'), PAUL);
            const still = await asks(t, '.bot qui ne regarde plus mes statuts ?');
            if (!/J'en ai 2 et 3\./.test(still)) return still;
            await watch(t, await byBot(t, 'après 3'), AWA);
            const gone = await asks(t, '.bot qui ne regarde plus mes statuts ?');
            return /^👋 \*Ne regardent plus depuis 7 jours\*\n3 statuts cette semaine, aucun vu par :\n\n1\. Godwin : 3 vus avant, le dernier le .+\n\nPeut-être aussi : /.test(gone) && !/Paul|Awa/.test(gone) || gone;
        }]
    },
    {
        name: 'deux utilisateurs : chacun ses vues ; « efface toutes mes données » les efface',
        both: true,
        lives: [async (t, u) => {
            await people(t);
            await people(u);
            await watch(t, await byBot(t, 'à moi'), AWA);
            const other = await asks(u, '.bot qui regarde le plus mes statuts ?', undefined, pn(B));
            if (!/^Je n'ai encore noté aucun/.test(other)) return other;
            const mine = await asks(t, '.bot qui regarde le plus mes statuts ?');
            if (!/1\. Awa : 1 vu/.test(mine)) return mine;
            await asks(t, '.bot efface toutes mes données');
            await asks(t, 'oui');
            const after = await asks(t, '.bot qui regarde le plus mes statuts ?');
            return /^Je n'ai encore noté aucun/.test(after) || after;
        }]
    }
];

run(__filename, TESTS, PHRASES);
