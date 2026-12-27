// Ma carte de joueur (lot 4.4) : phrases, vrais chiffres, note vide sans données, mon nom sur demande, deux utilisateurs.
//
//   node tests/carte.test.js            tout
//   node tests/carte.test.js nom        les essais dont le nom contient ce mot ; DETAIL=1 : les réponses du bot
const path = require('path');
const { B, pn, SELF, AWA, GODWIN } = require('./banc');
const { says, asks, onlyMe, run } = require('./lot2');
const { people, posts } = require('./statuts');

const card = (more) => ({ action: 'card_make', names: false, refused: undefined, ...more });
const PHRASES = [
    ['fais ma carte', card()], ['ma carte de joueur', card()], ['fait ma karte stp', card()], ['montre-moi ma carte fifa', card()], ['je veux ma carte', card()], ['fais-moi une carte de joueur', card()], ['ma note sur 100', card()],
    ['fais ma carte avec mon nom', card({ names: true })], ['fais ma carte sans mon nom', card()], ['fais la carte de joueur de Paul', { action: 'card_make', refused: 'other' }],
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
        name: 'une image chez moi, vrais chiffres ; mon nom seulement si je le demande ; encore juste après un redémarrage',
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
            const { stats, note, messages, since } = await t.account.run(t.account.get('22890000000'), () => inside().gather(t.fakeSocket()));
            const facts = Object.fromEntries(stats.map(({ key, fact }) => [key, fact]));
            if (messages !== 10 || facts.speed !== 'répond en 4 min' || facts.humour !== '1 rire reçu' || facts.voice !== '2 min en tout' || facts.loyal !== '1 jour de suite' || !/^Depuis le /.test(since)) return JSON.stringify([messages, facts, since]);
            if (note < 60 || note > 99) return `note ${note}`;
            const list = await make(t, '.bot fais ma carte', AWA); // écrit chez Awa
            const { width, height } = await require(path.join(process.cwd(), 'node_modules/sharp'))(list[0].image).metadata();
            if (list.length !== 1 || list[0].to !== SELF || width !== 1080 || height !== 1920) return `${list.length} ${list[0].to} ${width}x${height}`;
            if (!new RegExp(`^🪞 Ta carte de joueur : ${note} sur 99\\. `).test(list[0].caption) || /Kofi/.test(list[0].caption)) return list[0].caption;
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
        name: 'nom demandé ; deux utilisateurs : chacun sa carte', both: true,
        lives: [async (t, u) => {
            await people(t);
            for (let i = 0; i < 10; i++) await t.mine(`message ${i}`, AWA);
            const seen = [];
            const cartes = require(path.join(process.cwd(), 'lib/cartes.js'));
            const { render } = cartes;
            cartes.render = (parts, more) => { seen.push(parts.flat(9).join('')); return render(parts, more); };
            await make(t, '.bot fais ma carte');
            await make(t, '.bot fais ma carte avec mon nom');
            if (seen.length !== 2 || />Kofi</.test(seen[0]) || !/>Kofi</.test(seen[1])) return `${seen.length} images`;
            const other = await asks(u, '.bot fais ma carte', undefined, pn(B));
            return /j'en ai 0\./.test(other) || other;
        }]
    }
];

run(__filename, TESTS, PHRASES);
