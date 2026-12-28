// Ce qui se dit de la même façon pour toutes les images du « miroir » : « en noir », « sans les noms ». Retiré de la phrase, où que
// ce soit, avant de chercher le reste.
//   options(liste) -> { list, names, theme }   names : faux si les noms doivent être cachés ; theme : 'clair' ou 'sombre'
const { textOf } = require('./mots');

const NAME = '(?:(?:les |mes |nos |des |mon |le |tous les |les vrais )?(?:noms?|prenoms?))';
const LOOK = '(?:(?:en|version|mode|fond|theme|couleur|en mode|en version|en theme|sur fond|avec un fond|avec le fond|avec fond|sur un fond)(?: mode| fond| theme| version| couleur)?)';
const HIDDEN = new RegExp(`^(?:(?:en )?(?:sans|cache|cachant|masque|masquant|en enlevant|enleve) (?:afficher |montrer |ecrire )?${NAME}|(?:avec )?${NAME} (?:caches?|masques?|floutes?)|(?:en )?(?:anonyme|incognito))$`);
const SHOWN = new RegExp(`^(?:avec|montre|affiche|en montrant|en affichant|en ecrivant|sans cacher|sans masquer) ${NAME}(?: dessus)?$`);
const DARK = new RegExp(`^${LOOK} (?:tout )?(?:noire?|sombre|nuit|dark|black|foncee?)$`);
const LIGHT = new RegExp(`^${LOOK} (?:tout )?(?:blanc|blanche|claire?|jour|light|white)$`);

function options(list) {
    let names = true, theme = 'clair';
    let rest = [...list];
    for (let at = 0; at < rest.length; at++) {
        for (let size = Math.min(6, rest.length - at); size > 0; size--) {
            const said = textOf(rest.slice(at, at + size));
            const found = HIDDEN.test(said) ? () => { names = false; } : SHOWN.test(said) ? () => { names = true; }
                : DARK.test(said) ? () => { theme = 'sombre'; } : LIGHT.test(said) ? () => { theme = 'clair'; } : null;
            if (!found) continue;
            found();
            rest.splice(at, size);
            // « en noir et sans les noms »
            if (rest[at]?.c === 'et' && at + 1 < rest.length) rest.splice(at, 1);
            else if (at === rest.length && rest.at(-1)?.c === 'et') rest.pop();
            at--;
            break;
        }
    }
    return { list: rest, names, theme };
}

module.exports = { options };
