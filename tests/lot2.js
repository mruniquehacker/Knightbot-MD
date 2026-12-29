// Ce que partagent les essais du lot 2 : promesses, rapport, radar, vu, sorties et reponse (.test.js).
const path = require('path');
const fs = require('fs');
const { A, B, SELF, live, bench } = require('./banc');

const text = (words) => ({ conversation: words });
const says = (t, words, from, id = t.id()) => t.receive(text(words), { ...(typeof from === 'string' ? { chat: from } : from), id }).then(() => id);
// tout ce que le bot a répondu à une phrase, où que ce soit
const replies = async (t, words, chat = SELF, ms = 250) => {
    const from = t.sent.length;
    await t.mine(words, chat);
    await t.until(() => t.sent.length > from, 5000);
    await t.wait(ms);
    return t.sent.slice(from);
};
// une demande = une seule réponse, dans ma discussion, courte, sans carte ni mot technique ; sinon une explication
const asks = async (t, words, chat, self = SELF) => {
    const list = await replies(t, words, chat ?? self);
    const [one] = list;
    if (list.length !== 1) return `[${list.length} réponses] ${list.map((s) => `${s.to} ${s.text}`).join(' // ')}`;
    if (one.to !== self) return `[écrit chez ${one.to}] ${one.text}`;
    if (Object.keys(one).some((key) => !['to', 'text', 'file', 'options'].includes(key))) return `[format spécial] ${Object.keys(one)}`;
    if (/undefined|null|NaN|\[object|@lid|@s\.whatsapp|sqlite|json|jid/i.test(one.text)) return `[mot technique] ${one.text}`;
    if (one.text.length > 1500) return `[trop long : ${one.text.length}] ${one.text}`;
    return one.text;
};
const onlyMe = (t, self = SELF) => { const other = t.sent.find((s) => s.to !== self); return !other || `le bot a écrit à ${other.to} : ${other.text}`; };

// PHRASES : [phrase, ce que parse() doit donner, now]. Pas de bot : seulement ce qui est compris.
function phrases(list, contacts = ['Jonathan', 'Awa', 'Paul', 'Tata Rose', 'Godwin']) {
    const { understand } = require('../lib/langageProche');
    let failed = 0;
    for (const [sentence, want, now = Date.UTC(2026, 11, 27, 14)] of list) { // un dimanche
        const real = Date.now;
        Date.now = () => now;
        const { intent, choices } = understand(sentence, { contacts, now, vault: ['recettes', 'Papiers voiture'], survey: /-en|en une/.test(sentence), isReply: /^(?:garde|gard|mets|range)/.test(sentence) || /^(?:publ|post|progr|republie ce).*(?:ça|sa|ce) /.test(sentence) });
        Date.now = real;
        const got = intent && {
            ...intent, target: intent.target?.name, place: intent.place?.name || intent.place?.type, day: intent.day && new Date(intent.day).toISOString().slice(0, 10), period: intent.period?.label
        };
        // null : la phrase est à une autre fonction, ou à personne
        const right = want === null ? !/^(promise|report|radar|seen|moves|post|lists|lock|fans|vault|plan|survey|recap|wrap|card|bond|flames|close|news)/.test(intent?.action || '') && !['pair', 'unpair', 'comptes'].includes(intent?.name)
            : want.proposed ? choices?.some((choice) => choice.intent.action === want.proposed) || intent?.action === want.proposed
                : got && Object.entries(want).every(([key, value]) => JSON.stringify(got[key]) === JSON.stringify(value));
        if (right) continue;
        failed++;
        console.log(`ÉCHEC  « ${sentence} » => ${choices ? choices.map((choice) => choice.sentence).join(' / ') : JSON.stringify(got)}`);
    }
    console.log(`phrases : ${list.length - failed}/${list.length} comprises`);
    return failed;
}

// TESTS : [{ name, lives: [async (t, u) => true ou explication], both, later, before }], comme dans memoire.test.js
async function run(file, TESTS, PHRASES) {
    if (process.argv[2] === '--phase') {
        const { index, step } = JSON.parse(process.argv[3]);
        const test = TESTS[index];
        return live({ step: `vie${step}`, later: step ? test.later : 0, prepare: test.before?.[step] }, async ({ open, result }) => {
            const t = await open(A, true);
            const u = test.both && await open(B, false);
            // le message de connexion ne compte pas
            await t.wait(100);
            if (!test.keepStart) for (const one of [t, u]) one && one.sent.splice(0);
            result.verdict = await test.lives[step](t, u);
            result.sent = t.sent.slice(-6).map((s) => `${s.to} ${s.text || s.caption || JSON.stringify(s.delete || {})}`.slice(0, 700));
        });
    }
    const wanted = process.argv.slice(2).map((word) => word.toLowerCase());
    let failed = wanted.length ? 0 : phrases(PHRASES), passed = 0;
    const { slot, life } = bench(file);
    await Promise.all(TESTS.map((test, index) => (wanted.length && !wanted.some((word) => test.name.toLowerCase().includes(word)) ? null : slot(async (accounts) => {
        for (let step = 0; step < test.lives.length; step++) {
            const { verdict, crash, sent, logs } = await life(accounts, { index, step });
            if (verdict === true) continue;
            failed++;
            console.log(`ÉCHEC  ${test.name}${typeof verdict === 'string' ? ` : ${verdict.slice(0, 900)}` : ''}`);
            if (process.env.DETAIL || crash) console.log(JSON.stringify({ vie: step + 1, crash, sent, logs }, null, 1));
            return;
        }
        passed++;
        console.log(`OK     ${test.name}`);
    }))));
    console.log(`\ntotal : ${passed} réussis, ${failed} échecs`);
    process.exit(failed ? 1 : 0);
}

// Attend qu'un message parte vers moi ; renvoie son texte, ou null
const arrives = async (t, pattern, from = 0, ms = 2500) => {
    await t.until(() => t.sent.slice(from).some((s) => pattern.test(s.text || '')), ms);
    return t.sent.slice(from).find((s) => pattern.test(s.text || ''))?.text || null;
};
const onDisk = (t, number, word) => fs.readdirSync(t.account.dirOf(number), { recursive: true })
    .map((name) => path.join(t.account.dirOf(number), name)).filter((file) => fs.statSync(file).isFile() && fs.readFileSync(file).includes(word)).map((file) => path.basename(file));

// Tout ce qui est écrit sur les images fabriquées, dans l'ordre : [{ words: [...], svg }]
const drawn = () => {
    const cartes = require(path.join(process.cwd(), 'lib/cartes.js')), seen = [], { render } = cartes;
    cartes.render = (svg) => {
        const plain = (one) => one.replace(/&#39;/g, '\'').replace(/&amp;/g, '&').replace(/\u00A0/g, ' ');
        seen.push({ svg, words: [...svg.matchAll(/<text[^>]*>([^<]*)</g)].map((m) => plain(m[1])) });
        return render(svg);
    };
    return seen;
};
// Une photo de profil pour ces personnes ; les autres n'en montrent pas
const withPhotos = (t, people) => {
    const photo = `data:image/png;base64,${fs.readFileSync(path.join(process.cwd(), 'assets/photo_neutre.png')).toString('base64')}`;
    t.fakeSocket().profilePictureUrl = async (jid) => { if (people.includes(jid)) return photo; throw new Error('item-not-found'); };
};

module.exports = { drawn, withPhotos, text, says, replies, asks, onlyMe, run, arrives, onDisk };
