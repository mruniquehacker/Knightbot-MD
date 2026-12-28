// Le menu à boutons : ses écrans (lib/menu.js), ses envois et ses clics (commands/help.js).
//   node tests/menu.test.js [mot du nom d'un essai...]
//   --ecrans : tous les écrans en texte      --tableau : rubrique, nombre de commandes, ce qui manque
const fs = require('fs');
const path = require('path');
const { A, B, pn, SELF, GROUP, AWA, image, live, bench } = require('./banc');

const plain = () => {
    const menu = require('../lib/menu'), { byName, help } = require('../lib/commandLoader').loadCommands();
    const open = help.filter((item) => !byName.get(item.names[0])?.soon);
    const nameOf = (item) => item.title || item.names[0];
    const lines = menu.RUBRIQUES.flatMap((rubrique) => menu.fichesOf(rubrique).map((fiche) => ({ rubrique, fiche })));
    const covered = new Set(lines.flatMap(({ fiche }) => fiche.covers));
    return { menu, byName, open, nameOf, lines, covered, missing: open.map(nameOf).filter((name) => !covered.has(name)) };
};

function screens() {
    const { understand } = require('../lib/langageProche'), { isDemand } = require('../lib/langageBot');
    const { menu, byName, open, nameOf, lines, covered, missing } = plain();
    const { LIMITS } = menu;
    const views = menu.ids(true).flatMap((id) => [true, false].map((on) => [id, menu.screen(id, { owner: true, isOn: () => on, news: 'Plus simple, plus beau' })]));
    const lists = views.filter(([, view]) => view.kind === 'list'), fiches = views.filter(([, view]) => view.kind === 'fiche');
    const bad = (list, test) => [...new Set(list.filter(([, view]) => !test(view)).map(([id]) => id))];
    const optionsFor = (fiche) => ({ contacts: ['Awa', 'Paul', 'Jonathan', 'Kofi'], isReply: !!fiche.needs, quotedText: fiche.needs === 'texte' ? 'Bonjour les amis' : '', vault: ['recettes'], survey: true, knows: () => true });
    const doing = (intent) => (intent?.action === 'command' ? `.${intent.name}` : intent?.action);
    const seen = new Set();
    const lost = lines.flatMap(({ fiche }) => fiche.examples.filter((words) => {
        const { intent, choices } = understand(words, optionsFor(fiche));
        seen.add(doing(intent));
        return choices || !fiche.does.split('|').includes(doing(intent)) || intent.missing || intent.refused || !isDemand(words, optionsFor(fiche));
    }));
    const deeds = open.flatMap((item) => (item.phrases || []).map((words) => doing(understand(words, { contacts: ['Awa', 'Paul'], isReply: true, quotedText: 'x' }).intent))).filter(Boolean);
    // COMMANDES.md : la première colonne des tableaux, sans les commandes cachées ni la table des autres noms
    const listed = [...fs.readFileSync(path.join(__dirname, '../COMMANDES.md'), 'utf8').split('## 🕓')[0].matchAll(/^\| `\.(\w+)`/gm)].map(([, name]) => name);
    const shown = new Set(open.filter((item) => covered.has(nameOf(item))).flatMap((item) => item.names));
    return [
        ['chaque exemple affiché est compris, avec et sans le point, et lance la bonne fonction', lost],
        ['aucune fonction ne manque, dans le code', [...missing, ...[...covered].filter((name) => !open.some((item) => nameOf(item) === name)).map((name) => `inconnue : ${name}`)]],
        ['aucune commande de COMMANDES.md ne manque', [...(listed.length > 60 ? [] : [`${listed.length} lues seulement`]), ...listed.filter((name) => !shown.has(name) && !shown.has(byName.get(name)?.name))]],
        ['chaque chose que le bot sait faire a un exemple', [...new Set(deeds.filter((deed) => !seen.has(deed)))]],
        ['chaque fonction est comptée une seule fois', [...covered].filter((name) => lines.filter(({ fiche }) => fiche.covers.includes(name) && !fiche.again).length !== 1)],
        ['chaque ligne et chaque bouton mène à un écran', bad(views, (view) => (view.buttons || view.sections.flatMap(({ rows }) => rows)).every(({ to }) => to === 'nouveautes' || menu.screen(to.replace(/-(on|off)$/, ''), { owner: true })))],
        ['listes : rien de coupé, pas trop de lignes, aucune ligne en « . »', bad(lists, (view) => {
            const rows = view.sections.flatMap((one) => one.rows);
            return view.button.length <= LIMITS.button && rows.length <= LIMITS.rows + (view.heading.startsWith('🤖 *Maw') ? 1 : 0) && view.sections.every(({ title }) => title.length <= LIMITS.section)
                && rows.every(({ title, description }) => title.length <= LIMITS.title && description.length <= LIMITS.description && !title.startsWith('.'));
        })],
        ['une ligne dit la phrase à écrire', bad(lists.filter(([id]) => id !== 'home' && id !== 'groupes'), (view) => view.sections.every(({ rows }) => rows.every(({ description }) => description.startsWith('bot '))))],
        ['fiches : une phrase, 2 ou 3 exemples, « Retour » et « Menu », 3 boutons au plus', bad(fiches, (view) => /^[^\n]+[.?]$/.test(view.text) && view.examples.length >= 2 && view.examples.length <= 3
            && view.buttons.length <= 3 && ['↩️ Retour', '🏠 Menu'].every((text) => view.buttons.some((one) => one.text === text)) && view.buttons.every(({ text }) => text.length <= LIMITS.button))],
        ['un emoji par rubrique, toujours le même', [...bad(views, (view) => /^\p{Extended_Pictographic}/u.test(view.heading)), ...(new Set(menu.RUBRIQUES.map((one) => one.emoji)).size === menu.RUBRIQUES.length ? [] : ['deux fois le même'])]],
        ['administration : seulement pour le propriétaire', [...menu.ids(false).filter((id) => id.startsWith('admin')), ...['admin', 'admin-relier'].filter((id) => menu.screen(id)), ...(/admin|Administration/.test(menu.plainText('home')) ? ['accueil'] : [])]],
        ['en texte : toutes les lignes de la rubrique', lines.filter(({ rubrique, fiche }) => !menu.plainText(rubrique.id, { owner: true }).includes(`${fiche.title} : bot ${fiche.examples[0]}`)).map(({ fiche }) => fiche.id)],
        ['« bot <rubrique> » ouvre la rubrique', menu.RUBRIQUES.flatMap(({ id, names }) => names.filter((name) => menu.rubriqueIn(name) !== id || !isDemand(name, {})))]
    ];
}

// --- La vie du menu -----------------------------------------------------------------
const last = (t) => t.sent.at(-1);
const bodyOf = (s) => s?.list?.body || s?.replyButtons?.body || s?.text || '';
const choicesOf = (s) => (s.list ? s.list.sections.flatMap((one) => one.rows).map((row) => [row.id, row.title]) : (s.replyButtons?.buttons || []).map((one) => [one.id, one.text]));
const click = (s, [id, text]) => (s.list ? { listResponseMessage: { title: text, listType: 1, singleSelectReply: { selectedRowId: id }, contextInfo: { stanzaId: s.options.messageId } } }
    : { interactiveResponseMessage: { body: { text }, nativeFlowResponseMessage: { name: 'quick_reply', paramsJson: JSON.stringify({ id }), version: 3 }, contextInfo: { stanzaId: s.options.messageId } } });
// touche une ligne ou un bouton du dernier message ; rend le message suivant
async function touch(t, label, wanted) {
    const from = t.sent.length, screen = last(t), choice = choicesOf(screen).find(([, text]) => text.includes(label));
    if (!choice) return `pas de choix « ${label} » dans : ${bodyOf(screen)}`;
    await t.mine(click(screen, choice), screen.to);
    await t.until(() => t.sent.length > from);
    return t.sent.length === from + 1 && wanted.test(bodyOf(last(t))) || `« ${label} » : ${t.sent.length - from} message(s), ${bodyOf(last(t))}`;
}
const opens = async (t, words, wanted, chat = SELF) => {
    const from = t.sent.length;
    await t.mine(words, chat);
    await t.until(() => t.sent.length > from);
    return t.sent.length === from + 1 && last(t).to === SELF && wanted.test(bodyOf(last(t))) || `« ${words} » : ${JSON.stringify(t.sent.slice(from)).slice(0, 300)}`;
};
async function all(steps) {
    for (const [i, step] of steps.entries()) { const ok = await step(); if (ok !== true) return `étape ${i + 1} : ${ok}`; }
    return true;
}
const clean = (t) => !t.sent.some((s) => s.delete || s.edit) || 'un message a été effacé ou modifié';
const HOME = /^🤖 \*MawuLabs Bot\*/;

const TESTS = [
    {
        name: 'accueil, rubrique, sous-rubrique, fiche, retour, menu : des boutons, un message par clic, aucun effacé ni modifié ; après un redémarrage aussi',
        lives: [async (t) => await all([
            () => opens(t, '.menu', HOME), () => !!last(t).list && last(t).list.buttonText === 'Voir les rubriques',
            () => touch(t, 'Musique & vidéo', /^🎵 \*Musique/), () => last(t).list.sections.map((one) => one.title).join() === 'Chansons,Vidéos,TikTok,Instagram,Depuis un lien',
            () => last(t).list.sections[0].rows[0].description === 'bot joue Himra Djorobité',
            () => touch(t, 'Télécharger une chanson', /💬 bot joue Himra Djorobité\n[^]*\.play$/), () => !!last(t).replyButtons,
            () => touch(t, 'Retour', /^🎵 \*Musique/), () => touch(t, 'Télécharger une chanson', /^🎵/), () => touch(t, 'Menu', HOME),
            () => touch(t, 'Groupes', /^👥 \*Groupes/), () => touch(t, 'Les membres', /^👥 \*Les membres/), () => touch(t, 'Exclure', /bot exclus Paul/), () => touch(t, 'Retour', /^👥 \*Les membres/)
        ]) === true && clean(t) || `${JSON.stringify(last(t)).slice(0, 300)}`, async (t) => {
            const [token] = Object.keys(t.json('menus.json'));
            await t.mine(click({ list: {}, options: {} }, [`menu:${token}:statuts`, 'x']));
            return await t.until(() => /^🟢 \*Statuts/.test(bodyOf(last(t)))) || 'le menu d\'avant l\'arrêt ne répond plus';
        }]
    },
    {
        name: 'réglages : l\'état, puis Activer / Désactiver, vérifiés sur le disque ; la signature demande d\'abord un nom',
        lives: [async (t) => {
            const settings = [['Messages supprimés', 'sup', 'sup.json', (d) => d.sup.enabled], ['Messages modifiés', 'modifies', 'modifies.json', (d) => d.enabled], ['Vues uniques', 'vv', 'viewonce.json', (d) => d.enabled],
                ['Statuts supprimés', 'statutsup', 'sup.json', (d) => d.statutsup.enabled], ['Annonces du bot', 'nouveautes', 'nouveautes.json', (d) => !d.off], ['Tous les statuts', 'statutsave', 'sup.json', (d) => d.statutsave.enabled, true],
                ['Rapport du matin', 'rapport', 'rapport.json', (d) => d.on, true], ['Rappel des flammes', 'flammes', 'flammes.json', (d) => d.all, true], ['Refuser les appels', 'appels', 'anticall.json', (d) => d.enabled, true],
                ['Réponse aux mentions', 'mention', 'mention.json', (d) => d.enabled, true], ['Mention de mon nom', 'credit', 'credit.json', (d) => d.enabled, true]];
            const off = /\n❌ Désactivé\n/, on = /\n✅ Activé\n/;
            const ok = await all([() => opens(t, 'bot réglages', /^⚙️ \*Réglages/), ...settings.flatMap(([title, , file, read, starts]) => [
                () => choicesOf(last(t)).some(([, text]) => text === `${starts ? '❌' : '✅'} ${title}`) || `état de ${title}`,
                () => touch(t, title, starts ? off : on), () => touch(t, starts ? 'Activer' : 'Désactiver', starts ? on : off), () => read(t.json(file)) === !!starts || `${title} : pas sur le disque`,
                () => touch(t, starts ? 'Désactiver' : 'Activer', starts ? off : on), () => read(t.json(file)) === !starts || `${title} : pas revenu`, () => touch(t, 'Retour', /^⚙️ \*Réglages/)
            ]), () => touch(t, 'Signer mes statuts', off), () => touch(t, 'Activer', /^❌ Pas changé : écris d'abord ta signature/)]);
            return ok === true ? clean(t) : ok;
        }]
    },
    {
        name: 'demandé ailleurs : chez moi ; un clic d\'une autre personne, ou un chiffre, ne fait rien ; administration chez le propriétaire seul', both: true,
        lives: [async (t, u) => {
            const ok = await all([() => opens(t, 'Bot menu', HOME, AWA), () => opens(t, '.menu', HOME, GROUP), () => opens(t, 'bot statuts', /^🟢 \*Statuts/, AWA), () => opens(t, '.bot', HOME)]);
            if (ok !== true) return ok;
            const from = t.sent.length, admin = choicesOf(last(t)).find(([, text]) => /Administration/.test(text));
            if (!admin) return 'le propriétaire ne voit pas l\'administration';
            await t.receive(click(last(t), admin), { chat: AWA }); await t.mine('3'); await t.wait(300);
            if (t.sent.length !== from) return JSON.stringify(t.sent.slice(from)).slice(0, 200);
            await u.ask('.menu', pn(B));
            const theirs = u.sent.at(-1);
            if (/Administration/.test(JSON.stringify(theirs.list))) return 'administration montrée à un utilisateur';
            const [id] = choicesOf(theirs)[0];
            await u.mine(click(theirs, [id.replace(/:[\w-]+$/, ':admin'), 'x']), pn(B)); await u.wait(300);
            if (u.sent.some((s) => /Relier un numéro/.test(JSON.stringify(s)))) return 'administration ouverte par un utilisateur';
            return await touch(t, 'Administration', /^👑 \*Administration/) === true && touch(t, 'Relier', /bot relie le numéro/);
        }]
    },
    {
        name: '« bot <rubrique> » les ouvre toutes ; « .bot stickers » sur une photo en fait un sticker ; rubrique inconnue',
        lives: [async (t) => {
            const names = [['bot musique', /^🎵/], ['bot rien ne t\'échappe', /^🔔/], ['.bot statuts', /^🟢/], ['bot, mes stats', /^📊/], ['BOT stickers', /^🧩/], ['bot groupes', /^👥/], ['bot outils', /^🛠️/], ['bot réglages', /^⚙️/], ['bot le bot', /^🤖 \*Le bot/],
                ['.menu bilan', /^📊/], ['.menu zzz', /pas cette rubrique[^]*bot groupes/], ['.menu texte', /toutes les commandes/]];
            const ok = await all(names.map(([words, wanted]) => () => opens(t, words, wanted)));
            if (ok !== true) return ok;
            await t.mine({ extendedTextMessage: { text: '.bot stickers', contextInfo: { stanzaId: 'P', participant: AWA, quotedMessage: image('P') } } }, AWA);
            // aucun programme ne tourne pendant l'essai : la commande est lancée, le sticker lui-même ne peut pas se faire
            return await t.until(() => t.sent.some((s) => s.to === AWA)) || 'le menu à la place du sticker';
        }]
    },
    ...['refus', 'erreur'].map((how) => ({
        name: `boutons non envoyés (${how === 'refus' ? 'refusés par WhatsApp' : 'erreur à l\'envoi'}) : la même liste en texte, une seule fois`,
        lives: [async (t) => {
            const socket = t.fakeSocket(), real = socket.sendMessage;
            socket.sendMessage = async (to, content, options) => {
                if (!content.list && !content.replyButtons) return real.call(socket, to, content, options);
                if (how === 'erreur') throw new Error('refus');
                setTimeout(() => socket.ws.emit('CB:ack,class:message', { attrs: { id: options.messageId, error: '405' } }), 5);
                return { key: { id: options.messageId, remoteJid: to, fromMe: true } };
            };
            return all([() => opens(t, '.menu', /^🤖 [^]*• 🎵 Musique & vidéo : bot musique/), () => opens(t, 'bot musique', /\*Chansons\*\n• Télécharger une chanson : bot joue Himra Djorobité/), () => opens(t, 'bot groupes', /Exclure quelqu'un : bot exclus Paul[^]*Fermer le groupe/)]);
        }]
    })),
    {
        name: 'panne : dite chez moi, pas dans la discussion ; WhatsApp muet : pas de doublon ; bouton d\'un ancien menu',
        lives: [async (t) => {
            t.world.nack[SELF] = 'silence';
            await t.mine('.menu'); await t.wait(800);
            if (t.sent.length !== 1 || !last(t).list) return `muet : ${t.sent.length}`;
            delete t.world.nack[SELF];
            const [token] = Object.keys(t.json('menus.json'));
            for (const [old, wanted] of [['videos', /^🎵/], ['vuesuniques', /^🔔/], ['owner', /^👑/], ['group', /^👥 \*Notre groupe/], ['home', HOME]]) {
                await t.mine(click({ list: {}, options: {} }, [`menu:${token}:${old}`, 'x']));
                if (!await t.until(() => wanted.test(bodyOf(last(t))))) return `ancien bouton ${old} : ${bodyOf(last(t))}`;
            }
            const socket = t.fakeSocket(), real = socket.sendMessage;
            socket.sendMessage = async (to, content, options) => { if (HOME.test(bodyOf(content))) throw new Error('refus'); return real.call(socket, to, content, options); };
            await t.mine('.menu', AWA);
            return await t.until(() => t.said(SELF, /^❌ Le menu n'a pas marché : refus/)) && !t.sent.some((s) => s.to === AWA) || last(t).text;
        }]
    }
];

if (process.argv[2] === '--phase') {
    const { index, step } = JSON.parse(process.argv[3]);
    const test = TESTS[index];
    live({ step: `vie${step}` }, async ({ open, result }) => {
        const t = await open(A, true);
        const u = test.both && await open(B, false);
        result.verdict = await test.lives[step](t, u);
    });
} else if (process.argv.includes('--ecrans')) {
    const { menu } = plain();
    const on = ['sup', 'statutsup', 'modifies', 'vv', 'nouveautes'], options = { owner: true, isOn: (one) => on.includes(one) };
    for (const id of menu.ids(true)) {
        const view = menu.screen(id, options);
        const rest = view.kind === 'fiche' ? view.buttons.map(({ text }) => `[ ${text} ]`).join(' ')
            : `[ ${view.button} ]\n${view.sections.map(({ title, rows }) => `— ${title}\n${rows.map((row) => `   ${row.title}\n      ${row.description}`).join('\n')}`).join('\n')}`;
        console.log(`${menu.bodyOf(view)}\n${rest}\n\n${'='.repeat(40)}\n`);
    }
    process.exit(0);
} else if (process.argv.includes('--tableau')) {
    const { menu, missing, lines } = plain();
    for (const { id, emoji, title } of menu.RUBRIQUES) {
        const mine = lines.filter(({ rubrique }) => rubrique.id === id);
        console.log(`${emoji} ${title} | ${mine.length} lignes | ${new Set(mine.filter(({ fiche }) => !fiche.again).flatMap(({ fiche }) => fiche.covers)).size} commandes`);
    }
    console.log(`manquent : ${missing.join(', ') || 'aucune'}`);
    process.exit(0);
} else main();

async function main() {
    const words = process.argv.slice(2).filter((word) => !word.startsWith('-'));
    const { slot, life } = bench(__filename);
    let failed = 0, passed = 0;
    const say = (name, verdict) => { if (verdict === true) passed++; else failed++; console.log(`${verdict === true ? 'OK    ' : 'ÉCHEC '} ${name}${verdict === true ? '' : ` : ${verdict}`}`); };
    const chosen = (name) => !words.length || words.some((word) => name.toLowerCase().includes(word.toLowerCase()));
    if (!words.length) for (const [name, wrong] of screens()) say(name, wrong.length ? [...new Set(wrong)].join(' / ') : true);
    await Promise.all(TESTS.map((test, index) => chosen(test.name) && slot(async (accounts) => {
        for (let step = 0; step < test.lives.length; step++) {
            const { verdict, crash, logs } = await life(accounts, { index, step });
            if (verdict !== true) return say(`${test.name} (vie ${step + 1})`, `${verdict || crash} ${JSON.stringify(logs)}`);
        }
        say(test.name, true);
    })));
    console.log(`\ntotal : ${passed} réussis, ${failed} échecs`);
    process.exit(failed ? 1 : 0);
}
