// « Fais mon wrapped », « mes 10 contacts », « mon top 10 des groupes », « le bilan de mes statuts de la semaine ». La partie de
// lib/langage.js qui comprend ces phrases. Aucune IA, aucun réseau.
//   { action: 'wrap_make', only, period, names, theme }   only : null (toutes les images), 'contacts', 'groups' ou 'statuses'
//        period : comme dans lib/langageBilan.js ; statuts sans période : null, les 30 derniers jours ; names, theme : lib/langageImage.js
const { words, tidy, textOf } = require('./mots');
const { options } = require('./langageImage');
const { dayOf } = require('./compteurs');
const { periodOf, WHEN, REFUSALS: { future } } = require('./langageBilan');

const REFUSALS = { future };
const MAKE = '(?:(?:montre|donne|affiche|fais|fait|faire|envoie|cree|sors|prepare|genere|calcule|voir|lance|refais|liste|dis)(?: moi)? )?(?:(?:la |une )?liste (?:de |des |du )?)?';
const A = '(?:(?:une sorte de|un genre de|un|une|le|la|les|mon|ma|mes) )*';
const END = `(?: ${WHEN})?$`;
const WRAP = '(?:wrapped|rewind|retrospective|annee en images?|annee whatsapp|(?:semaine|mois) en images?)';
const PEOPLE = '(?:contacts?|personnes?|gens|amis|proches|potes|discussions privees|conversations privees)';
const GROUPS = '(?:groupes?|groupes? whatsapp)';
// « avec lesquels j'interagis le plus », « où je parle le plus », « préférés »
const MOST = '(?: (?:(?:avec|a|dans) (?:qui|lesquels?|lesquelles)|ou|que|qui)(?: (?:je|j|on|nous))? (?:me |m )?(?:parle|parles|ecris|ecrit|interagis|interagit|echange|echanges|discute|discutes|cause|suis|est|contacte|ecrivent|parlent)(?: actifs?)?(?: ensemble)? (?:le plus|beaucoup)(?: souvent)?| (?:les plus|le plus|plus) (?:actifs?|frequents?|importants?|proches?)| (?:preferes?|favoris?|preferees?))';
const list = (what) => [
    `^${MAKE}${A}(?:top|classement) ?(?:10|dix|20|5)? (?:de |des |du |de mes |des mes |de tous mes )?${what}(?:${MOST})?${END}`,
    `^${MAKE}${A}(?:10|dix) (?:premiers |meilleurs |vrais )?${what}(?:${MOST})?${END}`,
    `^${MAKE}(?:quels sont |qui sont |c est quoi |c est qui )?(?:les|mes) (?:meilleurs )?${what}${MOST}${END}`
].map((source) => new RegExp(source));
const STATUS = '(?:mes|mon|tous mes) statuts?';
const RULES = [
    [null, new RegExp(`^${MAKE}${A}(?:whatsapp )?${WRAP}(?: (?:whatsapp|de whatsapp|complete?))?${END}`)],
    ...list(PEOPLE).map((rule) => ['contacts', rule]), ...list(GROUPS).map((rule) => ['groups', rule]),
    ['contacts', new RegExp(`^${MAKE}(?:avec |a )qui (?:est ce que )?(?:je |j )?(?:parle|ecris|interagis|echange|discute)(?: je)? le plus(?: souvent)?${END}`)],
    ['groups', new RegExp(`^${MAKE}dans quels? groupes? (?:est ce que )?(?:je |j )?(?:parle|ecris|interagis|suis)(?: je)? le plus(?: actif)?${END}`)],
    ['statuses', new RegExp(`^${MAKE}${A}(?:wrapped|bilan|recap|recapitulatif|resume|carte|stats?|statistiques?|chiffres|audience|retrospective) (?:de |du |des |sur |pour )?${STATUS}${END}`)],
    ['statuses', new RegExp(`^${MAKE}${A}(?:stats?|statistiques?|chiffres) (?:de |des |sur )?(?:les )?statuts?${END}`)],
    ['statuses', new RegExp(`^${MAKE}${STATUS}(?: ${WHEN.replace('?<when>', '?<first>')})? en (?:images?|chiffres|stats?|statistiques)${END}`)]
];
const CLEAN = { wraped: 'wrapped', wrap: 'wrapped', wrappe: 'wrapped', wraps: 'wrapped', wrapper: 'wrapped', rapped: 'wrapped', whatsap: 'whatsapp', watsapp: 'whatsapp', watsap: 'whatsapp', whatsaap: 'whatsapp', wha: 'whatsapp', contacte: 'contacts', group: 'groupe', groups: 'groupes', groupe: 'groupe', interagi: 'interagis', interagie: 'interagis', bilant: 'bilan', billan: 'bilan', anee: 'annee', top10: 'top 10', fe: 'fais', fes: 'fais' };

function parseWrapped(input, { now = Date.now() } = {}) {
    const said = tidy(words(input)).filter(({ c }) => c !== '¤').map((word) => ({ ...word, c: CLEAN[word.c] || word.c }));
    const { list: rest, names, theme } = options(said);
    const text = textOf(rest);
    for (const [only, rule] of RULES) {
        const found = rule.exec(text);
        if (!found) continue;
        const when = found.groups?.when || found.groups?.first || /\b(?:semaine|mois)(?= en images?)/.exec(text)?.[0];
        // en janvier, « mon wrapped » est celui de l'année qui vient de finir
        const wanted = when || (only === null && new Date(now).getUTCMonth() === 0 ? 'annee derniere' : null);
        const period = only === 'statuses' && !when ? null : periodOf(wanted, now);
        return period?.from > dayOf(now) ? { action: 'wrap_make', refused: 'future' } : { action: 'wrap_make', only, period, names, theme };
    }
    return null;
}

module.exports = { parseWrapped, REFUSALS };
