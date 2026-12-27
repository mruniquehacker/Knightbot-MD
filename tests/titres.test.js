// Demandes mal écrites : 20 qui ont servi à régler la recherche (tests/titres-mal-ecrits.txt), et 20 écrites après
// (tests/titres-nouveaux.txt). Combien de fois la bonne chanson, dans la bonne version ?
//
//   node tests/titres.test.js                  en simulation : aucun Internet
//   node tests/titres.test.js --catalogue      demande à Deezer et à iTunes les réponses qui manquent (Internet, jamais YouTube)
//
// YouTube est faux : pour chaque chanson, il propose l'original au milieu de remix, de lives, de reprises et d'extraits plus vus que lui.
// Les catalogues répondent ce qu'ils ont vraiment répondu un jour, gardé dans tests/catalogue-enregistre.json.
const fs = require('fs');
const path = require('path');
const { A, SELF, live, bench } = require('./banc');

const RECORD = path.join(__dirname, 'catalogue-enregistre.json');
const LISTS = { 'réglage': 'titres-mal-ecrits.txt', nouveaux: 'titres-nouveaux.txt' };
const SONGS = Object.entries(LISTS).flatMap(([set, file]) => fs.readFileSync(path.join(__dirname, file), 'utf8').split('\n').filter((line) => line && line[0] !== '#')
    .map((line) => { const [query, artist, title, duration] = line.split(' | '); return { set, query, artist, title, duration: Number(duration) }; }));

const plain = (text) => String(text).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// Ce que le faux YouTube propose pour une chanson. true : la bonne.
function uploads({ artist, title, duration }, n) {
    const name = `${artist} - ${title}`;
    const list = [
        [`${name} (Live)`, `${artist}`, duration + 4, 9e7], [`${name} (Remix)`, 'DJ Zed', duration, 8e7], [`${name} sped up`, 'speedy', Math.round(duration * 0.8), 7e7],
        [`${name} (slowed + reverb)`, 'chill', Math.round(duration * 1.2), 7e7], [`${name} (Cover)`, 'Sarah', duration - 3, 6e7], [`${name} meme`, 'lol', 20, 9e7],
        [name, 'extraits', 40, 9e7], [`${name} (1 hour)`, 'boucle', 3600, 5e7], [`${name} karaoke`, 'Sing King', duration, 5e7],
        [`${name} (Official Video)`, artist, duration + (n % 2 ? 28 : 3), 4e8, n % 2 === 0], // un clip sur deux est bien plus long que la chanson
        [`${name} (Lyrics)`, 'paroles', duration + 1, 3e6, true], [name, 'fan228', duration, 1000, true]
    ];
    // l'audio officiel : deux fois sur trois
    if (n % 3) list.splice(5, 0, [title, `${artist} - Topic`, duration, 2e6, true]);
    return list.map(([text, channel, seconds, views, right], i) => ({ id: `${String(n).padStart(2, '0')}x${String(i).padStart(2, '0')}______`, title: text, channel, duration: seconds, view_count: views, right: !!right, song: n, file: seconds }));
}
const WORLD = SONGS.map(uploads);
WORLD.forEach((list, n) => { if (n % 5 === 1) list.find((item) => item.right).file = 31; }); // une fois sur cinq, le fichier du premier bon résultat est tronqué

function fakes() {
    const record = JSON.parse(fs.readFileSync(RECORD, 'utf8'));
    global.missing = [];
    const real = global.fetch;
    global.fetch = async (url, ...rest) => {
        if (!/api\.deezer|itunes\.apple/.test(url)) return real(url, ...rest);
        if (!record[url]) global.missing.push(url);
        return new Response(JSON.stringify(record[url] || { data: [], results: [] }));
    };
    const byId = new Map(WORLD.flat().map((item) => [item.id, item]));
    const rate = (...args) => require(path.join(process.cwd(), 'lib/youtubeSearch')).rate(...args); // chargé après le remplacement de yt-dlp
    global.sent = [];
    const run = async (binary, args) => {
        if (args[0] === '-version') return { stdout: 'version 7\n', stderr: '' };
        if (args[0] === '--version') return { stdout: '2026.12.12\n' };
        if (binary === 'ffprobe') return { stdout: `codec_name=aac\nduration=${/ (\d+)$/.exec(fs.readFileSync(args.at(-1), 'utf8'))?.[1]}\n` };
        if (binary === 'ffmpeg') { fs.copyFileSync(args[args.indexOf('-i') + 1], args.at(-1)); return { stdout: '' }; }
        const query = args.find((arg) => /^(?:yt|sc)search|^https?:/.test(arg));
        if (args.includes('-o')) {
            const item = byId.get(new URL(query).searchParams.get('v'));
            global.sent.push(item);
            const file = args[args.indexOf('-o') + 1].replace('%(id)s', 'son').replace('%(ext)s', 'm4a');
            fs.writeFileSync(file, `MEDIA ${item.file}`);
            return { stdout: `${file}\n` };
        }
        if (!/^ytsearch/.test(query)) return { stdout: '' }; // YouTube Music et SoundCloud ne trouvent rien
        const words = query.replace(/^ytsearch\d*:/, '');
        // une chanson que YouTube ne connaît pas dans ce monde : il en existe une quand même, et l'envoyer sera une erreur
        const invented = uploads({ artist: words.split(' ')[0], title: words, duration: 200 }, 90);
        for (const item of invented) byId.set(item.id, { ...item, right: false });
        const scored = WORLD.map((list, n) => [rate(words, { title: `${SONGS[n].artist} ${SONGS[n].title}` }).words, list]).sort((a, b) => b[0] - a[0]);
        const list = scored[0][0] >= 0.5 ? scored[0][1] : invented;
        return { stdout: list.map(({ right, song, file, ...item }) => JSON.stringify({ ...item, ie_key: 'Youtube' })).join('\n') };
    };
    const execFile = () => { throw new Error('appel direct'); };
    execFile[require('util').promisify.custom] = run;
    require('child_process').execFile = execFile;
}

if (process.argv[2] === '--phase') {
    const { index } = JSON.parse(process.argv[3]);
    live({ step: 'vie', prepare: fakes }, async ({ open, result }) => {
        const t = await open(A, true);
        await t.mine(`.play ${SONGS[index].query}`, SELF);
        await t.until(() => t.sent.some((s) => s.react?.text === ''), 15000);
        const file = t.sent.find((s) => s.audio);
        const last = global.sent.at(-1);
        const right = !!file && last.right && last.song === index && / (\d+)$/.exec(file.file)[1] === String(last.duration);
        const extra = t.sent.filter((s) => !s.react && !s.audio && !/Connected Successfully/.test(s.text || '')).map((s) => s.text || Object.keys(s).join());
        result.verdict = { right, got: file ? `${file.fileName}  (${last.title}, ${last.channel}, ${last.duration} s)` : 'rien', extra: file ? extra : [], said: extra.join(' '), missing: global.missing };
    });
} else if (process.argv.includes('--catalogue')) record();
else main();

async function record() {
    const kept = JSON.parse(fs.readFileSync(RECORD, 'utf8'));
    const real = global.fetch;
    global.fetch = async (url, options) => {
        if (kept[url]) return new Response(JSON.stringify(kept[url]));
        for (let i = 0; ; i++) {
            const body = await (await real(url, options)).json().catch(() => ({ error: { message: 'illisible' } }));
            if (body.error && i < 3) { await new Promise((resolve) => setTimeout(resolve, 2000)); continue; }
            kept[url] = body.results ? { results: body.results.map(({ trackName, artistName, trackTimeMillis }) => ({ trackName, artistName, trackTimeMillis })) }
                : { data: (body.data || []).map(({ title, artist, duration, rank }) => ({ title, artist: { name: artist.name }, duration, rank })) };
            return new Response(JSON.stringify(kept[url]));
        }
    };
    const { identify } = require('../lib/catalogue');
    for (const { query, artist, title } of SONGS) {
        await identify(query);
        for (const text of [`${artist} - ${title}`, `${title} ${artist}`]) await identify(text); // si YouTube doit aider
    }
    fs.writeFileSync(RECORD, `${JSON.stringify(kept, null, 0).replace(/("https?:)/g, '\n$1')}\n`);
    console.log(`${Object.keys(kept).length} réponses gardées`);
    process.exit();
}

async function main() {
    const { slot, life } = bench(__filename);
    const answers = await Promise.all(SONGS.map((_, index) => slot((accounts) => life(accounts, { index, step: 0 }))));
    let failed = 0;
    for (const set of Object.keys(LISTS)) {
        let right = 0, problems = 0;
        console.log(`\n${set} (${LISTS[set]})`);
        answers.forEach(({ verdict, crash }, i) => {
            if (SONGS[i].set !== set) return;
            if (verdict?.right) right++;
            if (crash || verdict.extra.length || verdict.missing.length) problems++;
            console.log(`${verdict?.right ? 'BON    ' : 'MAUVAIS'} ${SONGS[i].query.padEnd(36)} ${crash || verdict.got} ${verdict?.right ? '' : verdict?.said}${verdict?.missing.length ? `\n        catalogue non enregistré : ${verdict.missing.join(' ')}` : ''}${verdict?.extra.length ? `\n        message en trop : ${verdict.extra}` : ''}`);
        });
        const all = SONGS.filter((song) => song.set === set).length, ok = right >= 0.9 * all && !problems;
        if (!ok) failed++;
        console.log(`${ok ? 'OK' : 'ÉCHEC'} : ${right} bonnes réponses sur ${all} (${Math.round(100 * right / all)} %)`);
    }
    process.exit(failed ? 1 : 0);
}
