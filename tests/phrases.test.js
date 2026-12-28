// Chaque commande a au moins une phrase « .bot … », et la phrase fait exactement ce que fait la commande.
//
//   node tests/phrases.test.js              tout
//   node tests/phrases.test.js --tableau    affiche le tableau commande / phrase / résultat
//
// Les phrases essayées sont celles du menu (module.exports.help[].phrases) : le menu ne peut pas en
// montrer une qui ne marche pas. Pour chacune, la commande courte et la phrase sont écrites dans deux
// groupes neufs, et tout ce que le bot envoie ou fait doit être pareil. Rien de réel n'est touché (voir banc.js).
const fs = require('fs');
const { A, PAUL, image, live, bench } = require('./banc');
const { parse } = require('../lib/langage');

const TABLE = process.argv.includes('--tableau');
const BATCHES = 6;

// Ces commandes répondent dans ma discussion par des fonctions à part : la phrase y mène par son « action »
const ACTIONS = {
    play: 'play', video: 'play', facebook: 'download', instagram: 'download', vv: 'view_once', sup: 'message_deleted',
    statutsup: 'status_deleted', statutsave: 'status_save', repost: 'repost|repost_cancel', credit: 'credit', anticall: 'calls',
    bot: 'menu|status_send|archive_search|archive_deleted|message_edited|data_show|data_erase|data_keep|missed_show|choices_forget|promise_list|promise_add|promise_done|report_now|report_set|report_state|radar_add|radar_off|radar_list|seen_show|moves_show|post_send|lists_create|lists_add|lists_show|lock_show|lock_stop|fans_show|vault_put|vault_list|vault_get|vault_drop|plan_add|plan_list|plan_cancel|plan_now|survey_show|survey_image|recap_make|recap_style|card_make|bond_show|flames_show|flames_set|close_show|news_show|news_set|news_send'
};

const quote = { image: image('Q1'), sticker: { stickerMessage: { mimetype: 'image/webp', directPath: 'Q2', mediaKey: 'KEY' } }, text: { conversation: 'Bonjour les amis' } };
const REPLIES = { simage: 'sticker', take: 'sticker', sticker: 'image', crop: 'image', blur: 'image', setpp: 'image', setgpp: 'image', setmention: 'text' };
const replyTo = (name, phrase) => REPLIES[name] || (/ce message/.test(phrase) ? 'text' : /^publie ça|^garde ça dans mon coffre|sur l’image/.test(phrase || '') ? 'image' : null);

function menuPhrases() {
    const loaded = require('../lib/commandLoader').loadCommands();
    const list = [];
    for (const item of loaded.help) {
        const name = item.names[0];
        if (loaded.byName.get(name)?.soon) continue;
        for (const phrase of item.phrases || [null]) list.push({ name, phrase });
    }
    return { list, loaded };
}

const understood = ({ name, phrase }) => {
    const reply = replyTo(name, phrase) || /^republie ce|cette vue unique|^envoie ça à/.test(phrase);
    const intent = parse(`.bot ${phrase}`, { isReply: !!reply, quotedText: 'Bonjour les amis' });
    const ok = !intent.missing && (intent.action === 'command' ? (intent.name === name || (name === 'bot' && intent.name === 'menu')) : (ACTIONS[name] || (/https/.test(phrase) ? 'download' : '')).split('|').includes(intent.action)) &&
        (name !== 'video' || intent.video === true) && (name !== 'play' || !intent.video);
    return { intent, ok };
};

if (process.argv[2] === '--phase') {
    const { batch } = JSON.parse(process.argv[3]);
    live({ step: `lot${batch}` }, async ({ open, result }) => {
        const t = await open(A, true);
        await t.knows();
        t.emit('contacts.upsert', [{ id: PAUL, name: 'Paul' }]);
        await t.wait(100);
        result.lines = [];
        const work = menuPhrases().list.filter((_, i) => i % BATCHES === batch).filter((x) => x.phrase && understood(x).intent.action === 'command')
            .filter((x) => x.name !== 'restart'); // muette ici, où je ne suis pas l'owner : tests/redemarrage.test.js
        for (const [i, { name, phrase }] of work.entries()) {
            const { intent } = understood({ name, phrase });
            const reply = replyTo(name, phrase);
            const run = async (words, chat, people) => {
                const from = t.sent.length, done = t.calls.length;
                const contextInfo = { ...(reply ? { stanzaId: `Q-${i}`, participant: PAUL, quotedMessage: quote[reply] } : {}), ...(people ? { mentionedJid: people } : {}) };
                await t.mine({ extendedTextMessage: { text: words, contextInfo } }, chat);
                await t.until(() => t.sent.length > from || t.calls.length > done, 6000);
                if (/^Exclure /.test(t.sent.at(-1)?.text || '')) { t.sent.length = from; await t.mine('oui', chat); }
                // attend la fin de la réponse
                for (let size = -1; size !== t.sent.length + t.calls.length; await t.wait(250)) size = t.sent.length + t.calls.length;
                const clean = (value) => JSON.stringify(value, (key, v) => (['options', 'quoted', 'messageTimestamp'].includes(key) ? undefined : v?.type === 'Buffer' || Buffer.isBuffer(v) ? '(fichier)' : v))
                    .replaceAll(chat, 'GROUPE').replace(/menu:[0-9a-f]+/g, 'menu:x').replace(/"file":"(?:[^"\\]|\\.)+"/g, '"file":"(fichier)"').replace(/\d+([.,]\d+)?/g, '#').replace(/temp\/[\w-]+\.|tmp\/[\w-]+\./g, 'tmp/F.');
                // un menu ouvert efface le précédent
                return { all: [...t.sent.slice(from).filter((s) => !/menu$/.test(intent.name) || !s.delete), ...t.calls.slice(done)].map(clean), first: t.sent[from] };
            };
            const short = `.${intent.name}${intent.args ? ` ${intent.args}` : ''}`;
            const a = await run(intent.target ? `${short} @22890000003` : short, `1203630001${String(i).padStart(3, '0')}@g.us`, intent.target ? [intent.target.name === 'Awa' ? '22890000002@s.whatsapp.net' : PAUL] : null);
            fs.writeFileSync(t.file('banned.json'), '[]'); // les bannis valent pour tous les groupes
            const b = await run(`.bot ${phrase}`, `1203630002${String(i).padStart(3, '0')}@g.us`);
            const same = a.all.length > 0 && JSON.stringify(a.all) === JSON.stringify(b.all);
            result.lines.push({ name, phrase, same, short: a.all.slice(0, 3).map((x) => x.slice(0, 200)), long: b.all.slice(0, 3).map((x) => x.slice(0, 200)) });
        }
    });
} else main();

async function main() {
    const { list, loaded } = menuPhrases();
    let failed = 0;
    const check = (name, wrong) => {
        if (wrong.length) failed++;
        console.log(`${wrong.length ? 'ÉCHEC ' : 'OK    '} ${name}${wrong.length ? ` : ${wrong.join(' / ')}` : ''}`);
    };
    const described = new Set(loaded.help.flatMap((item) => item.names));
    check('toutes les commandes sont décrites', [...loaded.byName].filter(([name, c]) => name === c.name && !c.soon && !described.has(name)).map(([name]) => name));
    check('toutes les commandes ont une phrase', list.filter((x) => !x.phrase).map((x) => x.name));
    const phrases = list.filter((x) => x.phrase);
    check(`les ${phrases.length} phrases du menu sont comprises`, phrases.filter((x) => !understood(x).ok).map((x) => `« ${x.phrase} » ${JSON.stringify(understood(x).intent)}`));

    const { slot, life } = bench(__filename);
    const done = (await Promise.all(Array.from({ length: BATCHES }, (_, batch) => slot((accounts) => life(accounts, { batch }))))).flatMap((r, i) => {
        if (r.crash) { failed++; console.log(`ÉCHEC  lot ${i} : ${r.crash.slice(0, 400)}`); }
        return r.lines || [];
    });
    check(`les ${done.length} phrases qui lancent une commande font la même chose que la commande`, done.filter((x) => !x.same).map((x) => `\n  .${x.name} « ${x.phrase} »\n    commande : ${x.short}\n    phrase   : ${x.long}`));

    if (TABLE) {
        console.log('\n| Commande | Phrase | Résultat |\n|---|---|---|');
        for (const x of phrases) {
            const ran = done.find((d) => d.name === x.name && d.phrase === x.phrase);
            console.log(`| \`.${x.name}\` | .bot ${x.phrase} | ${ran ? (ran.same ? '✅ même réponse que la commande' : '❌ différent') : understood(x).ok ? '✅ comprise' : '❌ pas comprise'} |`);
        }
    }
    console.log(`\n${failed} échec(s)`);
    process.exit(failed ? 1 : 0);
}
