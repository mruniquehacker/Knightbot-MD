// Ma carte de joueur (lot 4.4) : phrases, vrais chiffres, note vide sans données, mon nom sur demande, deux utilisateurs.
//
//   node tests/carte.test.js            tout
//   node tests/carte.test.js nom        les essais dont le nom contient ce mot ; DETAIL=1 : les réponses du bot
const path = require('path');
const { B, pn, SELF, AWA, GODWIN } = require('./banc');
const { says, asks, onlyMe, run, drawn, withPhotos } = require('./lot2');
const { people, posts } = require('./statuts');

const card = (more) => ({ action: 'card_make', names: true, theme: 'clair', refused: undefined, ...more });
const PHRASES = [
    ['fais ma carte', card()], ['ma carte de joueur', card()], ['fait ma karte stp', card()], ['montre-moi ma carte fifa', card()], ['je veux ma carte', card()], ['fais-moi une carte de joueur', card()], ['ma note sur 100', card()],
    ['fais moi ma carte 2026', card({ period: '2026' })], ['fais ma carte de la semaine', card({ period: 'cette semaine' })], ['ma carte de la semaine dernière en noir', card({ period: 'la semaine dernière', theme: 'sombre' })], ['ma carte du mois', card({ period: 'décembre 2026' })], ['ma carte 2027', { action: 'card_make', refused: 'future' }],
    ['fais ma carte avec mon nom', card()], ['fais ma carte sans mon nom', card({ names: false })], ['ma carte de joueur en noir', card({ theme: 'sombre' })], ['fais la carte de joueur de Paul', { action: 'card_make', refused: 'other' }],
    // --- pièges
    ['ne fais pas ma carte', null], ['où est ma carte de crédit', null], ['joue ma carte', { action: 'play' }], ['supprime la carte de Paul', null]
];

const inside = () => require(path.join(process.cwd(), 'commands/carte.js'))._internal;
async function make(t, words, chat = SELF) {
    const from = t.sent.length;
    await t.mine(words, chat);
    await t.until(() => t.sent.length > from, 20000);
    await t.wait(200);
    return t.sent.slice(from);
}

const TESTS = [
    {
        name: 'une image chez moi, vrais chiffres ; encore juste après un redémarrage, écrite ailleurs',
        lives: [async (t) => {
            await people(t);
            const few = await asks(t, '.bot fais ma carte');
            if (!/^Pas encore de carte : il me faut au moins 10 messages de toi, j'en ai 0\. Je compte depuis le \d/.test(few)) return few;
            await says(t, 'coucou', AWA);
            t.advance(4);
            for (let i = 0; i < 9; i++) await t.mine(`message ${i}`, AWA);
            await says(t, 'mdr 😂', AWA);
            await t.receive({ audioMessage: { ptt: true, seconds: 120, mimetype: 'audio/ogg', directPath: 'V', mediaKey: 'KEY' } }, { chat: GODWIN, fromMe: true, id: t.id() });
            return true;
        }, async (t) => {
            await people(t);
            const { stats, note, messages, periode } = await t.account.run(t.account.get('22890000000'), () => inside().gather(t.fakeSocket()));
            const facts = Object.fromEntries(stats.map(({ key, fact }) => [key, fact]));
            if (messages !== 10 || facts.speed !== 'répond en 4 min' || facts.humour !== '1 rire reçu' || facts.voice !== '2 min en tout' || facts.loyal !== '1 jour de suite' || !/^Depuis le /.test(periode)) return JSON.stringify([messages, facts, periode]);
            if (note < 60 || note > 99) return `note ${note}`;
            const list = await make(t, '.bot fais ma carte', AWA); // écrit chez Awa
            const { width, height } = await require(path.join(process.cwd(), 'node_modules/sharp'))(list[0].image).metadata();
            if (list.length !== 1 || list[0].to !== SELF || width !== 1080 || height !== 1920) return `${list.length} ${list[0].to} ${width}x${height}`;
            if (!new RegExp(`^🪞 Ta carte de joueur : ${note} sur 99\\. `).test(list[0].caption)) return list[0].caption;
            // la phrase de l'utilisateur, puis la semaine : une seule image chacune, sans question
            const seen = drawn();
            const [year, week] = [await make(t, '.bot fais moi ma carte 2026'), await make(t, 'bot fais ma carte de la semaine')];
            if (year.length !== 1 || !/Période : 2026\./.test(year[0].caption) || !seen[0].words.includes('Mon 2026')) return JSON.stringify(year.map((s) => s.text || s.caption));
            if (week.length !== 1 || !/Période : cette semaine\./.test(week[0].caption) || !seen[1].words.includes('Ma semaine')) return JSON.stringify(week.map((s) => s.text || s.caption));
            if (!seen[1].words.includes('mon numéro 1') || !seen[1].words.includes('mon record en un jour') || seen[1].words.some((one) => /d'avant/.test(one))) return JSON.stringify(seen[1].words); // rien avant : aucun écart inventé
            const other = await asks(t, '.bot fais la carte de joueur de Paul');
            return /^Je sais faire seulement ta carte à toi/.test(other) && onlyMe(t) && !posts(t).length || other;
        }]
    },
    {
        name: 'notes : pas de réponse, pas de note ; plus je réponds vite, plus elle monte ; toujours entre 30 et 99',
        lives: [async () => {
            const { statsOf, titleOf } = inside();
            const base = { mine: 100, replies: 0, replyMs: 0, laughs: 0, voiceSeconds: 0, night: 0, stickers: 0 };
            const speed = (minutes) => statsOf({ ...base, replies: 1, replyMs: minutes * 60000 }, 0, 30)[0].note;
            if (statsOf(base, 0, 30)[0].note !== null || !(speed(1) > speed(10) && speed(10) > speed(120)) || speed(0) !== 99 || speed(100000) !== 30) return [speed(0), speed(1), speed(10), speed(120)].join();
            const all = statsOf({ mine: 1, replies: 1, replyMs: 1, laughs: 500, voiceSeconds: 1e9, night: 1, stickers: 1 }, 900, 1).map(({ note }) => note);
            if (all.some((note) => note < 30 || note > 99)) return all.join();
            return titleOf(statsOf({ ...base, night: 60 }, 0, 30))[0] === 'Hibou de nuit' && titleOf(statsOf(base, 0, 30))[0] === 'Le Débutant' || 'titre';
        }]
    },
    {
        name: 'mon nom et ma photo, sauf « sans mon nom » ; deux utilisateurs : chacun sa carte', both: true,
        lives: [async (t, u) => {
            await people(t);
            for (let i = 0; i < 10; i++) await t.mine(`message ${i}`, AWA);
            withPhotos(t, [SELF]);
            const seen = drawn();
            await make(t, '.bot fais ma carte');
            await make(t, '.bot fais ma carte sans mon nom');
            if (seen.length !== 2 || !seen[0].words.includes('Kofi') || !/clip-path/.test(seen[0].svg) || seen[1].words.includes('Kofi') || /clip-path/.test(seen[1].svg)) return JSON.stringify(seen.map(({ words }) => words));
            const other = await asks(u, '.bot fais ma carte', undefined, pn(B));
            return /j'en ai 0\./.test(other) || other;
        }]
    }
];

run(__filename, TESTS, PHRASES);
