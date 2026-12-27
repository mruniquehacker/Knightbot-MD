// « Qui regarde le plus mes statuts ? », « qui ne regarde plus mes statuts ? ». La partie de lib/langage.js qui comprend
// ces phrases. Aucune IA, aucun réseau.
//   { action: 'fans_show', what: 'top' | 'first' | 'gone' | 'one' | 'person', target }
//        one : qui a vu un statut, celui auquel je réponds ou le dernier ; person : est-ce que Awa regarde mes statuts
//   refused : une clé de REFUSALS
const { words, find, written, tidy, textOf } = require('./mots');

const REFUSALS = {
    unseen: 'Je ne peux pas te dire qui n\'a PAS vu un statut : certains ont coupé leurs confirmations de lecture. Je peux te dire « .bot qui ne regarde plus mes statuts ? », pour ceux qui regardaient avant.'
};

const LEAD = '(?:(?:dis|montre|donne|affiche)(?: moi)? )?';
const WHO = `${LEAD}(?:c est qui (?:qui )?|qui est ce qui |y a qui qui |(?:tous )?(?:ceux|les gens|les personnes) qui |la liste de ceux qui |quelles? personnes? |qui )`;
const MINE = '(?:(?:mes|mon|ma|tous mes|les|le) )(?:derniers? )?(?:statuts?|storys)';
const LOOK = '(?:regarde(?:nt|s|r)?|mate(?:nt|r)?|voit|voient|voir|suit|suivent|visionne(?:nt)?|consulte(?:nt)?|vues?|vus?|ouvre(?:nt)?)';
const MOST = '(?:le plus|le plus souvent|tout le temps|toujours|souvent|chaque fois|a chaque fois|bcp|beaucoup|chaque jour|tous les jours)';
const RULES = [
    [`^${WHO}(?:(?:n |ne )?(?:a|ont) (?:pas|jamais|toujours pas) (?:encore )?(?:vu|regarde|ouvert)|(?:ne )?${LOOK} (?:pas|jamais)) ${MINE}$`, { refused: 'unseen' }],
    [`^${WHO}(?:ne |n )?(?:${LOOK} plus|a arrete de ${LOOK}|ont arrete de ${LOOK}|a lache|ont lache|boudent?|ignorent?)(?: du tout)? ${MINE}(?: (?:maintenant|depuis longtemps|ces temps ci))?$`, { what: 'gone' }],
    [`^${LEAD}(?:quel|quels|mes|les|des) (?:fans?|abonnes)(?: que j ai)? (?:perdus?|partis?|disparus?|qui ne ${LOOK} plus)$|^${LEAD}j ai perdu (?:quels|qui comme) fans?$`, { what: 'gone' }],
    [`^${WHO}(?:est (?:toujours )?(?:le |la )?premiere? (?:a|sur) (?:${LOOK} )?${MINE}|${LOOK} (?:toujours |souvent )?${MINE} (?:en premier|le premier|les premiers|en premiere|avant tout le monde)|${LOOK} en premier ${MINE})$`, { what: 'first' }],
    [`^${WHO}${LOOK} (?:${MOST} )?${MINE}(?: ${MOST})?$`, { what: 'top' }],
    [`^${LEAD}(?:c est qui |qui sont |quels sont |la liste de |le classement de |top )?(?:mes |mon |les |des |de mes )?(?:plus grands |plus gros |vrais |meilleurs |top |premiers |plus fideles |\\d+ )*(?:fans?|spectateurs|viewers|fideles)(?: (?:fideles|de mes statuts|sur (?:mes statuts|whatsapp)|du mois|ce mois))?$`, { what: 'top' }],
    [`^${LEAD}(?:le )?(?:classement|top) (?:de (?:ceux qui ${LOOK} )?|sur )?${MINE}$`, { what: 'top' }],
    [`^${LEAD}(?:mon |ma )?(?:plus grande? |plus gros |plus grosse |numero 1 des |premiere? )fans?$`, { what: 'top' }],
    [`^${WHO}(?:a|ont) (?:deja )?(?:vu|regarde|ouvert|mate) (?:(?:mon|mes|ma|ce|cet) (?:dernier |derniere |derniers |avant dernier )?statuts?)(?: la| ci)?$`, { what: 'one' }],
    [`^${LEAD}(?:combien (?:de |d )?(?:vues?|gens|personnes|monde)(?: (?:ont|a) (?:vu|regarde))?|j ai (?:combien de|cb de) vues|les vues|nombre de vues)(?: (?:sur|de|a|pour))? ?(?:(?:mon|ma|ce|le) (?:dernier |derniere )?statut)s?(?: la| ci)?$`, { what: 'one' }]
].map(([source, found]) => [new RegExp(source), found]);
const ONE_PERSON = new RegExp(`^(?:est ce que |est ce qu |dis moi si |c est vrai que )?(?<who>.+?) (?:${LOOK}|a (?:vu|regarde))(?: t (?:il|elle))?(?: encore| toujours| souvent| bien)? ${MINE}$`);
const NOT_WHO = /^(?:qui|que|quoi|ne|n|je|tu|on|il|elle|ils|elles|quand|si|tout|personne|quelqu|pourquoi|comment|combien|arrete|active|desactive|enregistre|montre|donne|envoie|recupere|publie|republie|a|les|gens|ceux|le|la|mes|mon|plus)$/;

function parseFans(input) {
    const list = tidy(words(input)).filter(({ c }) => c !== '¤').map((word) => ({ ...word, c: /^(?:stories|storys|statu|status)$/.test(word.c) ? 'statuts' : word.c === 'plu' ? 'plus' : /^(?:fan|fanes)$/.test(word.c) ? 'fans' : word.c }));
    const text = textOf(list);
    if (!/(?:^| )(?:statuts?|fans?|viewers|spectateurs|fideles)(?: |$)/.test(text)) return null;
    for (const [pattern, found] of RULES) if (pattern.test(text)) return { action: 'fans_show', ...found };
    const { who } = find(list, ONE_PERSON) || {};
    if (!who || who.length > 4 || who.some(({ c }) => NOT_WHO.test(c))) return null;
    const name = written(who);
    return { action: 'fans_show', what: 'person', target: { type: 'name', name, names: [name] } };
}

module.exports = { parseFans, REFUSALS };
