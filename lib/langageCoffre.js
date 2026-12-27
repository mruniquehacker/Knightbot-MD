// « Garde ça dans mon coffre sous le nom recettes », « ouvre mon coffre », « sors recettes ». La partie de lib/langage.js
// qui comprend ces phrases. Aucune IA, aucun réseau.
//   { action: 'vault_put', args }   args : le nom ; missing : 'words' s'il n'est pas dit
//   { action: 'vault_list' }   { action: 'vault_get' | 'vault_drop', name }   { action: 'vault_empty' }
// vault : les noms déjà dans mon coffre. Sans le mot « coffre », « sors recettes » n'est compris que si ce nom y est.
const { words, find, written, tidy, textOf } = require('./mots');
const { normalize } = require('./nameSearch');

// « gard sa dan mon cofre »
const FAULTS = new Map(Object.entries({
    gard: 'garde', o: 'au', gardes: 'garde', guarde: 'garde', sa: 'ca', cela: 'ca', dan: 'dans', dns: 'dans', sou: 'sous', sus: 'sous', soul: 'sous', nome: 'nom', non: 'nom', mn: 'mon',
    cofre: 'coffre', cofr: 'coffre', coffr: 'coffre', coffres: 'coffre', cofres: 'coffre', koffre: 'coffre', cofffre: 'coffre', coffe: 'coffre', vault: 'coffre', my: 'mon', this: 'ca', in: 'dans', ouvr: 'ouvre', ouvres: 'ouvre', rang: 'range', suprime: 'supprime'
}));
const ASK = 'Sous quel nom je le range ?';
const VAULT = '(?:(?:mon |le |ma |ce )?(?:petit )?(?:coffre(?: fort)?|coffrefort))';
const IN = `(?:dans|au|a|en|ds|sur) ${VAULT}`;
const THING = '(?:(?:ca|cela|ceci|sa|le|la|(?:ce|cet|cette|la|le|l|mon|ma) (?:photo|image|video|vocal|audio|son|statut|message|texte|document|fichier|sticker|truc|pdf|note)(?: la| ci)?)(?: aussi| bien)?)';
const PUT = '(?:garde|garder|mets|met|mettre|range|ranger|enregistre|enregistrer|sauvegarde|sauvegarder|sauve|stocke|stocker|ajoute|ajouter|conserve|conserver|depose|cache|planque|save|keep|put)';
const CALLED = '(?:(?:sous|avec|et) (?:le |ce |pour )?(?:nom|titre|etiquette)(?: de| d| est)?|sous|nomme(?: le)?|appele|appelle(?: le| la| ca)?|comme|intitule|dans|pour|et appelle le|et nomme le|named|as)';
const GET = '(?:sors|sort|sortir|ressors|ressort|donne|donner|envoie|envoyer|montre|montrer|affiche|recupere|recuperer|prends|cherche|ouvre|ouvrir|renvoie|get|show)';
const DROP = '(?:supprime|supprimer|efface|effacer|enleve|enlever|retire|retirer|jette|jeter|vire|delete|remove)';
const ME = '(?: moi)?';
const RULES = [
    ['vault_empty', `^(?:vide|vider|efface|supprime|nettoie)(?: tout)?(?: ce qu il y a| le contenu)? ?(?:dans |de |du )?${VAULT}(?: entier| en entier)?$`],
    ['vault_put', `^${PUT}${ME}(?: ${THING})? ${IN}(?: (?:${CALLED}) (?<name>.+))?$`],
    ['vault_put', `^${PUT}${ME} ${THING} (?:sous|avec) (?:le |ce )?(?:nom|titre)(?: de)? (?<name>.+?)(?: ${IN})?$`],
    ['vault_put', `^${PUT}${ME}(?: ${THING})? ${CALLED} (?<name>.+?) ${IN}$`],
    ['vault_list', `^(?:(?:ouvre|ouvrir|montre|affiche|voir|donne|liste|regarde|open)${ME} )?(?:(?:tout |tous )?(?:le contenu|la liste|ce qu il y a|qu est ce qu il y a|il y a quoi|y a quoi|qu est ce que j ai|j ai quoi|c est quoi|quoi) )?(?:dans |de |du )?${VAULT}$`],
    ['vault_get', `^${GET}${ME} (?<name>.+?) (?:de|du|dans|from) ${VAULT}$`], ['vault_get', `^${GET}${ME} (?:de|du|dans) ${VAULT} (?<name>.+)$`],
    ['vault_drop', `^${DROP}${ME} (?<name>.+?) (?:de|du|dans|from) ${VAULT}$`]
].map(([action, source]) => [action, new RegExp(source)]);
const SHORT_GET = new RegExp(`^${GET}${ME} (?:(?:le|mon) (?:dossier|tiroir) )?(?<name>.+)$`);

// « les recettes », « mes recettes » : recettes
const nameOf = (list) => {
    while (list.length > 1 && /^(?:l|le|la|les|mon|ma|mes|un|une|de|du|des)$/.test(list[0].c)) list = list.slice(1);
    return written(list);
};

function parseVault(input, { vault = [], isReply, hasMedia } = {}) {
    // « garde ça dans mon coffre : recettes »
    const list = tidy(words(input.replace(/(coffre(?:[ -]fort)?)\s*:\s*(?=\S)/i, '$1 sous '))).filter(({ c }) => c !== '¤').map((word) => ({ ...word, c: FAULTS.get(word.c) || word.c }));
    const text = textOf(list);
    for (const [action, pattern] of RULES) {
        if (!pattern.test(text)) continue;
        const { name: said } = find(list, pattern) || {};
        const name = said && nameOf(said);
        if (action === 'vault_put') return { action, ...(name ? { args: name } : (isReply || hasMedia) && { missing: 'words', ask: ASK }) };
        if (/^(?:tout|tous|toutes)$/.test(name || '')) return { action: action === 'vault_drop' ? 'vault_empty' : 'vault_list' };
        return { action, ...(name && { name }) };
    }
    const { name: said } = find(list, SHORT_GET) || {};
    const name = said && nameOf(said);
    return name && vault.some((one) => normalize(one) === normalize(name)) ? { action: 'vault_get', name } : null;
}

module.exports = { parseVault };
