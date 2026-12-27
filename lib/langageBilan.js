// « Fais mon bilan 2026 », « mon bilan du mois avec les noms », « garde le style 2 ». La partie de lib/langage.js qui comprend
// ces phrases. Aucune IA, aucun réseau.
//   { action: 'recap_make', period: { from, to, label, title }, names, style }   from, to : des jours, compris
//        names : vrai seulement si les noms sont demandés ; style : 1 à 3, 'all' (les trois), ou absent (celui que j'ai gardé)
//   { action: 'recap_style', style }   refused : une clé de REFUSALS
const { words, tidy, textOf } = require('./mots');
const { dayOf } = require('./compteurs');

const REFUSALS = {
    other: 'Je fais seulement ton bilan à toi. Pour toi et quelqu\'un : « .bot analyse mon amitié avec Awa ».',
    future: 'Cette période n\'a pas encore commencé.',
    style: 'Il y a 3 styles : 1, 2 et 3. Pour les voir : « .bot montre-moi les 3 styles de bilan ».'
};
const MONTHS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
const WRITTEN = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const DAY = 24 * 3600 * 1000;

const MAKE = '(?:(?:montre|donne|affiche|fais|fait|fai|faire|envoie|cree|sors|prepare|genere|calcule|voir|lance|refais)(?: moi)? )?';
const WHEN = `(?:(?:du|de|de la|pour|sur|en|l) )*(?<when>(?:l )?annee(?: \\d{4})?|cette annee|(?:l )?annee (?:derniere|passee)|an dernier|mois|ce mois(?: ci)?|mois (?:dernier|passe)|semaine|cette semaine|semaine (?:derniere|passee)|annuel|mensuel|hebdomadaire|hebdo|(?:mois de |mois d )?(?:${MONTHS.join('|')})(?: \\d{4})?|\\d{4})`;
const NAMES = '(?<names>(?:avec|sans|en cachant|cache|masque|montre) (?:les |des |tous les )?(?:noms|prenoms))';
const STYLE = '(?:(?:avec |en |dans |au )?(?:le |les |mes |tous les )?(?:style (?<style>\\d+)|(?<all>(?:3|trois|tous les|differents) styles|styles)))';
const RECAP = new RegExp(`^${MAKE}(?:(?:3|trois|les 3|les trois|tous les) styles (?:de |du |pour )?)?(?:(?:mon|ma|le|un|mes|nos) )?(?:petit |grand |super |beau )?(?:bilans?|recap|recapitulatif|retrospective|resume whatsapp)(?: whatsapp| perso| personnel| complet)?(?: ${WHEN})?(?: whatsapp)?(?: ${NAMES})?(?: ${STYLE})?(?: ${NAMES.replace('<names>', '<names2>')})?$`);
const WRAPPED = new RegExp(`^${MAKE}(?:mon |mes )?(?:wrapped|annee en images?|annee whatsapp)(?: (?<year>\\d{4}))?$`);
const KEEP = /^(?:(?:garde|choisis|prends|utilise|mets|retiens|je prefere|je choisis|je prends|j aime|je garde|change pour)(?: moi)? )(?:le )?style (?<style>\d+)(?: (?:pour|de|du)(?: mes| mon| les| le)? bilans?)?$/;
const ALL = /(?:^| )(?:(?:les |mes )?(?:3|trois)|les|tous les) styles(?: |$)/;

const CLEAN = { bilant: 'bilan', billan: 'bilan', bilans: 'bilan', blian: 'bilan', biland: 'bilan', recape: 'recap', fe: 'fais', fes: 'fais', anee: 'annee', année: 'annee', prenom: 'prenoms', nom: 'noms', stile: 'style', styl: 'style' };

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
    const list = tidy(words(input)).filter(({ c }) => c !== '¤').map((word) => ({ ...word, c: CLEAN[word.c] || word.c }));
    const text = textOf(list);
    const kept = KEEP.exec(text);
    if (kept) return ['1', '2', '3'].includes(kept.groups.style) ? { action: 'recap_style', style: Number(kept.groups.style) } : { action: 'recap_style', refused: 'style' };
    if (!/(?:^| )(?:bilan|recap|recapitulatif|retrospective|wrapped|annee en images?|annee whatsapp|resume whatsapp)(?: |$)/.test(text)) return null;
    if (/^(?:fais|fait|montre|donne|cree)(?: moi)? (?:le |un )?bilan (?:de|du) (?!l |la |mois|ce|cette|annee|\d)/.test(text) && !RECAP.test(text)) return { action: 'recap_make', refused: 'other' };
    const found = (RECAP.exec(text) || WRAPPED.exec(text))?.groups;
    if (!found) return null;
    const period = periodOf(found.when || found.year, now);
    if (period.from > dayOf(now)) return { action: 'recap_make', refused: 'future' };
    const style = found.style ? Number(found.style) : ALL.test(text) || found.all ? 'all' : undefined;
    if (found.style && !(style >= 1 && style <= 3)) return { action: 'recap_make', refused: 'style' };
    const names = /^(?:avec|montre)/.test(found.names || found.names2 || '');
    return { action: 'recap_make', period, names, ...(style && { style }) };
}

module.exports = { parseRecap, REFUSALS };
