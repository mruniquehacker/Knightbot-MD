// « Fais ma carte », « ma carte de joueur avec mon nom ». La partie de lib/langage.js qui comprend ces phrases. Aucune IA, aucun réseau.
//   { action: 'card_make', names }   names : vrai seulement si mon nom est demandé ; refused : une clé de REFUSALS
const { words, tidy, textOf } = require('./mots');

const REFUSALS = {
    other: 'Je sais faire seulement ta carte à toi, pour l\'instant : « .bot fais ma carte ».'
};
const MAKE = '(?:(?:montre|donne|affiche|fais|fait|faire|envoie|cree|genere|voir|calcule|refais|sors)(?: moi)? )?';
const KIND = '(?: (?:de |du )?(?:joueur|joueuse|foot|football|footballeur|fifa|fut|jeu))?';
const NAMES = '(?: (?<names>(?:avec|sans|en cachant|montre|cache) (?:mon |le |les |mes )?(?:nom|noms|prenom|prenoms))| anonyme)?';
const MINE = new RegExp(`^${MAKE}(?:(?:ma|mes) cartes?${KIND}|(?:une |la )?carte (?:de |du )?(?:joueur|joueuse|foot|footballeur|fifa)(?: (?:de|pour) moi)?|ma note(?: de joueur| sur 100)?|(?:mes stats|mes statistiques) (?:de|du) joueur)(?: whatsapp| de la semaine)?${NAMES}$`);
const OTHER = new RegExp(`^${MAKE}(?:la |une )?carte(?: (?:de joueur|de foot|fifa))? (?:de |du |d |pour )(?!sejour|visite|credit|bancaire|identite|fidelite|jeu|recharge|monde|noel|anniversaire|voeux|invitation|menu|moi)\\S+(?: \\S+)?$`);
const CLEAN = { cartes: 'cartes', karte: 'carte', cart: 'carte', kart: 'carte', joueure: 'joueur', jouer: 'joueur' };

function parseCard(input) {
    const list = tidy(words(input)).filter(({ c }) => c !== '¤').map((word) => ({ ...word, c: CLEAN[word.c] || word.c }));
    const text = textOf(list);
    const found = MINE.exec(text);
    if (found) return { action: 'card_make', names: /^(?:avec|montre)/.test(found.groups.names || '') };
    // « donne la carte du monde » n'est pas une carte de joueur : seulement avec « fais » ou « joueur »
    return OTHER.test(text) && /^(?:fais|cree|fait|genere|calcule)|joueur|foot|fifa/.test(text) ? { action: 'card_make', refused: 'other' } : null;
}

module.exports = { parseCard, REFUSALS };
