// « .bot mes flammes » : une image, les jours de suite où quelqu'un et moi nous sommes écrit tous les deux. Phrases :
// lib/langageFlammes.js ; dessin : lib/cartes.js.
// Le rappel du soir est coupé tant que je ne l'ai pas demandé : un seul message par jour, chez moi, si une flamme va s'éteindre.
// Le bot n'écrit jamais à ma place.
//   flammes.json : { all, people: { discussion: nom }, off: { discussion: nom }, last: 'AAAA-MM-JJ' }
const account = require('../lib/account');
const archive = require('../lib/archive');
const cartes = require('../lib/cartes');
const compteurs = require('../lib/compteurs');
const envois = require('../lib/envois');
const horloge = require('../lib/horloge');
const jsonFile = require('../lib/jsonFile');
const live = require('../lib/live');
const miroir = require('../lib/miroir');

const { plural } = miroir;
const LIT = 3;                     // une flamme : 3 jours de suite, au moins
const HOUR = 20;                   // le rappel, heure GMT
const SETTLE = 2 * 60 * 1000;      // après une connexion : le temps de recevoir ce qui a été écrit pendant la coupure
const SHOWN = 10;
const BACK = 800;                  // jours regardés en arrière
const file = () => account.dataPath('flammes.json');
const load = () => ({ all: false, people: {}, off: {}, last: '', ...jsonFile.read(file(), {}) });

// Toutes les suites en cours, la plus longue d'abord : { chat, days, today }
function streaks(q) {
    const today = miroir.today();
    return [...compteurs.sharedDays(q, compteurs.before(today, BACK), today)].map(([chat, days]) => ({ chat, best: compteurs.longest(days).days, ...compteurs.running(days, today) }))
        .filter(({ days }) => days).sort((a, b) => b.days - a.days);
}

function stateOf(q, { chat, today }) {
    if (today) return 'c\'est bon pour aujourd\'hui';
    const { me, them } = compteurs.wroteOn(q, chat, miroir.today());
    return me ? 'il manque sa réponse' : them ? 'il manque ton message' : 'personne n\'a encore écrit aujourd\'hui';
}
const nameOf = (chat) => miroir.person(chat).name;
const chatOf = (q, { ids }) => compteurs.canon(q, ids.find((id) => id.endsWith('@s.whatsapp.net')) || ids[0]);
// Le numéro d'un @lid a pu être appris depuis
const has = (q, list, chat) => Object.keys(list).some((one) => compteurs.canon(q, one) === chat);
const without = (q, list, chat) => Object.fromEntries(Object.entries(list).filter(([one]) => compteurs.canon(q, one) !== chat));

function reminder({ all, people, off }, shown = true) {
    const names = (list) => (shown ? Object.values(list).join(', ') : plural(Object.keys(list).length, 'personne'));
    if (all) return `Rappel du soir : activé${Object.keys(off).length ? `, sauf ${names(off)}` : ''}. Pour l'arrêter : « .bot coupe les flammes ».`;
    if (Object.keys(people).length) return `Rappel du soir : seulement pour ${names(people)}.`;
    return 'Rappel du soir : coupé. Pour être prévenu avant qu\'une flamme s\'éteigne : « .bot active les flammes ».';
}

// lit : [{ nom, photo, days, detail, today }], la plus longue d'abord ; feu : l'emoji
function draw({ lit, more, periode, feu, masque, alone }, theme) {
    const p = cartes.page(theme), { pluriel } = cartes;
    const [first] = lit, nom = cartes.nomVisible(first.nom, 0, masque), safe = lit.filter(({ today }) => today).length;
    let y = p.titre(alone ? 'Ma flamme' : 'Mes flammes', 'jour après jour.', periode);
    y = p.vedette(y, {
        chiffre: cartes.nombre(first.days), sous: `jours de suite avec ${nom}`, coin: feu, part: safe / lit.length,
        gauche: `${safe} sur ${lit.length} ${safe > 1 ? 'sauvées' : 'sauvée'} aujourd'hui`, droite: more ? `et ${pluriel(more, 'autre')}` : ''
    });
    return p.svg(p.personnes(y, 'Encore en vie', lit.map((one) => ({ ...one, valeur: `${cartes.nombre(one.days)}\u00A0j` })), masque));
}

// Renvoie la réponse à écrire, ou null : l'image suffit
async function show(sock, q, who, { names, theme }) {
    const all = streaks(q);
    const { line, day } = miroir.coverage(q, compteurs.before(miroir.today(), BACK));
    const chat = who && chatOf(q, who), list = who ? all.filter((one) => one.chat === chat) : all;
    const lit = list.filter(({ days }) => days >= LIT), [one] = list;
    if (who && !one) return `Pas de flamme avec ${who.name} : il faut vous écrire tous les deux, ${LIT} jours de suite.\n${line}.`;
    if (who && !lit.length) return `${who.name} et toi : ${plural(one.days, 'jour')} de suite (${stateOf(q, one)}). La flamme s'allume à ${LIT} jours.\n${line}.`;
    if (!lit.length) return `Aucune flamme pour l'instant : il faut vous écrire tous les deux, ${LIT} jours de suite.${one ? ` La plus proche : ${nameOf(one.chat)}, ${plural(one.days, 'jour')}.` : ''}\n${line}.`;
    const [feu, ...people] = await Promise.all([cartes.emojiImage('🔥'), ...lit.slice(0, SHOWN).map(async (flame) => ({ ...flame, detail: stateOf(q, flame), ...(names && await miroir.face(sock, flame.chat)) }))]);
    const record = who && one.best > one.days ? ` Votre record : ${plural(one.best, 'jour')}.` : '';
    await miroir.sendImage(sock, await cartes.render(draw({ lit: people, more: lit.length - people.length, periode: `Depuis le ${miroir.shortDate(day)}`, feu, masque: !names, alone: !!who }, theme)),
        `Une flamme s'éteint à minuit (GMT) si l'un de vous n'a pas écrit.${record}\n${reminder(load(), names)}`);
    return null;
}

function set(q, on, who) {
    const before = load();
    const chat = who && chatOf(q, who);
    const next = { ...before };
    if (who) {
        next.people = without(q, before.people, chat);
        next.off = without(q, before.off, chat);
        if (on && !before.all) next.people[chat] = who.name;
        if (!on && before.all) next.off[chat] = who.name;
    } else Object.assign(next, { all: on, people: {}, off: {} });
    jsonFile.write(file(), next);
    const saved = load();
    if (saved.all !== next.all || (who && has(q, saved.people, chat) !== has(q, next.people, chat))) throw new Error('le réglage n\'est pas sur le disque');
    if (!on) return who ? `✅ Plus de rappel pour la flamme avec ${who.name}.` : '✅ Plus de rappel pour les flammes. « .bot mes flammes » marche toujours.';
    const days = who && (streaks(q).find((one) => one.chat === chat)?.days || 0);
    return `✅ Vers ${HOUR} h (GMT), je te préviens ici si ${who ? `la flamme avec ${who.name}` : 'une flamme'} va s'éteindre. Je n'écris rien à ta place.${who && days < LIT ? ` Elle s'allume à ${LIT} jours de suite ; vous en êtes à ${days}.` : ''}`;
}

const run = async (sock, intent, who) => {
    if (who?.ids.some((id) => id.endsWith('@g.us'))) return 'Les flammes, c\'est entre deux personnes, pas dans un groupe.';
    const q = await archive.numbers(sock);
    return intent.action === 'flames_set' ? set(q, intent.on, who) : show(sock, q, who, intent);
};

// Le soir, une seule fois par jour, même après un redémarrage
async function evening() {
    const now = Date.now(), today = miroir.today();
    const { all, people, last } = load();
    if ((!all && !Object.keys(people).length) || last === today || new Date(now).getUTCHours() < HOUR || now - live.since() < SETTLE) return;
    const q = await archive.numbers(live.socket());
    const { all: every, people: some, off } = load(); // relu : j'ai pu le couper entre-temps
    const dying = streaks(q).filter(({ chat, days, today: safe }) => days >= LIT && !safe && (every ? !has(q, off, chat) : has(q, some, chat)));
    if (dying.length) {
        envois.add(`flammes:${today}`, `🔥 *${dying.length > 1 ? `${dying.length} flammes vont` : 'Une flamme va'} s'éteindre à minuit (GMT)*\n${dying.slice(0, SHOWN).map((one) => `• ${nameOf(one.chat)} : ${plural(one.days, 'jour')} (${stateOf(q, one)})`).join('\n')}\n\nPour arrêter ce rappel : « .bot coupe les flammes ».`);
    }
    jsonFile.update(file(), {}, (data) => { data.last = today; });
}
horloge.every(evening);

module.exports = { run, isOn: () => load().all, setGeneral: (on) => set(null, on), _internal: { draw } };

// Description pour .menu (lib/menu.js)
module.exports.help = [{
    section: 'miroir', names: ['bot'], title: 'Mes flammes',
    phrases: ['mes flammes', 'mes flammes en noir', 'ma flamme avec Awa', 'active les flammes', 'active les flammes avec Awa', 'coupe les flammes'],
    text: 'Une image : les jours de suite où vous vous êtes écrit tous les deux. Une flamme s’allume à 3 jours et s’éteint à minuit (GMT).',
    options: ['Le rappel de 20 h est coupé au départ : « active les flammes » pour l’avoir, chez toi seulement', 'Le bot n’écrit jamais à ta place']
}];
