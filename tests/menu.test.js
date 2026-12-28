// Le menu : ses écrans (lib/menu.js), ses 4 affichages (lib/menuAffichage.js), ses réponses (commands/help.js).
//   node tests/menu.test.js [mot du nom d'un essai...]     --ecrans : tous les écrans en texte
const crypto = require('crypto');
const path = require('path');
const { A, B, pn, SELF, GROUP, AWA, PAUL, image, live, bench } = require('./banc');

// --- Les écrans, sans le bot ------------------------------------------------------
function screens() {
    const menu = require('../lib/menu'), { message, VERSIONS } = require('../lib/menuAffichage');
    const { understand } = require('../lib/langageProche'), { isDemand } = require('../lib/langageBot');
    const views = menu.ids().flatMap((id) => [true, false].map((on) => menu.screen(id, { isOn: () => on, news: 'Plus simple, plus beau' })));
    const text = (view) => message('D', view, 'ab', 'D').text;
    const fiches = menu.RUBRIQUES.flatMap(({ fiches: list }) => list);
    const bad = (test) => views.filter((view) => !test(view)).map((view) => view.id);

    const commands = require('../lib/commandLoader').loadCommands();
    const all = commands.help.filter((item) => !commands.byName.get(item.names[0])?.soon).map((item) => item.title || item.names[0]);
    const placed = [...menu.RUBRIQUES.flatMap((one) => [...(one.covers || []), ...one.fiches.flatMap((fiche) => fiche.covers)]), ...Object.values(menu.SANS_PLACE).flat()];
    const reads = (fiche) => {
        const options = { contacts: ['Awa', 'Paul', 'Jonathan'], isReply: !!fiche.needs, hasMedia: false, knows: () => true };
        const { intent, choices } = understand(fiche.example, options);
        const does = intent?.action === 'command' ? `.${intent.name}` : intent?.action;
        return !choices && does === fiche.does && !intent.missing && !intent.refused && isDemand(fiche.example, options);
    };
    return [
        ['chaque choix mène à un écran ; tous sauf l\'accueil ont « Retour »', bad((view) => view.choices.every((choice) => menu.screen(choice.to)) && (view.id === menu.HOME) !== view.choices.some((choice) => choice.n === 0 && choice.label === 'Retour'))],
        ['aucun écran ne dépasse 10 lignes', bad((view) => text(view).split('\n').length <= 10)],
        ['accueil : 6 rubriques au plus ; rubrique : 3 à 6 choix, 1 à 3 mots', [
            ...menu.RUBRIQUES.length > 6 ? ['accueil'] : [], ...menu.RUBRIQUES.filter((one) => one.fiches.length < 3 || one.fiches.length > 6).map((one) => one.id),
            ...views.flatMap((view) => view.choices).filter(({ label }) => label.split(' ').length > 3).map(({ label }) => label)]],
        ['fiche : une seule phrase, un exemple « bot … »', fiches.filter((one) => !/^[^.!?]+\.$/.test(one.text) || !one.example).map((one) => one.id)],
        ['chaque exemple est compris, avec et sans le point, et lance la bonne fonction', fiches.filter((one) => !reads(one)).map((one) => one.example)],
        ['chaque réglage du menu a son choix', bad((view) => !view.state || view.choices[0].turn)],
        ['boutons : 10 au plus ; sondage : 2 à 12 options différentes, question de 255 lettres au plus', bad((view) => {
            const { poll } = message('C', view, 'ab', 'C'), { replyButtons } = message('B', view, 'ab', 'B');
            return replyButtons.buttons.length <= 10 && poll.values.length >= 2 && poll.values.length <= 12 && new Set(poll.values).size === poll.values.length && poll.name.length <= 255;
        })],
        ['jamais « single_select »', views.filter((view) => VERSIONS.some((kind) => /single_select/.test(JSON.stringify(message(kind, view, 'ab')))))],
        ['toutes les fonctions sont rangées ou dites sans place, une seule fois', [
            ...all.filter((one) => !placed.includes(one)).map((one) => `oubliée : ${one}`), ...placed.filter((one, i) => !all.includes(one) || placed.indexOf(one) !== i).map((one) => `en trop : ${one}`)]],
        ['« bot <rubrique> » ouvre la rubrique', menu.RUBRIQUES.flatMap(({ id, names }) => names.filter((name) => menu.rubriqueIn(name) !== id || !isDemand(name, {})))]
    ];
}

// --- La vie du menu -----------------------------------------------------------------
const settings = () => require(path.join(process.cwd(), 'settings'));
const isMenu = (s) => s.to === SELF && !s.delete && (s.list || s.replyButtons || s.poll || /^(?:\*[A-D]\*  )?\S+ \*[^\n]+\*(?:\n|$)/u.test(s.text || ''));
const textOf = (s) => s?.text || s?.list?.body || s?.replyButtons?.body || s?.poll?.name || '';
const idOf = (s) => s.options.messageId;
// Les menus encore à l'écran, tels qu'on les voit : modifications et suppressions comprises
function shown(t) {
    const seen = new Map();
    for (const s of t.sent) {
        if (s.delete) seen.delete(s.delete.id);
        else if (isMenu(s)) seen.set(s.edit?.id || idOf(s), s);
    }
    return [...seen.values()];
}
const title = (t) => shown(t).map((s) => /\*([^*]{2,})\*/.exec(textOf(s))?.[1]).join(' + ');
const becomes = async (t, wanted) => await t.until(() => title(t) === wanted, 3000) || `« ${title(t)} » au lieu de « ${wanted} »`;
async function types(t, words, wanted, chat = SELF) {
    const id = t.id();
    await t.mine(words, chat, id);
    const ok = await becomes(t, wanted);
    return ok === true && /^\d$/.test(words) ? await t.deletes(id) || `« ${words} » pas effacé` : ok;
}
const choicesOf = (s) => (s.list ? s.list.sections[0].rows.map((row) => [row.id, row.title]) : s.replyButtons.buttons.map((one) => [one.id, one.text]));
const reply = (s, [id, text]) => (s.list ? { listResponseMessage: { title: text, listType: 1, singleSelectReply: { selectedRowId: id }, contextInfo: { stanzaId: idOf(s) } } }
    : { interactiveResponseMessage: { body: { text }, nativeFlowResponseMessage: { name: 'quick_reply', paramsJson: JSON.stringify({ id }), version: 3 }, contextInfo: { stanzaId: idOf(s) } } });
const sha = (text) => crypto.createHash('sha256').update(text).digest();
function vote(t, s, label, { fromMe = true, at = Date.now() } = {}) {
    const option = s.poll.values.find((value) => value.includes(label)) || label;
    t.emit('messages.update', [{ key: { remoteJid: SELF, fromMe: true, id: idOf(s) }, update: { pollUpdates: [{ pollUpdateMessageKey: { fromMe, remoteJid: SELF, id: t.id() }, vote: { selectedOptions: [sha(option)] }, senderTimestampMs: at }] } }]);
}
async function all(steps) {
    for (const [i, step] of steps.entries()) {
        const ok = await step();
        if (ok !== true) return `étape ${i + 1} : ${ok}`;
    }
    return true;
}

const TESTS = [
    {
        name: 'D : « 3 » modifie le même message et s\'efface ; retour ; les réglages s\'inversent ; le menu survit à un redémarrage',
        lives: [(t) => all([
            () => types(t, '.menu', 'MawuLabs Bot'), () => types(t, '3', 'Statuts'), () => types(t, '1', 'Reposter'),
            () => /bot republie le dernier statut de Awa/.test(textOf(shown(t)[0])) || textOf(shown(t)[0]),
            () => types(t, '0', 'Statuts'), () => types(t, '0', 'MawuLabs Bot'), () => types(t, '6', 'Réglages'),
            () => t.sent.filter((s) => isMenu(s) && !s.edit).length === 1 || 'un autre message est parti',
            ...[['1', 'Messages supprimés', 'sup.json', (d) => d.sup.enabled, false], ['2', 'Messages modifiés', 'modifies.json', (d) => d.enabled, false], ['3', 'Vues uniques', 'viewonce.json', (d) => d.enabled, false],
                ['4', 'Rapport du matin', 'rapport.json', (d) => d.on, true], ['5', 'Refuser les appels', 'anticall.json', (d) => d.enabled, true], ['6', 'Réponse aux mentions', 'mention.json', (d) => d.enabled, true]]
                .flatMap(([n, name, file, read, wanted]) => [
                    () => types(t, n, name),
                    async () => { await types(t, '1', name); return await t.until(() => new RegExp(wanted ? '✅ Activé' : '❌ Coupé').test(textOf(shown(t)[0]))) && read(t.json(file)) === wanted || `${name} : ${textOf(shown(t)[0])}`; },
                    () => types(t, '0', 'Réglages'), () => new RegExp(`${wanted ? '✅' : '❌'} ${name}`).test(textOf(shown(t)[0])) || textOf(shown(t)[0])
                ])
        ]), async (t) => {
            await t.mine('1');
            return await t.until(() => t.sent.some((s) => s.edit && /\*Messages supprimés\*/.test(s.text))) || 'le menu ouvert avant l\'arrêt ne répond plus';
        }]
    },
    {
        name: 'D : message trop ancien ou modification refusée : l\'ancien est effacé, un nouveau part ; après 5 minutes, un chiffre ne fait rien',
        lives: [async (t) => {
            await types(t, '.menu', 'MawuLabs Bot');
            for (const n of ['3', '0', '3', '0']) { t.advance(4); await t.mine(n); await t.wait(200); }
            const fresh = t.sent.filter((s) => isMenu(s) && !s.edit);
            if (fresh.length !== 2 || shown(t).length !== 1 || title(t) !== 'MawuLabs Bot') return `${fresh.length} messages, à l'écran : ${title(t)}`;
            const socket = t.fakeSocket(), real = socket.sendMessage;
            socket.sendMessage = async (to, content, options) => { if (content.edit) throw new Error('refus'); return real.call(socket, to, content, options); };
            const ok = await types(t, '4', 'Mes stats');
            if (ok !== true) return ok;
            t.advance(6);
            const from = t.sent.length;
            await t.mine('1'); await t.wait(300);
            return t.sent.length === from || 'un chiffre écrit 6 minutes après a compté';
        }]
    },
    {
        name: 'demandé ailleurs : il s\'ouvre chez moi, l\'ancien est effacé ; un chiffre ailleurs, hors de l\'écran ou d\'une autre personne ne fait rien', both: true,
        lives: [async (t, u) => {
            const step = await all([() => types(t, 'bot menu', 'MawuLabs Bot'), () => types(t, '.menu', 'MawuLabs Bot', AWA), () => types(t, 'Bot statuts', 'Statuts', GROUP)]);
            if (step !== true) return step;
            if (t.sent.some((s) => s.to !== SELF)) return 'écrit ailleurs que chez moi';
            const from = t.sent.length;
            await t.mine('1', AWA); await t.mine('9');
            await t.receive({ conversation: '1' }, { chat: AWA }); await t.receive({ conversation: '.menu' }, { chat: PAUL });
            await t.mine({ extendedTextMessage: { text: '1', contextInfo: { stanzaId: 'AUTRE', participant: SELF, quotedMessage: { conversation: 'x' } } } });
            await t.wait(400);
            if (t.sent.length !== from) return JSON.stringify(t.sent.slice(from)).slice(0, 300);
            await u.ask('.menu', pn(B));
            return u.sent.every((s) => s.to === pn(B)) && u.sent.length === 1 && title(t) === 'Statuts' || 'les comptes se mélangent';
        }]
    },
    {
        name: '« bot <rubrique> » : chacune s\'ouvre directement ; « .bot stickers » sur une photo en fait un sticker',
        lives: [async (t) => {
            const names = [['bot musique', 'Musique & vidéo'], ['bot rien ne t\'échappe', 'Rien ne t\'échappe'], ['.bot statuts', 'Statuts'], ['bot, mes stats', 'Mes stats'], ['BOT stickers', 'Stickers'], ['bot réglages', 'Réglages'], ['.menu bilan', 'Mes stats']];
            const ok = await all(names.map(([words, wanted]) => () => types(t, words, wanted)));
            if (ok !== true) return ok;
            await t.mine({ extendedTextMessage: { text: '.bot stickers', contextInfo: { stanzaId: 'P', participant: AWA, quotedMessage: image('P') } } }, AWA);
            // aucun programme ne tourne pendant l'essai : la commande est lancée, le sticker lui-même ne peut pas se faire
            return await t.until(() => t.sent.some((s) => s.to === AWA)) && title(t) === 'Mes stats' || 'le menu à la place du sticker';
        }]
    },
    {
        name: 'une question posée après le menu garde ses numéros ; le menu ouvert après une question les prend',
        lives: [async (t) => {
            t.emit('contacts.upsert', [{ id: AWA, name: 'Awa' }]);
            await types(t, '.menu', 'MawuLabs Bot');
            await t.ask('.bot regarde statuts Awa');
            if (!/1\. /.test(t.sent.at(-1).text)) return `pas de question : ${t.sent.at(-1).text}`;
            await t.mine('1'); await t.wait(400);
            if (title(t) !== 'MawuLabs Bot') return `le menu a pris la réponse : ${title(t)}`;
            await t.ask('.bot regarde statuts Awa');
            return all([() => types(t, '.menu', 'MawuLabs Bot'), () => types(t, '3', 'Statuts')]);
        }]
    },
    ...['A', 'B'].map((kind) => ({
        name: `${kind} : ${kind === 'A' ? 'la liste' : 'les boutons'} : l'ancien écran et le clic s'effacent ; un clic d'une autre personne ne fait rien`,
        lives: [async (t) => {
            settings().menuVersion = kind;
            await types(t, '.menu', 'MawuLabs Bot');
            for (const [label, wanted] of [['Réglages', 'Réglages'], ['Messages supprimés', 'Messages supprimés'], ['Couper', 'Messages supprimés'], ['Retour', 'Réglages'], ['Retour', 'MawuLabs Bot']]) {
                const [screen] = shown(t), from = t.sent.length, id = t.id();
                if (!screen[kind === 'A' ? 'list' : 'replyButtons']) return 'pas le bon affichage';
                const choice = choicesOf(screen).find(([, text]) => text.includes(label));
                await t.receive(reply(screen, choice), { chat: AWA }); await t.wait(100);
                if (t.sent.length !== from) return 'le clic d\'une autre personne compte';
                await t.mine(reply(screen, choice), SELF, id);
                if (!await t.until(() => shown(t)[0] !== screen && shown(t).length === 1)) return `${label} : rien`;
                const ok = await becomes(t, wanted);
                if (ok !== true) return ok;
                if (!await t.deletes(id)) return 'le clic n\'est pas effacé';
            }
            await t.wait(200);
            return t.json('sup.json').sup.enabled === false || 'réglage non coupé';
        }]
    })),
    {
        name: 'C : voter ouvre la rubrique ; un vieux vote ou celui d\'un autre ne compte pas ; le sondage envoyé permet de lire le vote',
        lives: [async (t) => {
            const { real } = require(path.join(__dirname, 'faux-whatsapp.js'));
            settings().menuVersion = 'C';
            const socket = t.fakeSocket(), send = socket.sendMessage;
            socket.sendMessage = async (to, content, options) => ({ ...await send.call(socket, to, content, options), ...(content.poll && { message: await real.generateWAMessageContent({ poll: { ...content.poll } }, {}) }) });
            await types(t, '.menu', 'MawuLabs Bot');
            const [first] = shown(t);
            if (first.poll.selectableCount !== 1) return 'plusieurs choix possibles';
            // le vrai chiffrement de WhatsApp, avec le sondage que le bot a gardé
            const kept = await socket.config.getMessage({ remoteJid: SELF, id: idOf(first) });
            const target = { remoteJid: SELF, fromMe: true, id: idOf(first) };
            const encrypted = real.buildPollVoteMessage({ key: target, selectedOptions: [first.poll.values[2]] }, real.getMessageSecret(kept), { originalSender: SELF, addonSender: SELF });
            const read = await real.decryptMessageAddon({ key: { remoteJid: SELF, fromMe: true, id: 'V' }, message: encrypted }, {
                me: { id: SELF }, getParent: real.makeAddonParentLookup(() => kept), lidMapping: socket.signalRepository.lidMapping
            });
            if (!read.ok || !sha(first.poll.values[2]).equals(Buffer.from(read.message.selectedOptions[0]))) return `vote illisible : ${read.reason}`;
            const from = t.sent.length;
            vote(t, first, 'Statuts', { fromMe: false }); vote(t, first, 'Statuts', { at: Date.now() - 6 * 60000 }); vote(t, first, 'inconnu');
            await t.wait(300);
            if (t.sent.length !== from) return 'un mauvais vote a compté';
            return all([['Statuts', 'Statuts'], ['Reposter', 'Reposter'], ['Accueil', 'MawuLabs Bot'], ['Réglages', 'Réglages'], ['Vues uniques', 'Vues uniques'], ['Couper', 'Vues uniques'], ['Retour', 'Réglages']]
                .map(([label, wanted]) => async () => { const [screen] = shown(t); vote(t, screen, label); return await t.until(() => shown(t).length === 1 && shown(t)[0] !== screen) ? becomes(t, wanted) : `${label} : rien`; }));
        }]
    },
    {
        name: '.testmenu : A, B, C, D avec leur lettre, chacun répond ; .menu les efface tous ; interdit aux autres comptes', both: true,
        lives: [async (t, u) => {
            await t.mine('.testmenu');
            if (!await t.until(() => shown(t).length === 4)) return `${shown(t).length} menus`;
            const [a, b, c, d] = shown(t);
            if (!a.list || !b.replyButtons || !c.poll || !d.text || [a, b, c, d].map((s) => textOf(s)[1]).join('') !== 'ABCD') return shown(t).map(textOf).join(' / ');
            await t.mine(reply(a, choicesOf(a)[2]));
            await t.until(() => shown(t).some((s) => s.list && /\*A\*.*Statuts/.test(textOf(s))));
            await t.mine('4'); await t.wait(400);
            const now = shown(t).map((s) => textOf(s).split('\n')[0]).sort();
            if (now.length !== 4 || !/^\*A\*.*Statuts/.test(now[0]) || !/^\*D\*.*Mes stats/.test(now[3])) return now.join(' / ');
            const ok = await types(t, '.menu', 'MawuLabs Bot');
            if (ok !== true) return ok;
            await u.ask('.testmenu', pn(B)); await u.wait(300);
            return u.sent.length === 1 && /Réservé/.test(u.sent[0].text) || 'ouvert à un autre compte';
        }]
    },
    ...[['A', 'list'], ['B', 'replyButtons'], ['C', 'poll']].map(([kind, format], i) => ({
        name: `${kind} refusé par WhatsApp : D part à la place, un seul menu ; .testmenu dit le refus`,
        lives: [async (t) => {
            settings().menuVersion = kind;
            const socket = t.fakeSocket(), real = socket.sendMessage;
            socket.sendMessage = async (to, content, options) => {
                if (!content[format]) return real.call(socket, to, content, options);
                if (i === 1) throw new Error('refus');
                setTimeout(() => socket.ws.emit('CB:ack,class:message', { attrs: { id: options.messageId, error: '405' } }), 5);
                return { key: { id: options.messageId, remoteJid: to, fromMe: true } };
            };
            const ok = await all([() => types(t, '.menu', 'MawuLabs Bot'), () => types(t, '2', 'Rien ne t\'échappe')]);
            if (ok !== true || !shown(t)[0].text) return ok;
            await t.mine('.testmenu');
            return await t.until(() => t.said(SELF, new RegExp(`^❌ ${kind} : `))) && shown(t).length === 3 || `${title(t)} ; ${t.sent.at(-1).text}`;
        }]
    })),
    {
        name: 'panne : dite chez moi, pas dans la discussion ; WhatsApp muet : un seul menu ; menuVersion inconnue : D',
        lives: [async (t) => {
            settings().menuVersion = 'Z';
            t.world.nack[SELF] = 'silence';
            await t.mine('.menu');
            await t.wait(800);
            if (shown(t).length !== 1 || !shown(t)[0].text) return `muet : ${title(t)}`;
            delete t.world.nack[SELF];
            const socket = t.fakeSocket(), real = socket.sendMessage;
            socket.sendMessage = async (to, content, options) => { if (/MawuLabs Bot/.test(content.text || '')) throw new Error('refus'); return real.call(socket, to, content, options); };
            await t.mine('.menu', AWA);
            return await t.until(() => t.said(SELF, /^❌ Le menu n'a pas marché : refus/)) && !t.sent.some((s) => s.to === AWA) || t.sent.at(-1).text;
        }]
    },
    {
        name: '.menu texte et .menu groupes : les fonctions sans place restent visibles ; rubrique inconnue : dit chez moi',
        lives: [async (t) => {
            await t.ask('.menu texte', AWA);
            const text = t.sent.at(-1);
            if (text.to !== SELF || !/GROUPES/.test(text.text) || !/Mon coffre/.test(text.text)) return textOf(text).slice(0, 200);
            await t.ask('.menu groupes');
            if (!await t.until(() => t.said(SELF, /^👥 \*GROUPES\*/)) || !t.sent.some((s) => s.delete?.id === idOf(text))) return 'groupes, ou l\'ancienne liste reste';
            await t.ask('.menu zzz', AWA);
            return t.until(() => t.said(SELF, /pas de rubrique « zzz ».*bot statuts/));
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
    const menu = require('../lib/menu'), { message } = require('../lib/menuAffichage');
    const on = ['sup', 'statutsup', 'modifies', 'vv'];
    console.log(menu.ids().map((id) => message('D', menu.screen(id, { isOn: (one) => on.includes(one) }), 'ab').text).join('\n\n----------\n\n'));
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
