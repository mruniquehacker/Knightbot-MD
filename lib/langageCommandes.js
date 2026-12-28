// La partie de lib/langage.js qui comprend les phrases des commandes (image, stickers, groupes, outils...).
// Comme lui : des mots-clés, aucune IA, aucun réseau. Renvoie une intention, ou null : la phrase suit
// alors son chemin habituel.
//
//   { action: 'command', name, args }   la commande .name args, lancée par commands/langage.js
//        target : la personne donnée par son nom ; group : seulement dans un groupe
//   { action: 'play', video, query }    chanson, ou vidéo si la phrase dit « vidéo » ou « clip »
//   { action: 'download' }              un lien à télécharger, quand il manque
//   missing + ask : ce qui manque ('words', 'target', 'link' ou 'reply'), et la question à poser
//
// Chaque règle part du début de la phrase : « pourquoi tu exclus Paul » ou « n'exclus pas Paul » ne
// lancent rien. Les fautes de frappe ne sont pas devinées ici : ces commandes agissent chez les autres.
const { languageOf } = require('./langues');

// Même longueur que le texte écrit : une position trouvée ici vaut aussi dans la phrase d'origine
function fold(text) {
    let out = '';
    for (const unit of text.split('')) {
        const plain = unit.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
        out += plain.length === 1 ? plain : unit;
    }
    return out.replace(/[’‘`´]/g, "'").replace(/-(?=(?:moi|nous|toi|on|il|elle|tu|le|la|les|lui|ce)(?![\p{L}\p{N}]))/gu, ' ');
}

const LEAD = new RegExp('^(?:(?:stp|svp|s\'il te plait|please|bon|ok|alors|hey|bro|bot)[ ,]+|' +
    '(?:est ce que )?(?:tu peux|peux tu|tu pourrais|pourrais tu)(?: me| nous)? |' +
    '(?:je veux|je voudrais|j\'aimerais|il faut)(?: que tu)?(?: me| nous)? )+');
const TAIL = / ?,? (?:stp|svp|s'il te plait|please|merci)$/;

const NUMBERS = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, quinze: 15, vingt: 20, trente: 30 };
const COUNT = `(?:\\d{1,4}|${Object.keys(NUMBERS).join('|')})`;
const numberOf = (word) => NUMBERS[fold(word)] || Number(word);

const ME = '(?: moi| nous)?';
const ON = '(?:active|activer|reactive|reactiver|allume|allumer|mets|mettre|remets|lance)';
const OFF = '(?:desactive|desactiver|coupe|couper|arrete|arreter|enleve|enlever|retire|retirer|stoppe|stop|eteins)';
const HERE = '(?: ici| dans (?:ce|le) groupe| (?:du|de ce|pour ce|pour le) groupe)?';
const THIS = '(?:ca|cela|ceci|(?:ce|cet|cette|la|le|son) (?:photo|image|video|gif|sticker|message|texte|vocal|audio|son|document)|l\'(?:image|audio))';
// « avec cette vidéo sans le son », « avec ce vocal », « avec cette photo et cet audio »
const MUTED = '(?<mute> sans (?:le |aucun )?son)?';
const SOURCE = `(?: (?:avec|de|a partir de) (?<word>(?:du son|${THIS})(?: et ${THIS})?))?${MUTED}`;
const soundArgs = (g) => (g.mute ? 'sans son' : /(?:son|audio|vocal)$/.test(fold(g.word || '')) ? 'avec son' : '');
const STATUSES = '(?:statuts?|status|story|stories)';
const GROUP = '(?:le|ce) groupe';
const OF_GROUP = '(?:du|de ce) groupe';
const GIVE = '(?:montre|affiche|donne|envoie|liste|voir)';

// Un réglage de groupe : « active … », « coupe … », et ses autres façons de le dire
const toggle = (name, noun, { on = [], off = [] } = {}) => [
    { name, group: true, args: 'on', when: [`${ON} ${noun}${HERE}`, ...on] },
    { name, group: true, args: 'off', when: [`${OFF} ${noun}${HERE}`, ...off] }
];
// « exclus ceux qui envoient des liens »
const punish = (name, does) => [['set kick', '(?:exclus|vire|expulse)'], ['set warn', 'avertis'], ['set delete', '(?:supprime|efface) les messages de']]
    .map(([args, verb]) => ({ name, group: true, args, when: [`${verb} (?:tous )?(?:ceux|les gens|les membres|celui) qui ${does}${HERE}`] }));

const SEND = '(?:envoie|envoyer|donne|donner|telecharge|telecharger|recupere|recuperer|trouve|trouver)';
const PLAY = '(?:joue|jouer|joues|play|mets|mettre|lance|lancer|balance|fais voir|regarder|voir)';
const VIDEO = '(?:video|videos|clip|clips|videoclip)(?: officiel(?:le)?| musicale?| youtube)*';
const SONG = '(?:chanson|musique|son|titre|morceau|audio|mp3)';
// ces phrases-là parlent d'un média reçu, pas d'une recherche sur Internet
const RECEIVED = /(^| )(statuts?|status|story|stories|supprimee?s?|effacee?s?|envoyee?s?|vues? uniques?|m'a|ce|cette|ca|sticker)( |$)/;
const LINK = /https?:\/\//;
const search = (query) => !RECEIVED.test(fold(query)) && !LINK.test(query);

const ASK = {
    person: 'Qui ? Écris son nom.',
    reply: 'Réponds directement au message concerné avec cette phrase.',
    media: 'Réponds à la photo ou à la vidéo avec cette phrase, ou écris-la en légende.',
    sticker: 'Réponds au sticker avec cette phrase.'
};

const RESTART_END = '(?: (?:toi|le|bot|le bot|le serveur|tout|maintenant|vite|tout de suite|completement|avec le nouveau code|la version|du bot|now))*';

// name : la commande. when : ses phrases, sans accents. args : texte fixe, ou fonction(groupes, options).
// (?<who>) une personne ; (?<text>) texte libre ; (?<word>) mot sans la ponctuation finale ; (?<n>) nombre.
// needs : 'reply' ou 'media' (message cité, ou photo portée par la phrase) ; ask : la question si le texte manque.
const RULES = [
    // --- Signature de mes statuts (commands/signature.js). « signe … » ne publie jamais : seuls « publie », « poste » et « mets … en statut » publient.
    { name: 'signature', needs: (g) => (g.text ? null : 'media'), ask: 'Réponds à la photo, à la vidéo ou au texte à publier avec cette phrase, ou écris-la en légende.',
        args: (g) => `publie${g.stamp ? ' image' : g.signed ? '' : ' normal'}${g.text ? ` : ${g.text}` : ''}`, when: [
            `(?:publie|publier|poste|poster|mets|mettre|partage|envoie)${ME}(?: ${THIS})? (?:en|dans|sur|comme) (?:un |mon |mes |ma |le )?(?:statuts?|status|story)(?<signed> (?:avec|et) (?:ma |la )?signature)?(?<stamp> sur (?:l'image|la photo|cette photo|cette image))?(?: ?: ?(?<text>.+))?`,
            `(?:publie|publier|poste|poster)${ME}(?: ${THIS})?(?<signed> avec (?:ma |la )?signature)(?<stamp> sur (?:l'image|la photo))?(?: (?:en|dans|sur) (?:un |mon |mes |le )?(?:statuts?|status|story))?(?: ?: ?(?<text>.+))?`] },
    { name: 'signature', args: 'off', when: [
        `(?:arrete|arreter|cesse|stoppe) de signer (?:tous |tout )?(?:mes|les) ${STATUSES}`, `(?:ne )?signe (?:plus|pas|jamais) (?:tous )?(?:mes|les) ${STATUSES}`, `(?:arrete|arreter|cesse) de signer`,
        `(?:desactive|coupe|enleve|retire|supprime|arrete) (?:ma |la )?signature(?: (?:de|sur|dans|pour) (?:tous )?(?:mes|les) ${STATUSES})?`] },
    { name: 'signature', args: 'on', when: [
        `(?:signe|signer) (?:toujours |automatiquement )?(?:tous |tout |toujours )?mes ${STATUSES}(?: automatiquement)?`,
        `(?:active|mets|ajoute|remets) (?:toujours )?(?:ma |la )?signature (?:sur|a|dans|pour) (?:tous )?mes ${STATUSES}`, '(?:active|reactive) (?:ma |la )?signature'] },
    { name: 'signature', needs: 'media', ask: 'Réponds à la photo avec cette phrase, ou écris-la en légende.', args: 'image', when: [
        `(?:mets|ajoute|ecris|place|pose|incruste)${ME} (?:ma |la )?signature (?:sur|dans) (?:${THIS}|un coin(?: de (?:l'image|la photo))?)`, 'signe (?:cette|la) photo', 'signe (?:cette |l\')image'] },
    { name: 'signature', args: (g) => (g.word ? `nom ${g.word}` : ''), ask: 'Quelle signature ? Écris le nom à afficher.', check: (g) => !/^(?:active|activee|coupee?|desactivee?|quoi|ou)$/.test(fold(g.word || '')), when: [
        '(?:ma |la )signature (?:est|sera|c\'est|devient|=|:)(?: ?: ?| )?(?<word>.+)', '(?:change|modifie|remplace|mets) (?:ma |la )?signature (?:en|par|pour|:) ?(?<word>.+)', '(?:utilise|mets|prends) (?<word>.+?) comme signature', '(?:change|modifie) (?:ma |la )?signature'] },
    { name: 'signature', args: '', when: [`(?:${GIVE}${ME} |quelle est |c'est quoi )?ma signature`] },

    // --- Stickers et photos (avant « crée une image »)
    { name: 'simage', needs: 'reply', ask: ASK.sticker, when: [`(?:transforme|convertis|change|mets)${ME} (?:ce|le) sticker en (?:image|photo|png)`, `(?:fais|cree)${ME} une (?:image|photo) (?:de|avec) (?:ce|le) sticker`] },
    { name: 'igsc', args: (g) => g.word, when: ['(?:fais|cree|transforme|mets)(?: moi)?(?=.* sticker)(?=.*(?:carre|recadre)).*?(?<word>https?://\\S*insta\\S+).*'] },
    { name: 'igs', args: (g) => g.word, when: ['(?:fais|cree|transforme|mets)(?: moi)?(?=.* sticker).*?(?<word>https?://\\S*insta\\S+).*'] },
    { name: 'attp', args: (g) => g.text, ask: 'Quel texte ? Écris-le.', when: [
        `(?:fais|cree|fabrique|genere|envoie)${ME} (?:un )?sticker(?: anime| qui clignote)? (?:avec (?:le texte|ecrit|marque|le mot|les mots|la phrase)|qui dit|ou c'est ecrit|de texte)(?: ?: ?| )(?<text>.+)`,
        `(?:fais|cree)${ME} (?:un )?sticker (?:avec (?:du|le) texte|de texte)`] },
    { name: 'crop', needs: 'media', ask: ASK.media, args: soundArgs, when: [
        `(?:fais|cree|fabrique)${ME} (?:un )?sticker (?:carre|recadre)${SOURCE}`,
        `(?:transforme|convertis|change|mets)${ME} ${THIS} en sticker (?:carre|recadre)${MUTED}`, `recadre${ME} ${THIS}(?: en sticker)?${MUTED}`] },
    { name: 'take', needs: 'reply', ask: ASK.sticker, args: (g) => (g.mute || g.silent ? 'sans son' : g.text), when: [
        `(?:prends|reprends|vole|signe|mets|renomme) (?:ce|le) sticker(?: (?:a|sous|avec|en) mon nom)?${MUTED}`,
        '(?<silent>(?:enleve|enlever|retire|retirer|coupe|supprime) le son) (?:de ce|du) sticker',
        '(?:prends|reprends|vole|signe|mets|renomme) (?:ce|le) sticker (?:(?:sous|avec|au|a) (?:le )?nom(?: de| du)?|en)(?: ?: ?| )(?<text>.+)'] },
    { name: 'sticker', needs: 'media', ask: ASK.media, args: soundArgs, when: [
        `(?:fais|cree|fabrique|genere)${ME} (?:un |des )?stickers?(?: anime)?${SOURCE}`,
        `(?:transforme|convertis|change|mets)${ME} ${THIS} en stickers?(?: anime)?${MUTED}`, 'stickers?'] },
    { name: 'blur', needs: 'media', ask: 'Réponds à la photo avec cette phrase, ou écris-la en légende.', when: [`(?:floute|flouter|rends flou|rends floue|mets en flou)${ME} ${THIS}`, `(?:rends|mets) ${THIS} (?:en )?floue?`] },
    { name: 'remini', when: ['(?:ameliore|agrandis) (?:cette|la|l\') ?(?:photo|image|qualite).*'] },
    { name: 'removebg', when: ['(?:enleve|supprime|retire|efface) (?:le fond|l\'arriere ?-?plan)(?: .*)?'] },

    // --- Image
    { name: 'imagine', args: (g) => g.text, ask: 'Une image de quoi ? Décris-la.', when: [
        `(?:genere|generer|cree|creer|fais|faire|fabrique|dessine|dessiner|imagine|invente)${ME} (?:une?|l'|la|le|des|deux|trois) ?(?:belle |jolie |petite? )?(?:image|photo|dessin|illustration|affiche|portrait|logo|tableau|fond d'ecran)s?(?:(?: de l'| de la| d'une?| d'| du| des| de| avec| sur| qui represente| qui montre| representant| montrant| ou l'on voit| ou on voit| :| ) ?(?<text>.+))?`,
        `une? (?:image|dessin|illustration|affiche|logo) (?:de l'|de la |d'une? |d'|du |des |de |avec |qui represente )(?<text>.+)`,
        `(?:dessine|dessiner|imagine|imaginer)${ME} (?<text>.+)`] },

    // --- Outils
    { name: 'translate', args: (g) => [g.text, g.lang].filter(Boolean).join(' '), needs: (g) => !g.text && 'reply', ask: 'Réponds au message à traduire avec cette phrase, ou écris le texte : « .bot traduis bonjour en anglais ».', when: [
        `(?:traduis|traduire|traduit|traduction)${ME}(?: (?:${THIS}|le))?(?: (?:en|vers l'|vers le|vers) ?(?<lang>[\\p{L}]+))?`,
        `(?:traduis|traduire|traduit)${ME}(?: ?: ?| )(?<text>.+?) (?:en|vers l'|vers le|vers) ?(?<lang>[\\p{L}]+)`,
        `(?:traduis|traduire|traduit)${ME}(?: ?: ?| )(?<text>.+)`,
        'comment (?:on dit|dit on|dire|tu dis) (?<text>.+?) en (?<lang>[\\p{L}]+)'] },
    { name: 'tts', args: (g, { quotedText }) => [g.lang && g.lang !== 'fr' && `/${g.lang}`, g.text || quotedText].filter(Boolean).join(' '), needs: (g, { quotedText }) => !g.text && !quotedText && 'reply',
        ask: 'Réponds au texte à lire avec cette phrase, ou écris-le : « .bot lis à voix haute : bonjour à tous ».', when: [
            `(?:lis|lire)${ME}(?: ${THIS}| le)?(?: (?:a (?:voix )?haute(?: voix)?|a voix haute))?(?: en (?<lang>[\\p{L}]+))?`,
            `(?:transforme|convertis|mets) ${THIS} en (?:vocal|audio|voix)`,
            `(?:lis|lire|dis)${ME} (?:a haute voix|a voix haute|en vocal|en audio)(?: en (?<lang>[\\p{L}]+))?(?: ?: ?| )(?<text>.+)`,
            `(?:lis|lire)${ME} en (?<lang>[\\p{L}]+)(?: ?: ?| )(?<text>.+)`,
            `(?:lis|lire)${ME}(?: ?: ?| )(?<text>.+?)(?: (?:a haute voix|a voix haute))?`,
            `(?:fais|envoie)${ME} (?:un )?(?:vocal|audio) (?:qui dit|avec|disant)(?: ?: ?| )(?<text>.+)`] },
    { name: 'weather', args: (g) => g.word, ask: 'Dans quelle ville ?', when: [
        `(?:(?:${GIVE}|dis)${ME} |quelle est |c'est quoi )?(?:la )?(?:meteo|temperature)(?: (?:d'aujourd'hui|du jour|actuelle))?(?: (?:a|de|du|d'|pour|au|en) ?(?<word>.+?))?(?: (?:aujourd'hui|maintenant|en ce moment))?`,
        `(?:quel temps (?:fait il|il fait)|il fait quel temps|(?:est ce qu')?il (?:pleut|fait chaud))(?: (?:a|au|en) (?<word>.+?))?(?: (?:aujourd'hui|maintenant|en ce moment))?`] },
    { name: 'ping', when: ['ping', '(?:est ce que )?tu (?:marches|fonctionnes|es la|es en ligne|dors)', 'es tu (?:la|en ligne)', 't\'es la', '(?:quel est )?ton temps de reponse'] },
    { name: 'owner', when: ['qui (?:est|sont) (?:ton|le) (?:createur|proprietaire|developpeur|patron)(?: du bot)?', 'qui t\'a (?:cree|fait|fabrique|programme)', `${GIVE}${ME} le contact (?:du|de ton) (?:createur|proprietaire|developpeur|bot)(?: du bot)?`] },
    { name: 'menu', args: (g) => g.word, when: ['(?:que|qu\'est ce que) tu (?:sais|peux) faire', 'que (?:sais|peux) tu faire', 'tu (?:sais|peux) faire quoi', '(?:quelles sont|liste) (?:tes|les) (?:commandes|fonctions)',
        `(?:${GIVE}|ouvre)${ME} (?:le |tout le |les |tes |l')?(?:menu|commandes|aide|fonctions)(?: (?:des |de |du |sur les |sur )?(?<word>[\\p{L}]+(?: [\\p{L}]+)?))?`] },
    { name: 'settings', when: [`(?:${GIVE}${ME} |quels sont |c'est quoi |etat de )?(?:mes|les|tes) reglages(?: du bot| du groupe| actuels| ici)?`, 'etat des reglages'] },
    { name: 'cleartmp', when: ['(?:vide|nettoie|supprime|efface) les fichiers temporaires', 'nettoie le serveur'] },
    { name: 'testmenu', when: ['(?:teste[rsz]?|essaie|essaye|verifie|compare)(?: moi)? (?:les |tous les |tes )?(?:le |la |ton |l\'|affichages? (?:du |de ton |des )|versions? (?:du |de ton |des )|modeles? (?:du |de ton |des ))?menus?', '(?:(?:fais|lance)(?: moi)? )?(?:un |le )?tests? (?:du |de |des |de ton )?menus?'] },
    { name: 'testenvoi', args: (g) => (g.word || '').replace(/\D/g, ''), when: [`(?:(?:fais|fait|lance)${ME} )?(?:un |le )?tests? (?:d'|de l'|des |les )?envois?(?: (?:a|au|vers|avec|sur)(?: le)?(?: numero)?)?(?: (?<word>\\+?\\d[\\d ().-]{7,}))?`, '(?:teste|verifie) (?:l\'|les |tes |mes )?envois?(?: (?:a|au|vers|avec|sur)(?: le)?(?: numero)?)?(?: (?<word>\\+?\\d[\\d ().-]{7,}))?'] },
    { name: 'pair', args: (g) => g.word.replace(/\D/g, ''), when: ['(?:relie|connecte|ajoute|lie|associe) (?:le |ce )?(?:numero |compte )?(?<word>\\+?\\d[\\d ().-]{7,})'] },
    { name: 'restart', when: [
        `(?:redem+ar+e?s?|redem+ar+er?z?|redemarage|redemarrage|re?d?boot(?:e[rsz]?)?|restart(?:e[rsz]?)?|rel+ance[rsz]? (?:toi|le bot|le serveur|ton code)|eteins(?: toi)? et rallumes?(?: toi)?)${RESTART_END}`,
        `(?:fais|lance|fait|faire|lancer) (?:un |le |ton )?(?:redemar+age|reboot|restart)${RESTART_END}`] },
    { name: 'unpair', args: (g) => g.word.replace(/\D/g, ''), when: ['(?:coupe|delie|deconnecte|debranche|retire) (?:le |ce )?(?:numero |compte )(?<word>\\+?\\d[\\d ().-]{7,})'] },
    { name: 'news', when: [`(?:${GIVE}${ME} )?(?:les )?(?:actualites|actus|infos du jour)(?: du jour)?`] },
    { name: 'lyrics', args: (g) => g.word, when: [`(?:(?:${GIVE}|cherche|trouve)${ME} )?les paroles (?:de |du |d')(?<word>.+)`] },

    // --- Mon compte
    { name: 'setpp', needs: 'reply', ask: 'Réponds à la photo avec cette phrase.', when: [
        `(?:mets|utilise|prends)${ME} ${THIS} (?:en|comme|sur|dans) (?:ma )?(?:photo de profil|pp|profil)`, `(?:change|mets|modifie|remplace)${ME} ma (?:photo de profil|pp)(?: (?:avec|par) ${THIS})?`] },
    { name: 'setmention', needs: 'reply', ask: 'Réponds au message que je dois envoyer (texte, sticker, photo, vidéo ou audio) avec cette phrase.', when: [
        `(?:reponds|envoie|utilise|mets) (?:avec |par )?${THIS} (?:quand|si|lorsqu'|a chaque fois qu') ?(?:on|quelqu'un) me (?:mentionne|tague)`, `(?:quand|si) (?:on|quelqu'un) me (?:mentionne|tague),? (?:reponds|envoie|mets) (?:avec |par )?${THIS}`,
        `(?:change|choisis) la reponse aux mentions(?: (?:avec|par) ${THIS})?`] },
    { name: 'mention', args: 'on', when: [`${ON} (?:la |les |ma )?reponses? (?:aux|automatique aux) mentions`, 'reponds (?:quand|si) (?:on|quelqu\'un) me (?:mentionne|tague)'] },
    { name: 'mention', args: 'off', when: [`${OFF} (?:la |les |ma )?reponses? (?:aux|automatique aux) mentions`, '(?:(?:ne )?reponds (?:plus|pas)|arrete de repondre) (?:quand|si) (?:on|quelqu\'un) me (?:mentionne|tague)'] },

    // --- Groupes : protection
    ...punish('antilink', '(?:envoient|envoie|mettent|postent|partagent) des liens'),
    ...toggle('antilink', '(?:l\'|la |le )?(?:anti[- ]?(?:liens?|links?)|protection contre les liens)', {
        on: [`(?:bloque|interdis|refuse|supprime|efface) (?:tous )?les liens${HERE}`], off: [`(?:autorise|accepte|laisse(?: passer)?) les liens${HERE}`] }),
    ...punish('antibadword', '(?:insultent|disent des (?:gros mots|insultes)|ecrivent des (?:gros mots|insultes))'),
    ...toggle('antibadword', '(?:l\'|la |le )?(?:anti[- ]?(?:gros[- ]mots|insultes?|badwords?)|protection contre les (?:gros mots|insultes))', {
        on: [`(?:bloque|interdis|refuse|supprime|efface) les (?:gros mots|insultes)${HERE}`], off: [`(?:autorise|accepte|laisse(?: passer)?) les (?:gros mots|insultes)${HERE}`] }),
    ...punish('antitag', '(?:mentionnent|taguent) tout le monde').filter(({ args }) => args !== 'set warn'),
    ...toggle('antitag', '(?:l\'|la |le )?anti[- ]?(?:tags?|mentions?)', {
        on: [`(?:interdis|bloque|refuse) (?:de |les )?(?:mentionner|taguer|mentions de|tags de) tout le monde${HERE}`], off: [`(?:autorise|laisse|accepte) (?:de |a |les )?(?:mentionner|taguer|mentions de|tags de) tout le monde${HERE}`] }),

    // --- Groupes : accueil
    ...toggle('welcome', '(?:le |les |la )?(?:messages? )?(?:de bienvenue|d\'accueil|bienvenue)', { on: [`souhaite la bienvenue(?: aux (?:nouveaux|nouveaux membres|arrivants))?${HERE}`], off: [`ne souhaite plus la bienvenue(?: aux nouveaux)?${HERE}`] }),
    { name: 'welcome', group: true, args: (g) => `set ${g.text}`, when: ['(?:change|mets|modifie|ecris|choisis)(?: comme)? (?:le )?message (?:de bienvenue|d\'accueil)(?: en| par)?(?: ?: ?| )(?<text>.+)'] },
    ...toggle('goodbye', '(?:le |les )?(?:messages? )?(?:d\'au revoir|de depart|d\'adieu)', { on: [`dis au revoir(?: a ceux qui partent| aux membres qui partent)?${HERE}`], off: [`ne dis plus au revoir(?: a ceux qui partent)?${HERE}`] }),
    { name: 'goodbye', group: true, args: (g) => `set ${g.text}`, when: ['(?:change|mets|modifie|ecris|choisis)(?: comme)? (?:le )?message (?:d\'au revoir|de depart|d\'adieu)(?: en| par)?(?: ?: ?| )(?<text>.+)'] },

    // --- Groupes : le groupe lui-même
    { name: 'setgpp', group: true, needs: 'reply', ask: 'Réponds à la photo avec cette phrase, dans le groupe.', when: [`(?:mets|utilise|prends)${ME} ${THIS} (?:en|comme|sur) (?:la )?photo ${OF_GROUP}`, `(?:change|mets|modifie|remplace) la photo ${OF_GROUP}(?: (?:avec|par) ${THIS})?`] },
    { name: 'setgname', group: true, args: (g) => g.text, ask: 'Quel nom pour le groupe ?', when: [`(?:renomme|appelle|nomme) ${GROUP}(?: en)?(?:(?: ?: ?| )(?<text>.+))?`, `(?:change|mets|modifie) le nom ${OF_GROUP}(?: en| par| a)?(?:(?: ?: ?| )(?<text>.+))?`] },
    { name: 'setgdesc', group: true, args: (g) => g.text, ask: 'Quelle description pour le groupe ?', when: [`(?:change|mets|modifie|ecris) la description ${OF_GROUP}(?: en| par| a)?(?:(?: ?: ?| )(?<text>.+))?`] },
    { name: 'resetlink', group: true, when: [`(?:change|reinitialise|renouvelle|annule|remplace|revoque) le lien(?: d'invitation)?(?: ${OF_GROUP})?`] },
    { name: 'mute', group: true, args: (g) => (g.n ? String(Math.round(numberOf(g.n) * (/^h/.test(g.unit) ? 60 : /^j/.test(g.unit) ? 1440 : 1))) : ''), when: [
        `(?:ferme|fermer|verrouille|mute|bloque) ${GROUP}(?: (?:pendant |pour |durant )?(?<n>${COUNT}) ?(?<unit>min|minutes?|h|heures?|jours?))?`,
        `mets ${GROUP} en (?:silencieux|sourdine|silence)(?: (?:pendant |pour |durant )?(?<n>${COUNT}) ?(?<unit>min|minutes?|h|heures?|jours?))?`] },
    { name: 'unmute', group: true, when: [`(?:ouvre|rouvre|ouvrir|rouvrir|deverrouille|debloque|unmute) ${GROUP}`] },
    { name: 'groupinfo', group: true, when: [`(?:${GIVE}${ME} |c'est quoi )?(?:les )?(?:infos?|informations?) (?:${OF_GROUP}|sur ${GROUP})`] },
    { name: 'staff', group: true, when: [`(?:${GIVE}${ME} |qui sont |mentionne |tague |appelle )(?:la liste des |les )(?:admins|administrateurs)(?: ${OF_GROUP}| ici)?`, `qui est admin(?: ici| dans ${GROUP}| ${OF_GROUP})?`] },
    { name: 'topmembers', group: true, when: [`qui (?:parle|ecrit) le plus(?: ici| dans ${GROUP})?`, `(?:${GIVE}${ME} )?(?:le |les )?(?:classement(?: des membres| ${OF_GROUP})?|membres les plus actifs|top (?:des )?membres)(?: ${OF_GROUP}| ici)?`] },
    { name: 'jid', when: [`(?:${GIVE}${ME} |quel est )?(?:l')?identifiant (?:${OF_GROUP}|de (?:la|cette) discussion|de ce chat)`] },

    // --- Groupes : mentionner
    { name: 'tagnotadmin', group: true, when: ['(?:mentionne|tague|tag|appelle) (?:les (?:membres )?non[- ]admins?|(?:tous )?(?:ceux|les membres) qui ne sont pas admins?)'] },
    { name: 'hidetag', group: true, args: (g) => g.text, ask: 'Quel message ? Écris-le.', needsText: true, when: ['(?:mentionne|tague|tag|previens|avertis|notifie) tout le monde (?:sans (?:montrer |afficher |que ca se voie |que ca se voit )?(?:les mentions)?|discretement|en cachette)(?:(?: ?: ?| )(?<text>.+))?'] },
    { name: 'tagall', group: true, when: ['(?:mentionne|tague|tag|appelle|notifie) (?:tout le monde|tous les membres)(?: ici| du groupe)?'] },
    { name: 'tag', group: true, args: (g) => g.text, ask: 'Quel message ? Écris-le.', needsText: true, when: ['(?:mentionne|tague|tag|previens|avertis|appelle|notifie|dis a|annonce a) (?:tout le monde|tous les membres)(?: que| de| avec| pour)?(?:(?: ?: ?| )(?<text>.+))?'] },

    // --- Groupes : supprimer des messages
    { name: 'delete', needs: 'reply', ask: 'Réponds au message à supprimer avec cette phrase.', when: ['(?:supprime|efface|enleve|retire) (?:ce|le|son) message(?: pour tout le monde| du groupe)?', '(?:supprime|efface) ca', '(?:vire|retire|enleve|supprime|efface) ca du groupe'] },
    { name: 'delete', args: (g) => String(numberOf(g.n || 'un')), when: [
        `(?:supprime|efface) (?:les |ses )?(?<n>${COUNT}) derniers messages(?: ici| ${OF_GROUP})?`, `(?:supprime|efface) (?:les |ses )?(?<n>${COUNT}) derniers messages (?:de |du |d')(?<who>.+)`, '(?:supprime|efface) le dernier message (?:de |du |d\')(?<who>.+)'] },

    // --- Groupes : les membres. Sans nom : la personne mentionnée ou celle à qui je réponds.
    { name: 'demote', group: true, person: true, when: [
        '(?:retire|enleve|supprime|sors|vire|exclus) (?<who>.+?) (?:des|de la liste des) (?:admins|administrateurs)', '(?:retire|enleve) (?:le role |les droits |le droit |le poste )?(?:d\'|l\')?(?:admin|administrateur|administratrice) (?:a |de |du |d\')(?<who>.+)',
        '(?:destitue|retrograde|demote)(?: (?<who>.+))?', '(?<who>.+) n\'est plus admin'] },
    { name: 'promote', group: true, person: true, when: ['(?:mets|nomme|rends|passe|fais) (?<who>.+?) (?:comme |en |un |une )?(?:admin|administrateur|administratrice)(?: du groupe| de ce groupe| ici)?', '(?:promeus|promote)(?: (?<who>.+?))?(?: (?:en |comme )?(?:admin|administrateur|administratrice))?'] },
    { name: 'warnings', group: true, person: true, when: ['combien d\'avertissements? (?:a|pour) (?<who>.+)', `(?:${GIVE}${ME} )?(?:les |ses )avertissements(?: (?:de |du |d')(?<who>.+))?`] },
    { name: 'warn', group: true, person: true, when: ['avertis(?: (?<who>.+))?', '(?:donne|mets) (?:lui )?un avertissement(?: (?:a |au )(?<who>.+))?'] },
    { name: 'kick', group: true, person: true, when: [
        `(?:exclus|exclure|vire|virer|expulse|expulser|ejecte|kick)(?: (?<who>.+?))?(?: (?:${OF_GROUP}|d'ici))?`, `(?:retire|enleve|sors|supprime|bannis|bannir|fais sortir) (?<who>.+?) (?:${OF_GROUP}|d'ici)`] },
    { name: 'unban', person: true, when: ['(?:debannis|debannir|deban|unban|(?:n\')?ignore plus)(?: (?<who>.+?))?'] },
    { name: 'ban', person: true, when: ['(?:bannis|bannir|ban|ignore)(?: (?<who>.+?))?(?: du bot)?'] },

    // --- Un lien manque
    { link: true, ask: 'Colle le lien de la vidéo ou de la photo.', when: [`(?:${SEND}${ME} )(?:une? |la |le )?(?:video|photo|reel|publication|post)s? (?:de |du |sur |d')?(?:facebook|fb|instagram|insta)`] },
    { name: 'igs', link: true, ask: 'Colle le lien de la publication Instagram.', when: [`(?:fais|cree|fabrique)${ME} un sticker (?:avec|de|a partir de|depuis) (?:une? |la |le )?(?:publication |photo |video |reel |post )?(?:instagram|insta)`] },
    { name: 'igsc', link: true, ask: 'Colle le lien de la publication Instagram.', when: [`(?:fais|cree|fabrique)${ME} un sticker (?:carre|recadre) (?:avec|de|a partir de|depuis) (?:une? |la |le )?(?:publication |photo |video |reel |post )?(?:instagram|insta)`] },

    // --- TikTok, vidéos et chansons
    { name: 'tiktok', args: (g) => g.word, check: (g) => !g.word || search(g.word), ask: 'Quelle vidéo TikTok ? Écris un nom de compte ou des mots.', when: [
        // « joue Tik Tok de Kesha » : une chanson
        `(?:(?:${SEND}|cherche|chercher)${ME} )?(?:la |le |une |un |des |les )?(?:videos? )?(?:sur )?tik ?tok (?:de |du |d'|des |sur )?(?<word>.+)`,
        `${PLAY}${ME} (?:la |le |une |un |des |les )?(?:videos? tik ?tok|tik ?tok sur) (?:de |du |d'|des |sur )?(?<word>.+)`,
        `(?:${SEND}|${PLAY}|cherche|chercher)${ME} (?:(?:la |le |une |un )?(?:video|clip) (?:de |du |d'|des |sur )?)?(?<word>.+?) sur tik ?tok`,
        `(?:${SEND}|cherche)${ME} (?:une |la |des )?(?:videos? )?(?:sur )?tik ?tok`] },
    { video: true, check: (g) => !g.word || search(g.word), when: [
        `(?:${SEND}|${PLAY})${ME} (?:la |le |une? |les? |des )?${VIDEO}(?: (?:de |du |d'|des |: ?)?(?<word>.+?))?(?: sur youtube)?`,
        `(?:${SEND}|${PLAY})${ME} (?<word>.+?) (?:en video|en clip|(?:le |la )?clip(?: officiel)?)(?: sur youtube)?`,
        `(?:cherche|chercher)${ME} (?:la |le |une? )?${VIDEO} (?:de |du |d'|des )?(?<word>.+?) sur youtube`,
        `(?:la |le |une? )?${VIDEO} (?:de |du |d')(?<word>.+)`] },
    { song: true, check: (g) => !g.word || search(g.word), when: [
        `${SEND}${ME} (?:la |le |une? |l')?${SONG}(?: (?:de |du |d'|des |: ?)?(?<word>.+?))?`, `(?:joue|jouer|play|mets|lance)${ME} (?<word>.+?) en (?:audio|mp3)`] }
].map((rule) => ({ ...rule, when: rule.when.map((pattern) => new RegExp(`^(?:${pattern})$`, 'du')) }));

const PRONOUN = /^(?:le|la|lui|les|elle|cette personne|ce membre|ce contact|celui la|celle la|@.*)$/;
// « les liens », « ce message », « ça » : pas une personne. « plus Paul » : le contraire de la demande
const THING = /^(?:ca$|(?:plus|pas|jamais) )|^(?:les|mes|ses|tes|ce|cette|cet|le|la|l'|tout|tous|toutes|ceux) ?.+/;
const trim = (text) => text.replace(/^[\s,;:"«»“”]+|[\s,;:"«»“”]+$/g, '').trim();

/**
 * input : la phrase sans « .bot ». isReply : elle répond à un message ; hasMedia : elle est la légende
 * d'une photo ou d'une vidéo ; quotedText : le texte du message auquel elle répond.
 */
function parseCommand(input, { isReply = false, hasMedia = false, quotedText = '' } = {}) {
    let raw = input.normalize('NFC').replace(/\s+/g, ' ').trim();
    raw = raw.slice((LEAD.exec(fold(raw)) || [''])[0].length);
    const ending = (/[\s.!?…]+$/.exec(raw) || [''])[0];
    raw = raw.slice(0, raw.length - ending.length);
    const polite = (TAIL.exec(fold(raw)) || [''])[0].length;
    raw = raw.slice(0, raw.length - polite);
    const plain = fold(raw);
    if (!plain) return null;

    for (const rule of RULES) {
        for (const pattern of rule.when) {
            const found = pattern.exec(plain);
            if (!found) continue;
            const g = {};
            for (const [name, range] of Object.entries(found.indices.groups || {})) if (range) g[name] = trim(raw.slice(...range));
            // un texte libre garde son « ! » ou son « ? »
            if (g.text && !polite && plain.endsWith(fold(g.text))) g.text += ending.trimEnd();
            if (g.lang) {
                const code = languageOf(g.lang);
                if (!code) continue; // « traduis je vais en ville » : « ville » n'est pas une langue
                g.lang = code;
            }
            if (g.who) g.who = g.who.replace(/^(?:moi|nous) (?=\S)/i, '');
            if (g.who && THING.test(fold(g.who)) && !PRONOUN.test(fold(g.who))) continue;
            if (rule.check && !rule.check(g)) continue;
            return build(rule, g, { isReply, hasMedia, quotedText });
        }
    }
    return null;
}

function build(rule, g, options) {
    if (rule.video || rule.song) return { action: 'play', ...(rule.video && { video: true }), ...(g.word ? { query: g.word } : { missing: 'query' }) };

    if (rule.link) return { ...(rule.name ? { action: 'command', name: rule.name, args: '' } : { action: 'download' }), missing: 'link', ask: rule.ask };

    const intent = { action: 'command', name: rule.name, args: '', ...(rule.group && { group: true }) };
    const miss = (missing, ask) => ({ ...intent, missing, ask });
    const needs = typeof rule.needs === 'function' ? rule.needs(g, options) : rule.needs;
    if (needs && !options.isReply && !(needs === 'media' && options.hasMedia)) return miss('reply', rule.ask);
    intent.args = (typeof rule.args === 'function' ? rule.args(g, options) : rule.args) || '';
    if (rule.ask && !needs && !intent.args && !(rule.needsText && options.isReply) && rule.name !== 'tts' && rule.name !== 'translate') return miss('words', rule.ask);

    if (g.who && !PRONOUN.test(fold(g.who))) {
        intent.target = { type: 'name', name: g.who, names: g.who.split(/\s*,\s*|\s+(?:et|and|&)\s+/i).filter(Boolean) };
    } else if (rule.person && !options.isReply && !g.who?.includes('@')) return miss('target', ASK.person);
    return intent;
}

module.exports = { parseCommand };
