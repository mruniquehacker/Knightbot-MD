// Mon amitié avec quelqu'un (lot 4.3) : phrases, vrais chiffres de chacun, nom caché, homonymes, rien chez l'autre, deux utilisateurs.
//
//   node tests/amitie.test.js           tout
//   node tests/amitie.test.js nom       les essais dont le nom contient ce mot ; DETAIL=1 : les réponses du bot
const path = require('path');
const { B, pn, SELF, AWA, GODWIN } = require('./banc');
const { says, asks, onlyMe, run, drawn, withPhotos } = require('./lot2');
const { people, posts } = require('./statuts');

const bond = (name, more) => ({ action: 'bond_show', target: name, names: true, theme: 'clair', missing: undefined, ...more });
const PHRASES = [
    ['analyse mon amitié avec Awa', bond('Awa')], ['analise mon amitier avec Awa stp', bond('Awa')], ['mon amitié avec tonton Kossi', bond('tonton Kossi')], ['ma relation avec Awa', bond('Awa')],
    ['qui fait le plus d\'efforts entre Awa et moi ?', bond('Awa')], ['qui fait le plus d\'efforts entre moi et Awa', bond('Awa')], ['qui écrit le plus entre Awa et moi', bond('Awa')], ['mes stats avec Awa', bond('Awa')], ['fais une carte d\'amitié avec Awa', bond('Awa')],
    ['analyse mon amitié avec Awa avec les noms', bond('Awa')], ['analyse mon amitié avec Awa sans les noms', bond('Awa', { names: false })], ['mon amitié avec Awa en noir', bond('Awa', { theme: 'sombre' })], ['analyse mon amitié avec Awa en noir et sans les noms', bond('Awa', { names: false, theme: 'sombre' })], ['analyse mon amitié', { action: 'bond_show', missing: 'target' }], ['analyse notre amitié', { action: 'bond_show', missing: 'target' }],
    // --- pièges
    ['Awa', null], ['Awa et moi', null], ['sauf Awa', null], ['n\'analyse pas mon amitié avec Awa', null], ['joue mon amitié avec Awa', { action: 'play' }], ['cherche amitié', { action: 'archive_search' }], ['mes stats de joueur', { action: 'card_make' }], ['préviens-moi si quelqu\'un dit amitié', { action: 'radar_add' }]
];

const inside = () => require(path.join(process.cwd(), 'commands/amitie.js'))._internal;
async function make(t, words, chat = SELF) {
    const from = t.sent.length;
    await t.mine(words, chat);
    await t.until(() => t.sent.length > from, 20000);
    await t.wait(200);
    return t.sent.slice(from);
}
const TESTS = [
    {
        name: 'vrais chiffres de chacun, encore justes après un redémarrage ; une image chez moi, son nom et sa photo ; sans les noms, sur demande',
        lives: [async (t) => {
            await people(t);
            await says(t, 'coucou', AWA);
            t.advance(3);
            await t.mine('oui', AWA);
            await t.mine('ça va ?', AWA);
            t.advance(10);
            await says(t, 'mdr 😂', AWA);
            await t.receive({ audioMessage: { ptt: true, seconds: 40, mimetype: 'audio/ogg', directPath: 'V', mediaKey: 'KEY' } }, { chat: AWA, fromMe: true, id: t.id() });
            await says(t, 'autre discussion', GODWIN);
            return true;
        }, async (t) => {
            await people(t);
            const { me, them, streak, periode } = await t.account.run(t.account.get('22890000000'), () => inside().gather(t.fakeSocket(), { ids: [AWA], name: 'Awa' }));
            // le tout premier message ne compte pas comme « discussion lancée » : rien ne dit ce qu'il y avait avant
            const got = JSON.stringify([me.n, them.n, me.voices, them.voices, them.laughs, me.laughs, Math.round(me.replyMs / 60000), Math.round(them.replyMs / 60000), them.starts, me.starts, streak.days]);
            if (got !== '[3,2,1,0,1,0,3,10,0,0,1]' || !/^Depuis le /.test(periode)) return `${got} ${periode}`;
            withPhotos(t, [AWA]);
            const seen = drawn();
            const list = await make(t, '.bot analyse mon amitié avec Awa', GODWIN); // écrit ailleurs
            const { width, height } = await require(path.join(process.cwd(), 'node_modules/sharp'))(list[0].image).metadata();
            if (list.length !== 1 || list[0].to !== SELF || width !== 1080 || height !== 1920) return `${list.length} ${list[0].to} ${width}x${height}`;
            if (!seen[0].words.includes('Awa et moi') || !/clip-path/.test(seen[0].svg) || !/^🪞 Votre amitié en chiffres\./.test(list[0].caption)) return list[0].caption;
            const [none] = await make(t, '.bot analyse mon amitié avec Awa sans les noms');
            if (/Awa/.test(seen[1].words.join() + none.caption) || /clip-path/.test(seen[1].svg)) return 'nom ou photo encore là';
            const [here] = await make(t, '.bot analyse notre amitié', AWA);
            return onlyMe(t) && !posts(t).length && (/^🪞|Avec qui/.test(here.caption || here.text)) || JSON.stringify(here.text || here.caption);
        }]
    },
    {
        name: 'nom introuvable, sans message, ou oublié : dit, aucune image',
        lives: [async (t) => {
            await people(t);
            const none = await asks(t, '.bot analyse mon amitié avec Awa');
            if (!/^Je n'ai compté aucun message entre Awa et toi\. Je compte depuis le \d/.test(none)) return none;
            const lost = await asks(t, '.bot analyse mon amitié avec Zorobabel');
            if (!/Zorobabel/.test(lost)) return lost;
            const who = await asks(t, '.bot analyse mon amitié');
            return /^Avec qui \?/.test(who) && !t.sent.some(({ image }) => image) || who;
        }]
    },
    {
        name: 'deux utilisateurs : chacun ses chiffres', both: true,
        lives: [async (t, u) => {
            await people(t);
            await people(u);
            await says(t, 'coucou', AWA);
            const other = await asks(u, '.bot analyse mon amitié avec Awa', undefined, pn(B));
            return /^Je n'ai compté aucun message entre Awa et toi/.test(other) || other;
        }]
    }
];

run(__filename, TESTS, PHRASES);
