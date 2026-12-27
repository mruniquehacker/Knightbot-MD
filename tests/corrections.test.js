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
    const file = path.join(process.cwd(), 'temp-faux-media.m4a');
    fs.writeFileSync(file, 'MEDIA');
    Object.assign(require(path.join(process.cwd(), 'lib/audioFile')), { probe: async () => ({ seconds: 100, codec: 'aac' }), song: async (source, _dir, { title, artist }) => ({ file: source, mimetype: 'audio/mp4', seconds: 100, title, artist }) });
    Object.assign(require(path.join(process.cwd(), 'lib/ytdlp')), {
        fetchInfo: async () => ({ title: 'Titre', webpage_url: 'https://www.youtube.com/watch?v=1', duration: 100 }),
        searchPage: async () => ({ list: [{ id: 'aaaaaaaaaaa', title: 'Cœur de pirate, la nocturne', channel: 'Tiakola', duration: 100 }] }),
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
            global.fetch = async (url, ...rest) => (/pollinations/.test(url) ? new Response(PICTURE, { headers: { 'content-type': 'image/jpeg' } })
                : /api\.deezer/.test(url) ? new Response(JSON.stringify({ data: [{ title: 'Cœur de pirate, la nocturne', artist: { name: 'Tiakola' }, duration: 100, rank: 900000 }] })) : real(url, ...rest));
        },
        lives: [async (t) => {
            await t.mine('.bot génère une image de coucher de soleil');
            if (!await t.until(() => t.sent.some((s) => s.image && /coucher de soleil/.test(s.caption || '')))) return 'pas d\'image';
            await t.mine('.bot joue moi la vidéo coeur de pirate de tiakola');
            if (!await t.until(() => t.sent.some((s) => s.video))) return `pas de vidéo : ${t.sent.at(-1).text}`;
            if (t.sent.some((s) => s.audio)) return 'un audio est parti';
            await t.mine('.bot joue Cœur de pirate');
            if (!await t.until(() => t.sent.some((s) => s.audio))) return `plus d'audio pour une chanson : ${t.sent.at(-1).text}`;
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
        name: 'tiktok : compte introuvable, vide ou sans rapport : la meilleure vidéo part, sans question ; « pas le bon » envoie la suivante',
        prepare: () => fakeTiktok(),
        lives: [async (t) => {
            const videos = () => t.sent.filter((s) => s.video);
            let n = 0;
            for (const [words, chat] of [['.tiktok inconnu speed', SELF], ['.bot cherche inconnu speed sur tiktok', SELF], ['.tiktok @vide speed', GROUP], ['.tiktok chaîne connu zzz', AWA]]) {
                const from = t.sent.length;
                await t.mine(words, chat);
                if (!await t.until(() => t.sent.slice(from).some((s) => s.react?.text === '')) || videos().length !== ++n) return `${words} : ${t.sent.at(-1).text}`;
                // « Un » ne se télécharge pas : « Deux » part, sans un mot
                const shape = t.sent.slice(from).map((s) => (s.react ? `react ${s.react.text}` : s.video ? s.caption : s.text)).join();
                if (shape !== 'react ⏳,🎵 https://www.tiktok.com/url-2,react ') return `${words} : ${shape}`;
            }
            const from = t.sent.length;
            for (const words of ['2', 'non']) await t.mine(words, AWA); // des messages ordinaires
            await t.receive(text('non'), inGroup(GODWIN));
            await t.wait(300);
            if (t.sent.length !== from) return 'message ordinaire pris pour une réponse';
            t.keep({ id: `S${t.sent.indexOf(videos().at(-1)) + 1}` });
            return true;
        }, async (t) => { // après un redémarrage
            const no = (id) => t.mine({ extendedTextMessage: { text: 'pas la bonne', contextInfo: { stanzaId: id, quotedMessage: { videoMessage: {} } } } }, AWA);
            await no(t.kept().id);
            if (!await t.until(() => t.sent.some((s) => s.video && s.to === AWA && /url-3/.test(s.caption)))) return `la suivante n'arrive pas : ${t.sent.at(-1).text}`;
            return await t.until(() => t.sent.some((s) => s.delete?.id === t.kept().id && s.to === AWA)) || 'la mauvaise reste';
        }]
    },
    {
        name: 'tiktok : un compte trouvé envoie sa vidéo comme avant ; rien trouvé ou panne : dit une fois, dans ma discussion',
        prepare: () => fakeTiktok(),
        lives: [async (t) => {
            await t.mine('.tiktok @connu danse');
            if (!await t.until(() => t.sent.some((s) => s.video && /url-danse/.test(s.caption)))) return t.sent.at(-1).text;
            const says = async (words) => {
                const from = t.sent.length;
                await t.mine(words, AWA);
                await t.until(() => t.sent.slice(from).some((s) => s.react?.text === ''));
                const said = t.sent.slice(from).filter((s) => s.text);
                return said.length === 1 && said[0].to === SELF ? said[0].text : JSON.stringify(said);
            };
            const none = await says('.tiktok @vide rien'), down = await says('.tiktok @vide panne');
            return none === 'Je n\'ai pas trouvé « vide rien ».' && /^Je n'ai pas trouvé « vide panne » : .*ne répond pas/.test(down) || none + down;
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
    },
    // --- 8. Signature --------------------------------------------------------
    {
        name: 'signature : les réglages ne publient jamais rien, restent après un redémarrage, et sont coupés au départ',
        lives: [async (t) => {
            await t.knows();
            await t.receive(image('IMG'), { ...statusOf(GODWIN), id: 'ST' }); // un statut que « republie » trouverait
            await t.ask('.bot signe tous mes statuts');
            if (!/ma signature est/.test(t.sent.at(-1).text)) return `sans signature : ${t.sent.at(-1).text}`;
            await t.ask('.bot ma signature est mawulabs');
            if (!/« 🔁 mawulabs »/.test(t.sent.at(-1).text)) return t.sent.at(-1).text;
            await t.ask('.signature');
            if (!/❌ coupé/.test(t.sent.at(-1).text)) return `activée au départ : ${t.sent.at(-1).text}`;
            const quoted = { extendedTextMessage: { text: '.bot signe tous mes statuts', contextInfo: { stanzaId: 'ST', participant: GODWIN, remoteJid: STATUS, quotedMessage: image('IMG') } } };
            for (const words of ['.bot signe mes statuts', '.bot signe toujours mes statuts', '.bot active ma signature', '.bot mets ma signature sur tous mes statuts', '.bot arrête de signer mes statuts', '.bot ne signe plus mes statuts',
                '.bot enlève ma signature de mes statuts', '.bot supprime la signature sur mes statuts', '.bot signe tous les statuts de Godwin', '.bot signe tout mes statut', '.bot quelle est ma signature', quoted, '.bot signe tous mes statuts']) {
                await t.ask(words, words === quoted ? AWA : SELF);
            }
            if (!/✅[\s\S]*publiés avec le bot/.test(t.sent.at(-1).text)) return t.sent.at(-1).text;
            await t.wait(800);
            const out = t.calls.filter(([name]) => name === 'relayMessage').length + t.sent.filter((s) => s.to === STATUS).length;
            return !out || `${out} publication(s) ou suppression(s)`;
        }, async (t) => {
            await t.ask('.signature');
            return /✅ activé/.test(t.sent.at(-1).text) && /mawulabs/.test(t.sent.at(-1).text) || t.sent.at(-1).text;
        }]
    },
    {
        name: 'signature : publier une photo, une vidéo ou un texte, avec la confidentialité et la suppression de .repost',
        lives: [async (t) => {
            const quoting = (words, quotedMessage, more) => ({ extendedTextMessage: { text: words, contextInfo: { stanzaId: 'Q', participant: AWA, quotedMessage, ...more } } });
            const relays = () => t.calls.filter(([name]) => name === 'relayMessage');
            const SIGNED = (caption) => new RegExp(`^${caption}(\u200e\n){15}🔁 mawulabs$`);
            const photo = image('PHOTO', { caption: 'Bonne journée' });
            const phrase = '.bot publie ça en statut avec ma signature';

            await t.ask(quoting(phrase, photo));
            if (!/Rien publié[\s\S]*ma signature est/.test(t.sent.at(-1).text)) return `sans signature : ${t.sent.at(-1).text}`;
            await t.ask('.bot ma signature est mawulabs');
            await t.ask(quoting(phrase, photo));
            if (!/Rien publié[\s\S]*qui a le droit de voir/.test(t.sent.at(-1).text)) return `confidentialité inconnue : ${t.sent.at(-1).text}`;
            await t.ask(phrase);
            if (!/Réponds à la photo/.test(t.sent.at(-1).text) || relays().length) return `sans média : ${t.sent.at(-1).text}`;
            await t.knows();

            const from = t.sent.length;
            await t.mine(quoting(phrase, photo), AWA);
            if (!await t.publishes(SIGNED('Bonne journée\n'))) return `photo : ${JSON.stringify(relays().at(-1)?.[2]?.imageMessage?.caption)} ${t.sent.at(-1).text}`;
            await t.until(() => t.said(SELF, /✅ Statut publié, avec ta signature « 🔁 mawulabs »/, from));
            if (t.sent.slice(from).some((s) => s.to !== SELF)) return 'une réponse est partie chez la personne';
            await t.mine({ videoMessage: { mimetype: 'video/mp4', seconds: 3, directPath: 'FILM', mediaKey: 'KEY', caption: `${phrase} : Ma vidéo` } });
            if (!await t.until(() => relays().some(([, , m]) => SIGNED('Ma vidéo\n').test(m.videoMessage?.caption || '')))) return `vidéo en légende : ${JSON.stringify(relays().at(-1)[2].videoMessage?.caption)}`;
            await t.mine(quoting(phrase, text('Bonjour')));
            if (!await t.publishes(SIGNED('Bonjour\n'))) return 'texte';
            await t.mine(quoting(phrase, image('SEULE')));
            if (!await t.publishes(SIGNED(''))) return 'photo sans légende';

            // sans demander la signature : rien n'est ajouté, sauf si « signe tous mes statuts » est activé
            await t.mine(quoting('.bot publie ça en statut', text('Tout simple')));
            if (!await t.publishes(/^Tout simple$/)) return 'signé sans le demander';
            await t.ask('.bot signe tous mes statuts');
            await t.mine(quoting('.bot publie ça en statut', text('Encore')));
            if (!await t.publishes(SIGNED('Encore\n'))) return '« signe tous mes statuts » n\'a pas signé';

            // le statut d'un autre : .repost, à l'identique, vers les mêmes personnes ; jamais avec ma signature
            await t.receive(image('IMG', { caption: 'De Godwin' }), { ...statusOf(GODWIN), id: 'ST' });
            const status = [image('IMG', { caption: 'De Godwin' }), { stanzaId: 'ST', participant: GODWIN, remoteJid: STATUS }];
            const before = relays().length;
            await t.ask(quoting(phrase, ...status));
            if (!/statut de quelqu'un d'autre/.test(t.sent.at(-1).text) || relays().length !== before) return `statut d'un autre signé : ${t.sent.at(-1).text}`;
            await t.mine(quoting('.bot publie ça en statut', ...status));
            if (!await t.publishes(/^De Godwin$/)) return 'le repost a changé';
            const lists = new Set(relays().map(([, , , options]) => [...options.statusJidList].sort().join()));
            if (lists.size !== 1) return `destinataires différents : ${[...lists].join(' / ')}`;
            return true;
        }, async (t) => { // après un redémarrage : supprimé par le bot, puis depuis le téléphone
            const kept = t.json('reposts.json');
            const [signed, repost] = [kept.at(-2), kept.at(-1)];
            await t.mine('.bot supprime les 2 derniers reposts');
            for (const entry of [repost, signed]) if (!await t.deletes(entry.keys[0].id)) return `pas supprimé : ${t.sent.at(-1).text}`;
            const { id } = kept[0].keys[0];
            await t.receive({ protocolMessage: { type: 0, key: { remoteJid: STATUS, fromMe: true, id } } }, { chat: STATUS, participant: SELF, fromMe: true });
            return await t.deletes(id) || 'supprimé sur le téléphone, mais pas chez les autres';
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
