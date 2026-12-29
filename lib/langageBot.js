// « bot » sans le point, au tout début d'un message : comme « .bot », mais seulement si la suite est clairement une demande.
// Sinon rien du tout : ni réponse, ni proposition. Dans le doute, rien : « .bot » reste là pour insister.
//   restOf(texte)            ce qui suit « bot », ou null si le premier mot n'est pas « bot »
//   isDemand(suite, options) options : celles de understand() (lib/langageProche.js), knows(nom) : ce nom est-il dans mon carnet ?
//                            forbidden(intention) : réservé à quelqu'un d'autre, donc rien
const { understand, nearest, sameDeed, isActing } = require('./langageProche');
const { rubriqueIn } = require('./menu');

const FIRST = /^\s*bot(?![\p{L}\p{N}_’'-])[\s,:;!.…]*/iu;
const restOf = (text) => { const found = FIRST.exec(text || ''); return found && text.slice(found[0].length).trim(); };

const plain = (text) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[’']/g, '\'').replace(/\s+/g, ' ').trim();
// Sans la ponctuation de la fin, lue une seule fois depuis la fin
function bare(text) {
    let end = text.length;
    while (end && !/\w/.test(text[end - 1])) end--;
    return text.slice(0, end);
}
const LONGEST = 300;
const ALONE = /^(?:menu|wrapped|nouveautes?|aide|help|ping|redemarre|restart)\W*$/;
// Une demande commence par un verbe qui commande, une politesse, une question précise ou « mon, ma, mes »
const ASKS = new RegExp(`^(?:(?:stp|svp|please|s'il te plait|vas y|allez|bon|ok|hey|salut),? )*(?:${[
    '(?:est ce que )?(?:tu peux|tu pourrais|peux[- ]tu|pourrais[- ]tu)', 'je (?:veux|voudrais|souhaite|cherche)', 'j\'(?:aimerais|ai besoin)', 'il me faut', '(?:ne |n\')(?:me |m\'|garde|laisse|reagis|reponds|enregistre|previens)',
    'joue|mets|met|lance|passe|balance|envoie|envoi|envoye|donne|montre|affiche|liste|fais|fait|fai|cree|genere|dessine|imagine|transforme|convertis|change|modifie|renomme|remplace',
    'telecharge|recupere|recup|sauvegarde|garde|range|sors|ouvre|vide|publie|poste|partage|republie|reposte|repartage|programme|demande|supprime|efface|enleve|retire|annule|bloque|debloque|exclus|vire|bannis|debannis|ajoute',
    'accepte|refuse|autorise|interdis|ignore|enregistre|reactive|active|desactive|coupe|arrete|stoppe|allume|eteins|ferme|reouvre|rouvre|promeus|nomme|destitue|avertis|rappelle|previens|surveille|protege|cherche|trouve|retrouve|dis|traduis|lis|ecris|resume|analyse|calcule|compte|note|mesure',
    'mentionne|tague|taggue|identifie|appelle|refais|recommence|continue|redemarre|relie|delie|deconnecte|reconnecte|connecte|debranche|rebranche|souhaite|accueille|reponds|epingle|utilise|floute|coupe|agrandis|signe|regle|remets|oublie|explique|teste?|decris|verifie|regarde',
    'play|download|send|delete|show|make|translate|block|unblock|search|find|stop|open|close|menu|sticker(?: (?:avec|de|carre))?',
    'qui |quels? |quelles? |combien |avec qui |a qui |quand |c\'est quoi (?:le|la|les|mon|ma|mes) |qu\'est ce que (?:j|tu (?:sais|gardes))|ou en ',
    '(?:mon|ma|mes) '
].join('|')})`);
const NOUN_FIRST = /^(?:sticker|menu|mon|ma|mes|qui|quels?|quelles?|combien|avec qui|a qui|quand|qu'est|ou en)\b/;
// Parler du bot : « joue mal », « envoie trop de messages », « qui publie tout seul »
const TALK = [
    /^\S+ (?:mal|mieux|moins|bien|toujours|jamais|souvent|rarement|parfois|encore|deja|meme|comme|n'importe|pas|plus|rien|vraiment|carrement|grave|lentement|vite|partout|aussi|quand meme|au|aux|avec (?:mes|ses|les|tes) nerfs|trop (?:bien|mal|fort|vite|longtemps|souvent|lentement|peu|de|d')|super (?:bien|mal|vite)|tres|tout (?:seul|le temps)|tout le temps)(?![\p{L}])/u,
    /(?:^| )(?:tout le temps|tout seul|toute seule|sans (?:raison|prevenir|arret|cesse|demander)|n'importe (?:quoi|comment|quand|ou)|a ma place|pour rien|en retard|pendant que je (?:dors|mange|travaille)|(?<!^)c'est|etait|etaient|est|sont|mdr+|lol+|ptdr+|haha+)(?: |\W*$)/,
    /(?:^| )(?:trop|tres|super|vraiment|hyper|tellement|assez|plutot) (?:drole|long|longue|bien|nul|nulle|moche|lent|lente|cher|chere|bete|fort|forte|bizarre|chiant|mauvais|mauvaise|bon|bonne|beau|belle|cool|marrant|intelligent|vieux)s?\W*$/,
    /^(?:qui|quand|ou) \S+ (?:tout|trop|bien|mal|jamais|toujours)(?: |$)/, /^fais (?:pas|gaffe|attention|chier)/, /\bpas (?:le malin|chier)\b/
];

// Ces demandes prennent n'importe quels mots : il faut que la phrase ressemble vraiment à la demande
function freeWords(intent, rest, said) {
    // « cherche du travail » : rien ne dit que c'est dans mes messages ; « mets Essence » : écrit comme un titre
    if (intent.loose) return intent.action === 'play' ? /^\S+ \p{Lu}/u.test(rest) : /\b(?:messages?|msg|discussions?|parl\w+|dit|ecrit)\b/.test(said);
    if (intent.action === 'play') return !/^\S+ (?:des|(?:le|un) role) |^play store/.test(said) && !/^(?:à|a|au|aux|contre|avec|dans|sur|pour|sans|en|des|du|de|comme|si|que|qui) (?!\p{Lu})/u.test(intent.query || '');
    if (intent.name === 'tts') return !!intent.missing || !intent.args || /voix haute|vocal|:/.test(said);
    if (intent.name === 'imagine') return !/^imagine /.test(said) || /^imagine:? ?(?:une? (?!peu|seconde|instant|jour|monde ou)|["«“:])/.test(said);
    if (intent.name === 'ping') return /^(?:ping|tu es|t'es)/.test(said);
    return true;
}

function isDemand(rest, options = {}) {
    if (!rest || rest.length > LONGEST) return false; // un long texte n'est pas une demande, et le lire coûterait cher
    if (rubriqueIn(rest, options)) return true; // « bot statuts » ouvre la rubrique
    const said = plain(rest), words = said.split(' ');
    if (words.length === 1) return ALONE.test(said);
    if (OPINION.test(said)) return false;
    // une phrase du menu ou des exemples, mot pour mot : c'est une demande, même sans verbe (« phrases ratées », « tu es là »)
    const [first] = nearest(rest, options);
    const exact = !/^(?:ca|c'est) /.test(said) && (first?.score >= EXACT || bare(plain(first?.example || '')) === bare(said));
    if (!exact && !ASKS.test(said) && !DEBT.test(said)) return false;
    // un titre peut contenir ces mots, s'il est écrit comme un titre : « joue Trop Beau », « joue "c'est toi" »
    const title = /^(?:joue|mets|met|lance|passe|play|telecharge|cherche|trouve)$/.test(words[0]) && /^\S+ (?:["«“]|(?:(?:la|le|une?) (?:chanson|musique|son|video|clip) )?\p{Lu})/u.test(rest);
    // « demande en statut : quel est mon défaut ? » : la suite est mon texte, pas une phrase sur le bot
    const order = /^(?:demande|pose|publie|poste) .*?(?= ?:)/.exec(said)?.[0] || said;
    if (!exact && !/^(?:joue|play) trop (?:beau|belle)/.test(said) && TALK.slice(title ? 5 : 0).some((one) => one.test(order))) return false;

    const { intent, choices, sentence } = understand(rest, options);
    if (choices || !intent || ['unknown', 'soon'].includes(intent.action) || intent.refused || intent.guessed || options.forbidden?.(intent)) return false;
    if (!freeWords(intent, rest, said)) return false;
    // compris par ressemblance, ou commence par un nom : il faut une phrase presque pareille à un exemple
    if (sentence || NOUN_FIRST.test(said)) {
        // « regarde mes statuts » ressemble à « qui regarde mes statuts » : une question n'est pas un ordre
        const asked = (text) => /^(?:qui|quels?|quelles?|combien|quand|ou)\b/.test(plain(text));
        const same = first && sameDeed(first.intent, intent) && (!sentence || asked(first.example) === asked(rest)) ? first.score : 0;
        if (same < (sentence ? CLOSE : intent.sure ? 0 : CLOSE)) return false;
    }
    if (intent.missing) return intent.action === 'command' && !isActing(intent) && !isActing({ action: 'command', name: intent.name });
    if (!isActing(intent)) return true;
    // publier, envoyer, supprimer, bloquer, régler : la personne nommée doit être connue
    const people = [intent.target, intent.to, intent.place, ...(intent.who || []), ...(intent.only || []), ...(intent.except || [])].filter((one) => one?.type === 'name' || typeof one === 'string');
    return people.every((one) => !options.knows || (one.names || [one.name || one]).some((name) => options.knows(name)));
}
// « bot musique nulle » : un avis, pas un titre
const OPINION = /^(?:musiques?|chansons?|videos?|stickers?|menus?|images?|statuts?|reglages?) (?:(?:est |sont |trop |tres |super |vraiment |grave )*)(?:nul(?:le)?s?|moches?|pourrie?s?|naze?s?|nazes|eclatee?s?|inutiles?|chiante?s?)\W*$/;
// « bot Jonathan m'a remboursé », « bot Awa me doit 5000 »
const DEBT = /^\p{L}+ (?:m'a (?:tout )?(?:rembourse|rendu|paye)e?(?: |\W*$)|me doit \d)/u;
const CLOSE = 0.86, EXACT = 0.97;

module.exports = { restOf, isDemand };
