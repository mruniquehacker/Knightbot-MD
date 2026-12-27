// Recherche YouTube (.play, .video, « .bot joue … ») : la note des résultats, les nouveaux essais, la liste « Pas le bon ? ».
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
const music = (rows) => ({ list: rows.map(([id, title]) => ({ id: id.padEnd(11, '_'), ie_key: 'Youtube', url: 'x', title })), page: { contents: rows.map(musicRow) } });
const DOWN = { error: 'ERROR: Unable to download API page: <urlopen error [Errno -3] Temporary failure in name resolution>' };
const E403 = { error: 'ERROR: unable to download video data: HTTP Error 403: Forbidden' };

const BOT = { error: 'ERROR: [youtube] clip: Sign in to confirm you’re not a bot. Use --cookies-from-browser or --cookies for the authentication.' };
const cloud = (id, title, uploader, duration, views, more) => ({ id: String(id), title, uploader, duration, view_count: views, webpage_url: `https://soundcloud.com/${id}`, ...more });
// Deezer : la vraie chanson. songs : [[titre, artiste, durée]]
const fakeDeezer = (songs) => {
    const real = global.fetch;
    global.fetch = async (url, ...rest) => (/api\.deezer\.com/.test(url) ? new Response(JSON.stringify({ data: songs.map(([title, name, duration]) => ({ title, artist: { name }, duration })) })) : real(url, ...rest));
};

// answer(quoi, mots) -> { list, page } ou { error }. quoi : 'youtube', 'page' (sans filtre), 'music', 'soundcloud', 'telecharge'
// asked : tout ce qui a été demandé. together : le plus grand nombre de demandes YouTube en même temps.
function fakeYtdlp(answer) {
    const childProcess = require('child_process');
    const asked = global.asked = [];
    global.together = 0;
    let now = 0;
    const run = async (_binary, args, options = {}) => {
        if (args[0] === '--version') return { stdout: '2026.12.12\n', stderr: '' };
        const query = args.find((arg) => /^(?:yt|sc)search|^https?:/.test(arg));
        const words = /^..search/.test(query) ? query.replace(/^..search\d*:/, '') : new URL(query).searchParams.get('q') || new URL(query).searchParams.get('search_query') || query;
        const what = args.includes('-o') ? 'telecharge' : /^scsearch/.test(query) ? 'soundcloud' : /^ytsearch/.test(query) ? 'youtube' : /music\.youtube/.test(query) ? 'music' : /results\?/.test(query) ? 'page' : 'info';
        const youtube = /^ytsearch|youtube\.com/.test(query);
        asked.push({ what, words, youtube, at: Date.now() });
        if (youtube) {
            global.together = Math.max(global.together, ++now);
            await new Promise((resolve) => setTimeout(resolve, 40));
            now--;
        }
        const found = answer(what, words) || {};
        if (found.error) throw Object.assign(new Error('échec'), { stderr: found.error, stdout: '' });
        if (what === 'telecharge') {
            const file = args[args.indexOf('-o') + 1].replace('%(id)s', 'son').replace('%(ext)s', 'mp3');
            fs.writeFileSync(file, 'MEDIA');
            return { stdout: `${file}\n`, stderr: '' };
        }
        if (found.page && args.includes('--write-pages')) fs.writeFileSync(path.join(options.cwd, `${what}_v1_search.dump`), JSON.stringify(found.page));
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
const texts = (t, from = 0) => t.sent.slice(from).map((s) => s.text || s.caption || '').join('\n---\n');
const LIST = /Pas le bon \?/;
const plays = async (t, words, chat = SELF) => {
    const from = t.sent.length;
    await t.mine(words, chat);
    await t.until(() => t.sent.slice(from).some((s) => LIST.test(s.text || '') || /❌/.test(s.text || '')), 6000);
    return texts(t, from);
};
const downloads = () => global.asked.filter(({ what }) => what === 'telecharge').map(({ words }) => (new URL(words).searchParams.get('v') || words.split('/').pop()).replace(/_+$/, ''));
const onYoutube = () => global.asked.filter(({ youtube }) => youtube).length;
const CLOUD = [
    cloud(7, 'Rema - Charm (Calm Down)', 'fan', 219, 9e6),
    cloud(1, 'Rema - Calm Down (Haïden Remix)', 'TAUA', 219, 1554125), cloud(2, 'calm down - rema (sped up)', 'sonic', 190, 65707),
    cloud(3, 'Rema - Calm Down', 'extrait', 30, 9e6), cloud(4, 'Rema - Calm Down', 'radio', 258, 9e6), cloud(6, 'Francis Mercier & Rema - Calm Down', 'Francis Mercier', 220, 9e6), cloud(5, 'Rema - Calm Down', 'fan228', 221, 1200)
];
const REAL = [['Calm Down (Phonk)', 'Rema', 100], ['Calm Down', 'Rema', 219], ['Calm Down', 'Rema', 220]];
const blockedYoutube = (what, words) => (what === 'soundcloud' ? { list: /calm/i.test(words) ? CLOUD : [] } : what === 'telecharge' && /soundcloud/.test(words) ? {} : what === 'youtube' ? { list: REMA } : what === 'telecharge' ? BOT : {});

const TESTS = [
    {
        name: 'bug vécu : « king nasir dance », résultats cachés par YouTube, trouvés autrement',
        prepare: () => fakeYtdlp((what) => (what === 'youtube' ? HIDDEN : what === 'page' ? { list: NASIR } : {})),
        lives: [async (t) => {
            const said = await plays(t, '.play king nasir dance');
            return audios(t).length === 1 && downloads()[0] === 'bon' && LIST.test(said) || said;
        }]
    },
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
        name: '« Pas le bon ? » : 3 autres titres, le numéro envoie, la liste reste 10 minutes et survit à un redémarrage',
        later: 7,
        prepare: () => fakeYtdlp((what) => (what === 'youtube' ? { list: REMA } : {})),
        lives: [async (t) => {
            const said = await plays(t, '.bot joue remma calme down', AWA);
            if (downloads()[0] !== 'clip' || !/Pas le bon \?\n2\. .+\n3\. .+\n4\. .+/.test(said)) return said;
            await t.mine('8', AWA); // un message ordinaire chez Awa
            await t.mine('non', AWA);
            await t.receive({ conversation: '2' }, { chat: AWA }); // Awa n'a pas à choisir
            await t.wait(300);
            if (audios(t).length !== 1 || /liste\.|ne fais rien/.test(texts(t))) return `message ordinaire pris pour une réponse : ${texts(t)}`;
            await t.mine('.ping', AWA); // une autre commande n'efface pas la liste
            await t.mine('2', AWA);
            if (!await t.until(() => audios(t).length === 2)) return `« 2 » : ${texts(t)}`;
            return downloads()[1] === 'paro' || downloads().join();
        }, async (t) => { // 7 minutes et un redémarrage plus tard
            await t.mine('.bot le 3', AWA);
            if (!await t.until(() => audios(t).length === 1)) return `après redémarrage : ${texts(t)}`;
            await t.wait(200);
            t.advance(4); // 11 minutes en tout
            await t.mine('2', AWA);
            await t.wait(300);
            return audios(t).length === 1 || 'la liste ne finit jamais';
        }]
    },
    {
        name: 'téléchargement refusé : le résultat suivant part, sans déranger',
        prepare: () => fakeYtdlp((what, words) => (what === 'youtube' ? { list: REMA } : what === 'telecharge' && /clip/.test(words) ? E403 : {})),
        lives: [async (t) => {
            const said = await plays(t, '.play rema calm down');
            if (!await t.until(() => audios(t).length === 1) || /❌/.test(said)) return said;
            return /Envoyé : \*Rema - Calm Down \(Lyrics\)/.test(said) && !/\d\. .*Official Music Video/.test(said) || said;
        }]
    },
    {
        name: 'tout est refusé, ou panne pendant le téléchargement : la vraie raison, une seule fois',
        prepare: () => fakeYtdlp((what, words) => (what === 'youtube' ? { list: REMA } : what === 'telecharge' ? (global.down ? DOWN : E403) : {})),
        lives: [async (t) => {
            const said = await plays(t, '.play rema calm down');
            if (audios(t).length || (said.match(/❌/g) || []).length !== 1 || !/YouTube refuse cette chanson, je cherche ailleurs/.test(said) || !/refuse de donner[^]*pas trouvé cette chanson ailleurs/.test(said)) return said;
            global.down = true;
            const before = downloads().length;
            const cut = await plays(t, '.video rema calm down');
            return /joindre le site/.test(cut) && downloads().length === before + 1 || `${downloads().length - before} essais : ${cut}`;
        }]
    },
    {
        name: 'rien trouvé : 3 essais, sans le mot douteux puis corrigé ; « aucun résultat » seulement après',
        prepare: () => fakeYtdlp((what, words) => {
            if (words === 'tiakola nocturne' && what === 'youtube') return { list: [video('noct', 'Tiakola - La Nocturne', 'Tiakola', 200, 1e6)] };
            return {};
        }),
        lives: [async (t) => {
            const said = await plays(t, '.play tiakola nocturne zzzkk');
            await t.until(() => audios(t).length === 1);
            if (downloads()[0] !== 'noct') return said;
            global.asked.length = 0;
            const none = await plays(t, '.play blorg');
            const tried = new Set(global.asked.filter(({ what }) => what === 'youtube').map(({ words }) => words)).size;
            return /Aucun résultat/.test(none) && tried >= 2 || `${tried} essais : ${none}`;
        }]
    },
    {
        name: 'orthographe corrigée par YouTube Music : retrouvée et utilisée',
        prepare: () => fakeYtdlp((what, words) => {
            if (what !== 'music') return {};
            if (/coeur de pirate/.test(words)) return music([['pir', 'Cœur De Pirate', 'Tiakola • WpointM • 3:01', '17M plays']]);
            return { list: [], page: { contents: { didYouMeanRenderer: { correctedQuery: { runs: [{ text: 'tiakola ' }, { text: 'coeur de pirate' }] } } } } };
        }),
        lives: [async (t) => {
            const said = await plays(t, '.play tiakola keur 2 pirat');
            await t.until(() => audios(t).length === 1);
            return downloads()[0] === 'pir' || said;
        }]
    },
    {
        name: 'une erreur n’est jamais « aucun résultat », et une source en panne n’arrête pas l’autre',
        prepare: () => fakeYtdlp((what, words) => {
            if (/age|bidule/.test(words)) return what === 'telecharge' ? {} : HIDDEN;
            if (/panne/.test(words)) return DOWN;
            if (what === 'youtube') return DOWN;
            return what === 'music' ? music([['cd', 'Calm Down', 'Song • Rema', '3.2B plays']]) : {};
        }),
        lives: [async (t) => {
            const hidden = await plays(t, '.play bidule age');
            if (/Aucun/.test(hidden) || !/confirmer son âge/.test(hidden)) return hidden;
            const down = await plays(t, '.play panne totale');
            if (/Aucun/.test(down) || !/joindre le site/.test(down)) return down;
            await t.mine('.play rema calm down');
            return await t.until(() => audios(t).length === 1) && downloads()[0] === 'cd' || texts(t);
        }]
    },
    {
        name: 'recherches récentes : la même phrase ne redemande rien à YouTube ; un échec n’est pas retenu',
        prepare: () => fakeYtdlp((what) => (what === 'telecharge' ? {} : global.down ? DOWN : what === 'youtube' ? { list: REMA } : {})),
        lives: [async (t) => {
            const searches = () => global.asked.filter(({ what }) => what !== 'telecharge').length;
            await plays(t, '.play rema calm down');
            const before = searches();
            await plays(t, '.play  Rema CALM down');
            if (searches() !== before || !await t.until(() => audios(t).length === 2)) return `${searches() - before} nouvelle recherche`;
            global.down = true;
            const cut = await plays(t, '.play himra');
            global.down = false;
            const back = await plays(t, '.play himra');
            return /joindre/.test(cut) && !/joindre/.test(back) || back;
        }]
    },
    {
        name: 'plus de 20 minutes : dit, rien n’est téléchargé ; un lien envoie cette vidéo, sans liste',
        prepare: () => fakeYtdlp((what, words) => {
            if (what === 'info') return { list: [{ id: 'x', title: 'Mon lien', duration: 100, webpage_url: words }] };
            return what === 'telecharge' ? {} : { list: [video('conc', 'Tiakola concert complet', 'Tiakola', 6044, 1e6)] };
        }),
        lives: [async (t) => {
            const said = await plays(t, '.video tiakola concert');
            if (!/dure 101 min/.test(said) || downloads().length) return said;
            const from = t.sent.length;
            await t.mine('.video https://www.youtube.com/watch?v=lien');
            if (!await t.until(() => t.sent.slice(from).some((s) => s.video))) return texts(t, from);
            await t.wait(200);
            return downloads()[0] === 'lien' && !LIST.test(texts(t, from)) || texts(t, from);
        }]
    },
    // --- Quand YouTube bloque ------------------------------------------------
    {
        name: 'blocage : la même chanson sur SoundCloud, pas un remix ni un extrait ; puis plus rien vers YouTube, même après un redémarrage',
        later: 30,
        prepare: () => { fakeYtdlp(blockedYoutube); fakeDeezer(REAL); },
        lives: [async (t) => {
            const said = await plays(t, '.play remma calme down');
            if (!await t.until(() => audios(t).length === 1)) return said;
            if (downloads().at(-1) !== '5') return `envoyé : ${downloads()}`;
            if (!said.includes('YouTube est indisponible pour le moment, je cherche ailleurs.') || !/SoundCloud : \*Rema - Calm Down — fan228\*/.test(said) || !/Pas le bon \?\n2\. /.test(said)) return said;
            const before = onYoutube();
            if (before !== 2) return `${before} demandes YouTube au lieu de 2 (recherche, puis téléchargement refusé)`;
            await plays(t, '.play autre chose');
            const film = await plays(t, '.video calm down');
            if (!/indisponible pour le moment\. Réessaie dans (?:59|60) minutes/.test(film)) return film;
            return onYoutube() === before || `${onYoutube() - before} demandes pendant le blocage`;
        }, async (t) => {
            const said = await plays(t, '.play calm down rema');
            if (!await t.until(() => audios(t).length === 1)) return said;
            return onYoutube() === 0 && /cherche ailleurs/.test(said) || `${onYoutube()} demandes après redémarrage`;
        }]
    },
    {
        name: 'une heure après : un seul essai, même si plusieurs demandent ; raté, encore une heure ; réussi, YouTube est rouvert',
        later: [61, 125],
        prepare: () => { fakeYtdlp((what, words) => (global.back && what === 'telecharge' ? {} : blockedYoutube(what, words))); fakeDeezer(REAL); },
        lives: [async (t) => { await plays(t, '.play rema calm down'); return onYoutube() === 2 || onYoutube(); }, async (t) => {
            await Promise.all(['.video rema calm down', '.video rema calm', '.video calm down'].map((words) => t.mine(words)));
            await t.until(() => (texts(t).match(/❌/g) || []).length === 3, 8000);
            const tries = global.asked.filter(({ what, youtube }) => youtube && what === 'telecharge').length;
            if (tries !== 1 || onYoutube() > 2) return `${tries} essais : ${texts(t)}`;
            const before = onYoutube();
            await plays(t, '.video calm rema');
            return onYoutube() === before || 'encore une demande après l’essai raté';
        }, async (t) => {
            global.back = true;
            await t.mine('.video rema calm down');
            if (!await t.until(() => t.sent.filter((s) => s.video).length === 1)) return texts(t);
            await t.mine('.video rema calm down');
            return await t.until(() => t.sent.filter((s) => s.video).length === 2) || `pas rouvert : ${texts(t)}`;
        }]
    },
    {
        name: 'pas de version sûre : proposée par numéro, jamais envoyée seule ; et le n° 1 marche',
        prepare: () => { fakeYtdlp((what, words) => (what === 'soundcloud' ? { list: CLOUD.slice(0, 4) } : blockedYoutube(what, words))); fakeDeezer(REAL); },
        lives: [async (t) => {
            const from = t.sent.length;
            await t.mine('.play rema calm down', AWA);
            await t.until(() => /version originale/.test(texts(t, from)));
            const said = texts(t, from);
            if (audios(t).length || !/1\. .+\(\d:\d\d\)\n2\. /.test(said) || /extrait/.test(said)) return said;
            await t.mine('1', AWA);
            return await t.until(() => audios(t).length === 1) || texts(t, from);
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
        name: 'sans durée connue (Deezer et YouTube muets), rien n’est envoyé d’office ; sans secours, la vraie raison',
        prepare: () => fakeYtdlp((what, words) => (what === 'youtube' ? BOT : what === 'soundcloud' && /panne/.test(words) ? DOWN : blockedYoutube(what, words))),
        lives: [async (t) => {
            await t.mine('.play rema calm down');
            if (!await t.until(() => /version originale/.test(texts(t)))) return texts(t);
            if (audios(t).length) return 'envoyé sans vérifier la durée';
            const down = await plays(t, '.play panne');
            const none = await plays(t, '.play introuvable');
            return /indisponible[^]*SoundCloud ne répond pas/.test(down) && /Réessaie dans \d+ minutes[^]*pas trouvé cette chanson ailleurs/.test(none) || down + none;
        }]
    },
    {
        name: 'le n° 3 de la liste pendant un blocage : la même chanson ailleurs',
        prepare: () => { fakeYtdlp((what, words) => (what === 'telecharge' && /clip/.test(words) ? {} : blockedYoutube(what, words))); fakeDeezer(REAL); },
        lives: [async (t) => {
            const said = await plays(t, '.play rema calm down');
            if (!LIST.test(said)) return said;
            await t.mine('2');
            return await t.until(() => audios(t).length === 2) && downloads().at(-1) === '5' || texts(t);
        }]
    },
    {
        name: 'son déjà téléchargé : jamais deux fois, pour tous les comptes, après un redémarrage, et même pendant un blocage',
        both: true,
        later: 600,
        prepare: () => fakeYtdlp((what) => (global.closed ? BOT : what === 'youtube' ? { list: REMA } : {})),
        lives: [async (t, u) => {
            await Promise.all([t.mine('.play rema calm down'), u.mine('.play Rema calm-down', pn(B)), t.mine('.play remma calm down', AWA)]);
            if (!await t.until(() => audios(t).length === 2 && audios(u).length === 1, 8000)) return texts(t) + texts(u);
            return downloads().length === 1 || `${downloads().length} téléchargements`;
        }, async (t, u) => {
            global.closed = true;
            const said = await plays(u, '.play calm down rema', pn(B));
            await t.mine('.play rema calm down');
            if (!await t.until(() => audios(t).length === 1)) return texts(t);
            if (!LIST.test(texts(t)) || downloads().length) return 'liste perdue, ou retéléchargé';
            return !/Awa|22890/.test(require('fs').readdirSync(path.join(process.env.ACCOUNTS_DIR, '.sons')).join()) || said;
        }]
    },
    {
        name: 'sons gardés : au-delà de la limite, le moins récemment demandé part',
        lives: [async () => {
            process.env.SOUNDS_MAX_MB = '3';
            const store = require(path.join(process.cwd(), 'lib/audioStore'));
            const dir = path.join(process.env.ACCOUNTS_DIR, '.sons');
            const song = Buffer.alloc(1024 * 1024, 1);
            ['a', 'b', 'c'].forEach((id, i) => { store.keep(`youtube-${id}`, song); fs.utimesSync(path.join(dir, `youtube-${id}.mp3`), 1000 + i, 1000 + i); });
            store.read('youtube-a'); // redemandé
            store.keep('youtube-d', song);
            const left = fs.readdirSync(dir).sort().join();
            if (left !== 'youtube-a.mp3,youtube-c.mp3,youtube-d.mp3') return left;
            try { store.read('../x'); } catch { return 'chemin refusé par une erreur'; }
            return store.read('../x') === null || 'sorti du dossier';
        }]
    },
    {
        name: 'une seule demande YouTube à la fois, espacées, entre plusieurs comptes ; TikTok n’attend pas',
        both: true,
        prepare: () => fakeYtdlp((what, words) => (what === 'youtube' ? { list: [video(`v${words.length}`, words, 'x', 200, 1e6)] } : {})),
        lives: [async (t, u) => {
            await Promise.all([t.mine('.play un'), t.mine('.play deux'), u.mine('.play trois', pn(B))]);
            if (!await t.until(() => audios(t).length + audios(u).length === 3, 15000)) return texts(t) + texts(u);
            if (global.together !== 1) return `${global.together} en même temps`;
            const times = global.asked.filter(({ youtube }) => youtube).map(({ at }) => at);
            const gaps = times.slice(1).map((at, i) => at - times[i]);
            if (Math.min(...gaps) < 200) return `écarts : ${gaps}`; // 4 s, 20 fois plus vite dans ces tests
            const ytdlp = require(path.join(process.cwd(), 'lib/ytdlp'));
            fs.writeFileSync(path.join(process.env.ACCOUNTS_DIR, '.youtube.json'), JSON.stringify({ until: Date.now() + 1e6 }));
            (await ytdlp.downloadMedia('https://www.tiktok.com/@a/video/1', { kind: 'video' })).cleanup();
            return ytdlp.downloadMedia('https://youtu.be/abcdefghijk', { kind: 'video' }).then(() => 'youtu.be passe', (error) => error.blocked === true);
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
