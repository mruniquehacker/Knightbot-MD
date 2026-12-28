// « Mes flammes », « active les flammes avec Awa ». La partie de lib/langage.js qui comprend ces phrases. Aucune IA, aucun réseau.
//   { action: 'flames_show', target?, names, theme }   mes flammes ; ou celle avec quelqu'un ; names, theme : voir lib/langageImage.js
//   { action: 'flames_set', on, target? }     le rappel du soir : pour toutes, ou pour une seule personne
//   target : { type: 'name' | 'here' }
const { words, find, written, tidy, textOf } = require('./mots');
const { options } = require('./langageImage');

const FLAME = '(?:flammes?|streaks?|snapstreaks?)';
const MY = '(?:(?:toutes )?(?:mes|ma|les|la|l|des|une?|nos|notre) )?';
const WHO = '(?: (?:avec|de|d|entre|pour|chez) (?<who>.+?))?';
const REMIND = '(?:(?:le |les |mes |des |un )?(?:rappels?|alertes?|notifications?) (?:du soir )?(?:de |d |des |du |pour |sur )?)?';
const RULES = [
    [`^(?:(?:ne |n )?(?:me |m )?(?:previens|avertis|alerte|rappelle|parle)(?: moi)? (?:plus|pas)(?: jamais)?(?: (?:pour|de|des|quand|sur))? ?${MY}${FLAME}(?: (?:va|vont) .+?)?${WHO})$`, { on: false }],
    [`^(?:coupe|desactive|arrete|stoppe|enleve|retire|eteins|supprime|stop) ${REMIND}${MY}${FLAME}${WHO}$`, { on: false }],
    [`^(?:active|allume|lance|mets|demarre|surveille|garde|suis|protege|reactive|remets) ${REMIND}${MY}${FLAME}(?: actives?)?${WHO}$`, { on: true }],
    [`^(?:previens|avertis|alerte|rappelle)(?: moi)? (?:quand |si |avant que |le soir (?:quand |si )|pour |de )${MY}${FLAME}(?: (?:va|vont|risque|risquent|est|sont|s|meurt|meurent|en danger).*?)?(?: avec (?<who>.+?)(?: (?:va|vont|risque) .+)?)?$`, { on: true }],
    [`^(?:(?:montre|donne|affiche|voir|dis|envoie|regarde|liste)(?: moi)? )?(?:(?:ou en (?:est|sont)|combien (?:de jours )?(?:de|d|a|dure)|c est quoi|quelles? (?:sont|est)|j ai (?:combien de|quelles)|la liste de|le classement de|l etat de) )?${MY}${FLAME}(?: (?:en cours|actuelles?|whatsapp|du moment|j ai|ai je|en danger))?${WHO}$`, null]
].map(([source, set]) => [new RegExp(source), set]);
const CLEAN = { flame: 'flammes', flames: 'flammes', flamme: 'flammes', flammme: 'flammes', flammmes: 'flammes', previen: 'previens', previent: 'previens', prevenir: 'previens', activer: 'active', activez: 'active', couper: 'coupe', arreter: 'arrete', desactiver: 'desactive' };

function parseFlames(input) {
    const { list, names, theme } = options(tidy(words(input)).filter(({ c }) => c !== '¤').map((word) => ({ ...word, c: CLEAN[word.c] || word.c })));
    if (!list.some(({ c }) => new RegExp(`^${FLAME}$`).test(c))) return null;
    for (const [rule, set] of RULES) {
        const found = find(list, rule);
        if (!found) continue;
        let who = found.who || [];
        if (who.at(-1)?.c === 'moi' && who.at(-2)?.c === 'et') who = who.slice(0, -2);
        const said = textOf(who), name = written(who);
        const target = !who.length || /^(?:tout le monde|tous|toutes|mes (?:amis|contacts))$/.test(said) ? {}
            : { target: /^(?:lui|elle|nous|ici|cette personne|ce contact)$/.test(said) ? { type: 'here' } : { type: 'name', name, names: [name] } };
        return set ? { action: 'flames_set', ...set, ...target } : { action: 'flames_show', ...target, names, theme };
    }
    return null;
}

module.exports = { parseFlames };
