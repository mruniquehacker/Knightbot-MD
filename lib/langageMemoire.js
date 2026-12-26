// La partie de lib/langage.js qui comprend les phrases sur la mémoire du bot (lot 1).
// Comme lui : des mots-clés, aucune IA, aucun réseau. Reçoit les mots déjà découpés et renvoie une
// intention, ou null : la phrase suit alors son chemin habituel.
//
//   { action: 'data_show' }                  « qu'est-ce que tu gardes sur moi ? »
//   { action: 'data_erase' }                 « efface toutes mes données »
//   { action: 'data_keep', days }            « garde mes messages 30 jours » (days : ce qui est demandé)
//   { action: 'message_edited', mode: 'once', target, period }   « montre-moi les messages modifiés de X »
//
// target : comme dans lib/langage.js. period : { from, to, label } (lib/periode.js), absente si non dite.
const { takePeriod } = require('./periode');

const words = (list) => new Set(list.split(' '));

// Mots mal écrits -> mot attendu. Seulement pour comprendre la structure : les noms gardent leur écriture.
const KEYWORDS = 'efface supprime modifie donnees messages gardes conserve retrouve cherche archive historique montre'.split(' ');
const VARIANTS = {
    efface: 'effacer effaces effacez effacee effacees', supprime: 'supprimer supprimes supprimez supprimee supprimees',
    modifie: 'modifier modifiees edite edites editee editees', donnees: 'donnee data datas',
    messages: 'message msg msgs', gardes: 'gardestu conserves conservestu stockes stockestu', archive: 'archives',
    montre: 'montrer montres affiche afficher affiches liste lister'
};
const CANON = new Map(KEYWORDS.map((word) => [word, word]));
for (const [word, list] of Object.entries(VARIANTS)) for (const variant of list.split(' ')) CANON.set(variant, word);

const NUMBERS = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, dix: 10, quinze: 15, trente: 30 };
const UNITS = { jour: 1, jours: 1, semaine: 7, semaines: 7, mois: 30 };
const POLITE = words('stp svp please merci s il te plait tu peux peut pourrais je veux voudrais aimerais que qu il faut bot bro maintenant alors et ok bon');
const NEGATED = /(^| )(n|ne) \S+( \S+)? (pas|plus|jamais|rien)( |$)/;

// La phrase : mots { c: mot attendu, raw: mot écrit }, sans les politesses du début et de la fin
function understand(tokens, distance) {
    const list = tokens.map((t) => {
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

const MINE = /(^| )(mes donnees|tout ce que tu (gardes|garde|sais|as|a|enregistres) (sur|de) moi|(l|ton|mon|toute l) (archive|historique))( |$)/;
const PARTIAL = /(^| )(sauf|excepte|hormis|avant|depuis|pour|chez|avec)( |$)/;

function findData({ list, whole }) {
    const text = textOf(list);
    if (/^(efface|supprime|vide|oublie|delete)( moi)? /.test(text) && MINE.test(text)) {
        // une partie seulement : je ne sais pas le faire, et tout effacer serait autre chose
        return NEGATED.test(whole) || PARTIAL.test(text) ? { action: 'unknown' } : { action: 'data_erase' };
    }
    if (NEGATED.test(whole)) return null;
    const about = /(gardes|garde|as|enregistres|sais|retiens) (quoi |tu )?(quoi )?(comme (donnees|infos?|informations?) )?(sur|de) moi( |$)/;
    if ((/^((qu )?estce que|que|quoi|quelles?|c est quoi|montre|donne|dis|gardes|garde)( |$)/.test(text) && about.test(text)) ||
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

function parseMemory(tokens, { distance, now }) {
    const sentence = understand(tokens, distance);
    return findData(sentence) || findEdited(sentence, now);
}

module.exports = { parseMemory };
