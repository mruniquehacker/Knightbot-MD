// Les phrases du radar. La partie de lib/langage.js qui les comprend. Aucune IA, aucun réseau.
//   { action: 'radar_add', word, target, place }   « préviens-moi si quelqu'un dit mawulabs » ; word absent et name : true, mon nom
//        target : une seule personne (« si Awa dit argent ») ; place : une seule discussion (« ici », « dans le groupe Famille »)
//   { action: 'radar_add', status: true, target }  « préviens-moi dès que Awa publie un statut »
//   { action: 'radar_add', reply: true, target, place }   « préviens-moi dès que Awa me répond » : une seule fois
//        target { type: 'here' } : « dès qu'il me répond », écrit dans sa discussion
//   { action: 'radar_off', word, name, reply, status, target }   « arrête de me prévenir pour mawulabs » ; all : tout le radar
//   { action: 'radar_list' }                       « qu'est-ce que tu surveilles ? »
//   refused : une clé de REFUSALS ; missing : 'words', avec la question (ask)
const { words, find, written, tidy, textOf } = require('./mots');

const REFUSALS = {
    online: 'Je ne surveille pas les connexions ni la position des gens. Je peux te prévenir d\'un mot ou d\'un statut : « .bot préviens-moi si quelqu\'un dit mawulabs ».',
    later: 'Je ne sais pas encore le faire. Je peux te prévenir d\'un mot ou d\'un statut : « .bot préviens-moi dès que Awa publie un statut ».',
    silence: 'Je ne sais pas te prévenir d\'un silence. Demande quand tu veux : « .bot qui a lu mon message sans répondre ? ».',
    one: 'Donne-moi une personne : « .bot préviens-moi dès que Awa me répond ».',
    everyone: 'Pour les statuts, donne-moi une personne : « .bot préviens-moi dès que Awa publie un statut ».',
    write: 'Je ne préviens que toi, jamais quelqu\'un d\'autre. Exemple : « .bot préviens-moi si quelqu\'un dit mon nom ».',
    sense: 'Je reconnais des mots, pas le sens d\'une phrase. Donne-moi un mot précis : « .bot préviens-moi si quelqu\'un dit mon nom ».',
    long: 'Trop long : donne-moi un mot ou un nom, 5 mots au plus.',
    short: 'Trop court : il me faut un mot d\'au moins 3 lettres, sinon tu recevrais des alertes sans arrêt.'
};

const WARN = '(?:previens|avertis|averti|alerte|informe|notifie|signale|fais moi signe|dis|envoie une alerte|mets une alerte)(?: moi)?(?: stp| vite| direct| aussi)?';
const WHEN = '(?:si|s|quand|lorsque|lorsqu|des qu?e?|de que|chaque fois qu?e?|a chaque fois qu?e?|toutes les fois qu?e?|le jour ou)';
const SAY = '(?:dit|di|dis|dise|ecrit|ecri|ecris|parle de|parle d|parlent de|parlent d|parle du|mentionne|mentionnent|cite|citent|prononce|tape|envoie le mot|evoque|disent|ecrivent)';
const POST = '(?:publie|publi|poste|met|mets|partage|fait|sort|a publie|a mis|a poste)';
const STATUS = '(?:un |une |son |des |ses |le |nouveau |nouvelle |nouveaux )*(?:statuts?|status|stories|storys)';
const SOMEONE = '(?:quelqu un|quelqu une|on|une personne|qui que ce soit|n importe qui|les gens|un membre|quelqu|tout le monde|ils)';
const MY_NAME = /^(?:mon (?:nom|prenom|pseudo|surnom|blaze)|moi|me|m|de moi)$/;
const HERE = /^(?:ici|(?:dans |sur )?(?:ce|cette|cet) (?:groupe|discussion|conversation|chat))$/;

const nameOf = (list) => {
    const name = written(list);
    return name && list.length <= 5 && !list.some(({ c }) => /^(?:qui|que|si|ne|pas|je|tu|il|elle|ne|n|a|est|me|m|mon|ma)$/.test(c)) ? { type: 'name', name, names: [name] } : null;
};
const isSomeone = (list) => new RegExp(`^${SOMEONE}$`).test(textOf(list));

// « promo dans le groupe Famille » -> le mot, et où
function split(list) {
    const wide = find(list, /^(?<word>.+?) (?:(?:dans|sur) (?:les|mes|tous les|tous mes|un|n importe quel) groupes?|quelque part|n importe ou|partout|sur whatsapp)$/);
    if (wide) return { word: wide.word };
    const found = find(list, /^(?<word>.+?) (?<place>ici|(?:dans|sur) (?:ce|cette|cet) (?:groupe|discussion|conversation|chat)|dans (?:le )?groupe .+)$/);
    if (!found) return { word: list };
    if (HERE.test(textOf(found.place))) return { word: found.word, place: { type: 'here' } };
    const name = written(found.place.slice(found.place.findIndex(({ c }) => c === 'groupe') + 1));
    return { word: found.word, place: { type: 'name', name, names: [name], kind: 'group' } };
}

// Le mot à guetter, ou ce qui l'empêche
function wordOf(list) {
    const rest = list.slice();
    while (rest.length > 1 && /^(?:le|les|un|une|des|du|de|l|d|mot|mots|nom|prenom|expression)$/.test(rest[0].c) && !MY_NAME.test(textOf(rest))) rest.shift();
    if (MY_NAME.test(textOf(rest))) return { name: true };
    const word = written(rest);
    if (/^(?:mal|bien|quelque chose|n importe quoi|des betises)(?: |$)/.test(textOf(rest)) || / (?:moi|sur moi)$/.test(textOf(rest))) return { refused: 'sense' };
    if (rest.length > 5) return { refused: 'long' };
    if (word.replace(/[^\p{L}\p{N}]/gu, '').length < 3) return { refused: 'short' };
    return { word };
}

function said(who, what, action) {
    const { word, place } = split(what);
    const target = isSomeone(who) ? null : nameOf(who);
    if (!target && !isSomeone(who)) return null;
    return { action, ...wordOf(word), ...(target && { target }), ...(place && { place }) };
}
const status = (who, action) => {
    if (isSomeone(who)) return { action, refused: 'everyone' };
    const target = nameOf(who.filter(({ c }, i) => i || !/^(?:que|qu)$/.test(c)));
    return target && { action, status: true, target };
};

const OFF = '(?:(?:arrete|arreter|stop|stoppe|cesse)(?: de)?(?: me| m)? (?:previens|prevenir|avertir|alerter|signaler|informer)|(?:ne |n )?(?:(?:me|m) (?:previens|avertis|alerte)|(?:previens|avertis|alerte) moi) (?:plus|pas)|(?:arrete|coupe|stop|enleve|supprime|annule|desactive|retire) (?:de )?(?:l |les |la |le |mes )?(?:alertes?|radar|surveillance|surveiller)|(?:ne |n )?(?:surveille|guette) (?:plus|pas))';
// « Awa me répond », « il m'a écrit dans ce groupe » ; en privé sinon, ou quand on me répond dans un groupe
const REPLY = '(?:(?:me |m |nous )(?:a |aura )?(?:repond|reponds|repondu|repondra|repondre|ecrit|ecris|ecrira|parle|contacte|envoie un (?:message|vocal)|envoie quelque chose|laisse un (?:message|vocal))|(?:a )?(?:repond|reponds|repondu|repondra)|donne (?:une reponse|signe de vie|des nouvelles)|repond a mon message)';
const HE = /^(?:il|elle|lui|cette personne|la personne|ce contact)$/;
function reply(all, action) {
    const { word, place } = split(all);
    const g = find(word, new RegExp(`^(?<who>.+?) ${REPLY}$`)) || find(word, /^(?:j ai |(?:il )?y a )?(?:une |la |sa )?(?:prochaine )?(?:reponse|nouvelles?|message) (?:de |d )(?<who>.+)$/);
    if (!g) return null;
    if (HE.test(textOf(g.who))) return { action, reply: true, target: { type: 'here' }, ...(place && { place }) };
    if (isSomeone(g.who)) return { action, refused: 'one' };
    const target = nameOf(g.who);
    return target && { action, reply: true, target, ...(place && { place }) };
}

// « les statuts de X » et « quand on supprime un message » : d'autres fonctions (statuts enregistrés, messages supprimés)
const NOT_WORD = new RegExp(`^(?:${WHEN} |(?:les |le |tous les )?(?:statuts?|status|messages?)(?: |$))`);
const RULES = [
    // --- arrêter
    [`^(?:(?:arrete|coupe|stop|stoppe|enleve|supprime|annule|desactive|efface|retire) (?:tout )?(?:le |mon |les |mes |toutes les |tous les |toutes mes )?(?:radars?|alertes)(?: du radar)?|${OFF})(?: du tout| de rien)?$`, () => ({ action: 'radar_off', all: true })],
    [`^${OFF} (?:(?:pour|de|d|quand|si|des que?|lorsque) )?(?:les |le )?(?:statuts?|status) (?:de |d )(?<who>.+)$`, (g, text) => (/surveill|guett/.test(text) ? null : status(g.who, 'radar_off'))],
    [`^${OFF} ${WHEN} (?<who>.+?) ${POST} ${STATUS}$`, (g) => status(g.who, 'radar_off')],
    [`^${OFF} (?:${WHEN}|pour|de) (?<all>.+)$`, (g) => reply(g.all, 'radar_off')],
    [`^${OFF} ${WHEN} (?<who>.+?) (?:me |m |a )?${SAY} (?<what>.+)$`, (g) => said(g.who, g.what, 'radar_off')],
    [`^${OFF} (?:pour|sur|de|d)?(?: ?le mot)? ?(?<what>.+)$`, (g) => (NOT_WORD.test(textOf(g.what)) ? null : { action: 'radar_off', ...wordOf(split(g.what).word) })],

    // --- la liste
    ['^(?:qu est ce que? tu surveilles?|tu surveilles? quoi|qu est ce que? tu guettes?|(?:montre|dis|donne|affiche|liste)(?: moi)? (?:tout )?(?:ce que tu surveilles?|(?:mes|les|la liste des) (?:alertes|radars)|(?:le|mon) radar)|mes alertes|mon radar|le radar|radar|(?:quelles|c est quoi) (?:sont )?mes alertes)$', () => ({ action: 'radar_list' })],

    // --- prévenir quelqu'un d'autre : jamais
    [`^(?:previens|avertis|alerte|informe) (?!moi )(?<who>.+?) ${WHEN} .+$`, (g) => (/^(?:tout le monde|le groupe|les gens|nous)/.test(textOf(g.who)) ? null : { action: 'radar_add', refused: 'write' })],

    // --- ce qui ne se surveille pas, ou pas encore
    [`^${WARN} ${WHEN} .+ (?:en ligne|connecte|connectee|se connecte|hors ligne|deconnecte|online|est (?:ou|a|chez|dans) .+|ecrit en ce moment|bouge)$`, () => ({ action: 'radar_add', refused: 'online' })],
    [`^(?=.* moi )${WARN} ${WHEN} .+ (?:repond|reponds|repondu|repondent|ecrit|ecrivent) (?:pas|plus|jamais|rien|toujours pas)(?: .+)?$`, () => ({ action: 'radar_add', refused: 'silence' })],
    [`^(?=.* moi )${WARN} (?:${WHEN}|de|pour) (?<all>.+)$`, (g) => reply(g.all, 'radar_add')],
    [`^(?=.* moi )${WARN} ${WHEN} .+ (?:(?:me|m) (?:a )?(?:lit|lu)|(?:quitte|part|sort|rejoint|entre|arrive)(?: .+)?|(?:a )?(?:vu|lu|lit|voit|ouvre|regarde) .+)$`, () => ({ action: 'radar_add', refused: 'later' })],

    // --- guetter
    [`^${WARN} ${WHEN} (?<who>.+?) ${POST} ${STATUS}$`, (g) => status(g.who, 'radar_add')],
    [`^${WARN} ${WHEN} (?:il y a|y a) ${STATUS} (?:de|d) (?<who>.+)$`, (g) => status(g.who, 'radar_add')],
    [`^${WARN} (?:pour |des |de )?(?:les |chaque )?(?:nouveaux )?(?:statuts?|status) (?:de|d) (?<who>.+)$`, (g) => status(g.who, 'radar_add')],
    [`^${WARN} ${WHEN} (?<who>.+?) (?:me|m) (?:cite|mentionne|tague|tag|nomme|appelle par mon nom)(?: .+)?$`, (g) => said(g.who, words('mon nom'), 'radar_add')],
    [`^${WARN} ${WHEN} (?<who>.+?) ${SAY} (?<what>.+)$`, (g) => said(g.who, g.what, 'radar_add')],
    [`^${WARN} ${WHEN} (?<who>${SOMEONE}) ${SAY}$`, () => ({ action: 'radar_add', missing: 'words', ask: 'Quel mot je surveille ?' })],
    [`^${WARN} ${WHEN} (?<what>mon nom|mon prenom|le mot .+) (?:est|sort|apparait|tombe|passe|revient)(?: .+)?$`, (g) => said(words('on'), g.what, 'radar_add')],
    [`^(?:surveille|guette)(?: moi)? (?<what>mon nom|mon prenom|(?:le|les) mots? .+)$`, (g) => said(words('on'), g.what, 'radar_add')],
    [`^(?:mets|met|active|fais)(?: moi)? (?:un |une |le )?(?:radar|alerte) (?:sur|pour) (?<what>.+)$`, (g) => said(words('on'), g.what, 'radar_add')],
    ['^(?:active|allume|mets|lance)(?: moi)? (?:le |un |mon )?radar$', () => ({ action: 'radar_add', missing: 'words', ask: 'Quel mot je surveille ? Écris-le, ou « mon nom ».' })]
].map(([source, make]) => [new RegExp(source), make]);

// « si quelqu'un dit mon nom, préviens-moi » -> « préviens-moi si quelqu'un dit mon nom »
function turn(list) {
    const turned = find(list, new RegExp(`^(?<when>${WHEN} .+) (?<warn>(?:previens|avertis|alerte|informe|dis) moi)$`));
    return turned ? [...turned.warn, ...turned.when] : list;
}

function parseRadar(input) {
    const list = turn(tidy(words(input)));
    const text = textOf(list);
    if (!/(?:^| )(?:previens\w*|prevenir|averti\w*|alert\w*|inform\w*|notifie|signal\w*|signe|radars?|surveill\w*|guette\w*|dis)(?= |$)/.test(text)) return null;
    // « dis si quelqu'un… » : « dis-moi » seulement, sinon c'est un texte à lire ou à envoyer
    if (/^dis /.test(text) && !/^dis moi (?:si|s|quand|des|lorsque|lorsqu|chaque) /.test(text)) return null;
    for (const [pattern, make] of RULES) {
        const g = find(list, pattern);
        const intent = g && make(g, text);
        if (intent) return intent;
    }
    return null;
}

module.exports = { parseRadar, wordOf, REFUSALS, WARN, WHEN, SOMEONE, OFF, turn };
