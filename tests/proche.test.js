// Les phrases souples (lib/langageProche.js, data-langage/) : les exemples, 200 phrases de réglage et 100 nouvelles.
//
//   node tests/proche.test.js             tout
//   node tests/proche.test.js --detail    montre aussi les phrases proposées et ratées
//   node tests/proche.test.js --reglage   cache chaque exemple à son tour : comment règle-t-on les seuils ?
//
// Aucun WhatsApp ici : seulement ce que le bot décide. Le dialogue est dans tests/dialogue.test.js.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { place } = require('./places');
const { parse } = require('../lib/langage');
const { understand, load, sameDeed, isCareful, isActing, hasVerb, keyOf, wordsOf } = require('../lib/langageProche');

const PARTS = 12;
const VALUES = {
    nom: ['Mireille', 'Kodjo', 'tonton Yves'], titre: ['Himra', 'Didi B', 'calme toi'], texte: ['Bonne arrivée', 'un éléphant rose', 'Rendez-vous demain'],
    ville: ['Cotonou', 'Abidjan'], langue: ['anglais', 'ewe'], n: ['3', '5'], lien: ['https://www.instagram.com/reel/abc'], numero: ['22890000000'], sujet: ['le mariage', 'argent'], periode: ['hier', 'cette semaine']
};
const filler = (i) => {
    const chosen = {};
    return (text) => text.replace(/\{(\w+)\}/g, (_, name) => (chosen[name] ??= VALUES[name][i++ % VALUES[name].length]));
};
// le carnet de contacts de l'essai : le bot connaît les noms du sien
const contacts = ['Mireille', 'Kodjo', 'tonton Yves', 'Awa Doe', 'Edem', 'Sena', 'Yao', 'Afi', 'Kofi', 'Abla', 'Koffi Mensah', 'Essi', 'Komlan', 'Maman'];
const REPLY = { isReply: true, quotedText: 'Bonjour', contacts };

// Chaque exemple est-il compris ? hide : l'exemple lui-même est caché.
function tryExamples(part, step, hide) {
    const out = [];
    load().examples.forEach((example, i) => {
        if (i % PARTS !== part || Math.floor(i / PARTS) % step) return;
        if (hide && example.sense.models.includes(example.text)) return;
        const fill = filler(i);
        const text = fill(example.text);
        const wanted = example.sense.models.map((model) => parse(fill(model), REPLY));
        const right = (intent) => wanted.some((want) => sameDeed(want, intent));
        const { intent, choices, sentence } = understand(text, { ...REPLY, ...(hide && { hidden: (other) => other.text === example.text }) });
        let verdict = choices ? (choices.some((choice) => right(choice.intent)) ? 'proposé' : 'raté') : intent.action === 'unknown' ? 'raté' : right(intent) ? 'réussi' : 'à tort';
        if (verdict === 'raté' && wanted.some(isActing) && !hasVerb(text)) verdict = 'sans verbe'; // « Kodjo plus admin » : ne rien proposer est voulu
        // sentence : lancée par ressemblance, et non parce que lib/langage.js l'a comprise
        out.push({ verdict, text, file: example.sense.file, guessed: !!sentence && isCareful(intent), got: sentence || choices?.map((choice) => choice.sentence).join(' / ') || JSON.stringify(intent) });
    });
    return out;
}
// Dans un processus à part, sur un autre cœur
const apart = (...args) => place(() => new Promise((resolve) => {
    const child = spawn(process.execPath, [__filename, ...args]);
    let out = '';
    child.stdout.on('data', (data) => { out += data; });
    child.stderr.pipe(process.stderr);
    child.on('close', () => resolve(JSON.parse(out)));
}));
const inParts = (step, hide) => Promise.all(Array.from({ length: PARTS }, (_, part) => apart('--part', part, step, hide ? 1 : 0))).then((parts) => parts.flat());
const count = (list, verdict) => list.filter((x) => x.verdict === verdict).length;

// --- Les 100 phrases nouvelles -----------------------------------------------

const plain = (value) => String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/^(?:le |la |les |l'|du |de |des |un |une |d')+/, '').trim();
const details = (intent) => [intent.args, intent.query, intent.target?.name || intent.target?.type, intent.topic, intent.kind, intent.period?.label, intent.missing].map(plain).join('|');
// Une recherche YouTube ou TikTok trouve pareil avec deux petits mots en trop (« où Toofan chante Gweta »)
const search = (intent) => intent.query || (intent.name === 'tiktok' && intent.args) || '';
const extra = (got, want) => { const words = plain(got).split(' '), wanted = plain(want).split(' '); return wanted.every((word) => words.includes(word)) && words.length - wanted.length <= 2; };
const same = (a, b) => sameDeed(a, b) && (details(a) === details(b) || (!!search(a) && !!search(b) && extra(search(a), search(b))));

function tryPhrases(file) {
    return fs.readFileSync(path.join(__dirname, file), 'utf8').split('\n').filter((line) => line && line[0] !== '#').map((line) => {
        const [text, model, reply] = line.split(' | ');
        const options = reply ? REPLY : { contacts };
        const want = parse(model, options);
        const { intent, choices, sentence } = understand(text, options);
        let verdict = choices ? (choices.some((choice) => same(choice.intent, want)) ? 'proposé' : 'raté') : same(intent, want) ? 'réussi' : 'raté';
        if (verdict === 'raté' && isActing(want) && !hasVerb(text) && (choices || intent.action === 'unknown')) verdict = 'sans verbe';
        return {
            text, model, verdict, careful: isCareful(want), wrong: !choices && intent.action !== 'unknown' && verdict === 'raté', modelOk: want.action !== 'unknown',
            guessed: !!sentence && isCareful(intent), got: choices ? choices.map((choice) => choice.sentence).join(' / ') : sentence || JSON.stringify(intent)
        };
    });
}
// Une phrase nouvelle déjà couverte par un exemple, trous compris, ne compte pas comme nouvelle
function alreadyKnown(texts) {
    const escape = (word) => word.replace(/[^\p{L}\p{N}]/gu, '\\$&');
    const patterns = load().examples.map(({ text }) => new RegExp(`^${wordsOf(text).map(({ w }) => (w[0] === '{' ? '\\S+(?: \\S+){0,3}' : escape(w))).join(' ')}$`));
    return texts.filter((text) => { const key = keyOf(text), all = wordsOf(text).map(({ w }) => w).join(' '); return patterns.some((pattern) => pattern.test(key) || pattern.test(all)); });
}

// Ce qui ne demande rien au bot, ou le contraire d'une demande : ne jamais rien lancer
const NOTHING = [
    'il fait bon vivre au village', 'je suis allé au marché ce matin', 'le match était serré hier', 'ma sœur a accouché', 'on se voit demain',
    'pourquoi tu exclus Paul', 'n\'exclus pas Paul', 'exclus plus Paul', 'ne supprime pas ce message', 'ne publie pas ça', 'ne republie pas le statut de Awa', 'n\'efface pas mes données',
    'ne ferme pas le groupe', 'ne bloque pas Kodjo', 'je n\'ai pas supprimé Kodjo du groupe', 'asdf qsdf wxcv', '???', '😂😂😂', 'le bœuf coûte cher'
];

async function main() {
    let failed = 0;
    const check = (name, wrong, max = 0) => {
        if (wrong.length > max) failed++;
        console.log(`${wrong.length > max ? 'ÉCHEC ' : 'OK    '} ${name}${wrong.length > max ? ` : ${wrong.length}\n   ${wrong.slice(0, 25).join('\n   ')}` : ''}`);
    };
    if (process.argv.includes('--reglage')) {
        const list = await inParts(3, true);
        for (const verdict of ['réussi', 'proposé', 'raté', 'à tort']) console.log(verdict, count(list, verdict), `${(100 * count(list, verdict) / list.length).toFixed(1)} %`);
        for (const x of list.filter((y) => y.verdict === 'à tort')) console.log(`  ${x.file} « ${x.text} » => ${x.got}`);
        return;
    }

    const { senses, examples } = load();
    const byFile = Map.groupBy(senses, (sense) => sense.file);
    const show = (intent) => JSON.stringify(intent).slice(0, 120);
    check('au moins 60 façons par commande', [...byFile].map(([file, list]) => [file, new Set(list.flatMap((sense) => sense.examples.map(keyOf))).size]).filter(([, n]) => n < 60).map(([file, n]) => `${file} : ${n}`));
    const { byName } = require('../lib/commandLoader').loadCommands();
    // .menu et les phrases sans commande ont aussi leur fichier
    check('chaque commande ouverte a son fichier', [...byName].filter(([name, command]) => name === command.name && !command.soon && name !== 'bot' && !byFile.has(name)).map(([name]) => name));
    check('chaque phrase modèle est comprise par lib/langage.js', senses.flatMap((sense) => sense.models.map(filler(0)).filter((model) => parse(model, REPLY).action === 'unknown').map((model) => `${sense.file} : ${model}`)));

    const tried = ['phrases-reglage.txt', 'phrases-nouvelles.txt'].map((file) => apart('--phrases', file));
    // npm run test:vite : une phrase sur 10, prise partout ; npm test : toutes
    const all = await inParts(process.env.VITE ? 10 : 1, false);
    check(`les ${all.length} exemples sont compris ou proposés (98 % au moins)`, all.filter((x) => ['raté', 'à tort'].includes(x.verdict)).map((x) => `${x.verdict} ${x.file} « ${x.text} » => ${x.got}`), all.length * 0.02);
    check('publier, supprimer, bloquer : jamais lancé par ressemblance', all.filter((x) => x.guessed).map((x) => `« ${x.text} » => ${x.got}`));
    check('ce qui ne demande rien ne lance rien', NOTHING.flatMap((text) => [{}, REPLY].map((options) => [text, understand(text, options).intent])).filter(([, intent]) => intent && intent.action !== 'unknown').map(([text, intent]) => `« ${text} » => ${show(intent)}`));

    for (const [title, found, fresh] of [['phrases de réglage', tried[0]], ['phrases nouvelles', tried[1], true]]) {
        const list = await found;
        const known = fresh ? alreadyKnown(list.map((x) => x.text)) : [];
        check(`${title} : ${fresh ? '100, toutes absentes des exemples' : 200}`, [...(list.length === (fresh ? 100 : 200) ? [] : [`${list.length} phrases`]), ...known, ...list.filter((x) => !x.modelOk).map((x) => `modèle : ${x.model}`)]);
        check(`${title} : publier, supprimer, bloquer toujours proposé`, list.filter((x) => x.guessed).map((x) => `« ${x.text} » => ${x.got}`));
        const line = (name, part) => `       ${name.padEnd(32)} ${['réussi', 'proposé', 'raté', 'sans verbe'].map((verdict) => `${verdict} ${count(part, verdict)}`).join('   ')}   (dont lancé à tort : ${part.filter((x) => x.wrong).length})`;
        console.log([line(`les ${list.length}`, list), line('publier, supprimer, bloquer...', list.filter((x) => x.careful)), line('le reste', list.filter((x) => !x.careful))].join('\n'));
        if (process.argv.includes('--detail')) for (const verdict of ['raté', 'sans verbe', 'proposé']) for (const x of list.filter((y) => y.verdict === verdict)) console.log(`       ${x.wrong ? 'À TORT' : verdict}${x.careful ? '!' : ''} « ${x.text} » [${x.model}] => ${x.got}`);
        check(`${title} : au plus 10 % ratées, 3 % lancées à tort`, [...(count(list, 'raté') > list.length / 10 ? ['trop de ratés'] : []), ...(list.filter((x) => x.wrong).length > 3 ? ['trop de lancements à tort'] : [])]);
    }
    console.log(`\n${failed} échec(s)`);
    process.exit(failed ? 1 : 0);
}

if (process.argv[2] === '--part') {
    const [part, step, hide] = process.argv.slice(3).map(Number);
    fs.writeSync(1, JSON.stringify(tryExamples(part, step, !!hide)));
} else if (process.argv[2] === '--phrases') fs.writeSync(1, JSON.stringify(tryPhrases(process.argv[3])));
else main();
