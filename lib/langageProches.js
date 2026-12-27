// « Qui ne m'écrit plus ? », « mon premier message du matin ? », « qui réagit le plus à mes messages ? ». La partie de
// lib/langage.js qui comprend ces phrases. Aucune IA, aucun réseau.
//   { action: 'close_show', what }
//     quiet : qui ne m'écrit plus        first, last : à qui j'écris en premier, en dernier    firstToMe : qui m'écrit en premier
//     reactions : qui réagit le plus à mes messages    laughs : qui rit le plus à mes messages    funny : qui me fait le plus rire
const { words, tidy, textOf } = require('./mots');

const LEAD = '(?:(?:dis|montre|donne|affiche|liste)(?: moi)? )?';
const WHO = `${LEAD}(?:c est qui (?:qui )?|qui est ce qui |qui sont ceux qui |quels? (?:amis?|contacts?) |quelles? personnes? |(?:tous )?(?:ceux|les gens|les personnes|les amis|les contacts) qui |la liste de ceux qui |y a qui qui |qui )`;
const TO = `${LEAD}(?:c est )?(?:a |avec )(?:qui|quelle personne)(?: est ce que| c est que)? `;
const MOST = '(?:le plus(?: souvent)?|toujours|souvent|tout le temps|beaucoup|bcp)';
const MINE = '(?:mes|a mes|sur mes|aux|a tous mes) (?:messages|msg|textes|blagues|vannes|betises|vocaux)';
const WRITE = '(?:ecris|ecrit|ecrivent|parle|parles|parlent|envoie des messages|cause)';
const MORNING = '(?: (?:le |ce |du |au |chaque |tous les )?(?:matins?|reveil|debut de journee))';
const EVENING = '(?: (?:le |du |la |chaque )?(?:soirs?|nuits?|avant de dormir))';
const SINCE = '(?: (?:maintenant|depuis longtemps|ces temps ci|en ce moment|cette annee|ce mois|comme avant|du tout))*';
const RULES = [
    ['quiet', `^${WHO}(?:ne |n )?(?:(?:m |me )(?:${WRITE}|repond|repondent|donne de nouvelles|donnent de nouvelles|contacte|contactent) (?:plus|plus jamais|presque plus)|(?:a|ont) (?:arrete de|cesse de) m (?:ecrire|ecrit)|m (?:a|ont) (?:oublie|oubliee|lache|abandonne|zappe|ghoste|ghostee))${SINCE}$`],
    ['quiet', `^${WHO}(?:ne )?(?:donne|donnent) plus (?:de |ses |leurs )?nouvelles${SINCE}$|^${LEAD}(?:mes |les )?(?:amis|contacts|gens|personnes) (?:perdus?|oublies|disparus)(?: de vue)?$|^${LEAD}qui (?:est ce que )?j ai perdu de vue$|^${LEAD}(?:de )?qui (?:est ce que )?je n ai plus (?:de )?nouvelles$`],
    ['firstToMe', `^${WHO}m ${WRITE} (?:en premier|le premier|en premiere|le plus tot|toujours en premier)${MORNING}?$|^${WHO}(?:est )?(?:le |la )?premiere? (?:a|qui) m (?:ecrire|ecrit)${MORNING}?$|^${LEAD}(?:le |mon )?premier message (?:recu|que je recois)${MORNING}?$`],
    ['first', `^${LEAD}(?:c est (?:qui|quoi|pour qui) )?(?:mon |le |mes )?premiers? (?:message|messages|msg)(?: envoyes?| de la journee| du jour)?${MORNING}?(?: (?:c est )?(?:a|pour|est pour) qui)?$|^${TO}(?:j |je |est ce que j )${WRITE} (?:en premier|le plus tot|en premiere)${MORNING}?$|^${TO}(?:j |je )${WRITE}${MORNING}(?: en premier)?$|^${TO}(?:va|vont|j envoie|je dis) (?:mon |mes )?(?:premiers? messages?|bonjour)${MORNING}?(?: en premier)?$`],
    ['last', `^${LEAD}(?:mon |le |mes )?derniers? (?:message|messages|msg) (?:du soir|de la nuit|de la journee|avant de dormir)(?: (?:c est )?(?:a|pour) qui)?$|^${TO}(?:j |je )${WRITE} (?:le plus tard|en dernier|jusque tard|tard)${EVENING}?$|^${TO}(?:j |je )${WRITE}(?: le plus)?${EVENING}$`],
    ['reactions', `^${WHO}(?:reagit|reagis|reagissent|met des (?:reactions|coeurs)|mettent des reactions|like|aime) (?:${MOST} )?${MINE}(?: ${MOST})?$|^${WHO}(?:met|me met) ${MOST} (?:de |des )?(?:reactions|coeurs|likes)(?: ${MINE})?$`],
    ['laughs', `^${WHO}(?:rit|ris|rigole|rient|rigolent|se marre) (?:${MOST} )?(?:${MINE}|de ${MINE}|avec moi|quand j ecris)(?: ${MOST})?$|^${LEAD}(?:c est )?qui (?:est ce que )?je (?:fais|fait) ${MOST} rire$`],
    ['funny', `^${WHO}me (?:fait|fais|font) ${MOST} (?:rire|rigoler|marrer)$|^${WHO}me (?:fait|fais|font) (?:rire|rigoler|marrer) ${MOST}$|^${WHO}(?:est )?(?:le |la |mon |ma )?plus drole(?: de mes (?:amis|contacts))?$`]
].map(([what, source]) => [what, new RegExp(source)]);
const CLEAN = { plu: 'plus', plux: 'plus', reagi: 'reagit', reagie: 'reagit', mesages: 'messages', mesage: 'message', mssg: 'messages', messge: 'message', premie: 'premier', matain: 'matin', ecri: 'ecrit', ecrive: 'ecrivent' };

function parseClose(input) {
    const text = textOf(tidy(words(input)).filter(({ c }) => c !== '¤').map((word) => ({ ...word, c: CLEAN[word.c] || word.c })));
    const found = RULES.find(([, rule]) => rule.test(text));
    return found ? { action: 'close_show', what: found[0] } : null;
}

module.exports = { parseClose };
