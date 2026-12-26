// Corrections du 26/12/2026, après les essais sur téléphone : droits, phrases, menu, YouTube, TikTok,
// stickers avec son, mention et signature.
//
//   node tests/corrections.test.js              tous
//   node tests/corrections.test.js signature    ceux dont le nom contient ce mot
//   DETAIL=1 node tests/corrections.test.js     montre ce que le bot a répondu
//
// Entre deux vies, le bot est tué net puis redémarre. Rien de réel n'est touché (voir banc.js).
const fs = require('fs');
const path = require('path');
const { A, B, pn, SELF, GROUP, STATUS, GODWIN, AWA, PAUL, LIDS, image, viewOnce, tagging, statusOf, inGroup, live, bench } = require('./banc');

const text = (words) => ({ conversation: words });
const PICTURE = fs.readFileSync(path.join(__dirname, '../assets/bot_image.jpg'));
// Remplace yt-dlp : answers.fetchInfo, answers.downloadMedia... (à appeler dans prepare, avant le démarrage du bot)
const fakeYoutube = (answers = {}) => {
    const file = path.join(process.cwd(), 'temp-faux-media');
    fs.writeFileSync(file, 'MEDIA');
    Object.assign(require(path.join(process.cwd(), 'lib/ytdlp')), {
        fetchInfo: async () => ({ title: 'Titre', webpage_url: 'https://www.youtube.com/watch?v=1', duration: 100 }),
        downloadMedia: async () => ({ filePath: file, cleanup: () => { } }),
        ...answers
    });
};

const TESTS = [
    // --- 1. Suppressions -----------------------------------------------------
    {
        name: 'droits : personne d\'autre que moi ne lance une commande, même avec un ancien mode public',
        lives: [async (t) => {
            fs.writeFileSync(t.file('mode.json'), '{"isPublic":true}');
            fs.writeFileSync(t.file('pendu.json'), '{}');
            return true;
        }, async (t) => {
            const left = ['mode.json', 'pendu.json'].filter((name) => fs.existsSync(t.file(name)));
            if (left.length) return `restent : ${left}`;
            t.world.group.participants.find((p) => p.id === GODWIN).admin = 'admin';
            const from = t.sent.length;
            for (const words of ['.ping', '.menu', '.tagall', '.kick', '.vv', '.sticker', '.repost Awa', '.bot joue Tiakola']) {
                await t.receive(text(words), { chat: AWA });
                await t.receive(text(words), inGroup(GODWIN)); // même un admin du groupe
            }
            await t.wait(500);
            if (t.sent.length > from) return `répondu : ${t.sent[from].to} ${t.sent[from].text}`;
            await t.mine('.ping', GROUP);
            return t.until(() => t.said(GROUP, /Pong/));
        }]
    },
    // --- 2. Langage naturel --------------------------------------------------
    {
        name: 'phrases : « génère une image » crée l\'image, « joue la vidéo » envoie une vidéo, pas un audio',
        prepare: () => {
            fakeYoutube();
            const real = global.fetch;
            global.fetch = async (url, ...rest) => (/pollinations/.test(url) ? new Response(PICTURE, { headers: { 'content-type': 'image/jpeg' } }) : real(url, ...rest));
        },
        lives: [async (t) => {
            await t.mine('.bot génère une image de coucher de soleil');
            if (!await t.until(() => t.sent.some((s) => s.image && /coucher de soleil/.test(s.caption || '')))) return 'pas d\'image';
            await t.mine('.bot joue moi la vidéo coeur de pirate de tiakola');
            if (!await t.until(() => t.sent.some((s) => s.video))) return `pas de vidéo : ${t.sent.at(-1).text}`;
            if (t.sent.some((s) => s.audio)) return 'un audio est parti';
            await t.mine('.bot joue Cœur de pirate');
            if (!await t.until(() => t.sent.some((s) => s.audio))) return 'plus d\'audio pour une chanson';
            // la question posée attend la réponse
            await t.ask('.bot joue la vidéo');
            const from = t.sent.length;
            await t.mine('La nocturne');
            return await t.until(() => t.sent.slice(from).some((s) => s.video)) || 'la réponse à « Quel titre ? » n\'envoie pas de vidéo';
        }]
    },
    {
        name: 'phrases : exclure par le nom demande « oui », et ne touche jamais une personne absente du groupe',
        lives: [async (t) => {
            await t.knows();
            t.emit('contacts.upsert', [{ id: PAUL, name: 'Paul' }, { id: pn('22890000077'), name: 'Yao' }]);
            await t.wait(100);
            await t.ask('.bot exclus Yao', GROUP);
            if (!t.said(GROUP, /Yao n'est pas dans ce groupe/)) return t.sent.at(-1).text;
            await t.ask('.bot exclus Paul'); // dans ma discussion
            if (!t.said(SELF, /dans le groupe concerné/)) return t.sent.at(-1).text;
            await t.ask('.bot exclus Paul', GROUP);
            if (!t.said(GROUP, /Exclure .*Paul/)) return t.sent.at(-1).text;
            if (/22890000003/.test(t.sent.at(-1).text)) return 'numéro entier montré dans le groupe';
            const kicked = () => t.calls.filter(([name, , , action]) => name === 'groupParticipantsUpdate' && action === 'remove');
            if (kicked().length) return 'exclu sans attendre « oui »';
            return true;
        }, async (t) => { // la question survit à un redémarrage
            await t.mine('oui', GROUP);
            return t.did('groupParticipantsUpdate', (chat, people, action) => action === 'remove' && people.join() === PAUL);
        }]
    }
];

if (process.argv[2] === '--phase') {
    const { index, step } = JSON.parse(process.argv[3]);
    const test = TESTS[index];
    live({ step: `vie${step}`, prepare: test.prepare }, async ({ open, result }) => {
        const t = await open(A, true);
        const u = test.both && await open(B, false);
        result.verdict = await test.lives[step](t, u);
        result.sent = t.sent.slice(-6).map((s) => `${s.to} ${s.text || s.caption || (s.file ? '(média)' : JSON.stringify(s.delete || {}))}`.slice(0, 600));
    });
} else main();

async function main() {
    const words = process.argv.slice(2).map((word) => word.toLowerCase());
    const { slot, life } = bench(__filename);
    let passed = 0, failed = 0;
    await Promise.all(TESTS.map((test, index) => (words.length && !words.some((word) => test.name.toLowerCase().includes(word)) ? null : slot(async (accounts) => {
        for (let step = 0; step < test.lives.length; step++) {
            const { verdict, crash, sent, logs } = await life(accounts, { index, step });
            if (verdict === true) continue;
            failed++;
            console.log(`ÉCHEC  ${test.name}${typeof verdict === 'string' ? ` : ${verdict.slice(0, 500)}` : ''}`);
            if (process.env.DETAIL || crash) console.log(JSON.stringify({ vie: step + 1, crash, sent, logs }, null, 1));
            return;
        }
        passed++;
        console.log(`OK     ${test.name}`);
    }))));
    console.log(`\ntotal : ${passed} réussis, ${failed} échecs`);
    process.exit(failed ? 1 : 0);
}
