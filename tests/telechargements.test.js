// Téléchargements (lib/ytdlp.js) avec un faux yt-dlp, sans Internet : node tests/telechargements.test.js [mot du test]
// Vérifie le moteur JavaScript, les autres formats essayés après un refus, et qu'aucune erreur en anglais n'arrive dans WhatsApp.
const fs = require('fs');
const os = require('os');
const path = require('path');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'telechargements-'));
process.on('exit', () => fs.rmSync(temp, { recursive: true, force: true }));

// Le faux yt-dlp note ce qu'on lui demande, puis répond selon le plan : une réponse par appel, la dernière se répète.
const CALLS = path.join(temp, 'appels.jsonl');
const PLAN = path.join(temp, 'plan.json');
const FAKE = path.join(temp, 'yt-dlp');
fs.writeFileSync(FAKE, `#!${process.execPath}
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2);
const plan = JSON.parse(fs.readFileSync(${JSON.stringify(PLAN)}, 'utf8'));
if (args[0] === '--version') { console.log(plan.version || '2026.12.12'); process.exit(0); }
const before = fs.existsSync(${JSON.stringify(CALLS)}) ? fs.readFileSync(${JSON.stringify(CALLS)}, 'utf8').split('\\n').length - 1 : 0;
fs.appendFileSync(${JSON.stringify(CALLS)}, JSON.stringify(args) + '\\n');
const answer = plan.answers[Math.min(before, plan.answers.length - 1)];
if (answer.error) { console.error(answer.error); process.exit(1); }
if (answer.hang) return setTimeout(() => {}, 60000);
if (answer.info) { for (const info of [].concat(answer.info)) console.log(JSON.stringify(info)); process.exit(0); }
if (answer.raw) { console.log(answer.raw); process.exit(0); }
const file = args[args.indexOf('-o') + 1].replace('%(id)s', 'video').replace('%(ext)s', args.includes('--merge-output-format') ? 'mp4' : 'm4a');
fs.writeFileSync(file, 'contenu'); console.log(file);
`, { mode: 0o755 });
process.env.YTDLP_PATH = FAKE;
// l'état de YouTube s'écrit à côté des comptes : jamais dans les vrais
process.env.ACCOUNTS_DIR = path.join(temp, 'comptes');
fs.mkdirSync(process.env.ACCOUNTS_DIR);
process.env.YOUTUBE_GAP_MS = '0';

// les pauses entre deux essais durent 20 fois moins
const realTimeout = global.setTimeout;
global.setTimeout = (task, ms, ...args) => realTimeout(task, ms >= 300 && ms <= 20000 ? ms / 20 : ms, ...args);

const terminal = [];
console.error = (...args) => terminal.push(args.map((a) => a?.stack || String(a)).join(' '));

function plan(answers, version) {
    fs.writeFileSync(PLAN, JSON.stringify({ answers, version }));
    fs.rmSync(CALLS, { force: true });
    fs.rmSync(path.join(process.env.ACCOUNTS_DIR, '.youtube.json'), { force: true });
    delete require.cache[require.resolve('../lib/ytdlp')];
    return require('../lib/ytdlp');
}
const calls = () => (fs.existsSync(CALLS) ? fs.readFileSync(CALLS, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
const after = (args, option) => (args.includes(option) ? args[args.indexOf(option) + 1] : null);
const failure = (promise) => promise.then(() => 'aucune erreur', (error) => error.message);
const leftovers = () => fs.readdirSync(temp).filter((name) => name.startsWith('ytdlp-'));

const E403 = 'ERROR: unable to download video data: HTTP Error 403: Forbidden';
const VIDEO = 'https://www.youtube.com/watch?v=1';
const ENGLISH = /error|http|forbidden|unable|failed|command|unexpected|traceback|requested|ytsearch|yt-dlp|video data/i;

const TESTS = {
    'le moteur JavaScript, le résolveur et le lecteur intégré sont donnés à chaque appel': async () => {
        const ytdlp = plan([{ info: { id: '1', title: 'T' } }]);
        await ytdlp.fetchInfo(VIDEO);
        await ytdlp.fetchPost('https://www.instagram.com/p/1').catch(() => { });
        await ytdlp.listChannelVideos('https://www.tiktok.com/@a');
        await ytdlp.searchPage('youtube', 'a');
        await ytdlp.searchPage('soundcloud', 'a').catch(() => { });
        const complete = (args) => after(args, '--js-runtimes') === `node:${process.execPath}` && after(args, '--remote-components') === 'ejs:github' && args.includes('youtube:player_client=default,web_embedded');
        const missing = calls().find((args) => !complete(args));
        if (missing || calls().length !== 5) return `${calls().length} appels, incomplet : ${missing?.join(' ')}`;
        const download = plan([{}]);
        (await download.downloadMedia(VIDEO, { kind: 'video', tmpRoot: temp })).cleanup();
        return complete(calls()[0]) || 'téléchargement sans moteur';
    },
    'un vieux yt-dlp, qui ne connaît pas cette option, marche encore': async () => {
        const ytdlp = plan([{ info: { id: '1', title: 'T' } }], '2025.06.09');
        await ytdlp.fetchInfo(VIDEO);
        return !calls()[0].includes('--js-runtimes') && !calls()[0].includes('--remote-components') || 'option inconnue de cette version';
    },
    'refus 403 : un autre format est essayé, pour la vidéo et pour le son': async () => {
        for (const kind of ['video', 'audio']) {
            const ytdlp = plan([{ error: E403 }, { error: E403 }, {}]);
            const media = await ytdlp.downloadMedia(VIDEO, { kind, tmpRoot: temp });
            const asked = calls().map((args) => [after(args, '-f'), args.lastIndexOf('--extractor-args')].join(' | '));
            if (!fs.existsSync(media.filePath)) return `${kind} : pas de fichier`;
            media.cleanup();
            if (asked.length !== 3 || new Set(asked).size !== 3) return `${kind} : ${asked.join('  //  ')}`;
            if (kind === 'audio' && !calls().every((args) => /^ba\b/.test(after(args, '-f')) && !args.includes('-x'))) return 'pas le son seul, tel quel';
        }
        return !leftovers().length || `restes : ${leftovers()}`;
    },
    'la vidéo est demandée d’abord en H.264, que tous les téléphones lisent': async () => {
        const ytdlp = plan([{}]);
        (await ytdlp.downloadMedia(VIDEO, { kind: 'video', tmpRoot: temp })).cleanup();
        return /^bv\*\[vcodec~='\^\(avc1\|h264\)'\]/.test(after(calls()[0], '-f')) || after(calls()[0], '-f');
    },
    '« challenge solving failed » : un problème d’installation, jamais « YouTube indisponible »': async () => {
        const gate = require('../lib/youtubeGate');
        const solver = 'WARNING: [youtube] 1: n challenge solving failed: Some formats may be missing. Ensure you have a supported JavaScript runtime and challenge solver script distribution installed.\n';
        for (const [end, slow] of [['ERROR: [youtube] 1: Requested format is not available', false], [E403, false], ['ERROR: [youtube] 1: Sign in to confirm you’re not a bot.', true]]) {
            const ytdlp = plan([{ error: solver + end }]);
            const all = [await failure(ytdlp.downloadMedia(VIDEO, { kind: 'audio', tmpRoot: temp }))];
            if (gate.isSlow() !== slow) return `${end} : ralenti ${gate.isSlow()}`;
            const bad = all.find((said) => !/installation/i.test(said) || /indisponible/i.test(said) || ENGLISH.test(said));
            if (bad) return `${end} → ${bad}`;
        }
        // un avertissement qui n'empêche rien n'est pas une erreur, et il ne change pas la raison d'une autre
        const said = await failure(plan([{ error: 'WARNING: use --cookies, ffmpeg not found\nERROR: [youtube] 1: Video unavailable' }]).fetchInfo(VIDEO));
        return /plus disponible/.test(said) || said;
    },
    'blocage : 2 nouveaux essais, puis la raison ; une demande à la fois pendant 5 minutes, sans aucune pause': async () => {
        const gate = require('../lib/youtubeGate');
        const ytdlp = plan([{ error: 'ERROR: [youtube] 1: Sign in to confirm you’re not a bot.' }]);
        const said = await failure(ytdlp.downloadMedia(VIDEO, { kind: 'audio', tmpRoot: temp }));
        if (!/YouTube est indisponible/.test(said) || calls().length !== 3 || !gate.isSlow()) return `${said} ${calls().length}`;
        plan([{ info: { id: '1', title: 'T' } }]);
        await require('../lib/ytdlp').fetchInfo(VIDEO);
        const now = Date.now;
        fs.writeFileSync(path.join(process.env.ACCOUNTS_DIR, '.youtube.json'), JSON.stringify({ slowUntil: now() + 60000 }));
        if (!gate.isSlow()) return 'pas ralenti';
        Date.now = () => now() + 61000;
        try { return !gate.isSlow() || 'toujours ralenti'; } finally { Date.now = now; }
    },
    'au démarrage : ce qui manque est nommé, en une ligne ; rien ne manque : rien': async () => {
        const { missing } = require('../lib/installation');
        const tools = (gone, version = '2026.12.12') => async (tool) => {
            const name = path.basename(tool);
            if (gone.includes(name)) throw Object.assign(new Error('spawn'), { code: 'ENOENT' });
            return { stdout: name === 'yt-dlp' ? version : 'ffmpeg version 7' };
        };
        const cases = [
            [await missing({ run: tools([]), node: '26.15.0' }), /^$/], [await missing({ run: tools(['ffmpeg', 'ffprobe']), node: '26.0.0' }), /^⚠️ .*ffmpeg[^\n]*$/],
            [await missing({ run: tools(['yt-dlp']), node: '20.19.2' }), /^⚠️ .*yt-dlp.*Node 22.*20\.19\.2[^\n]*$/], [await missing({ run: tools([], '2025.06.09'), node: '22.13.0' }), /^⚠️ .*yt-dlp.*ancien[^\n]*$/],
            [await missing({ run: async () => { throw new Error('interdit'); }, node: '22.13.0' }), /^$/] // impossible à vérifier : ce n'est pas « manquant »
        ];
        const bad = cases.find(([said, wanted]) => !wanted.test(said || ''));
        return !bad || `${bad[0]} / ${bad[1]}`;
    },
    'refus partout : la raison en français, et le détail dans le terminal': async () => {
        terminal.length = 0;
        const ytdlp = plan([{ error: E403 }]);
        const said = await failure(ytdlp.downloadMedia(VIDEO, { kind: 'video', tmpRoot: temp }));
        if (ENGLISH.test(said) || !/refuse/.test(said)) return said;
        if (!/403/.test(terminal.join('\n'))) return 'rien dans le terminal';
        return !leftovers().length || `restes : ${leftovers()}`;
    },
    'vidéo privée ou supprimée : pas de nouvel essai inutile': async () => {
        for (const [error, expected] of [['ERROR: [youtube] 1: Private video. Sign in', /privé/], ['ERROR: [youtube] 1: Video unavailable', /plus disponible/]]) {
            const said = await failure(plan([{ error }]).downloadMedia(VIDEO, { kind: 'video', tmpRoot: temp }));
            if (!expected.test(said) || calls().length !== 1) return `${said} (${calls().length} essais)`;
        }
        return true;
    },
    'la recherche refusée est retentée autrement': async () => {
        const ytdlp = plan([{ error: 'ERROR: [youtube] 1: Unable to download API page: HTTP Error 403: Forbidden' }, { info: { id: '1', title: 'La nocturne' } }]);
        const info = await ytdlp.fetchInfo('ytsearch1:tiakola la nocturne');
        return (info.title === 'La nocturne' && calls()[1].filter((arg) => arg === '--extractor-args').length === 2) || JSON.stringify(calls());
    },
    'aucune erreur en anglais, quelle qu’elle soit': async () => {
        const errors = [
            'ERROR: Something nobody has seen before (caused by KeyError)', 'ERROR: [youtube] 1: Requested format is not available. Use --list-formats',
            'ERROR: [youtube] 1: The page needs to be reloaded.', 'ERROR: unable to download video data: HTTP Error 429: Too Many Requests',
            'ERROR: Unable to download webpage: <urlopen error [Errno -3] Temporary failure in name resolution>',
            'ERROR: [youtube] 1: The uploader has not made this video available in your country',
            'ERROR: [youtube] 1: This live event will begin in 3 hours.', 'ERROR: [youtube] 1: Join this channel to get access to members-only content',
            'ERROR: Postprocessing: ffprobe and ffmpeg not found. Please install', 'ERROR: unable to write data: [Errno 28] No space left on device',
            'ERROR: [tiktok:user] a: Unable to extract secondary user ID', 'Traceback (most recent call last):\n  File "x.py"', ''
        ];
        for (const error of errors) {
            const ytdlp = plan([{ error: error || ' ' }]);
            const all = await Promise.all([
                failure(ytdlp.fetchInfo(VIDEO)), failure(ytdlp.fetchPost(VIDEO)), failure(ytdlp.listChannelVideos(VIDEO)),
                failure(ytdlp.downloadMedia(VIDEO, { kind: 'video', tmpRoot: temp }))
            ]);
            const bad = all.find((said) => ENGLISH.test(said) || said === 'aucune erreur');
            if (bad) return `${error} → ${bad}`;
        }
        for (const answer of [{ raw: 'pas du json' }, { raw: ' ' }]) {
            const ytdlp = plan([answer]);
            for (const said of [await failure(ytdlp.fetchInfo(VIDEO)), await failure(ytdlp.fetchPost(VIDEO))]) if (ENGLISH.test(said) || said === 'aucune erreur') return said;
        }
        return true;
    },
    'recherche TikTok : titres propres, seulement des vidéos, et un refus du moteur n’est pas « rien trouvé »': async () => {
        const { searchTiktok } = require('../lib/tiktokSearch');
        const link = (address, title) => `<h2><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=${encodeURIComponent(address)}&amp;rut=0b">${title}</a></h2>`;
        const page = [
            link('https://www.tiktok.com/@speed.mp3_/video/771', 'Tiakola - Pas comme &#x27;ça&#x27; <b>speed</b> &amp; lyrics | TikTok'), link('https://www.tiktok.com/@tiakola', 'Tiakola (@tiakola) | TikTok'),
            link('https://www.tiktok.com/@speed.mp3_/video/771?lang=fr', 'la même'), link('https://exemple.com/@a/video/1', 'ailleurs'),
            link('https://www.tiktok.com/@b/video/2', 'Deux - TikTok')
        ].join('\n');
        const real = global.fetch;
        let asked = '', answer = [page, 200];
        global.fetch = async (url) => { asked = String(url); return new Response(...[answer[0], { status: answer[1] }]); };
        try {
            const found = JSON.stringify(await searchTiktok('tiakola & speed'));
            const wanted = JSON.stringify([{ title: 'Tiakola - Pas comme \'ça\' speed & lyrics', account: 'speed.mp3_', url: 'https://www.tiktok.com/@speed.mp3_/video/771' }, { title: 'Deux', account: 'b', url: 'https://www.tiktok.com/@b/video/2' }]);
            if (found !== wanted) return found;
            if (!/tiakola%20%26%20speed/.test(asked)) return asked;
            answer = ['<div class="no-results">No results.</div>', 200];
            if ((await searchTiktok('zzz')).length) return 'résultats inventés';
            for (const refused of [['<div class="anomaly-modal__mask"></div>', 202], ['', 500]]) {
                answer = refused;
                if (await searchTiktok('zzz').then(() => true, () => false)) return 'refus pris pour « rien trouvé »';
            }
            return true;
        } finally {
            global.fetch = real;
        }
    },
    'trop long : c’est dit': async () => {
        const said = await failure(plan([{ hang: true }]).downloadMedia(VIDEO, { kind: 'video', tmpRoot: temp, timeout: 400 }));
        return /trop de temps/.test(said) || said;
    }
};

(async () => {
    const wanted = process.argv.slice(2).map((w) => w.toLowerCase());
    let failed = 0, passed = 0;
    for (const [name, test] of Object.entries(TESTS)) {
        if (wanted.length && !wanted.some((w) => name.toLowerCase().includes(w))) continue;
        let verdict;
        try { verdict = await test(); } catch (error) { verdict = error.stack.split('\n').slice(0, 3).join(' | '); }
        if (verdict === true) passed++;
        else failed++;
        console.log(verdict === true ? `OK     ${name}` : `ÉCHEC  ${name} : ${String(verdict).slice(0, 300)}`);
    }
    console.log(`\ntotal : ${passed} réussis, ${failed} échecs`);
    process.exit(failed ? 1 : 0);
})();
