// La partie de lib/langage.js qui comprend les phrases sur la mémoire du bot (lot 1).
// Comme lui : des mots-clés, aucune IA, aucun réseau. Reçoit les mots déjà découpés et renvoie une
// intention, ou null : la phrase suit alors son chemin habituel.
//
//   { action: 'data_show' }                  « qu'est-ce que tu gardes sur moi ? »
//   { action: 'data_erase' }                 « efface toutes mes données »
//   { action: 'data_keep', days }            « garde mes messages 30 jours » (days : ce qui est demandé)
//   { action: 'archive_search', mytho, target, mine, place, topic, kind, period }
//        « détecteur de mytho sur X : samedi », « qu'est-ce que X m'a dit sur … ? », « retrouve le lien que X a envoyé »
//        mine : ce que j'ai écrit ; place : la discussion ; kind : 'link', 'image', 'video', 'voice', 'document'
//   { action: 'archive_deleted', target, mine, place, period }   « montre-moi tout ce que X a supprimé cette semaine »
//   { action: 'message_edited', mode: 'once', target, period }   « montre-moi les messages modifiés de X »
//
// target : comme dans lib/langage.js. period : { from, to, label } (lib/periode.js), absente si non dite.
const { takePeriod, periodAt, WEEKDAYS } = require('./periode');

const words = (list) => new Set(list.split(' '));

// Mots mal écrits -> mot attendu. Seulement pour comprendre la structure : les noms gardent leur écriture.
const KEYWORDS = 'efface supprime modifie donnees messages gardes conserve retrouve cherche archive historique montre detecteur'.split(' ');
const VARIANTS = {
    efface: 'effacer effaces effacez effacee effacees', supprime: 'supprimer supprimes supprimez supprimee supprimees',
    modifie: 'modifier modifiees edite edites editee editees', donnees: 'donnee data datas',
    messages: 'message msg msgs', gardes: 'gardestu conserves conservestu stockes stockestu', archive: 'archives', sais: 'saistu',
    retrouve: 'retrouver retrouves', cherche: 'chercher cherches recherche rechercher', detecteur: 'detecte detecter detection',
    mytho: 'mythos mito mitho myto mithos mythomane', montre: 'montrer montres affiche afficher affiches liste lister'
};
const CANON = new Map(KEYWORDS.map((word) => [word, word]));
for (const [word, list] of Object.entries(VARIANTS)) for (const variant of list.split(' ')) CANON.set(variant, word);

const NUMBERS = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, dix: 10, quinze: 15, trente: 30 };
const UNITS = { jour: 1, jours: 1, semaine: 7, semaines: 7, mois: 30 };
const POLITE = words('stp svp please merci s il te plait tu peux peut pourrais je veux voudrais aimerais que qu il faut bot bro maintenant alors et ok bon');
const NEGATED = /(^| )(n|ne) \S+( \S+)? (pas|plus|jamais|rien)( |$)/;

// La phrase : mots { c: mot attendu, raw: mot écrit }, sans les politesses du début et de la fin
function understand(tokens, distance) {
    // « Jonathan: samedi » : les deux-points comptent, même collés à un mot
    const split = tokens.flatMap((t) => {
        const [, before, colon, after] = /^([^:]*?)(:?)([^:]*)$/.exec(t.raw) || [];
        if (!colon || /^\d+$/.test(before)) return [t]; // 12:30
        const part = (raw) => ({ raw, n: raw.normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase() });
        return [before, ':', after].filter(Boolean).map(part);
    });
    const list = split.map((t) => {
        if (!t.n) return { c: /^:+$/.test(t.raw) ? ':' : '¤', raw: t.raw }; // ponctuation, emoji
        const near = !CANON.has(t.n) && t.n.length >= 6 && KEYWORDS.find((word) => word.length >= 6 && word[0] === t.n[0] && distance(word, t.n) <= 1);
        return { c: CANON.get(t.n) || near || t.n, raw: t.raw };
    });
    const whole = textOf(list);
    while (list.length && POLITE.has(list[0].c) && !/^qu?e? ?estce/.test(textOf(list))) list.shift();
    while (list.length && (/^(stp|svp|please|merci|¤)$/.test(list.at(-1).c) && !/\p{Extended_Pictographic}/u.test(list.at(-1).raw))) list.pop();
    return { list, whole };
}
const textOf = (list) => list.map((t) => t.c).join(' ');

// Expression régulière sur les mots attendus ; chaque groupe nommé est rendu avec les mots écrits
function match(list, pattern) {
    const found = new RegExp(pattern.source, 'd').exec(textOf(list));
    if (!found) return null;
    const groups = {};
    const text = textOf(list);
    for (const [name, range] of Object.entries(found.indices.groups || {})) {
        if (!range) continue;
        const first = text.slice(0, range[0]).split(' ').length - 1;
        groups[name] = list.slice(first, first + text.slice(range[0], range[1]).split(' ').length);
    }
    return groups;
}

// --- De qui, ou de quelle discussion ? ---------------------------------------

const EVERYONE = /^(on|tout le monde|les gens|les autres|quelqu un|quelquun|quelqu|mes contacts|tous mes contacts|tous|toutes)$/;
function targetOf(list) {
    let rest = (list || []).slice();
    while (rest.length && /^(de|du|des|d|par|chez|dans|sur|a|le|la|les|l|contact)$/.test(rest[0].c) && !EVERYONE.test(textOf(rest))) rest.shift();
    const group = rest[0]?.c === 'groupe' && rest.length > 1;
    if (group) rest.shift();
    const text = textOf(rest);
    if (!text || EVERYONE.test(text)) return { type: 'all' };
    if (/^(ici|(ce|cette|cet) (groupe|discussion|conversation|chat|contact))$/.test(text)) return { type: 'here' };
    if (/^(il|elle|ils|elles|lui)$/.test(text)) return null; // de qui ?
    const name = rest.map((t) => t.raw).join(' ').replace(/^[\s,;:"«»]+|[\s,;:.!?"«»]+$/g, '').trim();
    const names = name.split(/\s*,\s*|\s+(?:et|and|&)\s+/i).filter(Boolean);
    return name ? { type: 'name', name, names, ...(group && { kind: 'group' }) } : { type: 'all' };
}

// --- Mes données -----------------------------------------------------------

const MINE = '(?:mes donnees|tout ce que tu (?:gardes|sais|as|a|enregistres) (?:sur|de) moi|(?:l|ton|mon|toute l) (?:archive|historique))';

function findData({ list, whole }) {
    const text = textOf(list);
    if (new RegExp(`(efface|supprime|vide|oublie|delete)( .*)? ${MINE}( |$)`).test(whole)) {
        // la phrase entière doit demander tout, et rien d'autre : « de Awa », « de la semaine dernière »,
        // « sauf » ne se font pas, et tout effacer serait autre chose
        const everything = new RegExp(`^(efface|supprime|vide|oublie|delete)( moi)?( absolument)?( toutes)? ${MINE}( sur moi| du bot| tout de suite| maintenant)?$`);
        return !NEGATED.test(whole) && everything.test(text) ? { action: 'data_erase' } : { action: 'unknown' };
    }
    if (NEGATED.test(whole)) return null;
    const about = /(gardes|garde|as|enregistres|sais|retiens) (quoi |tu )?(quoi )?(comme (donnees|infos?|informations?) )?(sur|de) moi( |$)/;
    if ((/^((qu )?estce que|que|quoi|quelles?|c est quoi|montre|donne|dis|gardes|garde|sais|as)( |$)/.test(text) && about.test(text)) ||
        /^(montre|donne|voir|c est quoi|ou sont)( moi)?( toutes)? mes donnees( |$)/.test(text)) return { action: 'data_show' };

    const keep = /^(garde|garder|gardes|conserve|conserver)( moi)? (.*?)(\d+|[a-z]+) (jours?|semaines?|mois)$/.exec(text.replace(/ (maximum|max)$/, ''));
    const count = keep && (Number(keep[4]) || NUMBERS[keep[4]]);
    // rien d'autre que « mes messages », « les textes »... : la durée vaut pour tout le monde
    if (count && keep[3].split(' ').filter(Boolean).every((w) => /^(tous?|toutes|les?|la|l|mes|mon|messages|textes?|donnees|archive|historique|discussions|conversations|pendant|durant|sur|de|des)$/.test(w))) {
        return { action: 'data_keep', days: count * UNITS[keep[5]] };
    }
    return null;
}

// --- Messages modifiés -------------------------------------------------------

const SHOW = '(?:montre|donne|envoie|recupere|retrouve|cherche|voir|fais voir)(?: moi| nous)?';
const WHAT = '(?:qu estce qu?e?|que|tout ce qu?e?|ce qu?e?)';

// Une liste demandée une fois. « coupe », « active »... : un réglage, compris par lib/langage.js
function findEdited({ list, whole }, now) {
    if (NEGATED.test(whole) || !/(^| )modifie( |$)/.test(whole)) return null;
    const { period, rest } = takePeriod(list, now);
    const found = match(rest, new RegExp(`^${SHOW}(?: tous| toutes)? (?:les |des |mes )?(?:derniers )?(?:messages )?(?:qui ont ete )?modifie(?: (?<who>.+))?$`)) ||
        match(rest, new RegExp(`^(?:${SHOW} )?${WHAT} (?<who>.+?) (?:a|ont) modifie$`)) ||
        match(rest, /^(?<who>.+?) (?:a|ont) modifie quoi$/);
    if (!found) return null;
    const target = targetOf(found.who);
    return { action: 'message_edited', mode: 'once', ...(target ? { target } : { missing: 'target' }), ...(period && { period }) };
}

// --- Recherche ---------------------------------------------------------------

const SEARCH = '(?:retrouve|cherche|montre)(?: moi| nous)?';
const SAID = '(?:dit|dis|ecrit|ecris|envoyee?s?|raconte|repondu|promis|partagee?s?|demande)';
const MARK = '(?:sur|concernant|a propos (?:de |du |des |d )?|au sujet (?:de |du |des |d )?|qui parlent? (?:de |du |des |d )|:)';
const TOPIC = `(?: ${MARK.replace(/ \)/g, ')')} ?(?<topic>.+))?`;
const PLACE = '(?: (?<place>ici|(?:dans|avec|a) (?!propos).+?))?';
const KINDS = { lien: 'link', liens: 'link', photo: 'image', photos: 'image', image: 'image', images: 'image', video: 'video', videos: 'video', numero: 'number', numeros: 'number',
    vocal: 'voice', vocaux: 'voice', vocals: 'voice', audio: 'voice', audios: 'voice', document: 'document', documents: 'document', fichier: 'document', fichiers: 'document', pdf: 'document' };
const KIND = `(?<kind>messages|textes?|mots?|phrases?|trucs?|${Object.keys(KINDS).join('|')})`;
const ARTICLE = '(?:le |la |les |l |un |une |des |tous les |toutes les )?(?:derniers? |dernieres? )?';
// ces phrases-là appartiennent à d'autres fonctions
const ELSEWHERE = /(^| )(statuts?|status|story|stories|vues? uniques?|vv|son|sons|musique|chanson|supprime|modifie|efface)( |$)/;

const PATTERNS = [
    `^${WHAT} j ai ${SAID}${PLACE}${TOPIC}$`,
    `^${SEARCH} ${ARTICLE}${KIND} qu?e? j ai ${SAID}${PLACE}${TOPIC}$`,
    `^(?:${SEARCH} )?${WHAT} (?<who>.+?) (?:(?:m|nous|t|lui|leur|s) )?(?:a|ont|avait|est) ${SAID}${PLACE}${TOPIC}$`,
    `^(?:${WHAT} )?(?:m|nous) a ${SAID} (?<who>.+?)${TOPIC}$`, // « que m'a dit X »
    `^(?<who>.+?) (?:(?:m|nous) )?(?:a|ont) ${SAID} quoi${PLACE}${TOPIC}$`,
    // « une photo de chat » : n'importe laquelle, sur ce sujet. « la photo de Awa » : la sienne.
    `^${SEARCH} (?:un|une|des) (?!mots? |phrases? |trucs? |messages )${KIND} (?:de |du |des |d )(?<topic>.+)$`,
    `^(?:${SEARCH}|c est quoi|quel est|quels sont|ou est) ${ARTICLE}${KIND} qu?e? (?<who>.+?) (?:(?:m|nous|t) )?(?:a|ont|avait) ${SAID}${PLACE}${TOPIC}$`,
    `^(?:quand )?(?:estce qu?e? )?(?<who>.+?) (?:(?:m|nous) )?(?:a|ont) parle (?:de |du |des |d )(?<topic>.+)$`,
    `^${SEARCH} ${ARTICLE}(?!mots? |phrases? |trucs? )${KIND}(?: (?:de|du|d|des) (?<who>.+?))?${PLACE}${TOPIC}$`, // « le mot de passe » est un sujet
    '^(?:retrouve|cherche)(?: moi| nous)? (?!pas |plus |jamais )(?:les? mots? (?!de ))?(?<topic>.+?)(?: (?:chez|dans les messages de) (?<who>.+))?$'
];

const written = (list) => list.map((t) => t.raw).join(' ').replace(/(^|\s)(\p{L}{1,2}['’]) /giu, '$1$2').replace(/^[\s,;:"«»]+|[\s,;:.!?"«»]+$/g, '').trim();

// « le loyer cette semaine » : la période finit le sujet. « la fête de samedi » : samedi en fait partie.
function splitTopic(list, now) {
    for (let i = 1; i < list.length; i++) {
        const found = periodAt(list, i, now);
        if (!found || i + found.length !== list.length) continue;
        if (WEEKDAYS.includes(list.at(-1).c) && !/^depuis /.test(textOf(list.slice(i)))) return { topic: list };
        return { topic: list.slice(0, i), period: found.period };
    }
    return { topic: list };
}

function build(groups, extra, headPeriod, now) {
    const { topic, period } = groups.topic ? splitTopic(groups.topic, now) : {};
    let subject = topic && written(topic);
    let place = groups.place && targetOf(groups.place);
    // « sur la fête dans le groupe Famille » : la discussion peut aussi venir après le sujet
    const inside = topic && !place && match(topic, /^(?<topic>.+?) (?<place>ici|dans (?:le|ce|cette) (?:groupe|discussion)(?: .+)?)$/);
    if (inside) { subject = written(inside.topic); place = targetOf(inside.place); }
    const kind = KINDS[groups.kind?.[0].c];
    let target = groups.who || !extra.mine ? targetOf(groups.who) : undefined;
    // « les liens du groupe Famille », « de cette discussion » : une discussion, pas une personne
    if (!extra.mytho && !place && (target?.kind === 'group' || target?.type === 'here')) { place = target; target = { type: 'all' }; }
    const result = {
        action: 'archive_search', ...extra, ...(target && { target }), ...(place?.type && place.type !== 'all' && { place }),
        ...(subject && { topic: subject }), ...(kind && { kind }), ...((headPeriod || period) && { period: headPeriod || period })
    };
    if (target === null || (extra.mytho && target.type !== 'name' && target.type !== 'here')) { delete result.target; result.missing = 'target'; }
    else if (!subject && (extra.mytho || (!kind && !result.period))) result.missing = 'topic';
    return result;
}

function findSearch({ list, whole }, now) {
    // la période est cherchée avant le sujet : « sur samedi » n'est pas une date
    const mark = list.findIndex((t, i) => i > 0 && (/^(sur|concernant|:)$/.test(t.c) || (/^(propos|sujet)$/.test(t.c) && /^(a|au)$/.test(list[i - 1].c)) || (t.c === 'parle' && /^(a|ont)$/.test(list[i - 1].c))));

    if (/(^| )mytho( |$)|machine a remonter le temps/.test(whole)) {
        const found = match(list, new RegExp(`^(?:(?:lance|fais|active|ouvre|utilise|montre)(?: moi)? )?(?:le |la |un |une )?(?:detecteur|machine)(?: de| a)? (?:mytho|remonter le temps)(?: (?:(?:sur|pour|de|contre|avec) )?(?!:)(?<who>.+?)${TOPIC})?$`));
        return found ? build(found, { mytho: true }, null, now) : { action: 'unknown' };
    }
    if (ELSEWHERE.test(textOf(mark < 0 ? list : list.slice(0, mark)))) return null;
    const { period, rest } = takePeriod(list, now, (i) => mark >= 0 && i >= mark);
    for (const [i, pattern] of PATTERNS.entries()) {
        const free = i === PATTERNS.length - 1; // « cherche … » : tout ce qui suit est le sujet
        const found = match(free ? list : rest, new RegExp(pattern));
        if (found) return build(found, i < 2 ? { mine: true } : free ? { loose: true } : {}, free ? null : period, now);
    }
    return null;
}

// --- Dossier des supprimés ---------------------------------------------------

const GONE = '(?:modifie (?:ou|et) )?supprime(?: (?:ou|et) modifie)?';
function findDeleted(sentence, now) {
    // « effacé » et « supprimé » : la même chose ici
    const list = sentence.list.map((t) => (t.c === 'efface' ? { ...t, c: 'supprime' } : t));
    const whole = sentence.whole.replace(/(^| )efface(?= |$)/g, '$1supprime');
    if (NEGATED.test(whole) || !/(^| )supprime( |$)/.test(whole) || /(^| )(statuts?|status|story|stories|vues? uniques?|vv)( |$)/.test(whole)) return null;
    // deux réglages d'un coup : je n'en fais pas la moitié en silence
    if (/(^| )(messages|les) (supprime (et|ou) (les )?(messages )?modifie|modifie (et|ou) (les )?(messages )?supprime)( |$)/.test(whole) && !/^(montre|cherche|retrouve|voir|fais voir)( |$)/.test(textOf(list))) {
        return { action: 'unknown', missing: 'single' };
    }
    const { period, rest } = takePeriod(list, now);
    const make = (groups, more = {}) => {
        let place = groups.place && targetOf(groups.place);
        let target = more.mine ? undefined : targetOf(groups.who);
        if (!place && (target?.kind === 'group' || target?.type === 'here')) { place = target; target = { type: 'all' }; }
        return {
            action: 'archive_deleted', ...more, ...(target && { target }), ...(target === null && { missing: 'target' }),
            ...(place && place.type !== 'all' && { place }), ...(period && { period })
        };
    };
    const lead = `(?:${SHOW} )?`;
    const mine = match(rest, new RegExp(`^${lead}${WHAT} j ai ${GONE}${PLACE}$`));
    if (mine) return make(mine, { mine: true });
    // « récupère les messages supprimés de X » reste le réglage de .sup ; « montre » ou une période : la liste
    const verbs = period ? SHOW : '(?:montre|retrouve|cherche|voir|fais voir)(?: moi| nous)?';
    const found = match(rest, new RegExp(`^${lead}${WHAT.replace('que|', '')} (?<who>.+?) (?:(?:m|nous) )?(?:a|ont) ${GONE}${PLACE}$`)) ||
        match(rest, new RegExp(`^${lead}(?:qu estce qui|tout ce qui|ce qui) (?:a ete|est) ${GONE}${PLACE}$`)) ||
        match(rest, new RegExp(`^(?:${SHOW}|c est quoi|quels sont) (?:tous )?les messages qu?e? (?<who>.+?) (?:a|ont) ${GONE}${PLACE}$`)) ||
        match(rest, new RegExp(`^(?<who>.+?) (?:a|ont) ${GONE} quoi${PLACE}$`)) ||
        match(rest, new RegExp(`^${verbs}(?: tous| toutes)? (?:les |des )?(?:derniers )?(?:messages )?${GONE}(?: (?<who>.+))?$`)) ||
        match(rest, new RegExp(`^(?:(?:montre|ouvre|voir|fais)(?: moi)? )?(?:le )?dossier (?:des |de )?(?:messages )?${GONE}(?: (?<who>.+))?$`));
    return found && make(found);
}

function parseMemory(tokens, { distance, now }) {
    const sentence = understand(tokens, distance);
    return findData(sentence) || findDeleted(sentence, now) || findEdited(sentence, now) || findSearch(sentence, now);
}

module.exports = { parseMemory };
