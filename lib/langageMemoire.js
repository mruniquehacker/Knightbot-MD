// La partie de lib/langage.js qui comprend les phrases sur la mémoire du bot (lot 1).
// Comme lui : des mots-clés, aucune IA, aucun réseau. Reçoit les mots déjà découpés et renvoie une
// intention, ou null : la phrase suit alors son chemin habituel.
//
//   { action: 'data_show' }                  « qu'est-ce que tu gardes sur moi ? »
//   { action: 'data_erase' }                 « efface toutes mes données »
//   { action: 'data_keep', days }            « garde mes messages 30 jours » (days : ce qui est demandé)

const words = (list) => new Set(list.split(' '));

// Mots mal écrits -> mot attendu. Seulement pour comprendre la structure : les noms gardent leur écriture.
const KEYWORDS = 'efface supprime modifie donnees messages gardes conserve retrouve cherche archive historique'.split(' ');
const VARIANTS = {
    efface: 'effacer effaces effacez', supprime: 'supprimer supprimes supprimez', donnees: 'donnee data datas',
    messages: 'message msg msgs', gardes: 'gardestu conserves conservestu stockes stockestu', archive: 'archives'
};
const CANON = new Map(KEYWORDS.map((word) => [word, word]));
for (const [word, list] of Object.entries(VARIANTS)) for (const variant of list.split(' ')) CANON.set(variant, word);

const NUMBERS = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, dix: 10, quinze: 15, trente: 30 };
const UNITS = { jour: 1, jours: 1, semaine: 7, semaines: 7, mois: 30 };
const POLITE = words('stp svp please merci s il te plait tu peux peut pourrais je veux voudrais aimerais que qu il faut bot bro maintenant alors et ok bon');

const NEGATED = /(^| )(n|ne) \S+( \S+)? (pas|plus|jamais|rien)( |$)/;

function understand(tokens, { distance }) {
    const list = tokens.map((t) => {
        if (!t.n) return /^:+$/.test(t.raw) ? ':' : '¤'; // ponctuation, emoji
        if (CANON.has(t.n)) return CANON.get(t.n);
        const near = t.n.length >= 6 && KEYWORDS.find((word) => word.length >= 6 && word[0] === t.n[0] && distance(word, t.n) <= 1);
        return near || t.n;
    });
    let start = 0;
    while (start < list.length && POLITE.has(list[start]) && !/^qu?e? ?estce/.test(list.slice(start).join(' '))) start++;
    return { list, start, text: list.slice(start).join(' '), whole: list.join(' ') };
}

// --- Mes données -----------------------------------------------------------

const MINE = /(^| )(mes donnees|tout ce que tu (gardes|garde|sais|as|a|enregistres) (sur|de) moi|(l|ton|mon|toute l) (archive|historique))( |$)/;
const PARTIAL = /(^| )(sauf|excepte|hormis|avant|depuis|pour|chez|avec)( |$)/;

function findData({ text, whole }) {
    if (/^(efface|supprime|vide|oublie|delete)( moi)? /.test(text) && MINE.test(text)) {
        // une partie seulement : je ne sais pas le faire, et tout effacer serait autre chose
        return NEGATED.test(whole) || PARTIAL.test(text) ? { action: 'unknown' } : { action: 'data_erase' };
    }
    if (NEGATED.test(whole)) return null;
    const about = /(gardes|garde|as|enregistres|sais|retiens) (quoi |tu )?(quoi )?(comme (donnees|infos?|informations?) )?(sur|de) moi( |$)/;
    if ((/^((qu )?estce que|que|quoi|quelles?|c est quoi|montre|donne|liste|dis|gardes|garde)( |$)/.test(text) && about.test(text)) ||
        /^(montre|donne|liste|voir|c est quoi|ou sont)( moi)?( toutes)? mes donnees( |$)/.test(text)) return { action: 'data_show' };

    const keep = /^(garde|garder|gardes|conserve|conserver)( moi)? (.*?)(\d+|[a-z]+) (jours?|semaines?|mois)$/.exec(text.replace(/( maximum| max| stp| svp| merci)+$/, ''));
    const count = keep && (Number(keep[4]) || NUMBERS[keep[4]]);
    // rien d'autre que « mes messages », « les textes »... : la durée vaut pour tout le monde
    if (count && keep[3].split(' ').filter(Boolean).every((w) => /^(tous?|toutes|les?|la|l|mes|mon|messages|textes?|donnees|archive|historique|discussions|conversations|pendant|durant|sur|de|des)$/.test(w))) {
        return { action: 'data_keep', days: count * UNITS[keep[5]] };
    }
    return null;
}

function parseMemory(tokens, tools) {
    const sentence = understand(tokens, tools);
    return findData(sentence);
}

module.exports = { parseMemory };
