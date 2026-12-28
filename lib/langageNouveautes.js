// « Nouveautés », « coupe les nouveautés », « annonce la mise à jour ». La partie de lib/langage.js qui comprend ces phrases. Aucune IA, aucun réseau.
//   { action: 'news_show' }       la dernière annonce
//   { action: 'news_set', on }    en recevoir, ou plus
//   { action: 'news_send' }       propriétaire du bot seulement : l'aperçu, puis l'envoi
const { words, tidy, textOf } = require('./mots');

const NEWS = 'nouveautes?';
const LAST = '(?:derniere?s? |nouvelles? )?';
const UPDATE = `(?:${LAST}(?:mises? a jour|maj)|nouvelle version|${LAST}${NEWS})`;
const EVERYONE = '(?: (?:du bot|a (?:tout le monde|tous(?: les (?:comptes|utilisateurs))?)|aux (?:comptes|utilisateurs)))*';
const THEM = `(?:(?:les |l |ces |tes )?(?:annonces?|messages?|envois?) (?:de |des |sur |d )?)?(?:les |mes |ces |tes |des |de |l )?${NEWS}(?: du bot)?`;
const SHOW = '(?:(?:montre|donne|affiche|voir|vois|dis|envoie|lis|raconte|regarde)(?: moi)? )?(?:(?:c est quoi|quelles? (?:sont|est)|(?:il )?y a(?: t il)?(?: quoi comme)?|tu as(?: quoi comme)?|as tu) )?';
const RULES = [
    [`^(?:annonce[rsz]?|(?:fais|lance|envoie|diffuse|prepare|publie) (?:l |une |la )?annonce(?: de| des| d| du| pour)?) (?:la |les |l |une )?${UPDATE}${EVERYONE}$`, { action: 'news_send' }],
    [`^(?:coupe|desactive|arrete|stoppe|stop|enleve|retire|supprime) ${THEM}$|^(?:arrete|stop) (?:de |d )(?:me |m )?(?:envoyer|montrer|annoncer) ${THEM}$`, { action: 'news_set', on: false }],
    [`^(?:je |j )?(?:ne |n )?(?:veux|voudrais) (?:plus|pas)(?: (?:recevoir|voir|avoir))? ${THEM}$|^(?:plus|stop|assez) (?:de |d |les |aux )${NEWS}$|^(?:ne |n )?(?:me |m )?(?:envoie|previens|annonce|montre)(?: moi)? (?:plus|pas)(?: jamais)? ${THEM}$`, { action: 'news_set', on: false }],
    [`^(?:active|reactive|allume|rallume|remets) ${THEM}$|^recevoir (?:encore |de nouveau |toujours )?${THEM}$|^(?:previens|avertis)(?: moi)? (?:des |quand il y a (?:des |une )?)${NEWS}(?: du bot)?$`, { action: 'news_set', on: true }],
    [`^${SHOW}(?:toutes )?(?:les |la |l |tes |ta |des |mes |une |de )?${LAST}${NEWS}(?: (?:du bot|du moment|de la semaine|recentes?))?$`, { action: 'news_show' }],
    [`^${SHOW}(?:la |ta |l )?(?:derniere (?:annonce|mise a jour|maj)|annonce des ${NEWS})(?: du bot)?$`, { action: 'news_show' }],
    ['^(?:(?:il )?y a |c est |qu est ce qu il y a |qu est ce qui est )?(?:quoi )?(?:de )?(?:neuf|nouveau) (?:dans|sur|avec|chez) (?:le |ce )?(?:bot|menu)$|^(?:qu est ce qui|ce qui) a change (?:dans|sur) (?:le |ce )?(?:bot|menu)$', { action: 'news_show' }]
].map(([source, intent]) => [new RegExp(source), intent]);
const CLEAN = { nouvaute: 'nouveaute', nouvautes: 'nouveautes', nouveautee: 'nouveaute', nouveautees: 'nouveautes', nouvote: 'nouveaute', nouvotes: 'nouveautes', nouveaut: 'nouveaute', nouveauts: 'nouveautes', anonce: 'annonce', annonse: 'annonce', arreter: 'arrete', couper: 'coupe', activer: 'active', desactiver: 'desactive' };

function parseNews(input) {
    const said = textOf(tidy(words(input)).filter(({ c }) => c !== '¤').map((word) => ({ ...word, c: CLEAN[word.c] || word.c })));
    const found = RULES.find(([rule]) => rule.test(said));
    return found ? { ...found[1] } : null;
}

module.exports = { parseNews };
