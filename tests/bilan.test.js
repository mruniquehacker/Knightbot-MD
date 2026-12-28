// Mon bilan (lot 4.2) : phrases, vrais chiffres, noms et photos, date de départ, modèle respecté, rien chez les autres, deux utilisateurs.
//
//   node tests/bilan.test.js            tout
//   node tests/bilan.test.js modèle     les essais dont le nom contient ce mot ; DETAIL=1 : les réponses du bot
const path = require('path');
const { A, B, pn, SELF, GROUP, STATUS, AWA, GODWIN, PAUL, inGroup } = require('./banc');
const { says, asks, onlyMe, run, drawn, withPhotos } = require('./lot2');
const { people, posts } = require('./statuts');

const recap = (label, more) => ({ action: 'recap_make', period: label, names: true, theme: 'clair', refused: undefined, ...more });
const PHRASES = [
    ['fais mon bilan 2026', recap('2026')], ['fé mon bilan stp', recap('2026')], ['mon bilan', recap('2026')], ['fais-moi mon bilan de l\'année', recap('2026')], ['mon wrapped', { action: 'wrap_make' }],
    ['fais mon bilan du mois', recap('décembre 2026')], ['mon billan de novembre', recap('novembre 2026')], ['bilan de la semaine', recap('cette semaine')], ['mon bilan du mois dernier', recap('novembre 2026')], ['bilan de l\'année dernière', recap('2025')],
    ['fais mon bilan avec les noms', recap('2026')], ['fais mon bilan sans les noms', recap('2026', { names: false })], ['fais mon bilan en noir', recap('2026', { theme: 'sombre' })], ['mon bilan du mois en mode sombre', recap('décembre 2026', { theme: 'sombre' })],
    ['fais mon bilan en noir sans les noms', recap('2026', { names: false, theme: 'sombre' })], ['mon bilan sans les noms et en noir stp', recap('2026', { names: false, theme: 'sombre' })], ['fais mon bilan en blanc', recap('2026')], ['mon bilan anonyme', recap('2026', { names: false })],
    ['fais mon bilan 2027', { action: 'recap_make', refused: 'future' }], ['fais le bilan de Awa', { action: 'recap_make', refused: 'other' }],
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
        name: 'le modèle : clair et sombre identiques aux deux exemples',
        lives: [async () => {
            const { draw } = lib('commands/bilan.js')._internal, sharp = lib('node_modules/sharp');
            const data = {
                titre: 'Mon 2026', periode: 'Depuis le 26 décembre', envoyes: 1544, recus: 9696, vocaux: 28 * 60, groupe: { nom: 'Les Boss de Lomé', total: 1044 }, emoji: { nombre: 135, image: await lib('lib/cartes.js').emojiImage('😭') },
                top: [['Awa', 440], ['Kevin', 415], ['Maman', 373], ['Josias K.', 229], ['Gracia', 142]].map(([nom, total]) => ({ nom, total })),
                parHeure: [3, 2, 1, 1, 1, 1, 2, 4, 10, 14, 16, 18, 24, 20, 17, 18, 22, 28, 33, 37, 45, 56, 72, 53]
            };
            for (const theme of ['clair', 'sombre']) {
                const [mine, model] = await Promise.all([Buffer.from(draw(data, theme)), path.join(__dirname, `bilan-${theme}.png`)].map((one) => sharp(one).removeAlpha().raw().toBuffer()));
                let far = 0;
                for (let i = 0; i < model.length; i++) if (Math.abs(mine[i] - model[i]) > 40) far++;
                if (mine.length !== model.length || far / model.length > 0.0005) return `${theme} : ${far} points différents`;
            }
            return true;
        }]
    },
    {
        name: 'vrais chiffres, vrais noms, photo ou initiales, jamais un numéro ; en noir ; sans les noms ; encore juste après un redémarrage',
        lives: [async (t) => {
            await life(t);
            await says(t, 'nouveau', pn('22899999999'));      // pas dans mon carnet : son nom WhatsApp
            await t.mine('allô', pn('22898888888'));        // aucun nom : jamais son numéro
            await says(t, '.play titre', AWA);
            return true;
        }, async (t) => {
            await people(t);
            withPhotos(t, [AWA]);
            const seen = drawn();
            const all = [...await images(t, '.bot fais mon bilan 2026', 1), ...await images(t, '.bot fais mon bilan en noir', 1), ...await images(t, '.bot fais mon bilan sans les noms', 1)];
            if (all.length !== 3) return `${all.length} messages : ${all.map((one) => one.text || one.caption).join(' // ')}`;
            for (const one of all) { const ok = await isCard(one); if (ok !== true) return ok; }
            const [light, dark, hidden] = seen;
            const from = `Depuis le ${lib('lib/miroir.js').shortDate(Date.now())}`;
            const want = ['Mon 2026', 'en messages.', from, '9', 'messages', '4 envoyés', '5 reçus', 'Mon top 4', 'Awa', '4', 'G', 'Godwin', '2', '3', 'Contact 3', '1', 'A', 'Ami', '1', '2 min', 'de vocaux envoyés'];
            if (JSON.stringify(light.words.slice(0, want.length)) !== JSON.stringify(want)) return JSON.stringify(light.words);
            if (!light.words.includes('fois mon emoji') || !light.words.includes('messages dans') || light.words.at(-1) !== 'MawuLabs Bot') return JSON.stringify(light.words);
            if (seen.some(({ svg }) => /8888888|9999999/.test(svg.replace(/base64,[^"]+/g, '')))) return 'un numéro est affiché';
            if (!/clip-path="url\(#p0\)"/.test(light.svg) || light.svg.split('clip-path=').length !== 2) return 'photo de Awa seulement';
            if (!dark.svg.includes('fill="#000000"') || JSON.stringify(dark.words) !== JSON.stringify(light.words)) return 'version sombre';
            if (/Awa|Godwin|Groupe/.test(hidden.words.join()) || /clip-path/.test(hidden.svg) || !hidden.words.includes('mon groupe préféré')) return JSON.stringify(hidden.words);
            return /^🪞 Ton bilan : 2026\. Messages privés et groupes\.\nPour toi seul, rien n'est publié\. /.test(all[0].caption) && onlyMe(t) && !posts(t).length || all[0].caption;
        }]
    },
    {
        name: 'écrit chez quelqu\'un : l\'image arrive chez moi ; publiée sur ma demande, sans la légende du bot',
        lives: [async (t) => {
            await life(t);
            const list = await images(t, '.bot fais mon bilan du mois', 1, AWA);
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
            const seen = drawn();
            const [one] = await images(t, '.bot fais mon bilan 2026', 1);
            return seen[0].words[3] === '19' && seen[0].words[2] === `Depuis le ${lib('lib/miroir.js').shortDate(at * 1000)}` && /avant, j'ai seulement ce que WhatsApp m'a donné/.test(one.caption) || JSON.stringify([seen[0].words, one.caption]);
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
