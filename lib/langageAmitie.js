// « Analyse mon amitié avec Awa », « qui fait le plus d'efforts entre Awa et moi ? ». La partie de lib/langage.js qui comprend
// ces phrases. Aucune IA, aucun réseau.
//   { action: 'bond_show', target, names, theme }   target : { type: 'name' | 'here' } ; names, theme : voir lib/langageImage.js
//   missing: 'target' : avec qui ?
const { words, find, written, tidy, textOf } = require('./mots');
const { options } = require('./langageImage');

const MAKE = '(?:(?:analyse|note|mesure|calcule|montre|donne|fais|fait|affiche|resume|regarde|voir|decris|etudie)(?: moi)? )?';
const BOND = '(?:amitie|amities|relation|complicite|duo|lien)';
const RULES = [
    `^${MAKE}(?:(?:l |le |la )?(?:analyse|bilan|carte|image|stats|statistiques|chiffres|score|note) (?:de |d )(?:l )?)?(?:mon|ma|notre|l|la|le|une?) ?${BOND}(?: (?:avec|entre|de|a|et) (?<who>.+?))?$`,
    `^(?:c est |dis moi )?(?:qui|lequel|laquelle)(?: est ce qui)? (?:de nous deux )?(?:fait|fais|donne|met|fournit)(?: le)? plus d (?:efforts?|energie)(?: (?:entre|avec|dans mon amitie avec|dans ma relation avec) (?<who>.+?))?$`,
    `^(?:qui (?:ecrit|parle|envoie des messages|repond)|(?:c est )?qui qui (?:ecrit|parle|repond)) (?:le plus|en premier|le plus vite|le premier)(?: souvent)? (?:entre|avec) (?<who>.+?)$`,
    `^${MAKE}(?:mes |les |nos )?(?:stats|statistiques|chiffres) (?:avec|entre) (?<who>.+?)$`,
    `^${MAKE}(?:(?:la |une )?carte (?:de |d )?amitie|(?:l )?analyse (?:de |d )?amitie) (?:avec|entre|de) (?<who>.+?)$`
].map((source) => new RegExp(source));
const CLEAN = { amitier: 'amitie', amitiee: 'amitie', amiti: 'amitie', amite: 'amitie', analise: 'analyse', analize: 'analyse', analyser: 'analyse', effort: 'efforts' };

function parseBond(input) {
    const { list, names, theme } = options(tidy(words(input)).filter(({ c }) => c !== '¤').map((word) => ({ ...word, c: CLEAN[word.c] || word.c })));
    const text = textOf(list);
    if (!/(?:^| )(?:amities?|relation|complicite|duo|lien|efforts|energie|entre|stats|statistiques|chiffres|avec)(?: |$)/.test(text)) return null;
    for (const rule of RULES) {
        const found = find(list, rule);
        if (!found) continue;
        // « entre Awa et moi », « entre moi et Awa »
        let who = found.who || [];
        const at = (i) => who.at(i)?.c;
        if (at(-1) === 'moi' && at(-2) === 'et') who = who.slice(0, -2);
        else if (at(0) === 'moi' && at(1) === 'et') who = who.slice(2);
        const name = written(who);
        if (/^(?:nous|nous deux|elle|lui|ici|cette personne|ce contact)$/.test(textOf(who))) return { action: 'bond_show', target: { type: 'here' }, names, theme };
        if (!name) return { action: 'bond_show', missing: 'target', ask: 'Avec qui ? Donne un nom.', names, theme };
        return { action: 'bond_show', target: { type: 'name', name, names: [name] }, names, theme };
    }
    return null;
}

module.exports = { parseBond };
