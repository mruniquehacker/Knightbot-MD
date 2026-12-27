// Les fichiers envoyés, avec les vrais ffmpeg et ffprobe, sans Internet : node tests/formats.test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { promisify } = require('util');
const execFile = promisify(require('child_process').execFile);

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'formats-'));
process.on('exit', () => fs.rmSync(temp, { recursive: true, force: true }));
const audioFile = require('../lib/audioFile');
const cover = fs.readFileSync(path.join(__dirname, '../assets/bot_image.jpg'));

const make = async (name, ...args) => { const file = path.join(temp, name); await execFile('ffmpeg', ['-v', 'error', '-y', ...args, file]); return file; };
const facts = async (file) => JSON.parse((await execFile('ffprobe', ['-v', 'error', '-show_entries', 'format=duration,size:format_tags:stream=codec_name,height', '-of', 'json', file])).stdout);
const dir = () => fs.mkdtempSync(path.join(temp, 'd-'));
const near = (a, b) => Math.abs(a - b) < 1.5;
// le début du fichier dit tout : la lecture commence avant la fin du téléchargement
const startsFast = (file) => { const data = fs.readFileSync(file); return data.indexOf('moov') < data.indexOf('mdat'); };
const TONE = ['-f', 'lavfi', '-i', 'anoisesrc=r=44100:a=0.3'];

const TESTS = {
    'm4a de YouTube (en morceaux) : le son est gardé tel quel, avec titre, artiste et pochette, et se lit tout de suite': async () => {
        const source = await make('dash.m4a', ...TONE, '-t', '20', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+frag_keyframe+empty_moov+default_base_moof');
        const known = await audioFile.probe(source);
        const { file, mimetype, seconds } = await audioFile.song(source, dir(), { title: 'L’été', artist: 'A & B', cover: Promise.resolve(cover) }, known);
        const { format, streams } = await facts(file);
        if (mimetype !== 'audio/mp4' || seconds !== 20 || !near(format.duration, 20)) return JSON.stringify(format);
        return streams.map((s) => s.codec_name).join() === 'aac,mjpeg' && format.tags.title === 'L’été' && format.tags.artist === 'A & B' && startsFast(file) || JSON.stringify({ format, streams });
    },
    'opus : converti en m4a ; mp3 : gardé en mp3 ; pochette abîmée : le son part sans': async () => {
        const opus = await make('o.webm', ...TONE, '-t', '5', '-c:a', 'libopus'), mp3 = await make('m.mp3', ...TONE, '-t', '5');
        const one = await audioFile.song(opus, dir(), { title: 'T', cover: null }, await audioFile.probe(opus));
        const two = await audioFile.song(mp3, dir(), { title: 'T', cover: Buffer.from([0xff, 0xd8, 1, 2, 3]) }, await audioFile.probe(mp3));
        const got = [(await facts(one.file)).streams, (await facts(two.file)).streams].map((list) => list.map((s) => s.codec_name).join());
        return got.join(' ') === 'aac mp3' && one.mimetype === 'audio/mp4' && two.mimetype === 'audio/mpeg' || got.join(' ');
    },
    'trop lourd : la qualité baisse, le fichier passe sous la limite, rien n’est coupé': async () => {
        process.env.MEDIA_MAX_MB = '1';
        try {
            const sound = await make('long.m4a', ...TONE, '-t', '180', '-c:a', 'aac', '-b:a', '160k');
            const film = await make('long.mp4', '-f', 'lavfi', '-i', 'testsrc2=s=640x480:r=25', ...TONE, '-t', '40', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac');
            for (const [source, made, length] of [[sound, await audioFile.song(sound, dir(), { title: 'T' }, await audioFile.probe(sound)), 180], [film, await audioFile.video(film, dir(), { title: 'T' }, await audioFile.probe(film)), 40]]) {
                const { format } = await facts(made.file);
                if (fs.statSync(source).size < 1048576 || format.size > 1048576 || !near(format.duration, length)) return `${source} : ${format.size} octets, ${format.duration} s`;
            }
            return true;
        } finally {
            delete process.env.MEDIA_MAX_MB;
        }
    },
    'SONG_FORMAT=mp3 : toujours en mp3, si un téléphone lit mal le m4a': async () => {
        process.env.SONG_FORMAT = 'mp3';
        const source = await make('x.m4a', ...TONE, '-t', '3', '-c:a', 'aac');
        const { file, mimetype } = await audioFile.song(source, dir(), { title: 'T' }, await audioFile.probe(source));
        delete process.env.SONG_FORMAT;
        return file.endsWith('.mp3') && mimetype === 'audio/mpeg' && (await facts(file)).streams[0].codec_name === 'mp3' || file;
    }
};

require('./places').place(async () => {
    const verdicts = await Promise.all(Object.entries(TESTS).slice(0, 2).map(async ([name, test]) => [name, await test().catch((error) => error.stack)]));
    for (const [name, test] of Object.entries(TESTS).slice(2)) verdicts.push([name, await test().catch((error) => error.stack)]); // changent un réglage
    for (const [name, verdict] of verdicts) console.log(verdict === true ? `OK     ${name}` : `ÉCHEC  ${name} : ${String(verdict).slice(0, 500)}`);
    const failed = verdicts.filter(([, verdict]) => verdict !== true).length;
    console.log(`\ntotal : ${verdicts.length - failed} réussis, ${failed} échecs`);
    process.exit(failed ? 1 : 0);
}, { cost: 4 }); // ffmpeg
