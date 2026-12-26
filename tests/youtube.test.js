// Recherche YouTube (.play, .video, « .bot joue … ») : la note des résultats, les nouveaux essais, la liste « Pas le bon ? ».
//
//   node tests/youtube.test.js [mot du nom d'un test...]
//
// Le faux yt-dlp répond comme le vrai YouTube, réponses brutes comprises (--write-pages). Aucun Internet.
// Essai en vrai, avec les notes : node tests/youtube-reel.js
const fs = require('fs');
const path = require('path');
const { A, SELF, GROUP, AWA, live, bench } = require('./banc');

// --- Le faux yt-dlp ----------------------------------------------------------

const video = (id, title, channel, duration, views, more) => ({ id: id.padEnd(11, '_'), ie_key: 'Youtube', url: `https://www.youtube.com/watch?v=${id.padEnd(11, '_')}`, title, channel, duration, view_count: views, ...more });
// YouTube cache ses résultats : yt-dlp ne dit rien, il renvoie zéro résultat et « réussi »
const HIDDEN = { page: { contents: { backgroundPromoRenderer: { title: { runs: [{ text: 'Confirm your age' }] }, bodyText: { runs: [{ text: 'These results may be inappropriate for some users.' }] } } } } };
const musicRow = ([id, title, ...rest]) => ({ musicResponsiveListItemRenderer: { playlistItemData: { videoId: id.padEnd(11, '_') }, flexColumns: [title, ...rest].map((text) => ({ musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text }] } } })) } });
const music = (rows) => ({ list: rows.map(([id, title]) => ({ id: id.padEnd(11, '_'), ie_key: 'Youtube', url: 'x', title })), page: { contents: rows.map(musicRow) } });
const DOWN = { error: 'ERROR: Unable to download API page: <urlopen error [Errno -3] Temporary failure in name resolution>' };
const E403 = { error: 'ERROR: unable to download video data: HTTP Error 403: Forbidden' };

// answer(quoi, mots) -> { list, page } ou { error }. quoi : 'youtube', 'page' (sans filtre), 'music', 'telecharge'
function fakeYtdlp(answer) {
    const childProcess = require('child_process');
    const asked = global.asked = [];
    const run = async (_binary, args, options = {}) => {
        if (args[0] === '--version') return { stdout: '2026.12.12\n', stderr: '' };
        const query = args.find((arg) => /^ytsearch|^https?:/.test(arg));
        const words = /^ytsearch/.test(query) ? query.replace(/^ytsearch\d*:/, '') : new URL(query).searchParams.get('q') || new URL(query).searchParams.get('search_query') || query;
        const what = args.includes('-o') ? 'telecharge' : /^ytsearch/.test(query) ? 'youtube' : /music\.youtube/.test(query) ? 'music' : /results\?/.test(query) ? 'page' : 'info';
        asked.push({ what, words });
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
const downloads = () => global.asked.filter(({ what }) => what === 'telecharge').map(({ words }) => new URL(words).searchParams.get('v').replace(/_+$/, ''));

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
            if (audios(t).length || (said.match(/❌/g) || []).length !== 1 || !/refuse de donner/.test(said)) return said;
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
    }
];

if (process.argv[2] === '--phase') {
    const { index, step } = JSON.parse(process.argv[3]);
    const test = TESTS[index];
    live({ step: `vie${step}`, later: step ? test.later : 0, prepare: test.prepare }, async ({ open, result }) => {
        const t = await open(A, true);
        result.verdict = await test.lives[step](t);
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
