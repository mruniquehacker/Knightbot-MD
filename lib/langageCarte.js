// « Fais ma carte », « ma carte de la semaine », « ma carte 2026 en noir », « … sans mon nom ». La partie de lib/langage.js qui comprend ces phrases. Aucune IA, aucun réseau.
//   { action: 'card_make', period, names, theme }   period : null (30 derniers jours) ou comme dans lib/langageBilan.js ; voir lib/langageImage.js ; refused : une clé de REFUSALS
const { words, tidy, textOf } = require('./mots');
const { options } = require('./langageImage');
const { dayOf } = require('./compteurs');
const { periodOf, WHEN, REFUSALS: { future } } = require('./langageBilan');

const REFUSALS = {
    future,
    other: 'Je sais faire seulement ta carte à toi, pour l\'instant : « .bot fais ma carte ».'
};
const MAKE = '(?:(?:montre|donne|affiche|fais|fait|faire|envoie|cree|genere|voir|calcule|refais|sors)(?: moi)? )?';
const KIND = '(?: (?:de |du )?(?:joueur|joueuse|foot|football|footballeur|fifa|fut|jeu))?';
const MINE = new RegExp(`^${MAKE}(?:(?:ma|mes) cartes?${KIND}|(?:une |la )?carte (?:de |du )?(?:joueur|joueuse|foot|footballeur|fifa)(?: (?:de|pour) moi)?|ma note(?: de joueur| sur 100)?|(?:mes stats|mes statistiques) (?:de|du) joueur)(?: whatsapp)?(?: ${WHEN})?$`);
const OTHER = new RegExp(`^${MAKE}(?:la |une )?carte(?: (?:de joueur|de foot|fifa))? (?:de |du |d |pour )(?!sejour|visite|credit|bancaire|identite|fidelite|jeu|recharge|monde|noel|anniversaire|voeux|invitation|menu|moi)\\S+(?: \\S+)?$`);
const CLEAN = { cartes: 'cartes', karte: 'carte', cart: 'carte', kart: 'carte', joueure: 'joueur', jouer: 'joueur' };

function parseCard(input, { now = Date.now() } = {}) {
    const { list, names, theme } = options(tidy(words(input)).filter(({ c }) => c !== '¤').map((word) => ({ ...word, c: CLEAN[word.c] || word.c })));
    const text = textOf(list);
    const found = MINE.exec(text)?.groups;
    if (found) {
        const period = found.when ? periodOf(found.when, now) : null;
        return period?.from > dayOf(now) ? { action: 'card_make', refused: 'future' } : { action: 'card_make', period, names, theme };
    }
    // « donne la carte du monde » n'est pas une carte de joueur : seulement avec « fais » ou « joueur »
    return OTHER.test(text) && /^(?:fais|cree|fait|genere|calcule)|joueur|foot|fifa/.test(text) ? { action: 'card_make', refused: 'other' } : null;
}

module.exports = { parseCard, REFUSALS };
