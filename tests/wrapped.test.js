// Mon Wrapped (lot 4) : phrases, vrais chiffres sur chaque image, 10 contacts, 10 groupes, mes statuts, écart avec la semaine d'avant,
// noms cachés, rien chez les autres, redémarrage, deux utilisateurs.
//
//   node tests/wrapped.test.js            tout
//   node tests/wrapped.test.js statuts    les essais dont le nom contient ce mot ; DETAIL=1 : les réponses du bot
const { B, pn, SELF, GROUP, STATUS, AWA, GODWIN, PAUL, inGroup, statusOf } = require('./banc');
const { says, asks, onlyMe, run, drawn, withPhotos } = require('./lot2');
const { people, posts } = require('./statuts');

const wrap = (only, period, more) => ({ action: 'wrap_make', only, period, names: true, theme: 'clair', refused: undefined, ...more });
const PHRASES = [
    ['fais mon wrapped', wrap(null, '2026')], ['fais une sorte de whatsapp wrapped', wrap(null, '2026')], ['mon wraped whatsap stp', wrap(null, '2026')], ['mon wrapped de la semaine', wrap(null, 'cette semaine')], ['mon année en images', wrap(null, '2026')],
    ['fais mon wrapped du mois sans les noms', wrap(null, 'décembre 2026', { names: false })], ['mon wrapped en noir', wrap(null, '2026', { theme: 'sombre' })], ['mon wrapped 2027', { action: 'wrap_make', refused: 'future' }],
    ['fais mon wrapped', wrap(null, '2026'), Date.UTC(2027, 0, 5, 14)], // début janvier : l'année qui vient de finir
    ['mes 10 contacts', wrap('contacts', '2026')], ['fais la liste des 10 contacts avec lesquels j\'interagis le plus', wrap('contacts', '2026')], ['à qui je parle le plus', wrap('contacts', '2026')], ['mon top 10 des contacts du mois', wrap('contacts', 'décembre 2026')],
    ['mes 10 groupes', wrap('groups', '2026')], ['les 10 groupes avec lesquels j\'interagis le plus', wrap('groups', '2026')], ['dans quel groupe je parle le plus', wrap('groups', '2026')],
    ['fais le bilan de mes statuts', wrap('statuses', undefined)], ['le bilan de mes statuts de la semaine', wrap('statuses', 'cette semaine')], ['mes statuts en chiffres', wrap('statuses', undefined)], ['quel est mon statut le plus vu', { action: 'wrap_make', only: 'statuses' }],
    // --- pièges
    ['mon bilan', { action: 'recap_make' }], ['à qui je parle le plus tard', { action: 'close_show' }], ['joue wrapped', { action: 'play' }], ['ne fais pas mon wrapped', null], ['quitte mes 10 groupes', null], ['supprime mes 10 contacts', null],
    ['qui parle le plus', { action: 'command' }], ['qui regarde le plus mes statuts', { action: 'fans_show' }], ['envoie mes 3 derniers statuts à Awa', { action: 'status_send' }], ['mes statuts programmés', { action: 'plan_list' }]
];

const DAY = 24 * 60;
async function make(t, words, count, chat = SELF) {
    const from = t.sent.length;
    await t.mine(words, chat);
    await t.until(() => t.sent.length >= from + count, 30000);
    await t.wait(300);
    return t.sent.slice(from);
}
const wrong = (list, count) => (list.length !== count || list.some(({ to, image, caption }) => to !== SELF || !image || !/^🪞 /.test(caption)) ? `${list.length} messages : ${list.map((s) => `${s.to} ${s.text || s.caption}`).join(' // ')}` : null);
const lacks = (words, ...wanted) => { const lost = wanted.filter((one) => !words.includes(one)); return lost.length ? `manque ${lost.join(', ')} dans ${JSON.stringify(words)}` : null; };
const status = async (t, words) => { const from = posts(t).length; await t.mine(`.bot publie en statut : ${words}`); await t.until(() => posts(t).length > from); await t.wait(120); return posts(t).at(-1).id; };
// vu « wait » secondes après ; l'horloge avance, une vue dans le futur n'existe pas
const watch = async (t, id, wait, ...who) => { t.advance(wait / 60); for (const one of who) await t.read(id, STATUS, one); };
const OTHER = '120363000000000099@g.us';

const TESTS = [
    {
        name: 'tout : huit images de styles différents chez moi, vrais chiffres, encore juste après un redémarrage ; sans les noms',
        lives: [async (t) => {
            await people(t);
            for (let i = 0; i < 6; i++) { await says(t, 'salut', AWA); t.advance(1); await t.mine('oui 😂', AWA); t.advance(1); }
            await says(t, 'mdr 😂', AWA);
            for (let i = 0; i < 3; i++) await t.mine('allô 🔥', GODWIN);
            await t.receive({ audioMessage: { ptt: true, seconds: 90, mimetype: 'audio/ogg', directPath: 'V', mediaKey: 'KEY' } }, { chat: GODWIN, id: t.id() });
            await t.mine('au groupe', GROUP); await t.mine('encore', GROUP);
            // très bavard, mais je n'y écris qu'une fois : après l'autre
            for (let i = 0; i < 8; i++) await says(t, 'bla', { chat: OTHER, participant: PAUL });
            await t.mine('hé', OTHER);
            await says(t, 'bla', inGroup(PAUL));
            const one = await status(t, 'un');
            await watch(t, one, 9, AWA);
            for (let i = 0; i < 2; i++) await t.receive({ conversation: `statut ${i}` }, { ...statusOf(PAUL), id: `S${i}` });
            await t.receive({ conversation: 'statut 0' }, { ...statusOf(PAUL), id: 'S0' }); // redonné par WhatsApp : pas compté deux fois
            return true;
        }, async (t) => {
            t.advance(20); // l'horloge repart de la vraie heure : après la première vie
            await people(t);
            withPhotos(t, [AWA]);
            const seen = drawn(), list = await make(t, 'bot fais mon wrapped', 8, AWA); // écrit chez Awa, sans le point
            const bad = wrong(list, 8);
            if (bad) return bad;
            if (!/^🪞 Ton Wrapped : \d{4}, en 8 images\.\n[^]*rien n'est publié/.test(list[0].caption) || !/^🪞 Et ta carte de joueur : \d\d sur 99\.$/.test(list[7].caption)) return list[0].caption + list[7].caption;
            const [cover, contacts, groups, rhythm, moods, folks, statuses] = seen.map(({ words }) => words);
            const ko = lacks(cover, 'WRAPPED', '29', '12 envoyés', '17 reçus', 'groupes où') || lacks(contacts, 'Mes 2 contacts', 'Awa', '13', 'Godwin', '4') || lacks(groups, 'Mes 2 groupes', 'mes messages sur 3 dans le groupe', 'mon message sur 9 dans le groupe')
                || lacks(rhythm, 'Mon rythme.', 'mon heure de pointe', '12') || lacks(moods, '6 fois', 'rire reçu') || lacks(folks, 'Le plus rapide', 'répond en 1 min', 'Star du vocal') || lacks(statuses, 'Mes statuts.', 'statut', 'vue', 'Awa', 'la vue la plus rapide', 'Chez mes contacts, Paul publie le plus : 2 statuts');
            if (ko) return ko;
            if (groups.indexOf('mes messages sur 3 dans le groupe') > groups.indexOf('mon message sur 9 dans le groupe')) return 'groupes : classés par ce que j\'y écris';
            if (!/clip-path/.test(seen[1].svg)) return 'photo de Awa absente';
            if (seen.some(({ words }) => /undefined|NaN|null|\d{8}/.test(words.join(' ')))) return JSON.stringify(seen.map(({ words }) => words));
            if (new Set(seen.map(({ svg }) => /<rect width="1080" height="1920" fill="(#\w+)"/.exec(svg)[1])).size !== 8) return 'deux images ont le même fond';
            const hidden = drawn(), masked = await make(t, '.bot fais mon wrapped sans les noms en noir', 8);
            if (wrong(masked, 8) || /Awa|Godwin|Paul|Kofi/.test(JSON.stringify(hidden.map(({ words }) => words))) || hidden.some(({ svg }) => /clip-path/.test(svg))) return `noms cachés : ${JSON.stringify(hidden.map(({ words }) => words))}`;
            return onlyMe(t) && !posts(t).length || 'écrit ailleurs';
        }]
    },
    {
        name: 'une seule image : mes 10 contacts, mes 10 groupes ; dix lignes au plus, aucun numéro affiché',
        lives: [async (t) => {
            await people(t);
            const none = await asks(t, '.bot mes 10 contacts');
            if (!/^Je n'ai compté aucun message pour cette période/.test(none)) return none;
            for (let i = 0; i < 12; i++) await says(t, 'salut', pn(`2289100000${String(i).padStart(2, '0')}`));
            const nowhere = await asks(t, '.bot mes 10 groupes');
            if (!/^Je n'ai compté aucun message de groupe/.test(nowhere)) return nowhere;
            for (let i = 0; i < 12; i++) await says(t, 'salut', { chat: `1203630000000001${String(i).padStart(2, '0')}@g.us`, participant: PAUL });
            const seen = drawn(), list = [...await make(t, 'bot mes 10 contacts', 1), ...await make(t, 'bot mes 10 groupes', 1)];
            return wrong(list, 2) || lacks(seen[0].words, 'Mes 10 contacts') || lacks(seen[1].words, 'Mes 10 groupes', 'rien écrit sur 1 dans le groupe') || (/22891/.test(JSON.stringify(seen.map(({ words }) => words))) ? 'un numéro est affiché' : true);
        }]
    },
    {
        name: 'statuts : vues, fans, statut star, réponses ; ce que WhatsApp ne dit pas n\'est pas compté ; l\'écart seulement si la semaine d\'avant est comptée',
        lives: [async (t) => {
            await people(t);
            const none = await asks(t, '.bot fais le bilan de mes statuts');
            if (!/^Je n'ai reçu aucune vue pour tes statuts des 30 derniers jours/.test(none)) return none;
            // un lundi à 1 h, puis le mercredi, une semaine sans rien, et trois autres semaines
            const monday = () => { const now = Date.now(), at = new Date(now); t.advance((8 - (at.getUTCDay() || 7)) * DAY - at.getUTCHours() * 60 - at.getUTCMinutes() + 60); };
            monday();
            for (let i = 0; i < 3; i++) await watch(t, await status(t, `avant ${i}`), 30, AWA, GODWIN);
            const seen = drawn();
            const first = await make(t, '.bot le bilan de mes statuts de la semaine', 1);
            if (wrong(first, 1) || lacks(seen[0].words, '3', '6', 'par 2 personnes') || seen[0].words.some((one) => /en une semaine/.test(one))) return `première : ${JSON.stringify(seen[0]?.words)} ${wrong(first, 1)}`;
            monday();
            const star = await status(t, 'star');
            await watch(t, star, 5, AWA, GODWIN, PAUL);
            for (let i = 0; i < 3; i++) await watch(t, await status(t, `après ${i}`), 60, AWA, GODWIN);
            await t.receive({ extendedTextMessage: { text: 'trop beau', contextInfo: { stanzaId: star, participant: SELF, remoteJid: STATUS } } }, { chat: AWA, id: t.id() });
            await t.receive({ reactionMessage: { key: { remoteJid: STATUS, id: star, fromMe: true }, text: '❤️' } }, { ...statusOf(PAUL), id: t.id() });
            await t.receive({ conversation: 'depuis le téléphone' }, { chat: STATUS, fromMe: true, participant: SELF, id: t.id() });
            const second = await make(t, '.bot le bilan de mes statuts de la semaine', 1);
            const { words } = seen[1];
            if (!words.some((one) => /^[4-8] s$/.test(one))) return `vue la plus rapide : ${JSON.stringify(words)}`;
            const ko = wrong(second, 1) || lacks(words, '4', '9', 'par 3 personnes', '+50 % en une semaine', 'Awa', '4 vus sur 4', 'Paul', '1 vu sur 4', '3 vues', 'mon statut star', 'la vue la plus rapide', '2', 'réponses et réactions');
            if (ko) return ko;
            if (!/1 statut sans aucune vue reçue : pas compté\./.test(second[0].caption)) return second[0].caption;
            // sur la carte aussi
            for (let i = 0; i < 10; i++) await t.mine(`message ${i}`, AWA);
            await make(t, '.bot fais ma carte de la semaine', 1);
            return lacks(seen[2].words, '9 vues', 'sur 4 statuts') || true;
        }]
    },
    {
        name: 'carte de la semaine : l\'écart avec la semaine d\'avant, au même jour',
        lives: [async (t) => {
            await people(t);
            const at = new Date();
            t.advance((8 - (at.getUTCDay() || 7)) * DAY);
            for (let i = 0; i < 12; i++) await t.mine(`message ${i}`, AWA);
            t.advance(7 * DAY);
            for (let i = 0; i < 6; i++) await t.mine(`message ${i}`, AWA);
            for (let i = 0; i < 6; i++) await t.receive({ stickerMessage: { mimetype: 'image/webp', directPath: 'Q2', mediaKey: 'KEY' } }, { chat: AWA, fromMe: true, id: t.id() });
            const seen = drawn(), list = await make(t, '.bot fais ma carte de la semaine', 1), [{ words } = { words: [] }] = seen;
            return wrong(list, 1) || words.some((one) => /^\+\d+ sur la semaine d'avant$/.test(one)) && words.some((one) => /^Stickers \(\+\d+\)$/.test(one)) || JSON.stringify(words);
        }]
    },
    {
        name: 'deux utilisateurs : chacun son Wrapped ; « efface toutes mes données » efface aussi les statuts comptés', both: true,
        lives: [async (t, u) => {
            await people(t);
            await says(t, 'salut', AWA);
            await t.receive({ conversation: 'statut' }, { ...statusOf(PAUL), id: 'S1' });
            const other = await asks(u, '.bot fais mon wrapped', undefined, pn(B));
            if (!/^Je n'ai compté aucun message/.test(other)) return other;
            const count = () => t.account.run(t.account.get('22890000000'), () => require(require('path').join(process.cwd(), 'lib/archive.js')).one('SELECT COUNT(*) AS n FROM status_days').n);
            if (count() !== 1) return `${count()} compté`;
            await asks(t, '.bot efface toutes mes données');
            await asks(t, 'oui');
            return count() === 0 || 'encore là';
        }]
    }
];

run(__filename, TESTS, PHRASES);
