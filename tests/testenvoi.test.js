// « .bot test envoi » : les 5 messages partent au second numéro, et le bilan dit ce qui est vraiment livré.
//   node tests/testenvoi.test.js
const path = require('path');
const { A, B, pn, SELF, AWA, live, bench } = require('./banc');

const NUMBER = AWA.split('@')[0];
const prepare = (world) => {
    world.unknown = ['22890000055'];
    require(path.join(process.cwd(), 'lib/stickerMedia')).toSticker = async () => Buffer.from('STICKER'); // ffmpeg est interdit ici
};
const kindOf = (s) => (s.audio ? 'audio' : s.video ? 'video' : s.sticker ? 'sticker' : s.list ? 'menu' : s.react ? 'react' : 'texte');
const toAwa = (t) => t.sent.filter((s) => s.to === AWA);
const report = (t) => t.sent.filter((s) => s.to === SELF && /^🧪 Test d'envoi vers/.test(s.text || '')).at(-1)?.text;
const acks = (t, statuses) => t.emit('messages.update', toAwa(t).slice(-5).map((s, i) => ({ key: { remoteJid: '902@lid', fromMe: true, id: `S${t.sent.indexOf(s) + 1}` }, update: { status: statuses[i], ...(statuses[i] === 0 && { messageStubParameters: ['479'] }) } })));

const TESTS = [
    {
        name: 'numéro demandé une fois, 5 messages normaux au second téléphone, puis le vrai bilan dans ma discussion seulement',
        lives: [async (t) => {
            await t.ask('.bot test envoi');
            if (!/Quel est ton second numéro/.test(t.sent.at(-1).text) || t.sent.at(-1).to !== SELF) return t.sent.at(-1).text;
            const from = t.sent.length;
            await t.mine(`.bot test envoi ${NUMBER}`);
            if (!await t.until(() => toAwa(t).length === 5, 8000)) return `${toAwa(t).map(kindOf)}`;
            if (toAwa(t).map(kindOf).join() !== 'texte,audio,video,sticker,menu') return toAwa(t).map(kindOf).join();
            if (toAwa(t).some((s) => s.contextInfo)) return 'un ajout au message';
            const [, audio, video, , menu] = toAwa(t);
            if (audio.mimetype !== 'audio/mp4' || audio.ptt || !audio.file || !video.file) return 'fichiers';
            if (/Administration/.test(JSON.stringify(menu.list))) return 'la rubrique du propriétaire est montrée';
            await t.wait(300);
            if (report(t)) return 'bilan avant les coches';
            acks(t, [3, 2, 4, 0, 3]);
            await t.wait(100);
            t.advance(2);
            if (!await t.until(() => report(t))) return 'pas de bilan';
            const said = report(t);
            const wanted = [/✅ Texte : livré/, /⚠️ Audio : une seule coche, pas livré/, /✅ Vidéo : livré/, /❌ Sticker : refusé par WhatsApp \(code 479\)/, /✅ Menu : livré/, /AFFICHER/];
            if (wanted.some((line) => !line.test(said))) return said;
            return t.sent.slice(from).every((s) => [SELF, AWA].includes(s.to)) || 'message ailleurs';
        }, async (t) => {
            await t.mine('.testenvoi'); // retenu après un redémarrage
            if (!await t.until(() => toAwa(t).length === 5, 8000)) return 'numéro oublié';
            await t.mine('.testenvoi');
            await t.wait(200);
            if (toAwa(t).length !== 5 || !t.sent.some((s) => /déjà en cours/.test(s.text || ''))) return 'deux tests en même temps';
            t.advance(2); // aucune coche
            return await t.until(() => /peut-être éteint/.test(report(t) || '')) || report(t);
        }]
    },
    {
        name: 'refusés, avec la raison : mon propre numéro, un numéro hors de WhatsApp ; un autre compte du bot n’y a pas droit',
        both: true,
        lives: [async (t, u) => {
            for (const [number, reason] of [[A, /AUTRE téléphone/], ['22890000055', /n'est pas sur WhatsApp/], ['123', /pas bon/]]) {
                await t.ask(`.testenvoi ${number}`);
                if (!reason.test(t.sent.at(-1).text)) return `${number} : ${t.sent.at(-1).text}`;
            }
            const from = u.sent.length;
            await u.mine(`.testenvoi ${NUMBER}`, pn(B));
            await u.wait(500);
            return !u.sent.slice(from).some((s) => s.to === AWA) && !toAwa(t).length || 'envoyé quand même';
        }]
    }
];

if (process.argv[2] === '--phase') {
    const { index, step } = JSON.parse(process.argv[3]);
    const test = TESTS[index];
    live({ step: `vie${step}`, prepare }, async ({ open, result }) => {
        const t = await open(A, true);
        const u = test.both && await open(B, false);
        result.verdict = await test.lives[step](t, u);
    });
} else main();

async function main() {
    const { slot, life } = bench(__filename);
    let failed = 0;
    await Promise.all(TESTS.map((test, index) => slot(async (accounts) => {
        for (let step = 0; step < test.lives.length; step++) {
            const { verdict, crash, logs } = await life(accounts, { index, step });
            if (verdict === true) continue;
            failed++;
            console.log(`ÉCHEC  ${test.name} (vie ${step + 1}) : ${verdict || crash || JSON.stringify(logs)}`);
            return;
        }
        console.log(`OK     ${test.name}`);
    })));
    console.log(`\ntotal : ${TESTS.length - failed} réussis, ${failed} échecs`);
    process.exit(failed ? 1 : 0);
}
