// « Fais mon bilan 2026 », « mon bilan du mois en noir », « fais mon bilan sans les noms ». La partie de lib/langage.js qui comprend
// ces phrases. Aucune IA, aucun réseau.
//   { action: 'recap_make', period: { from, to, label, title }, names, theme }   from, to : des jours, compris
//        names, theme : voir lib/langageImage.js ; refused : une clé de REFUSALS
const { words, tidy, textOf } = require('./mots');
const { options } = require('./langageImage');
const { dayOf } = require('./compteurs');

const REFUSALS = {
    other: 'Je fais seulement ton bilan à toi. Pour toi et quelqu\'un : « .bot analyse mon amitié avec Awa ».',
    future: 'Cette période n\'a pas encore commencé.'
};
const MONTHS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
const WRITTEN = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const DAY = 24 * 3600 * 1000;

const MAKE = '(?:(?:montre|donne|affiche|fais|fait|fai|faire|envoie|cree|sors|prepare|genere|calcule|voir|lance|refais)(?: moi)? )?';
const WHEN = `(?:(?:du|de|de la|pour|sur|en|l) )*(?<when>(?:l )?annee(?: \\d{4})?|cette annee|(?:l )?annee (?:derniere|passee)|an dernier|mois|ce mois(?: ci)?|mois (?:dernier|passe)|semaine|cette semaine|semaine (?:derniere|passee)|annuel|mensuel|hebdomadaire|hebdo|(?:mois de |mois d )?(?:${MONTHS.join('|')})(?: \\d{4})?|\\d{4})`;
const RECAP = new RegExp(`^${MAKE}(?:(?:mon|ma|le|un|mes|nos) )?(?:petit |grand |super |beau )?(?:bilans?|recap|recapitulatif|retrospective|resume whatsapp)(?: whatsapp| perso| personnel| complet)?(?: ${WHEN})?(?: whatsapp)?$`);
const WRAPPED = new RegExp(`^${MAKE}(?:mon |mes )?(?:wrapped|annee en images?|annee whatsapp)(?: (?<year>\\d{4}))?$`);

const CLEAN = { bilant: 'bilan', billan: 'bilan', bilans: 'bilan', blian: 'bilan', biland: 'bilan', recape: 'recap', fe: 'fais', fes: 'fais', anee: 'annee', année: 'annee', noire: 'noir' };

const whole = (year, month) => ({ from: dayOf(Date.UTC(year, month ?? 0, 1)), to: dayOf(Date.UTC(year, month === undefined ? 12 : month + 1, 1) - DAY), label: month === undefined ? String(year) : `${WRITTEN[month]} ${year}` });
function periodOf(said, now) {
    const date = new Date(now), year = date.getUTCFullYear(), month = date.getUTCMonth();
    if (!said) return whole(year);
    const digits = Number(/\d{4}/.exec(said)?.[0]);
    const named = MONTHS.findIndex((one) => said.split(' ').includes(one)); // « semaine » n'est pas « mai »
    if (named >= 0) return whole(digits || (named > month ? year - 1 : year), named);
    if (digits) return whole(digits);
    const last = /derni|passe/.test(said);
    if (/^an|annee|annuel/.test(said)) return whole(last ? year - 1 : year);
    if (/mois|mensuel/.test(said)) return last ? whole(month ? year : year - 1, (month + 11) % 12) : whole(year, month);
    const monday = now - ((date.getUTCDay() + 6) % 7) * DAY - (last ? 7 * DAY : 0);
    return { from: dayOf(monday), to: dayOf(monday + 6 * DAY), label: last ? 'la semaine dernière' : 'cette semaine', week: true };
}

function parseRecap(input, { now = Date.now() } = {}) {
    const said = tidy(words(input)).filter(({ c }) => c !== '¤').map((word) => ({ ...word, c: CLEAN[word.c] || word.c }));
    const { list, names, theme } = options(said);
    const text = textOf(list);
    if (!/(?:^| )(?:bilan|recap|recapitulatif|retrospective|wrapped|annee en images?|annee whatsapp|resume whatsapp)(?: |$)/.test(text)) return null;
    if (/^(?:fais|fait|montre|donne|cree)(?: moi)? (?:le |un )?bilan (?:de|du) (?!l |la |mois|ce|cette|annee|\d)/.test(text) && !RECAP.test(text)) return { action: 'recap_make', refused: 'other' };
    const found = (RECAP.exec(text) || WRAPPED.exec(text))?.groups;
    if (!found) return null;
    const period = periodOf(found.when || found.year, now);
    if (period.from > dayOf(now)) return { action: 'recap_make', refused: 'future' };
    return { action: 'recap_make', period, names, theme };
}

module.exports = { parseRecap, REFUSALS };
