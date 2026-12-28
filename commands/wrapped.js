// « .bot fais mon wrapped » : mon année (mon mois, ma semaine) en plusieurs images, chacune son style (lib/affiches.js), et ma carte
// de joueur à la fin. « mes 10 contacts », « mes 10 groupes », « le bilan de mes statuts » : une seule de ces images.
// Tout arrive dans ma discussion avec moi-même, rien n'est publié. Phrases : lib/langageWrapped.js ; chiffres : lib/compteurs.js et
// lib/statuts.js. Une image sans données n'est pas envoyée.
const affiches = require('../lib/affiches');
const archive = require('../lib/archive');
const cartes = require('../lib/cartes');
const compteurs = require('../lib/compteurs');
const miroir = require('../lib/miroir');
const statuts = require('../lib/statuts');
const { REFUSALS } = require('../lib/langageWrapped');
const { LABELS } = require('./antidelete');
const { titleOf } = require('./bilan');
const carte = require('./carte');
const { getGroupName } = require('./viewonce');

const { plural, number, duration, shortDate } = miroir;
const COUNT = 10;
const STATUS_DAYS = 30;            // gardés 30 jours par lib/archive.js
const SURE = 5;                    // réponses d'une personne, au moins, pour parler de sa vitesse
const NAMES = { image: 'photo', video: 'vidéo', text: 'texte', voice: 'vocal', audio: 'audio', sticker: 'sticker' };
const kindOf = (type) => NAMES[type] || (LABELS[type] || 'texte').toLowerCase();
const mean = ({ replyMs, replies }) => replyMs / replies;
const facesOf = (sock, ids, names) => Promise.all(ids.map((id) => (names ? miroir.face(sock, id) : { nom: '', photo: null })));

async function contacts({ sock, q, from, to, names, periode }) {
    const top = compteurs.top(q, from, to, { limit: COUNT });
    if (!top.length) return null;
    const faces = await facesOf(sock, top.map(({ chat }) => chat), names);
    return { periode, masque: !names, liste: top.map(({ n }, i) => ({ ...faces[i], total: n })) };
}

async function groups({ sock, q, from, to, names, periode }) {
    const top = compteurs.top(q, from, to, { groups: true, limit: COUNT, byMine: true });
    if (!top.length) return null;
    const known = async (chat) => { const name = await getGroupName(sock, chat); return /^Groupe (?:inconnu|sans nom)$/.test(name) ? '' : name; };
    const list = await Promise.all(top.map(async ({ chat, n, mine }) => ({ total: n, moi: mine, ...(names && { nom: await known(chat), photo: await miroir.photo(sock, chat) }) })));
    return { periode, masque: !names, liste: list };
}

const MOODS = [['Hibou de nuit.', [22, 23, 0, 1, 2, 3, 4]], ['Lève-tôt.', [5, 6, 7, 8]], ['Du matin.', [9, 10, 11]], ['De l\'après-midi.', [12, 13, 14, 15, 16, 17]], ['Du soir.', [18, 19, 20, 21]]];
function rhythm({ q, from, to, all, periode }) {
    const days = compteurs.myDays(q, from, to);
    if (!days.length) return null;
    const parHeure = compteurs.hours(q, from, to), parJour = Array(7).fill(0);
    for (const { day, n } of days) parJour[(new Date(day).getUTCDay() + 6) % 7] += n;
    const record = days.reduce((best, one) => (one.n > best.n ? one : best));
    const pointe = parHeure.indexOf(Math.max(...parHeure));
    return { periode, parHeure, parJour, record: { n: record.n, quand: shortDate(record.day) }, nuit: all.night / all.mine, surnom: MOODS.find(([, hours]) => hours.includes(pointe))[0] };
}

async function feelings({ q, from, to, period, all, periode }) {
    const found = period.week ? compteurs.weekEmojis(q, from, to) : compteurs.emojiTop(q, from, to);
    const drawn = (await Promise.all(found.map(async ({ emoji, n }) => ({ nombre: n, image: await cartes.emojiImage(emoji) })))).filter(({ image }) => image);
    const liked = compteurs.givers(q, from, to, 'reactions').reduce((sum, { n }) => sum + n, 0);
    const facts = [
        all.laughs && [number(all.laughs), all.laughs > 1 ? 'rires reçus' : 'rire reçu', '🤣'], all.stickers && [number(all.stickers), all.stickers > 1 ? 'stickers envoyés' : 'sticker envoyé', '🎁'],
        all.voiceSeconds && [cartes.duree(all.voiceSeconds), 'de vocaux envoyés', '🎤'], liked && [number(liked), liked > 1 ? 'réactions reçues' : 'réaction reçue', '❤️']
    ].filter(Boolean);
    if (!drawn.length && !facts.length) return null;
    return { periode, emojis: drawn, faits: await Promise.all(facts.map(async ([valeur, texte, emoji]) => ({ valeur, texte, image: await cartes.emojiImage(emoji) }))) };
}

// Un titre par personne : le premier de chaque classement
async function people({ sock, q, from, to, names, periode }) {
    const all = compteurs.habits(q, from, to), quick = all.filter(({ replies }) => replies >= SURE).sort((a, b) => mean(a) - mean(b));
    const most = (key, least = 1) => all.filter((one) => one[key] >= least).sort((a, b) => b[key] - a[key])[0];
    const streak = [...compteurs.sharedDays(q, from, to)].map(([chat, days]) => ({ chat, days: compteurs.longest(days).days })).sort((a, b) => b.days - a.days)[0];
    const [laughs, starts, voice, night] = [most('laughs'), most('starts', 2), most('voiceSeconds', 30), most('night', 3)];
    const titles = [
        quick.length && [quick[0].chat, 'Le plus rapide', `répond en ${duration(mean(quick[0]))}`, '⚡'],
        quick.length > 1 && [quick.at(-1).chat, 'Se fait désirer', `répond en ${duration(mean(quick.at(-1)))}`, '😴'],
        laughs && [laughs.chat, 'Meilleur public', `${plural(laughs.laughs, 'rire')} à mes messages`, '🤣'],
        streak?.days >= 3 && [streak.chat, 'Toujours là', `${streak.days} jours de suite ensemble`, '🔥'],
        starts && [starts.chat, 'Pense à moi', `a écrit en premier ${starts.starts} fois`, '🤗'],
        voice && [voice.chat, 'Star du vocal', `${duration(voice.voiceSeconds * 1000)} de vocaux reçus`, '🎤'],
        night && [night.chat, 'Oiseau de nuit', `${plural(night.night, 'message')} entre 0 h et 5 h`, '🌙']
    ].filter(Boolean).slice(0, 6);
    if (titles.length < 2) return null;
    const ranks = compteurs.top(q, from, to, { limit: 10000 }).map(({ chat }) => chat); // « Contact 3 » : le même que dans mes 10 contacts
    const faces = await facesOf(sock, titles.map(([chat]) => chat), names);
    return { periode, masque: !names, liste: await Promise.all(titles.map(async ([chat, role, fait, emoji], i) => ({ ...faces[i], role, fait, i: Math.max(0, ranks.indexOf(chat)), image: await cartes.emojiImage(emoji) }))) };
}

const change = (now, before) => { const percent = Math.round(100 * (now - before) / before); return `${percent > 0 ? '+' : ''}${number(percent).replace('-', '−')} %`; };
async function posted({ sock, q, from: asked, to, period, names }) {
    const oldest = compteurs.before(miroir.today(), STATUS_DAYS - 1), from = asked > oldest ? asked : oldest;
    if (to < from) return null;
    const mine = await statuts.facts(sock, from, to);
    if (!mine.views) return null;
    const { people: fans, best, fastest } = mine;
    const idOf = ({ ids }) => ids.find((id) => id.endsWith('@s.whatsapp.net')) || ids[0];
    const top = fans.slice(0, 3);
    const [faces, [quick]] = await Promise.all([facesOf(sock, top.map(idOf), names), facesOf(sock, [idOf(fastest || fans[0])], names)]);
    // la semaine d'avant, au même moment : seulement si je notais déjà les vues
    const before = compteurs.before(from, 7);
    let evolution = null;
    if (period?.week && before >= compteurs.dayOf(archive.metaTime('views_since')) && before >= oldest) {
        const last = await statuts.facts(sock, before, compteurs.before(to, 7), Date.now() - 7 * miroir.DAY);
        if (last.views >= 5) evolution = `${change(mine.views, last.views)} en une semaine`;
    }
    const facts = [
        mine.counted > 1 && best && { valeur: plural(best.n, 'vue'), texte: 'mon statut star', detail: `${kindOf(best.status.type)}, ${shortDate(best.status.time)} à ${new Date(best.status.time).getUTCHours()} h` },
        mine.hours && { valeur: `${mine.hours.indexOf(Math.max(...mine.hours))} h`, texte: 'l\'heure où on me regarde' },
        fastest && { valeur: duration(fastest.wait), texte: 'la vue la plus rapide', detail: cartes.nomLisible(quick.nom) },
        (mine.replies || mine.likes) && { valeur: number(mine.replies + mine.likes), texte: mine.replies + mine.likes > 1 ? 'réponses et réactions' : 'réponse ou réaction', detail: 'à mes statuts' },
        mine.loyal && { valeur: number(mine.loyal), texte: mine.loyal > 1 ? 'fidèles : au moins' : 'fidèle : au moins', detail: 'la moitié de mes statuts vus' },
        mine.half !== null && { valeur: duration(mine.half), texte: 'pour la moitié des vues' },
        mine.kind && { valeur: number(mine.kind.average), texte: 'vues en moyenne', detail: `pour ${{ image: 'mes photos', video: 'mes vidéos', text: 'mes textes' }[mine.kind.type] || `mes ${kindOf(mine.kind.type)}s`}` }
    ].filter(Boolean).slice(0, 4);
    const [loud] = compteurs.publishers(q, from, to, 1), who = loud && names && miroir.person(loud.author);
    return {
        unheard: mine.unheard, masque: !names, statuts: mine.counted, vues: mine.views, spectateurs: fans.length, evolution, faits: facts,
        periode: period ? (to < miroir.today() ? `Du ${shortDate(from)} au ${shortDate(to)}` : `Depuis le ${shortDate(from)}`) : `${STATUS_DAYS} derniers jours`,
        fans: top.map(({ seen }, i) => ({ ...faces[i], detail: `${plural(seen.length, 'vu')} sur ${mine.counted}` })),
        bavards: loud?.n > 1 && who?.known && cartes.nomLisible(who.name) ? `Chez mes contacts, ${cartes.coupe(cartes.nomLisible(who.name), 20)} publie le plus : ${number(loud.n)} statuts` : null
    };
}

async function cover({ sock, q, from, to, all, names, period, periode }) {
    const who = names ? { nom: cartes.nomLisible(sock.user?.name), photo: await miroir.photo(sock, miroir.ownerJid(sock)) } : null;
    return {
        titre: titleOf(period), periode, total: all.mine + all.theirs, envoyes: all.mine, recus: all.theirs, parJour: all.days ? all.mine / all.days : 0,
        personnes: all.people, groupes: compteurs.groupCount(q, from, to), qui: who && (who.nom || who.photo) ? who : null
    };
}

const SCREENS = [
    [null, cover, affiches.couverture, ''], ['contacts', contacts, affiches.contacts, 'Tes contacts, du plus au moins bavard.'], ['groups', groups, affiches.groupes, 'Tes groupes, classés par le nombre de messages que TU y écris.'],
    [null, rhythm, affiches.rythme, 'Ton rythme. Heures en GMT.'], [null, feelings, affiches.emotions, 'Tes émotions.'], [null, people, affiches.gens, 'Tes gens, d\'après vos messages privés.'],
    ['statuses', posted, affiches.statuts, 'Tes statuts, d\'après les vues que WhatsApp m\'envoie.']
];
const EMPTY = { contacts: 'aucun message privé', groups: 'aucun message de groupe' };
const HINT = 'Tu peux ajouter « en noir », « sans les noms », ou une période : « de la semaine », « du mois ».';

async function run(sock, { refused, only, period, names, theme }) {
    if (refused) return REFUSALS[refused];
    const q = await archive.numbers(sock), sombre = theme === 'sombre', today = miroir.today();
    const from = period?.from || compteurs.before(today, STATUS_DAYS - 1), to = period && period.to < today ? period.to : today;
    const all = compteurs.totals(q, from, to), coverage = miroir.coverage(q, from, all.firstDay);
    if (only !== 'statuses' && !all.mine && !all.theirs) return `Je n'ai compté aucun message pour cette période (${period.label}). Je compte depuis le ${miroir.longDate(coverage.since)}.`;
    const ask = { sock, q, from, to, all, names, period, periode: to < today ? `Du ${shortDate(coverage.day)} au ${shortDate(to)}` : `Depuis le ${shortDate(coverage.day)}` };

    // tout est dessiné avant le premier envoi : une panne n'envoie pas la moitié
    const images = [];
    for (const [name, gather, draw, caption] of SCREENS) {
        if (only && only !== name) continue;
        const data = await gather(ask);
        if (!data) continue;
        const missing = data.unheard ? ` ${plural(data.unheard, 'statut')} sans aucune vue reçue : pas ${data.unheard > 1 ? 'comptés' : 'compté'}.` : '';
        images.push({ image: await cartes.render(draw(data, { sombre })), caption: caption + missing });
    }
    if (!only) {
        const card = await carte.picture(sock, { period, names, theme });
        if (card) images.push({ image: card.image, caption: `Et ta carte de joueur : ${card.note} sur 99.` });
    }
    if (!images.length) {
        return only === 'statuses' ? `Je n'ai reçu aucune vue pour tes statuts ${period ? `(${period.label})` : `des ${STATUS_DAYS} derniers jours`}. WhatsApp m'envoie surtout celles des statuts publiés avec le bot.`
            : `Je n'ai compté ${EMPTY[only]} pour cette période (${period.label}). Je compte depuis le ${miroir.longDate(coverage.since)}.`;
    }
    const note = [only !== 'statuses' && coverage.note, 'Pour toi seul, rien n\'est publié.', HINT].filter(Boolean).join('\n');
    if (only) images[0].caption += `\n${note}`;
    else images[0].caption = `Ton Wrapped : ${period.label}, en ${images.length} images.\n${note}`;
    for (const { image, caption } of images) await miroir.sendImage(sock, image, caption);
    return null;
}

module.exports = { run };

// Description pour .menu (lib/menu.js)
module.exports.help = [{
    section: 'miroir', names: ['bot'], title: 'Mon Wrapped',
    phrases: ['fais mon wrapped', 'mon wrapped de la semaine', 'mes 10 contacts', 'mes 10 groupes'],
    text: 'Ton WhatsApp en plusieurs images, chacune son style : tes 10 contacts, tes 10 groupes, ton rythme, tes émotions, tes gens, tes statuts et ta carte. Elles arrivent chez toi seulement.',
    options: ['Par année, mois ou semaine : « fais mon wrapped 2026 », « … du mois », « … de la semaine »', '« en noir » ou « sans les noms »', 'Les groupes sont classés par le nombre de messages que tu y écris'],
    tip: 'Une image sans données n’est pas envoyée.'
}, {
    section: 'miroir', names: ['bot'], title: 'Le bilan de mes statuts',
    phrases: ['fais le bilan de mes statuts', 'le bilan de mes statuts de la semaine'],
    text: 'Une image sur tes statuts : vues, plus grands fans, statut star, meilleure heure, vue la plus rapide. Sur 30 jours au plus.',
    options: ['Seulement les vues que WhatsApp m’envoie : les statuts sans aucune vue reçue ne sont pas comptés, et c’est dit']
}];
