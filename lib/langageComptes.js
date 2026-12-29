// « Déconnecte Awa et Paul », « déconnecte tout le monde sauf Awa », « reconnecte Paul », « qui est connecté au bot ».
// La partie de lib/langage.js qui comprend ces phrases. Aucune IA, aucun réseau. Qui est qui : lib/comptes.js.
//   { action: 'command', name: 'unpair' | 'pair', args, who }   who : les noms dits, à connaître pour « bot » sans le point
//   { action: 'command', name: 'comptes', args: '' }
const { words, find, written, tidy, textOf } = require('./mots');

const LEAD = '(?:(?:stp|svp|bon|ok) )?(?:(?:est ce que )?(?:tu peux|peux tu|tu pourrais|je veux|je voudrais|il faut|faut)(?: que tu)? )?';
const CUT = '(?:deconnecte[rsz]?|deconecte[rsz]?|debranche[rsz]?|delie[rsz]?|unpair|disconnect|unlink)';
const STOP = '(?:coupe[rsz]?|retire[rsz]?|enleve[rsz]?|vire[rsz]?|sors|supprime[rsz]?|arrete[rsz]?|desactive[rsz]?|eteins|stoppe[rsz]?)';
const JOIN = '(?:reconnecte[rsz]?|reconecte[rsz]?|rebranche[rsz]?|connecte[rsz]?|conecte[rsz]?|relie[rsz]?|branche[rsz]?|jumelle[rsz]?|pair|reconnect|connect)';
const BOT = '(?:(?:du|au|sur le|avec le|from the) bot)';
const PEOPLE = '(?:comptes?|utilisateurs?|testeurs?|abonnes|personnes?|gens|monde|numeros?)';
const ON = '(?:(?:connectee?s?|reliee?s?|branchee?s?|liee?s?|coupee?s?|deconnectee?s?|actifs?|utilisent|utilise)(?: (?:le|ton|mon) bot)?)';
const RULES = [
    [`^${LEAD}${CUT}(?: moi)? (?<who>.+?)(?: ${BOT})?$`, 'unpair'],
    [`^${LEAD}${STOP}(?: moi)? (?<who>.+?) (?:du bot|du serveur)$`, 'unpair'],
    [`^${LEAD}${STOP}(?: moi)? (?:le bot|l acces|le compte|l acces au bot) (?:de|d|du|pour|a|chez|sur) (?<who>.+)$`, 'unpair'],
    [`^${LEAD}${JOIN}(?: moi)? (?<who>.+?)(?: ${BOT})?$`, 'pair'],
    [`^${LEAD}(?:(?:remets|rallume|reactive|installe) le bot|(?:remets|redonne) l acces(?: au bot)?) (?:a|de|d|du|pour|chez|sur) (?<who>.+)$`, 'pair'],
    [`^(?:(?:montre|liste|affiche|donne|voir|envoie)(?: moi)? )?(?:(?:la )?liste (?:de |des |d )(?:les |tous les )?|tous les |les |mes )(?:${PEOPLE}(?: (?:qui sont )?${ON}| ${BOT})+|comptes|utilisateurs|testeurs)$`, 'comptes'],
    [`^(?:(?:montre|liste|affiche|dis)(?: moi)? )?qui (?:est|sont|c est qui est)(?: tous)? (?:connectee?s?|reliee?s?|branchee?s?)(?: (?:${BOT}|en ce moment|maintenant|actuellement))*$`, 'comptes'],
    [`^(?:(?:montre|dis)(?: moi)? )?qui (?:(?:utilise|a) (?:le|ton|mon) bot|se sert (?:du|de ton|de mon) bot)(?: en ce moment| maintenant)?$`, 'comptes'],
    [`^combien (?:de |d )?${PEOPLE} (?:a|utilise) (?:le|ton|mon) bot$`, 'comptes'], [`^(?:who (?:is connected|uses the bot)|(?:list|show)(?: me)? the accounts)$`, 'comptes'],
    [`^combien (?:de |d )?${PEOPLE} (?:sont |est |y a |il y a )?(?:${ON}|${BOT}|ont le bot)(?: (?:${BOT}|en ce moment|maintenant))*$`, 'comptes']
].map(([source, name]) => [new RegExp(source), name]);

// Pas des personnes : le bot lui-même, un réglage, une chose, un groupe
const THING = /^(?:toi|moi|toi meme|bot|le bot|ton|ta|tes|ca|cela|ici|lui|elle|ce|cet|cette|ces|celui|ceux|la (?:signature|reponse|surveillance)|(?:le|la|les|l|mes|mon|ma|des|un|une) (?:rappels?|rapports?|alertes?|notifications?|reponses?|appels?|statuts?|messages?|signature|groupes?|mentions?|flammes?|radars?|anti\w*|bienvenue|mode|liens?|vues?|nouveautes|annonces?|points?|wifi|internet|television|tele))(?: |$)|(?:^| )(?:groupe|discussion|chat|wifi|internet)(?: |$)/;
const EVERYONE = /^(?:tout|tous|toutes|all|everyone|everybody|les autres|les (?:comptes|utilisateurs|testeurs|clients|gens|numeros))(?: |$)/;

function parseAccounts(input) {
    const list = tidy(words(input));
    for (const [rule, name] of RULES) {
        const found = find(list, rule);
        if (!found) continue;
        if (name === 'comptes') return { action: 'command', name, args: '' };
        const said = textOf(found.who), args = written(found.who).replace(/^(?:(?:le|ce|la|les|ces)\s+)?(?:(?:num[ée]ros?|comptes?)\s+)?(?=\+?\d)/iu, '');
        if (!args || THING.test(said) || /[?:]/.test(args)) return null;
        // sans numéro ni « tout le monde » : des noms, qu'il faut connaître. Après « sauf », aussi.
        const named = EVERYONE.test(said) ? (/ (?:sauf|excepte|hormis|a part) (.+)$/.exec(said) || [])[1] : /\p{L}/u.test(said) ? args : null;
        return { action: 'command', name, args, ...(named && !/^moi$/.test(named) && { who: [named] }) };
    }
    return null;
}

module.exports = { parseAccounts };
