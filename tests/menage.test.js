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
const { build, renderAll } = require('../lib/menuListe');
const menu = renderAll(build(loaded), true);
const inMenu = (name) => new RegExp(`\\.${name}(?![\\p{L}\\p{N}_-])`, 'u').test(menu);

const REMOVED = ('pies china indonesia japan korea india malaysia thailand loli roseday emojimix emix sora spotify ' +
    'simpcard its-so-stupid face-palm animu clear alive gpt gemini chatbot flirt shayari shayri goodnight lovenight gn ' +
    'horny lolice gay autostatus areact autoreact autoreaction autoread autotyping pmblocker ' +
    // 26/12/2026, après les essais sur téléphone : code source, effets de texte, montages, anime, jeux, mode
    'git github repo sc script metallic ice snow impressive matrix light neon devil purple thunder leaves 1917 arena hacker sand blackpink glitch fire ' +
    'heart circle lgbt tonikawa comrade glass jail passed triggered oogway oogway2 namecard tweet ytcomment ' +
    'nom poke cry kiss pat hug wink facepalm animuquote ' +
    'dare 8ball hangman guess ttt tictactoe move surrender trivia answer truth ' +
    'character compliment insult ship simp stupid itssostupid iss wasted waste fact joke meme quote mode').split(' ');
const HIDDEN = 'lyrics ss ssweb screenshot removebg rmbg nobg remini enhance upscale url tourl tg stickertelegram tgsticker telesticker news'.split(' ');
const KEPT = 'attp sticker crop take simage imagine flux dalle translate tts weather blur play video tiktok tag hidetag settings anticall mention ping menu bot'.split(' ');

const SELF = '22890000000@s.whatsapp.net';
let failed = 0;
const check = (name, ok, detail = '') => {
    if (!ok) failed++;
    console.log(`${ok ? 'OK    ' : 'ÉCHEC '} ${name}${ok || !detail ? '' : ` : ${detail}`}`);
};
const left = (list, test) => list.filter(test).map((name) => `.${name}`).join(' ');

check('toutes les commandes se chargent', !loaded.errors.length, loaded.errors.join(' / '));
// 27/12/2026 : WhatsApp ne livrait pas aux autres une chanson avec une carte (une seule coche)
const FAKE_CONTEXT = /externalAdReply|isForwarded|forwardingScore|forwardedNewsletterMessageInfo|\bforward:/;
const code = ['commands', 'lib', '.'].flatMap((dir) => fs.readdirSync(path.join(project, dir)).filter((name) => name.endsWith('.js')).map((name) => path.join(dir, name)));
const faked = code.filter((file) => FAKE_CONTEXT.test(fs.readFileSync(path.join(project, file), 'utf8')));
check('ni carte, ni faux « transféré », ni fausse « chaîne » dans aucun message', !faked.length, faked.join(' '));
check('commandes retirées : elles n\'existent plus', !left(REMOVED, (n) => loaded.byName.has(n)), left(REMOVED, (n) => loaded.byName.has(n)));
check('commandes retirées : absentes du menu', !left(REMOVED, inMenu), left(REMOVED, inMenu));
check('commandes gardées : toujours là', !left(KEPT, (n) => !loaded.byName.has(n)), left(KEPT, (n) => !loaded.byName.has(n)));
check('commandes gardées : toujours dans le menu', !left(KEPT, (n) => !inMenu(n)), left(KEPT, (n) => !inMenu(n)));
check('commandes cachées : absentes du menu', !left(HIDDEN, inMenu), left(HIDDEN, inMenu));
check('rubriques du menu : plus de jeux, d\'anime, de montages ni d\'effets', !/jeux|anime|montage|effets de texte|entre membres/i.test(menu), menu.match(/.*(jeux|anime|montage|effets de texte|entre membres).*/i)?.[0]);
const GONE_FILES = ['github', 'textmaker', 'misc', 'anime', 'tictactoe', 'mode'].map((name) => `commands/${name}.js`)
    .concat('lib/montage.js', 'lib/textes.js', 'lib/textes', 'lib/tictactoe.js', 'lib/mode.js').filter((file) => fs.existsSync(path.join(project, file)));
check('fichiers des commandes retirées : supprimés, LICENSE gardé', !GONE_FILES.length && fs.existsSync(path.join(project, 'LICENSE')), GONE_FILES.join(' '));
const described = loaded.help.flatMap((item) => item.names);
const intercepted = ['sup', 'antidelete', 'statutsup', 'statutsave', 'repost', 'credit'];
const ghosts = described.filter((n) => !loaded.byName.has(n) && !intercepted.includes(n));
// Les phrases d'abord, la commande courte ensuite, dans toutes les rubriques
const blocks = menu.split('\n\n').filter((block) => /⌨️|🗣️/.test(block));
const late = blocks.filter((block) => !block.includes('🗣️') || (block.includes('⌨️') && block.indexOf('🗣️') > block.indexOf('⌨️'))).map((block) => block.split('\n')[0]);
check(`menu : les ${blocks.length} fonctions montrent d'abord une phrase .bot`, blocks.length > 50 && !late.length, late.join(' / '));
const missing = ['mytho', 'messages modifiés', 'a supprimé cette semaine', 'ce que tu gardes sur moi', 'retrouve le lien', 'cette vue unique', 'statuts supprimés de Godwin'].filter((words) => !menu.includes(words));
check('menu : la mémoire (lot 1), .vv et .statutsup ont leurs phrases', !missing.length, missing.join(' / '));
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

// 27/12/2026 : lib/envois.js avait pris « envois.json », déjà celui des chansons envoyées (lib/choix.js)
const SHARED = ['messageCount.json', 'warnings.json']; // voulu : effacement des données, et .warn avec .warnings
const owners = new Map();
for (const file of files.filter((name) => /^(?:lib|commands)\//.test(name))) {
    for (const [, , name] of fs.readFileSync(path.join(project, file), 'utf8').matchAll(/(dataPath|savedState)\('([\w-]+\.json)'/g)) owners.set(name, new Set([...(owners.get(name) || []), file]));
}
const shared = [...owners].filter(([name, list]) => list.size > 1 && !SHARED.includes(name)).map(([name, list]) => `${name} : ${[...list].join(' et ')}`);
check('un fichier de données n\'appartient qu\'à une seule fonction', owners.size > 10 && !shared.length, shared.join(' ; ') || `${owners.size} fichiers vus`);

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
