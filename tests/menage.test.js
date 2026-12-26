// Le ménage du 26/12/2026 : ce qui a été retiré, caché ou gardé.
//
//   node tests/menage.test.js
//
// Ne lance pas le bot : charge seulement les commandes et le menu.
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.ACCOUNTS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'mawulabs-menage-'));
process.on('exit', () => fs.rmSync(process.env.ACCOUNTS_DIR, { recursive: true, force: true }));
const project = path.join(__dirname, '..');
const loaded = require('../lib/commandLoader').loadCommands();
const { build, renderAll } = require('../lib/menu');
const menu = renderAll(build(loaded), true);
const inMenu = (name) => new RegExp(`\\.${name}(?![\\p{L}\\p{N}_-])`, 'u').test(menu);

const REMOVED = ('pies china indonesia japan korea india malaysia thailand loli roseday emojimix emix sora spotify ' +
    'simpcard its-so-stupid face-palm animu clear alive gpt gemini chatbot flirt shayari shayri goodnight lovenight gn ' +
    'horny lolice gay autostatus areact autoreact autoreaction autoread autotyping pmblocker').split(' ');
const HIDDEN = 'lyrics ss ssweb screenshot removebg rmbg nobg remini enhance upscale url tourl tg stickertelegram tgsticker telesticker news'.split(' ');
const KEPT = 'stupid itssostupid iss facepalm hug simp nom poke cry kiss pat wink animuquote heart circle lgbt tonikawa jail wasted tag hidetag move surrender ping menu bot'.split(' ');

const SELF = '22890000000@s.whatsapp.net';
let failed = 0;
const check = (name, ok, detail = '') => {
    if (!ok) failed++;
    console.log(`${ok ? 'OK    ' : 'ÉCHEC '} ${name}${ok || !detail ? '' : ` : ${detail}`}`);
};
const left = (list, test) => list.filter(test).map((name) => `.${name}`).join(' ');

check('toutes les commandes se chargent', !loaded.errors.length, loaded.errors.join(' / '));
check('commandes retirées : elles n\'existent plus', !left(REMOVED, (n) => loaded.byName.has(n)), left(REMOVED, (n) => loaded.byName.has(n)));
check('commandes retirées : absentes du menu', !left(REMOVED, inMenu), left(REMOVED, inMenu));
check('commandes gardées : toujours là', !left(KEPT, (n) => !loaded.byName.has(n)), left(KEPT, (n) => !loaded.byName.has(n)));
check('commandes gardées : toujours dans le menu', !left(KEPT, (n) => !inMenu(n)), left(KEPT, (n) => !inMenu(n)));
check('commandes cachées : absentes du menu', !left(HIDDEN, inMenu), left(HIDDEN, inMenu));
const described = loaded.help.flatMap((item) => item.names);
const intercepted = ['sup', 'antidelete', 'statutsup', 'statutsave', 'repost', 'credit'];
const ghosts = described.filter((n) => !loaded.byName.has(n) && !intercepted.includes(n));
check('le menu ne décrit que des commandes qui existent', !ghosts.length, ghosts.join(' '));

// Clés et comptes de l'ancien auteur : aucun ne doit revenir dans le code (les fichiers suivis par git)
const { execFileSync } = require('child_process');
const files = execFileSync('git', ['ls-files', '*.js', '*.json', '.env.example'], { cwd: project, encoding: 'utf8' }).split('\n')
    .filter((f) => f && f !== 'package-lock.json' && !f.startsWith('tests/') && fs.existsSync(path.join(project, f)));
const KEYS = [
    /AIza[\w-]{30,}/, /\b\d{8,}:[\w-]{30,}/, /api_?key=(?!\$\{)[\w-]+/i, /\bshizo/i, /prince_tech|apikey=prince/i, /gifted/i,
    /openweather/i, /giphyApiKey/, /mruniquehacker/i, /(?:appid|access_token|api_?key|secret)["']?\s*[:=]\s*["'][\w-]{8,}["']/i
];
const found = files.flatMap((file) => fs.readFileSync(path.join(project, file), 'utf8').split('\n')
    .flatMap((line, i) => (KEYS.some((key) => key.test(line)) ? [`${file}:${i + 1}`] : [])));
check('aucune clé de l\'ancien auteur dans le code', !found.length, found.join(' '));
// Son nom peut rester dans la licence (« Copyright ») et l'adresse du dépôt, pas dans ce que le bot écrit
const named = files.flatMap((file) => fs.readFileSync(path.join(project, file), 'utf8').normalize('NFKD').split('\n')
    .flatMap((line, i) => (/knight/i.test(line) && !/^ \* Knight Bot|mawugandudji\/Knightbot-MD/.test(line) ? [`${file}:${i + 1}`] : [])));
check('le bot ne se présente plus sous l\'ancien nom', !named.length, named.join(' '));

(async () => {
const { runCommand } = require('../lib/commandLoader');
const wrong = [];
for (const name of HIDDEN) {
    for (const rest of ['', ' https://exemple.com']) {
        const said = [];
        const found = loaded.find(`.${name}${rest}`);
        const sock = { sendMessage: async (to, content) => said.push(content.text) };
        if (found) await runCommand(found.command, { sock, message: {}, chatId: SELF, senderId: SELF, isOwner: true });
        if (said.length !== 1 || !/bientôt disponible/i.test(said[0])) wrong.push(`.${name}${rest}`);
    }
}
check('commandes cachées : répondent « bientôt disponible », et rien d\'autre', !wrong.length, wrong.join(' '));

console.log(`\n${new Set([...loaded.byName.values()].map((c) => c.name)).size + 5} commandes, ${failed} échec(s)`);
process.exit(failed ? 1 : 0);
})();
