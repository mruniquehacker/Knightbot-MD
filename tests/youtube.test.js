// .play, .video, « .bot joue … » : un seul message, la bonne chanson ; « pas le bon » ; blocage de YouTube ; sons gardés.
//
//   node tests/youtube.test.js [mot du nom d'un test...]
//
// Le faux yt-dlp répond comme le vrai YouTube, réponses brutes comprises (--write-pages). Aucun Internet.
// Essai en vrai, jamais sans l'accord du propriétaire : tests/youtube-reel.js
const fs = require('fs');
const path = require('path');
const { A, B, pn, SELF, GROUP, AWA, live, bench } = require('./banc');

// --- Le faux yt-dlp ----------------------------------------------------------

const video = (id, title, channel, duration, views, more) => ({ id: id.padEnd(11, '_'), ie_key: 'Youtube', url: `https://www.youtube.com/watch?v=${id.padEnd(11, '_')}`, title, channel, duration, view_count: views, ...more });
// YouTube cache ses résultats : yt-dlp ne dit rien, il renvoie zéro résultat et « réussi »
const HIDDEN = { page: { contents: { backgroundPromoRenderer: { title: { runs: [{ text: 'Confirm your age' }] }, bodyText: { runs: [{ text: 'These results may be inappropriate for some users.' }] } } } } };
const musicRow = ([id, title, ...rest]) => ({ musicResponsiveListItemRenderer: { playlistItemData: { videoId: id.padEnd(11, '_') }, flexColumns: [title, ...rest].map((text) => ({ musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text }] } } })) } });
const music = (rows) => ({ list: rows.map(([id, title, ...rest]) => ({ id: id.padEnd(11, '_'), ie_key: 'Youtube', url: 'x', title, vraie: ((/(\d+):(\d\d)/.exec(rest.join(' ')) || []).slice(1).reduce((a, b) => a * 60 + Number(b), 0)) })), page: { contents: rows.map(musicRow) } });
const DOWN = { error: 'ERROR: Unable to download API page: <urlopen error [Errno -3] Temporary failure in name resolution>' };
const E403 = { error: 'ERROR: unable to download video data: HTTP Error 403: Forbidden' };

const BOT = { error: 'ERROR: [youtube] clip: Sign in to confirm you’re not a bot. Use --cookies-from-browser or --cookies for the authentication.' };
const cloud = (id, title, uploader, duration, views, more) => ({ id: String(id), title, uploader, duration, view_count: views, webpage_url: `https://soundcloud.com/${id}`, ...more });
// Les catalogues : Deezer connaît ces chansons, iTunes aucune. songs : [[titre, artiste, durée, écoutes]]. La pochette est une vraie image.
const COVER = fs.readFileSync(path.join(__dirname, '../assets/bot_image.jpg'));
const fakeDeezer = (songs) => {
    const real = global.fetch;
    const data = songs.map(([title, name, duration, rank = 500000]) => ({ title, artist: { name }, album: { cover_big: 'https://cdn.deezer/pochette.jpg' }, duration, rank }));
    global.fetch = async (url, ...rest) => (/api\.deezer\.com/.test(url) ? new Response(JSON.stringify({ data })) : /itunes\.apple/.test(url) ? new Response('{"results":[]}')
        : /pochette\.jpg|i\.ytimg/.test(url) ? new Response(COVER) : real(url, ...rest));
};

// answer(quoi, mots) -> { list, page } ou { error }. quoi : 'youtube', 'page' (sans filtre), 'music', 'soundcloud', 'telecharge'
// asked : tout ce qui a été demandé. together : le plus grand nombre de demandes YouTube en même temps.
function fakeYtdlp(answer) {
    const childProcess = require('child_process');
    const asked = global.asked = [];
    global.together = 0;
    let now = 0;
    const lengths = new Map(); // la vraie durée de chaque fichier : celle annoncée, sauf si la réponse au téléchargement en donne une autre
    const run = async (binary, args, options = {}) => {
        if (args[0] === '-version') return { stdout: 'version 7\n', stderr: '' };
        if (binary === 'ffprobe') return { stdout: `codec_name=aac\nduration=${/ (\d+)$/.exec(fs.readFileSync(args.at(-1), 'utf8'))?.[1] || ''}\n`, stderr: '' };
        if (binary === 'ffmpeg') { // le vrai est essayé dans tests/formats.test.js
            const value = (name) => args.find((arg) => arg.startsWith(`${name}=`))?.slice(name.length + 1), picture = args.filter((_, i) => args[i - 1] === '-i')[1];
            (global.tags ||= []).push({ title: value('title'), artist: value('artist'), cover: picture && fs.readFileSync(picture), copied: args[args.indexOf('-c:a') + 1] === 'copy' });
            fs.copyFileSync(args[args.indexOf('-i') + 1], args.at(-1));
            return { stdout: '', stderr: '' };
        }
        if (args[0] === '--version') return { stdout: '2026.12.12\n', stderr: '' };
        const query = args.find((arg) => /^(?:yt|sc)search|^https?:/.test(arg));
        const words = /^..search/.test(query) ? query.replace(/^..search\d*:/, '') : new URL(query).searchParams.get('q') || new URL(query).searchParams.get('search_query') || query;
        const what = args.includes('-o') ? 'telecharge' : /^scsearch/.test(query) ? 'soundcloud' : /^ytsearch/.test(query) ? 'youtube' : /music\.youtube/.test(query) ? 'music' : /results\?/.test(query) ? 'page' : 'info';
        const youtube = /^ytsearch|youtube\.com/.test(query);
        asked.push({ what, words, youtube, at: Date.now() });
        if (what === 'telecharge') (global.players ||= []).push(args[args.lastIndexOf('--extractor-args') + 1]);
        if (youtube) {
            global.together = Math.max(global.together, ++now);
            await new Promise((resolve) => setTimeout(resolve, 40));
            now--;
        }
        const found = answer(what, words) || {};
        if (found.error) throw Object.assign(new Error('échec'), { stderr: found.error, stdout: '' });
        if (what === 'telecharge') {
            const file = args[args.indexOf('-o') + 1].replace('%(id)s', 'son').replace('%(ext)s', args.includes('--merge-output-format') ? 'mp4' : 'm4a');
            fs.writeFileSync(file, `MEDIA ${found.duration || lengths.get(query) || lengths.get(words) || 200}`);
            return { stdout: `${file}\n`, stderr: '' };
        }
        if (found.page && args.includes('--write-pages')) fs.writeFileSync(path.join(options.cwd, `${what}_v1_search.dump`), JSON.stringify(found.page));
        for (const item of found.list || []) lengths.set(item.webpage_url || `https://www.youtube.com/watch?v=${item.id}`, item.duration || item.vraie);
        return { stdout: (found.list || []).map((item) => JSON.stringify(item)).join('\n'), stderr: '' };
    };
    const execFile = () => { throw new Error('appel direct'); };
    execFile[require('util').promisify.custom] = run;
    childProcess.execFile = execFile;
}

const NASIR = [
    video('meme', 'King Nasir Dance Meme vs Original', 'Destroyer', 45, 230127),
    video('slow', 'KING NASIR DANCE - BUENA VIDA MALA FAMA (Ultra SLOWED)', 'JOHAN', 128, 66220, { channel_is_verified: true }),
    video('bon', 'King Nasir Dance - Buena Vida Mala Fama', 'Crish Ramirez', 139, 2312220, { channel_is_verified: true })
];
const REMA = [
    video('kara', 'Rema - Calm Down (Karaoke Version)', 'Sing King', 221, 3943760, { channel_is_verified: true }),
    video('clip', 'Rema - Calm Down (Official Music Video)', 'Rema', 220, 719948654, { channel_is_verified: true }),
    video('long', 'Rema Calm Down 1 hour', 'Loops', 3600, 90000000),
    video('paro', 'Rema - Calm Down (Lyrics)', '7clouds', 219, 919718),
    video('reac', 'Rema Calm Down REACTION', 'Moi', 600, 5000)
];

const audios = (t) => t.sent.filter((s) => s.audio);
const videos = (t) => t.sent.filter((s) => s.video);
const texts = (t, from = 0) => t.sent.slice(from).map((s) => s.text || s.caption || s.fileName || '').filter(Boolean).join('\n---\n');
// Envoie la demande et attend la fin : la réaction ⏳ enlevée
const plays = async (t, words, chat = SELF) => {
    const from = t.sent.length;
    await t.mine(words, chat);
    await t.until(() => t.sent.slice(from).some((s) => s.react?.text === ''), 8000);
    return texts(t, from);
};
// Répond à ce média. L'identifiant est celui que le faux WhatsApp lui a donné.
const answers = async (t, words, media, chat = SELF, wait = true) => {
    const from = t.sent.length;
    await t.mine({ extendedTextMessage: { text: words, contextInfo: { stanzaId: `S${t.sent.indexOf(media) + 1}`, quotedMessage: { audioMessage: { mimetype: 'audio/mpeg' } } } } }, chat);
    if (wait) await t.until(() => t.sent.slice(from).some((s) => s.react?.text === ''), 8000);
    return texts(t, from);
};
const notFound = (words) => `Je n'ai pas trouvé « ${words} ».`;
const downloads = () => global.asked.filter(({ what }) => what === 'telecharge').map(({ words }) => (new URL(words).searchParams.get('v') || words.split('/').pop()).replace(/_+$/, ''));
const onYoutube = () => global.asked.filter(({ youtube }) => youtube).length;
const CLOUD = [
    cloud(7, 'Rema - Charm (Calm Down)', 'fan', 219, 9e6),
    cloud(1, 'Rema - Calm Down (Haïden Remix)', 'TAUA', 219, 1554125), cloud(2, 'calm down - rema (sped up)', 'sonic', 190, 65707),
    cloud(3, 'Rema - Calm Down', 'extrait', 30, 9e6), cloud(4, 'Rema - Calm Down', 'radio', 258, 9e6), cloud(6, 'Francis Mercier & Rema - Calm Down', 'Francis Mercier', 220, 9e6), cloud(5, 'Rema - Calm Down', 'fan228', 221, 1200)
];
const REAL = [['Calm Down (Phonk)', 'Rema', 100], ['Calm Down', 'Rema', 219, 900000], ['Calm Down', 'Rema', 220], ['Charm', 'Rema', 180], ['Calm Down', 'Autre Artiste', 300]];
const blockedYoutube = (what, words) => (what === 'soundcloud' ? { list: /calm/i.test(words) ? CLOUD : [] } : what === 'telecharge' && /soundcloud/.test(words) ? {} : what === 'youtube' ? { list: REMA } : what === 'telecharge' ? BOT : {});

const TESTS = [
    // --- Un seul message -----------------------------------------------------
    {
        name: 'un seul message, la chanson : ⏳ sur ma demande puis enlevé, un audio qui se lit dans la discussion, avec sa carte ; titre, artiste et pochette dedans',
        prepare: () => { fakeYtdlp((what) => (what === 'youtube' ? { list: REMA } : {})); fakeDeezer(REAL); },
        lives: [async (t) => {
            for (const [words, chat] of [['.play remma calme down', AWA], ['.bot joue Rema calm down', SELF], ['.bot joue remma calme down', GROUP]]) {
                const from = t.sent.length, id = t.id();
                await t.mine(words, chat, id);
                await t.until(() => t.sent.slice(from).some((s) => s.react?.text === ''), 8000);
                await t.wait(200);
                const sent = t.sent.slice(from);
                const shape = sent.map((s) => (s.react ? `react ${s.react.text}` : s.audio ? 'son' : Object.keys(s).join())).join();
                if (shape !== 'react ⏳,son,react ') return `${words} : ${shape}`;
                if (sent.some((s) => s.to !== chat || (s.react && s.react.key.id !== id))) return 'pas au bon endroit';
                const { fileName, mimetype, ptt, seconds, contextInfo } = sent[1], card = contextInfo?.externalAdReply;
                const [tag] = global.tags;
                if (fileName !== 'Rema - Calm Down.m4a' || mimetype !== 'audio/mp4' || ptt || seconds !== 220) return `${fileName} ${mimetype} ${seconds}`;
                // la carte est sur le même message, légère, et n'ouvre aucun lien
                if (card?.title !== 'Calm Down' || card.body !== 'Rema' || card.thumbnail?.[0] !== 0xff || card.thumbnail.length > 30000 || card.sourceUrl || card.showAdAttribution) return `carte : ${JSON.stringify({ ...card, thumbnail: card?.thumbnail?.length })}`;
                if (tag.title !== 'Calm Down' || tag.artist !== 'Rema' || !tag.copied || !COVER.equals(tag.cover || Buffer.alloc(0))) return `étiquette : ${tag.title} ${tag.artist} ${tag.copied}`;
            }
            return true;
        }]
    },
    {
        name: 'carte coupée (SONG_CARD=non), ou sans pochette : l’audio seul, toujours un seul message',
        prepare: () => { fakeYtdlp((what) => (what === 'youtube' ? { list: REMA } : {})); fakeDeezer(REAL); },
        lives: [async (t) => {
            const alone = async (words) => {
                const from = t.sent.length;
                await plays(t, words, AWA);
                const sent = t.sent.slice(from).filter((s) => !s.react);
                return sent.length === 1 && !!sent[0].audio && !sent[0].contextInfo || texts(t, from);
            };
            process.env.SONG_CARD = 'non';
            const off = await alone('.play rema calm down');
            if (off !== true) return `coupée : ${off}`;
            delete process.env.SONG_CARD;
            fs.rmSync(path.join(process.env.ACCOUNTS_DIR, '.sons'), { recursive: true });
            const real = global.fetch;
            global.fetch = async (url, ...rest) => (/pochette|ytimg/.test(url) ? new Response('perdue', { status: 404 }) : real(url, ...rest));
            const bare = await alone('.play calm down rema');
            return bare === true || `sans pochette : ${bare}`;
        }]
    },
    {
        name: 'plus aucune liste : un numéro est un message ordinaire, en audio, en vidéo, et pour TikTok',
        prepare: () => { fakeYtdlp((what) => (what === 'youtube' ? { list: REMA } : {})); fakeDeezer(REAL); },
        lives: [async (t) => {
            const said = await plays(t, '.play rema calm down') + await plays(t, '.video rema calm down');
            if (/\d\. |numéro|Pas le bon/i.test(said) || audios(t).length !== 1 || videos(t).length !== 1) return said;
            const from = t.sent.length;
            for (const words of ['2', 'le 3']) await t.mine(words);
            await t.wait(300);
            return t.sent.length === from || texts(t, from);
        }]
    },
    // --- La bonne version ----------------------------------------------------
    {
        name: 'l’ordre : audio officiel, chaîne de l’artiste, clip officiel, paroles ; le reste ensuite',
        prepare: () => {
            const songs = [video('fan', 'Rema - Calm Down', 'Kofi', 219, 9e8), video('paro', 'Rema - Calm Down (Lyrics)', '7clouds', 219, 9e8), video('clip', 'Rema - Calm Down (Official Video)', 'Mavin', 221, 9e8),
                video('chai', 'Calm Down', 'Rema', 218, 100), video('audi', 'Calm Down', 'Rema - Topic', 219, 10)];
            fakeYtdlp((what, words) => (what === 'youtube' ? { list: songs } : what === 'telecharge' && !words.includes(global.only) ? E403 : {}));
            fakeDeezer(REAL);
        },
        lives: [async (t) => {
            global.only = 'xxx';
            await plays(t, '.play rema calm down');
            return [...new Set(downloads())].join() === 'audi,chai,clip,paro' || downloads().join();
        }]
    },
    {
        name: 'derrière la vraie : live, remix, cover, sped up, slowed, meme, extrait ; envoyés si je les demande, ou s’il n’y a rien d’autre',
        prepare: () => {
            const other = (id, title, duration = 219, channel = 'x') => video(id, title, channel, duration, 9e8);
            const songs = [other('live', 'Rema - Calm Down (Live in Paris)'), other('remi', 'Rema - Calm Down (Remix)'), other('cove', 'Rema - Calm Down cover'), other('chan', 'Rema - Calm Down', 219, 'Cover Nation'), other('sped', 'Rema - Calm Down sped up'),
                other('slow', 'Rema - Calm Down (slowed + reverb)'), other('meme', 'Rema Calm Down meme'), other('extr', 'Rema - Calm Down', 45), other('long', 'Rema - Calm Down', 232), other('autr', 'Shakira - Calm Down', 219), other('bon', 'Rema - Calm Down', 229)];
            fakeYtdlp((what) => (what === 'youtube' ? { list: global.without ? songs.slice(0, -1) : songs } : {}));
            fakeDeezer(REAL);
        },
        lives: [async (t) => {
            for (const [words, id] of [['rema calm down', 'bon'], ['rema calm down remix', 'remi'], ['rema calm down live', 'live'], ['rema calm down slowed', 'slow'], ['rema calm down sped up', 'sped']]) {
                await plays(t, `.play ${words}`);
                if (downloads().at(-1) !== id) return `${words} : ${downloads()}`;
            }
            return true;
        }, async (t) => { // il n'y a plus la vraie : aucun critère n'élimine, la plus proche part
            fs.rmSync(path.join(process.env.ACCOUNTS_DIR, '.sons'), { recursive: true });
            global.without = true;
            await plays(t, '.play rema calm down', AWA);
            return downloads().join() === 'long' && audios(t).length === 1 || downloads().join();
        }]
    },
    {
        name: 'durée du fichier vérifiée avant l’envoi : mauvaise, le suivant ; et le mauvais n’est pas gardé',
        prepare: () => {
            const songs = [video('faux', 'Rema - Calm Down (Official Audio)', 'Rema', 219, 9e8), video('bon', 'Rema - Calm Down (Lyrics)', '7clouds', 221, 100)];
            fakeYtdlp((what, words) => (what === 'youtube' ? { list: songs } : what === 'telecharge' && /faux/.test(words) ? { duration: 31 } : {}));
            fakeDeezer(REAL);
        },
        lives: [async (t) => {
            const said = await plays(t, '.play rema calm down');
            if (audios(t).length !== 1 || !/ 221$/.test(audios(t)[0].file) || downloads().join() !== 'faux,bon') return `${downloads()} ${said}`;
            return !fs.readdirSync(path.join(process.env.ACCOUNTS_DIR, '.sons')).some((name) => /faux/.test(name)) || 'le mauvais fichier est gardé';
        }]
    },
    {
        name: 'inconnue des catalogues (« king nasir dance », résultats cachés par YouTube) : la meilleure part, même sur une petite chaîne ; rien qui ressemble : rien',
        prepare: () => { fakeYtdlp((what, words) => (what === 'youtube' ? HIDDEN : what === 'page' ? { list: /king/.test(words) ? NASIR : /zorglub/.test(words) ? [video('inco', 'zorglub du quartier', 'inconnu', 200, 10)] : [video('rien', 'Recette du gombo', 'Cuisine', 200, 10)] } : {})); fakeDeezer(REAL); },
        lives: [async (t) => {
            const said = await plays(t, '.play king nasir dance');
            if (audios(t).length !== 1 || downloads()[0] !== 'bon') return `${downloads()} ${said}`;
            await plays(t, '.play zorglub du quartier');
            if (downloads().at(-1) !== 'inco') return `petite chaîne refusée : ${downloads()}`;
            const none = await plays(t, '.play wakandou forever');
            return downloads().length === 2 && none.startsWith("Je n'ai pas trouvé « wakandou forever »") || none;
        }]
    },
    // --- « pas le bon » ------------------------------------------------------
    {
        name: '« pas le bon », « non », « autre » en réponse : la suivante part, la mauvaise est supprimée, rien n’est écrit ; après un redémarrage aussi',
        later: 60,
        prepare: () => {
            fakeYtdlp((what, words) => {
                if (what === 'soundcloud') return { list: [] };
                if (what === 'telecharge') return {};
                if (what !== 'youtube') return {};
                return { list: [video('un', 'Rema - Calm Down (Lyrics)', '7clouds', 219, 9e8), video('deux', 'Rema - Calm Down', 'Kofi', 220, 10), video('troi', 'Autre Artiste - Calm Down (Official Audio)', 'Autre Artiste', 300, 10)] };
            });
            fakeDeezer(REAL);
        },
        lives: [async (t) => {
            await plays(t, '.play calm down rema', AWA);
            const [first] = audios(t);
            if (downloads().join() !== 'un') return `${downloads()}`;
            // ce qui n'est pas une réponse à la chanson reste un message ordinaire
            const from = t.sent.length;
            await t.mine('non', AWA);
            await t.mine('pas le bon', AWA);
            await answers(t, 'elle est belle', first, AWA, false);
            await t.receive({ extendedTextMessage: { text: 'non', contextInfo: { stanzaId: `S${t.sent.indexOf(first) + 1}`, quotedMessage: { conversation: 'x' } } } }, { chat: AWA });
            await t.wait(300);
            if (t.sent.length !== from) return `message ordinaire pris pour une réponse : ${texts(t, from)}`;
            const said = await answers(t, 'Pas le bon', first, AWA);
            const shape = t.sent.slice(from).map((s) => (s.react ? `react ${s.react.text}` : s.audio ? 'son' : s.delete ? 'supprime' : s.text)).join();
            if (shape !== 'react ⏳,son,react ,supprime' && !await t.until(() => t.sent.at(-1).delete)) return `${shape} ${said}`;
            const gone = t.sent.at(-1);
            if (gone.to !== AWA || gone.delete.id !== `S${t.sent.indexOf(first) + 1}` || downloads().join() !== 'un,deux') return JSON.stringify([gone, downloads()]);
            await answers(t, 'non', first, AWA, false); // déjà remplacée
            await t.wait(300);
            return audios(t).length === 2 || 'le second « non » renvoie une chanson';
        }, async (t) => {
            // la demande retient ce que j'ai refusé
            await plays(t, '.play calm down rema');
            if (!/ 220$/.test(audios(t)[0].file)) return `la mauvaise revient : ${audios(t)[0].file}`;
            await t.mine('autre'); // dans ma discussion, sans citer
            if (!await t.until(() => audios(t).length === 2)) return `« autre » seul : ${texts(t)}`;
            if (audios(t)[1].fileName !== 'Autre Artiste - Calm Down.m4a') return audios(t)[1].fileName;
            await t.wait(300);
            const said = await answers(t, 'non', audios(t)[1]);
            await t.wait(300);
            const gone = t.sent.filter((s) => s.delete).length;
            return said === notFound('calm down rema') && gone === 2 && audios(t).length === 2 || `${gone} supprimées : ${said}`;
        }]
    },
    {
        name: '« non » après l’audio officiel : c’est une autre chanson qu’il faut ; une panne ne supprime rien et je peux redire « non »',
        prepare: () => {
            fakeYtdlp((what, words) => {
                if (global.down) return DOWN;
                if (what !== 'youtube') return {};
                return { list: /autre/i.test(words) ? [video('autr', 'Autre Artiste - Calm Down', 'Autre Artiste', 301, 10)] : [video('offi', 'Rema - Calm Down (Official Audio)', 'Rema', 219, 9e8), video('paro', 'Rema - Calm Down (Lyrics)', 'x', 219, 9e8)] };
            });
            fakeDeezer([['Calm Down', 'Rema', 219, 900000], ['Calm Down', 'Autre Artiste', 300, 1000]]);
        },
        lives: [async (t) => {
            await plays(t, '.play calm down');
            const [first] = audios(t);
            global.down = true;
            const cut = await answers(t, 'non', first);
            await t.wait(200);
            if (!/^Je n'ai pas trouvé « calm down » : .*joindre le site/.test(cut) || t.sent.some((s) => s.delete)) return `panne : ${cut}`;
            global.down = false;
            await answers(t, 'non', first);
            return await t.until(() => t.sent.some((s) => s.delete)) && downloads().at(-1) === 'autr' || `${downloads()} ${texts(t)}`;
        }]
    },
    {
        name: '« pas le bon » : une question en attente passe avant ; mes données effacées, les envois aussi',
        prepare: () => { fakeYtdlp((what) => (what === 'youtube' ? { list: REMA } : {})); fakeDeezer(REAL); },
        lives: [async (t) => {
            await plays(t, '.play rema calm down');
            await t.ask('.bot efface toutes mes données');
            const from = t.sent.length;
            await t.ask('non');
            if (!/je ne fais rien/.test(texts(t, from)) || t.sent.some((s) => s.delete)) return texts(t, from);
            await t.ask('.bot efface toutes mes données');
            await t.ask('oui');
            const start = t.sent.length;
            await answers(t, 'non', audios(t)[0], SELF, false);
            await t.wait(300);
            return t.sent.length === start && !Object.keys(t.json('envois.json')).length || texts(t, start);
        }]
    },
    // --- La recherche --------------------------------------------------------
    {
        name: 'la note : l’officiel d’abord ; karaoké, 1 heure et réaction derrière, sauf si je les demande',
        lives: [async () => {
            const { rate } = require(path.join(process.cwd(), 'lib/youtubeSearch'));
            const items = REMA.map((item, i) => ({ id: item.id, title: item.title, channel: item.channel, duration: item.duration, views: item.view_count, verified: item.channel_is_verified, youtubeRank: i }));
            const first = (query, options) => items.map((item) => [item.id.replace(/_+$/, ''), rate(query, item, options).score]).sort((a, b) => b[1] - a[1]).map(([id]) => id);
            const music = { music: true };
            const wrong = [
                ['remma calme down', 'clip'], ['rema calm down karaoke', 'kara'], ['rema calm down reaction', 'reac'], ['rema calm down 1 hour', 'long']
            ].filter(([query, id]) => first(query, music)[0] !== id).map(([query]) => `${query} : ${first(query, music)}`);
            if (wrong.length) return wrong.join(' ; ');
            // durée : seulement pour la musique
            const short = { id: 's', title: 'Rema Calm Down', channel: 'x', duration: 30, youtubeRank: 0 };
            if (rate('rema calm down', short, music).points.duree !== -30 || rate('rema calm down', short).points.duree !== 0) return 'durée';
            // mots collés, accents, œ, et le nom de la chaîne
            const cover = (query, title, channel) => rate(query, { title, channel, youtubeRank: 0 }).words;
            const weak = [['burnaboy last last', 'Last Last', 'Burna Boy'], ['coeur de pirate tiakola', 'Cœur De Pirate', 'Tiakola'], ['king nasir dance buena vilda', 'King Nasir Dance Buena Vida', 'x']].filter((args) => cover(...args) < 0.85);
            return !weak.length || JSON.stringify(weak.map((args) => [args[0], cover(...args)]));
        }]
    },
    {
        name: 'bugs vécus : « les fruits de mes lèvres », avec et sans Alain Moloto (petite chaîne, inconnue des catalogues), et « coeur de pirate de tiakola pour ma future go 🫠 »',
        prepare: () => {
            const FRUITS = [video('live', 'Alain Moloto - Les fruits de mes lèvres (Live)', 'Gospel Tv', 610, 90000), video('frui', 'Alain Moloto - Les Fruits De Mes Lèvres', 'Louange 243', 742, 40000), video('autr', 'Alain Moloto - Vainqueur de Golgotha', 'Alain Moloto', 355, 9e6)];
            const TIAK = [video('pira', 'Tiakola - Cœur De Pirate (Audio)', 'Tiakola', 181, 9e6), video('reac', 'Tiakola coeur de pirate REACTION', 'x', 900, 9e6)];
            fakeYtdlp((what, words) => (what !== 'youtube' ? {} : { list: /fruits/i.test(words) ? FRUITS : /pirate/i.test(words) && !/future|🫠/i.test(words) ? TIAK : [] }));
            fakeDeezer([['Vainqueur de golgotha', 'Alain Moloto', 355], ['Cœur De Pirate', 'Tiakola', 180]]);
            // comme le vrai catalogue : une phrase avec du bavardage ne donne rien
            const fake = global.fetch;
            global.fetch = async (url, ...rest) => (/api\.deezer/.test(url) && /future/.test(url) ? new Response('{"data":[]}') : fake(url, ...rest));
        },
        lives: [async (t) => {
            for (const [words, id, name] of [['Alain moloto les fruits de mes lèvres', 'frui', 'Alain Moloto - Les Fruits De Mes Lèvres'], ['les fruits de mes lèvres', 'frui', 'Alain Moloto - Les Fruits De Mes Lèvres'], ['coeur de pirate de tiakola pour ma future go 🫠', 'pira', 'Tiakola - Cœur De Pirate']]) {
                const from = audios(t).length, said = await plays(t, `.bot joue ${words}`, AWA);
                if (words.startsWith('Alain') && global.asked.some(({ what }) => what === 'music')) return 'YouTube Music demandé pour rien';
                if (audios(t).length !== from + 1 || !downloads().at(-1).startsWith(id) || !audios(t).at(-1).fileName.startsWith(name)) return `${words} : ${downloads()} ${said}`;
            }
            return true;
        }]
    },
    {
        name: 'le nom : une chaîne qui n’est pas l’artiste n’y est pas écrite ; un extrait de YouTube Music, sans durée annoncée, ne part pas',
        prepare: () => {
            fakeYtdlp((what, words) => (what === 'telecharge' ? (/extr/.test(words) ? { duration: 31 } : {}) : /adorateur/.test(words) ? (what === 'youtube' ? { list: [video('ador', "L'Adorateur Alain Moloto", 'Entends Mon Coeur', 614, 5e6)] } : {})
                : what === 'music' ? { list: [{ ...video('extr', 'Calm Down', 'Rema', null, 9e6), duration: null }] } : what === 'youtube' ? { list: REMA } : {}));
            fakeDeezer(REAL);
        },
        lives: [async (t) => {
            const said = await plays(t, ".play l'adorateur alain moloto");
            if (said !== "L'Adorateur Alain Moloto.m4a") return said;
            await plays(t, '.play rema calm down');
            return audios(t).length === 2 && downloads().at(-1) === 'clip' || `${downloads()}`;
        }]
    },
    {
        name: 'inconnue des catalogues avec du bavardage : les derniers mots sont enlevés un par un',
        prepare: () => { fakeYtdlp((what, words) => (what === 'youtube' ? { list: words === 'zorglub du quartier' ? [video('zorg', 'Zorglub du quartier', 'inconnu', 200, 10)] : [] } : {})); fakeDeezer([]); },
        lives: [async (t) => {
            const said = await plays(t, '.play zorglub du quartier ambiance totale');
            const asked = global.asked.filter(({ what }) => what === 'youtube').map(({ words }) => words);
            return downloads().join() === 'zorg' && asked.join('|') === 'zorglub du quartier ambiance totale|zorglub du quartier ambiance|zorglub du quartier' || `${asked.join('|')} ${said}`;
        }]
    },
    {
        name: 'téléchargement refusé : le résultat suivant part, sans rien dire',
        prepare: () => { fakeYtdlp((what, words) => (what === 'youtube' ? { list: REMA } : what === 'telecharge' && /clip/.test(words) ? E403 : {})); fakeDeezer(REAL); },
        lives: [async (t) => {
            const said = await plays(t, '.play rema calm down');
            return audios(t).length === 1 && said === 'Rema - Calm Down.m4a' && downloads().at(-1) === 'paro' || said;
        }]
    },
    {
        name: 'tout est refusé, ou panne : la vraie raison, une seule ligne, dans ma discussion seulement',
        prepare: () => { fakeYtdlp((what, words) => (what === 'youtube' ? { list: REMA } : what === 'telecharge' ? (global.down ? DOWN : E403) : {})); fakeDeezer(REAL); },
        lives: [async (t) => {
            const said = await plays(t, '.play rema calm down', AWA);
            if (audios(t).length || !/^Je n'ai pas trouvé « rema calm down » : .*refuse de donner[^\n]*$/.test(said) || t.sent.some((s) => s.text && s.to !== SELF)) return said;
            global.down = true;
            const before = downloads().length;
            const cut = await plays(t, '.video rema calm down');
            return /joindre le site/.test(cut) && downloads().length === before + 1 || `${downloads().length - before} essais : ${cut}`;
        }]
    },
    {
        name: 'trop mal écrite pour le catalogue : YouTube corrige, puis le catalogue confirme titre et durée',
        prepare: () => {
            fakeYtdlp((what, words) => {
                if (what !== 'music') return {};
                if (/c(?:oe|œ)ur de pirate/i.test(words)) return music([['pir', 'Cœur De Pirate', 'Tiakola • WpointM • 3:01', '17M plays']]);
                return { list: [], page: { contents: { didYouMeanRenderer: { correctedQuery: { runs: [{ text: 'tiakola ' }, { text: 'coeur de pirate' }] } } } } };
            });
            fakeDeezer([['Cœur De Pirate', 'Tiakola', 180]]);
        },
        lives: [async (t) => {
            const said = await plays(t, '.play tiakla keur 2 pirat');
            return audios(t).length === 1 && downloads()[0] === 'pir' && said === 'Tiakola - Cœur De Pirate.m4a' || said;
        }]
    },
    {
        name: 'une erreur n’est jamais « pas trouvé » sans raison, et une source en panne n’arrête pas l’autre',
        prepare: () => {
            fakeYtdlp((what, words) => {
                if (/panne/.test(words)) return DOWN;
                if (what === 'youtube') return DOWN;
                return what === 'music' ? music([['cd', 'Calm Down', 'Song • Rema • 3:39', '3.2B plays']]) : {};
            });
            fakeDeezer(REAL);
        },
        lives: [async (t) => {
            const down = await plays(t, '.play panne totale');
            if (!/^Je n'ai pas trouvé « panne totale » : .*joindre le site/.test(down)) return down;
            await plays(t, '.play rema calm down');
            return audios(t).length === 1 && downloads()[0] === 'cd' || texts(t);
        }]
    },
    {
        name: 'l’audio officiel de YouTube Music suffit : une seule recherche, une seule demande de plus pour le fichier',
        prepare: () => { fakeYtdlp((what) => (what === 'music' ? music([['cd', 'Calm Down', 'Song • Rema • 3:39', '3.2B plays']]) : {})); fakeDeezer(REAL); },
        lives: [async (t) => { await plays(t, '.play rema calm down'); return onYoutube() === 2 && audios(t).length === 1 || `${onYoutube()} demandes`; }]
    },
    {
        name: 'vidéo : le clip officiel d’abord, même un peu plus long que la chanson ; et une vidéo qui n’est pas une chanson marche',
        prepare: () => {
            fakeYtdlp((what, words) => (what !== 'youtube' ? {} : { list: /sauce/.test(words) ? [video('sauc', 'Recette sauce gombo facile', 'Cuisine 228', 700, 50000)] : [video('audi', 'Rema - Calm Down (Audio)', 'x', 219, 9e8), video('clip', 'Rema - Calm Down (Official Music Video)', 'Rema', 252, 10)] }));
            fakeDeezer(REAL);
        },
        lives: [async (t) => {
            await plays(t, '.video rema calm down');
            const said = await plays(t, '.video recette sauce gombo');
            return videos(t).length === 2 && downloads().join() === 'clip,sauc' && videos(t)[0].caption === 'Rema - Calm Down' || `${downloads()} ${said}`;
        }]
    },
    {
        name: 'plus d’1 h 30 : dit, rien n’est téléchargé ; un lien envoie cette vidéo, et seulement elle',
        prepare: () => fakeYtdlp((what, words) => {
            if (what === 'info') return { list: [{ id: 'x', title: 'Mon lien', duration: 200, webpage_url: words }] };
            return what === 'telecharge' ? {} : { list: [video('conc', 'Tiakola concert complet', 'Tiakola', 6044, 1e6)] };
        }),
        lives: [async (t) => {
            const said = await plays(t, '.video tiakola concert');
            if (!/1 h 30|pas trouvé/.test(said) || downloads().length) return said;
            const one = await plays(t, '.bot télécharge https://www.youtube.com/watch?v=lien', AWA);
            return videos(t).length === 1 && one === 'Mon lien' && downloads()[0] === 'lien' || one;
        }]
    },
    {
        name: 'audio ou vidéo, selon mes mots ; le son seul est téléchargé ; 720p au plus',
        prepare: () => {
            fakeYtdlp((what) => (what === 'youtube' ? { list: REMA } : {})); fakeDeezer(REAL);
            const real = require('child_process').execFile[require('util').promisify.custom];
            require('child_process').execFile[require('util').promisify.custom] = (binary, args, options) => { if (args.includes('-o')) global.format = args[args.indexOf('-f') + 1]; return real(binary, args, options); };
        },
        lives: [async (t) => {
            const cases = [['joue rema calm down', 'audio'], ['mets le son rema calm down', 'audio'], ['la chanson rema calm down', 'audio'], ['mets la vidéo rema calm down', 'video'], ['le clip rema calm down', 'video'], ['envoie le clip de rema calm down 😍', 'video']];
            for (const [words, kind] of cases) {
                const from = t.sent.length;
                await plays(t, `.bot ${words}`);
                const got = t.sent.slice(from).filter((s) => !s.react);
                if (got.length !== 1 || !got[0][kind]) return `${words} : ${got.map((s) => Object.keys(s))}`;
                if (kind === 'audio' ? /bv|bestvideo/.test(global.format) : !/height<=720/.test(global.format)) return `${words} : ${global.format}`;
            }
            return downloads().length === 2 || `${downloads()}`;
        }]
    },
    {
        name: 'le bot s’arrête pendant la recherche : la chanson part au redémarrage ; trop tard, ⏳ est enlevé et c’est dit chez moi',
        later: [2, 40],
        prepare: () => { fakeYtdlp((what) => (what === 'youtube' ? { list: REMA } : {})); fakeDeezer(REAL); },
        lives: [async (t) => {
            const run = require('child_process').execFile; // plus rien ne répond
            run[require('util').promisify.custom] = () => new Promise(() => { });
            await t.mine('.play rema calm down', AWA);
            return await t.until(() => t.sent.some((s) => s.react?.text === '⏳')) && !!Object.keys(t.json('demandes.json')).length || 'demande non gardée';
        }, async (t) => {
            if (!await t.until(() => audios(t).length === 1, 8000) || audios(t)[0].to !== AWA) return `pas repartie : ${texts(t)}`;
            await t.wait(200);
            if (Object.keys(t.json('demandes.json')).length) return 'demande encore en attente';
            fs.writeFileSync(t.file('demandes.json'), JSON.stringify(Object.fromEntries([['x', { at: Date.now(), value: { chatId: AWA, message: { key: { remoteJid: AWA, fromMe: true, id: 'x' }, raw: '' }, query: 'vieille', video: false, at: Date.now() } }]])));
            return true;
        }, async (t) => {
            const done = await t.until(() => t.sent.some((s) => s.to === AWA && s.react?.text === '') && /« vieille » : le bot a été arrêté/.test(texts(t)));
            return done && !audios(t).length && t.sent.filter((s) => s.text).every((s) => s.to === SELF) || texts(t);
        }]
    },
    {
        name: 'sans titre : rien chez les autres, une ligne chez moi',
        prepare: () => { fakeYtdlp(() => ({})); fakeDeezer([]); },
        lives: [async (t) => {
            for (const words of ['.play', '.video 🔥', '.bot joue']) {
                const from = t.sent.length;
                await t.mine(words, AWA);
                await t.until(() => t.sent.length > from);
                await t.wait(150);
                if (t.sent.slice(from).some((s) => s.to !== SELF) || t.sent.length !== from + 1) return `${words} : ${JSON.stringify(t.sent.slice(from).map((s) => [s.to, s.text]))}`;
            }
            return true;
        }]
    },
    // --- Quand YouTube bloque ------------------------------------------------
    {
        name: 'blocage : 2 nouveaux essais, le résultat suivant, puis SoundCloud ; une vidéo : la raison en une ligne, dans ma discussion',
        prepare: () => { fakeYtdlp(blockedYoutube); fakeDeezer(REAL); },
        lives: [async (t) => {
            const said = await plays(t, '.play remma calme down', AWA);
            const [a, b, c, d, e] = downloads();
            if (!/android_vr/.test(global.players[1])) return 'le deuxième essai doit passer par un autre lecteur (vu en vrai le 27/12)';
            if (downloads().length !== 5 || a !== b || b !== c || d === c || e !== '5' || said !== 'Rema - Calm Down.m4a') return `${downloads()} ${said}`;
            const film = await plays(t, '.video rema calm down', AWA);
            return /^Je n'ai pas trouvé « rema calm down » : YouTube est indisponible pour le moment\. Réessaie dans quelques minutes\.$/.test(film) && t.sent.filter((s) => s.text).every((s) => s.to === SELF) || film;
        }]
    },
    {
        name: 'après un blocage : une demande à la fois, aucune refusée, même après un redémarrage ; 5 minutes plus tard, de nouveau 3',
        later: [1, 7],
        prepare: () => {
            fakeYtdlp((what, words) => (what === 'soundcloud' ? { list: [] } : what === 'telecharge' ? (global.closed ? BOT : {}) : what === 'youtube' ? { list: [video(`v${words.length}`, words, 'x', 200, 1e6)] } : {}));
            fakeDeezer([['Unique', 'Gaou', 200], ['Seconde', 'Himra', 200], ['Troisième', 'Didi', 200], ['Quatre', 'Sidiki', 200]]);
        },
        lives: [async (t) => {
            global.closed = true;
            const said = await plays(t, '.play unique');
            return /YouTube est indisponible/.test(said) || said;
        }, ...[1, 3].map((most) => async (t) => {
            fs.rmSync(path.join(process.env.ACCOUNTS_DIR, '.sons'), { recursive: true, force: true });
            await Promise.all(['.play unique', '.play seconde', '.play troisieme', '.video quatre'].map((words) => t.mine(words)));
            if (!await t.until(() => audios(t).length === 3 && videos(t).length === 1, 20000)) return texts(t);
            return (most === 1 ? global.together === 1 : global.together >= 3) || `${global.together} en même temps au lieu de ${most}`;
        })]
    },
    {
        name: 'blocage, et seulement des remix sur SoundCloud : le plus proche part ; rien du tout : une ligne avec la raison',
        prepare: () => { fakeYtdlp((what, words) => (what === 'soundcloud' ? { list: global.nothing ? [] : CLOUD.slice(0, 4) } : blockedYoutube(what, words))); fakeDeezer(REAL); },
        lives: [async (t) => {
            await plays(t, '.play rema calm down');
            return downloads().at(-1) === '1' && audios(t).length === 1 || `${downloads()}`;
        }, async (t) => {
            fs.rmSync(path.join(process.env.ACCOUNTS_DIR, '.sons'), { recursive: true });
            global.nothing = true;
            const said = await plays(t, '.play rema calm down', AWA);
            return !audios(t).length && /^Je n'ai pas trouvé « rema calm down » : YouTube est indisponible[^\n]*$/.test(said) && t.sent.filter((s) => s.text).every((s) => s.to === SELF) || said;
        }]
    },
    {
        name: 'bug vécu : « kerozen le temps », le « DJ » de DJ KEROZEN fait partie de son nom ; le remix d’un autre DJ reste écarté',
        prepare: () => {
            fakeYtdlp((what) => (what === 'soundcloud' ? { list: [cloud(8, 'DJ KEROZEN - LE TEMPS (DJ Moussa Remix)', 'DJ Moussa', 253, 9e6), cloud(9, 'DJ KEROZEN - LE TEMPS', 'DJ KEROZEN', 253, 134836)] } : what === 'telecharge' ? {} : BOT));
            fakeDeezer([['Le temps', 'DJ KEROZEN', 253]]);
        },
        lives: [async (t) => {
            const said = await plays(t, '.play kerozen le temps');
            return audios(t).length === 1 && downloads().join() === '9' || `${downloads()} ${said}`;
        }]
    },
    {
        name: 'catalogues et YouTube muets : la plus ressemblante de SoundCloud part quand même',
        prepare: () => fakeYtdlp((what, words) => (what === 'youtube' || what === 'music' ? BOT : blockedYoutube(what, words))),
        lives: [async (t) => {
            const said = await plays(t, '.play rema calm down');
            return audios(t).length === 1 && ['4', '5'].includes(downloads().at(-1)) || `${downloads()} ${said}`;
        }]
    },
    {
        name: 'son déjà téléchargé : jamais deux fois, pour tous les comptes, après un redémarrage, et même pendant un blocage',
        both: true,
        later: 600,
        prepare: () => { fakeYtdlp((what) => (global.closed ? BOT : what === 'youtube' ? { list: REMA } : {})); fakeDeezer(REAL); },
        lives: [async (t, u) => {
            await Promise.all([t.mine('.play rema calm down'), u.mine('.play Rema calm-down', pn(B)), t.mine('.play remma calm down', AWA)]);
            if (!await t.until(() => audios(t).length === 2 && audios(u).length === 1, 8000)) return texts(t) + texts(u);
            return downloads().length === 1 || `${downloads().length} téléchargements`;
        }, async (t, u) => {
            global.closed = true;
            await plays(u, '.play rema CALM down', pn(B));
            const said = await plays(t, '.play rema calm down');
            if (audios(t).length !== 1 || audios(u).length !== 1 || global.asked.length || said !== 'Rema - Calm Down.m4a') return `${said} ${JSON.stringify(global.asked)}`;
            return !/Awa|22890/.test(fs.readdirSync(path.join(process.env.ACCOUNTS_DIR, '.sons')).join()) || 'on voit qui a demandé';
        }]
    },
    {
        name: 'mp3 gardés par l’ancienne version : avec leur étiquette, ils resservent ; sans, ils sont retéléchargés',
        prepare: () => { fakeYtdlp((what) => (what === 'youtube' ? { list: REMA } : {})); fakeDeezer(REAL); },
        lives: [async (t) => {
            const dir = path.join(process.env.ACCOUNTS_DIR, '.sons'), old = path.join(dir, 'youtube-clip_______.mp3');
            fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(old, 'VIEUX 31');
            await plays(t, '.play rema calm down');
            if (downloads().join() !== 'clip') return `${downloads()}`;
            fs.rmSync(old.replace('.mp3', '.m4a'));
            fs.writeFileSync(old, require('node-id3').write({ title: 'Calm Down', artist: 'Rema', image: { mime: 'image/jpeg', type: { id: 3 }, description: '', imageBuffer: COVER } }, Buffer.alloc(2000)));
            await plays(t, '.play rema calm down');
            const last = audios(t).at(-1);
            return downloads().length === 1 && last.mimetype === 'audio/mpeg' && last.fileName === 'Rema - Calm Down.mp3' && !!last.contextInfo?.externalAdReply.thumbnail || `${downloads()} ${last.fileName}`;
        }]
    },
    {
        name: 'cache : au-delà de la limite, les moins demandées partent, jamais celle qui vient de servir ; une vidéo aussi est gardée',
        prepare: () => { fakeYtdlp((what) => (what === 'youtube' ? { list: REMA } : {})); fakeDeezer(REAL); },
        lives: [async (t) => {
            await plays(t, '.video rema calm down');
            await plays(t, '.video rema calm down', AWA);
            if (videos(t).length !== 2 || downloads().length !== 1) return `vidéo : ${downloads()}`;
            process.env.CACHE_MAX_MB = '3';
            const store = require(path.join(process.cwd(), 'lib/mediaStore'));
            const dir = path.join(process.env.ACCOUNTS_DIR, '.sons'), song = path.join(process.env.ACCOUNTS_DIR, 'un.m4a');
            fs.writeFileSync(song, Buffer.alloc(1000 * 1024, 1));
            const now = Date.now;
            const add = (id, minutes, count) => {
                Date.now = () => now() - minutes * 60000;
                const media = store.keep(`youtube-${id}`, 'son', { file: song, title: id });
                for (let i = 0; i < count; i++) store.used({ ...store.find(`youtube-${id}`, 'son'), file: media.file });
                Date.now = now;
            };
            add('a', 60, 5); add('b', 40, 1); add('c', 30, 3);
            add('d', 0, 0);
            const left = fs.readdirSync(dir).filter((name) => /^youtube-.\.m4a$/.test(name)).join();
            if (left !== 'youtube-a.m4a,youtube-c.m4a,youtube-d.m4a') return left;
            return store.find('../x', 'son') === null || 'sorti du dossier';
        }]
    },
    {
        name: '3 chansons à la fois et 1 vidéo à part ; chacun son tour : 10 demandes d’une personne ne bloquent pas les autres ; aucune refusée ; TikTok n’attend pas',
        both: true,
        prepare: () => {
            const names = 'alpha bravo charly delta echos foxtrot golfeur hotel india juliette kilo lima'.split(' ');
            fakeYtdlp((what, words) => (what === 'youtube' ? { list: [video(`v${words.replace(/\W/g, '').slice(-9)}`, words, 'x', 200, 1e6)] } : {}));
            fakeDeezer(names.map((name, i) => [name, `Artiste${i}`, 200]));
            global.names = names;
        },
        lives: [async (t, u) => {
            const { names } = global, order = [];
            for (const [who, tools] of [['A', t], ['B', u]]) { const { push } = tools.sent; tools.sent.push = (...list) => { for (const s of list) if (s.audio || s.video) order.push(`${who}${s.video ? 'v' : ''}`); return push.apply(tools.sent, list); }; }
            await Promise.all(names.slice(0, 10).map((name) => t.mine(`.play ${name}`)));
            await t.mine('.video alpha');
            await Promise.all(names.slice(10).map((name) => u.mine(`.play ${name}`, pn(B))));
            if (!await t.until(() => audios(t).length === 10 && audios(u).length === 2 && videos(t).length === 1, 40000)) return `${audios(t).length} ${audios(u).length} ${texts(t)}`;
            if (global.together < 3 || global.together > 4) return `${global.together} en même temps`;
            if (order.join('').replace('Av', '').lastIndexOf('B') > 7) return `B attend trop : ${order}`;
            if (t.sent.some((s) => s.text && !/Connected/.test(s.text))) return texts(t);
            const ytdlp = require(path.join(process.cwd(), 'lib/ytdlp'));
            (await ytdlp.downloadMedia('https://www.tiktok.com/@a/video/1', { kind: 'video' })).cleanup();
            return !fs.readdirSync(path.join(process.env.ACCOUNTS_DIR, '.file')).length || 'des tickets restent';
        }]
    }
];

if (process.argv[2] === '--phase') {
    const { index, step } = JSON.parse(process.argv[3]);
    const test = TESTS[index];
    live({ step: `vie${step}`, later: step ? [].concat(test.later)[step - 1] ?? [].concat(test.later)[0] : 0, prepare: test.prepare }, async ({ open, result }) => {
        const t = await open(A, true);
        const u = test.both && await open(B, false);
        result.verdict = await test.lives[step](t, u);
        result.sent = t.sent.slice(-6).map((s) => `${s.to} ${s.text || s.caption || (s.file ? '(média)' : '')}`.slice(0, 500));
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
            console.log(`ÉCHEC  ${test.name}${typeof verdict === 'string' ? ` : ${verdict.slice(0, 600)}` : ''}`);
            if (process.env.DETAIL || crash) console.log(JSON.stringify({ vie: step + 1, crash, sent, logs }, null, 1));
            return;
        }
        passed++;
        console.log(`OK     ${test.name}`);
    }))));
    console.log(`\ntotal : ${passed} réussis, ${failed} échecs`);
    process.exit(failed ? 1 : 0);
}
