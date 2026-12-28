// Mon bilan (lot 4.2) : phrases, vrais chiffres, noms cachés, date de départ, styles, rien chez les autres, deux utilisateurs.
//
//   node tests/bilan.test.js            tout
//   node tests/bilan.test.js style      les essais dont le nom contient ce mot ; DETAIL=1 : les réponses du bot
const path = require('path');
const { A, B, pn, SELF, GROUP, STATUS, AWA, GODWIN, PAUL, inGroup } = require('./banc');
const { says, asks, onlyMe, run } = require('./lot2');
const { people, posts } = require('./statuts');

const recap = (label, more) => ({ action: 'recap_make', period: label, names: false, refused: undefined, ...more });
const PHRASES = [
    ['fais mon bilan 2026', recap('2026')], ['fé mon bilan stp', recap('2026')], ['mon bilan', recap('2026')], ['fais-moi mon bilan de l\'année', recap('2026')], ['mon wrapped', recap('2026')],
    ['fais mon bilan du mois', recap('décembre 2026')], ['mon billan de novembre', recap('novembre 2026')], ['bilan de la semaine', recap('cette semaine')], ['mon bilan du mois dernier', recap('novembre 2026')], ['bilan de l\'année dernière', recap('2025')],
    ['fais mon bilan avec les noms', recap('2026', { names: true })], ['fais mon bilan sans les noms', recap('2026')], ['fais mon bilan 2026 style 3', recap('2026', { style: 3 })], ['montre-moi les 3 styles de bilan', recap('2026', { style: 'all' })],
    ['garde le style 2', { action: 'recap_style', style: 2 }], ['je préfère le style 7', { action: 'recap_style', refused: 'style' }], ['fais mon bilan 2027', { action: 'recap_make', refused: 'future' }], ['fais le bilan de Awa', { action: 'recap_make', refused: 'other' }],
    // --- pièges
    ['ne fais pas mon bilan', null], ['joue mon bilan', { action: 'play' }], ['cherche bilan', { action: 'archive_search' }], ['préviens-moi si quelqu\'un dit bilan', { action: 'radar_add' }], ['publie mon bilan', { action: 'recap_make' }] // montré chez moi, avec « rien n'est publié »
];

const lib = (name) => require(path.join(process.cwd(), name));
// Les images arrivées chez moi depuis « from » ; sinon ce qui a été écrit à la place
async function images(t, words, count, chat = SELF) {
    const from = t.sent.length;
    await t.mine(words, chat);
    await t.until(() => t.sent.length >= from + count, 25000);
    await t.wait(300);
    return t.sent.slice(from);
}
const isCard = async ({ to, image, caption }, self = SELF) => {
    const { width, height, format } = await lib('node_modules/sharp')(image).metadata();
    return to === self && /^🪞 /.test(caption) && width === 1080 && height === 1920 && format === 'jpeg' || `${to} ${width}x${height} ${format} ${caption}`;
};
// Ce qui serait écrit sur l'image : les chiffres donnés au dessin
const spy = () => {
    const { STYLES } = lib('commands/bilan.js')._internal;
    const seen = [];
    for (const [n, draw] of Object.entries(STYLES)) STYLES[n] = (data) => { seen.push({ style: Number(n), ...data }); return draw(data); };
    return seen;
};
const life = async (t) => {
    await people(t);
    for (let i = 0; i < 3; i++) await says(t, 'salut', AWA);
    await t.mine('oui 😂', AWA);
    await t.mine('encore 😂', GODWIN);
    await t.receive({ audioMessage: { ptt: true, seconds: 90, mimetype: 'audio/ogg', directPath: 'V', mediaKey: 'KEY' } }, { chat: GODWIN, fromMe: true, id: t.id() });
    await says(t, 'groupe', inGroup(PAUL));
};

const TESTS = [
    {
        name: 'les 3 styles, puis celui que je garde, même après un redémarrage ; vrais chiffres, noms cachés, date de départ',
        lives: [async (t) => {
            await life(t);
            const seen = spy();
            const list = await images(t, '.bot fais mon bilan 2026', 3);
            if (list.length !== 3) return `${list.length} messages : ${list.map((s) => s.text || s.caption).join(' // ')}`;
            for (const one of list) { const ok = await isCard(one); if (ok !== true) return ok; }
            const [d] = seen;
            const got = JSON.stringify([d.total, d.mine, d.theirs, d.top, d.voice, d.emoji, d.group, d.days, d.people]);
            const want = JSON.stringify([7, 3, 4, [{ n: 4, label: 'N° 1' }, { n: 2, label: 'N° 2' }], 90, { emoji: '😂', n: 2 }, { n: 1, label: '' }, 1, 2]);
            if (got !== want) return `${got}, attendu ${want}`;
            if (!/^Depuis le \d+(?:er)? \S+ 20\d\d$/.test(d.since)) return `date de départ : ${d.since}`;
            if (list.some(({ caption }) => /Awa|Godwin|Paul/.test(caption)) || !/Pour garder ton préféré : « \.bot garde le style 2 »/.test(list[2].caption)) return list[2].caption;
            const kept = await asks(t, '.bot garde le style 2');
            return /^✅ Tes prochains bilans seront au style 2/.test(kept) && onlyMe(t) || kept;
        }, async (t) => {
            await people(t);
            const seen = spy();
            const list = await images(t, '.bot mon bilan avec les noms', 1);
            if (list.length !== 1 || await isCard(list[0]) !== true || seen[0].style !== 2) return `${list.length} messages, style ${seen[0]?.style}`;
            return seen[0].top.map(({ label }) => label).join() === 'Awa,Godwin' && /^🪞 Ton bilan : 20\d\d\.\nPour toi seul, rien n'est publié\.$/.test(list[0].caption) && !posts(t).length || JSON.stringify([seen[0].top, list[0].caption]);
        }]
    },
    {
        name: 'écrit chez quelqu\'un : l\'image arrive chez moi ; publiée sur ma demande, sans la légende du bot',
        lives: [async (t) => {
            await life(t);
            const list = await images(t, '.bot fais mon bilan du mois style 1', 1, AWA);
            if (list.length !== 1 || await isCard(list[0]) !== true) return `${list.length} messages`;
            await t.mine({ extendedTextMessage: { text: '.bot publie ça en statut', contextInfo: { stanzaId: 'CARTE', participant: SELF, quotedMessage: { imageMessage: { mimetype: 'image/jpeg', directPath: 'C', mediaKey: 'KEY', caption: list[0].caption } } } } });
            await t.until(() => posts(t).length || t.said(SELF, /oui/), 4000);
            if (!posts(t).length) await asks(t, 'oui');
            return posts(t).length === 1 && !/🪞|bilan/.test(posts(t)[0].text) || JSON.stringify(posts(t).map(({ text }) => text));
        }]
    },
    {
        name: 'année d\'avant, ou aucun message : dit, rien d\'inventé', later: 0,
        lives: [async (t) => {
            await people(t);
            const none = await asks(t, '.bot fais mon bilan 2026');
            if (!/^Je n'ai compté aucun message pour cette période \(2026\)\. Je compte depuis le \d/.test(none)) return none;
            await says(t, 'salut', AWA);
            const before = await asks(t, '.bot fais mon bilan de l\'année dernière');
            if (!/^Je n'ai compté aucun message pour cette période/.test(before)) return before;
            const other = await asks(t, '.bot fais le bilan de Awa');
            return /^Je fais seulement ton bilan à toi/.test(other) || other;
        }]
    },
    {
        name: 'historique de la liaison : compté, et l\'image le dit',
        lives: [async (t) => {
            await life(t);
            const at = Math.floor(Date.now() / 1000) - 5 * 24 * 3600;
            t.emit('messaging-history.set', { chats: [], contacts: [], syncType: 3, messages: Array.from({ length: 12 }, (_, i) => ({ key: { id: `H${i}`, remoteJid: PAUL, fromMe: i % 2 === 1 }, message: { conversation: 'avant' }, messageTimestamp: at + i })) });
            await t.wait(200);
            const seen = spy();
            const [one] = await images(t, '.bot fais mon bilan 2026 style 3', 1);
            return seen[0].total === 19 && seen[0].since === `Depuis le ${lib('lib/miroir.js').longDate(at * 1000)}` && /avant, j'ai seulement ce que WhatsApp m'a donné/.test(one.caption) || JSON.stringify([seen[0], one.caption]);
        }]
    },
    {
        name: 'deux utilisateurs : chacun son bilan', both: true,
        lives: [async (t, u) => {
            await life(t);
            const other = await asks(u, '.bot fais mon bilan 2026', undefined, pn(B));
            return /^Je n'ai compté aucun message/.test(other) && !u.sent.some(({ image }) => image) || other;
        }]
    }
];

run(__filename, TESTS, PHRASES);
