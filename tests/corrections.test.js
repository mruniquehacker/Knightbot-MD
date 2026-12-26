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

// TikTok : « connu » a une vidéo, « vide » n'en a pas, les autres n'existent pas. La vidéo n° 1 de la recherche ne se télécharge pas.
const fakeTiktok = () => {
    const lib = (name) => require(path.join(process.cwd(), 'lib', name));
    const { DownloadError } = lib('ytdlp');
    fakeYoutube({
        fetchInfo: async (url) => {
            if (/url-1/.test(url)) throw new DownloadError('Ce contenu est privé.');
            return { title: url, webpage_url: url, duration: 10 };
        },
        listChannelVideos: async (url) => {
            if (/@connu$/.test(url)) return [{ title: 'La danse', url: 'https://www.tiktok.com/url-danse' }];
            if (/@vide$/.test(url)) return [];
            throw new DownloadError('Ce contenu n’a pas pu être récupéré.');
        }
    });
    lib('tiktokSearch').searchTiktok = async (words) => {
        if (/panne/.test(words)) throw new Error('fetch failed');
        if (/rien/.test(words)) return [];
        return ['Un', 'Deux', 'Trois', 'Quatre'].map((title, i) => ({ title, account: 'a', url: `https://www.tiktok.com/url-${i + 1}` }));
    };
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
    },
    // --- 5. TikTok -----------------------------------------------------------
    {
        name: 'tiktok : compte introuvable, vide ou sans rapport : 3 résultats numérotés, et le numéro envoie la vidéo',
        prepare: () => fakeTiktok(),
        lives: [async (t) => {
            const videos = () => t.sent.filter((s) => s.video);
            for (const [words, chat] of [['.tiktok inconnu speed', SELF], ['.bot cherche inconnu speed sur tiktok', SELF], ['.tiktok @vide speed', GROUP], ['.tiktok chaîne connu zzz', AWA]]) {
                await t.ask(words, chat);
                const { text: said } = t.sent.at(-1);
                if (!/1\. Un[\s\S]*@a[\s\S]*2\. Deux[\s\S]*3\. Trois/.test(said) || /Quatre/.test(said)) return `${words} : ${said}`;
            }
            if (videos().length) return 'une vidéo est partie sans choix';
            await t.mine('2', AWA);
            if (!await t.until(() => videos().length)) return `« 2 » : ${t.sent.at(-1).text}`;
            if (!/url-2/.test(videos()[0].caption)) return `mauvaise vidéo : ${videos()[0].caption}`;
            await t.mine('2', AWA); // un message ordinaire, maintenant
            await t.wait(300);
            if (videos().length !== 1) return 'le second « 2 » a renvoyé la vidéo';
            await t.receive(text('1'), inGroup(GODWIN)); // quelqu'un d'autre répond à ma liste
            await t.wait(300);
            return videos().length === 1 || 'un autre membre a choisi à ma place';
        }, async (t) => { // la liste survit à un redémarrage
            await t.mine('9', GROUP);
            if (!await t.until(() => t.said(GROUP, /pas dans la liste/))) return '« 9 » sans réponse';
            await t.mine('3', GROUP);
            return await t.until(() => t.sent.some((s) => s.video && s.to === GROUP && /url-3/.test(s.caption))) || 'le choix est perdu après un redémarrage';
        }]
    },
    {
        name: 'tiktok : un compte trouvé envoie sa vidéo comme avant ; rien trouvé ou panne : c\'est dit',
        prepare: () => fakeTiktok(),
        lives: [async (t) => {
            await t.mine('.tiktok @connu danse');
            if (!await t.until(() => t.sent.some((s) => s.video && /url-danse/.test(s.caption)))) return t.sent.at(-1).text;
            await t.ask('.tiktok @vide rien');
            if (!/Je n’ai rien trouvé/.test(t.sent.at(-1).text)) return t.sent.at(-1).text;
            await t.ask('.tiktok @vide panne');
            if (!/recherche ne répond pas/.test(t.sent.at(-1).text)) return t.sent.at(-1).text;
            // une vidéo qui ne part pas : la liste reste, pour en choisir une autre
            await t.ask('.tiktok @vide speed');
            await t.ask('1');
            if (!/❌/.test(t.sent.at(-1).text)) return `vidéo impossible : ${t.sent.at(-1).text}`;
            await t.mine('2');
            return await t.until(() => t.sent.some((s) => s.video && /url-2/.test(s.caption))) || 'la liste est perdue après un échec';
        }]
    },
    // --- 7. Mention .credit --------------------------------------------------
    {
        name: 'mention : deux lignes vides avant elle, et une seule ligne de réponse à celui qui republie',
        both: true,
        lives: [async (t, u) => {
            await t.knows();
            await u.mine('.credit on', pn(B));
            await u.mine('.credit nom MawuLabs', pn(B));
            await t.receive(text('Bonjour à tous'), { ...statusOf(pn(B)), id: 'ST1' });
            await t.receive(image('IMG1'), { ...statusOf(pn(B)), id: 'ST2' }); // sans légende
            await t.wait(200);
            const from = t.sent.length;
            await t.mine('.repost Kofi 1');
            if (!await t.publishes(/^Bonjour à tous\n\n\n🔁 repris chez MawuLabs$/)) return `texte publié : ${JSON.stringify(t.calls.filter(([n]) => n === 'relayMessage').map(([, , m]) => m.extendedTextMessage?.text))}`;
            await t.until(() => t.said(SELF, /✅/, from));
            const said = t.sent.slice(from).map((s) => s.text);
            if (said.join() !== '✅ Republié, avec la mention de MawuLabs') return said.join(' | ');
            await t.mine('.repost Kofi dernier');
            if (!await t.publishes(/^🔁 repris chez MawuLabs$/)) return 'photo sans légende : la mention doit être seule';
            await t.mine('.repost Kofi tous');
            return await t.until(() => t.said(SELF, /^✅ 2 statuts republiés, avec la mention de MawuLabs$/)) || t.sent.at(-1).text;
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
