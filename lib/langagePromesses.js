// Les phrases sur ce qu'on me doit et ce qu'on m'a promis. La partie de lib/langage.js qui les comprend.
// Aucune IA, aucun réseau. parsePromise(texte, { now }) renvoie null si la phrase parle d'autre chose, sinon :
//   { action: 'promise_list', target }                 « qui me doit quoi ? », « Jonathan me doit combien ? »
//   { action: 'promise_add', target, what, day, time }  « Jonathan me doit 5000 le 30 »
//   { action: 'promise_done', target, what }           « Jonathan m'a remboursé », « … m'a rendu 2000 »
//   refused : une clé de REFUSALS ; missing : 'target' ou 'words', avec la question (ask)
//
// detect(texte, envoyé le) lit un message reçu : « je te rends ça vendredi » -> { quote, day }, sinon null.
const { words, find, written, tidy, textOf } = require('./mots');
const { takeDay } = require('./avenir');

const REFUSALS = {
    write: 'Je n\'écris jamais à la personne. Je peux te le rappeler à toi : « .bot Jonathan me doit 5000 le 30 ».',
    mine: 'Je note ce qu\'on te doit, pas ce que tu dois. Exemple : « .bot Jonathan me doit 5000 le 30 ».',
    past: 'Rien noté : ce jour est déjà passé. Redonne-moi la date.',
    none: 'Rien noté : ce jour n\'existe pas. Redonne-moi la date.',
    two: 'Rien noté : une seule date à la fois, s\'il te plaît.'
};

const DUE = '(?:doit|dois|doi|dwa|doive|doivent)';
const ME = '(?:me|m|nous)';
const STILL = '(?: encore| toujours| deja)?';
const SHOW = '(?:(?:dis|montre|donne|rappelle|affiche|liste|envoie|fais voir|voir|vois)(?: moi)? )?';
const WHAT = '(?:qu est ce que?|c est quoi(?: ce que)?|tout ce que?|ce que?|que|combien(?: est ce que?)?)';
const PROMISED = '(?:promis|promi|promit|promise|promises)';
const MONEY = '(?:(?:de )?(?:l )?argent|largent|des sous|du fric|mon argent|mes sous|quelque chose)';
const PAID = '(?:rembourse|rembourser|remboursee|paye|payer|paie|payee|rendu|rendue|regle|regler|redonne|remis)';
const WHO = '(?<who>.+?)';

const EVERYONE = /^(?:on|tout le monde|les gens|quelqu un|qui|qui est ce qui|des gens|les autres|ils)$/;
// jamais dans un nom : « dis à Jonathan qu'il me doit », « si Paul me doit »
const NOT_NAME = /^(?:qui|que|qu|quoi|quand|si|est|c|ce|ca|je|j|tu|t|on|il|elle|ils|elles|ne|n|pas|plus|jamais|dis|dit|dire|demande|joue|mets|met|lance|cherche|trouve|retrouve|montre|donne|envoie|publie|republie|partage|poste|tague|mentionne|traduis|ecris|fais|supprime|efface|pourquoi|comment|combien|chanson|statut|parce|car|mais|donc|a|ou)$/;

const nameOf = (list) => {
    if (list[0]?.c === 'que' || list[0]?.c === 'qu') list = list.slice(1);
    if (!list.length || list.length > 4 || list.some(({ c }) => NOT_NAME.test(c))) return null;
    const name = written(list);
    return name ? { type: 'name', name, names: [name] } : null;
};

// « 5000 le 30 » -> what, day, time ; ou ce qui empêche de noter
function readDue(list, now) {
    const found = takeDay(list, now);
    if (found?.bad) return { refused: found.bad };
    const rest = (found ? found.rest : list).slice();
    if (found && takeDay(rest, now)) return { refused: 'two' };
    while (rest.length && /^(?:pour|avant|et|a|au|¤)$/.test(rest.at(-1).c)) rest.pop();
    while (rest.length && /^(?:encore|toujours|deja|de|la somme|¤)$/.test(rest[0].c)) rest.shift();
    return { what: written(rest), ...(found && { day: found.day, ...(found.time !== undefined && { time: found.time }) }) };
}

function add(who, what, now, fallback) {
    const said = textOf(who);
    const due = readDue(what || [], now);
    if (due.refused) return { action: 'promise_add', refused: due.refused };
    if (!due.what) due.what = fallback || '';
    const target = nameOf(who);
    if (!target && !/^(?:il|elle|ils|elles|on)$/.test(said)) return null;
    const intent = { action: 'promise_add', ...(target && { target }), ...due };
    if (!target) return { ...intent, missing: 'target', ask: 'Qui te doit ça ? Écris son nom.' };
    if (!due.what) return { ...intent, missing: 'words', ask: `${target.name} te doit quoi ? Écris la somme ou la chose.` };
    return intent;
}

const list = (who) => {
    if (!who || EVERYONE.test(textOf(who))) return { action: 'promise_list' };
    const target = nameOf(who);
    return target && { action: 'promise_list', target };
};
const done = (who, what) => {
    const target = nameOf(who);
    const said = what && written(what.filter(({ c }) => !/^(?:tout|deja|enfin|hier|matin|soir|aujourd|hui|ce|mon|l|les|le|la|argent|sous|son|sa|dette|dettes|a|midi)$/.test(c)));
    return target && { action: 'promise_done', target, ...(said && { what: said }) };
};

// [motif, (groupes, now) => intention ou null]. Le premier qui convient décide.
const RULES = [
    // --- écrire à la personne : jamais
    [`^(?:(?:dis|dit|demande|ecris|envoie|reclame|rappelle|reclamer)(?: un message| ca| le)*(?=(?: .*)? (?:a|au|lui) )|relance|previens|exige|force|appelle)(?!.*(?:tout le monde|groupe|les gens)).* (?:${ME} ${DUE}|${ME} (?:rembourser?|rende?|rendre|payer?)|rembourse|rende|paye|mon argent|sa dette|ses dettes)(?: |$)`,
        (g, now, text) => (/^rappelle moi |^dis moi |^ecris moi |^envoie moi /.test(text) ? null : { action: 'promise_add', refused: 'write' })],
    // --- ce que moi je dois
    [`^${SHOW}(?:a qui |combien |${WHAT} )?(?:est ce que? )?je (?:dois|doit|doi) (?!noter|savoir|faire)(?:.*(?:\\d| a |argent|sous|combien|quoi|rembourser|payer).*)$`, () => ({ action: 'promise_add', refused: 'mine' })],
    [`^${SHOW}a qui (?:est ce que? )?je (?:dois|doit|doi)(?: .*)?$`, () => ({ action: 'promise_add', refused: 'mine' })],

    // --- la liste
    [`^${SHOW}(?:y a (?:qui )?|c est (?:qui )?)?(?:la liste (?:de |des )?)?(?:tous |toutes )?(?:ceux |celles |les gens |les personnes |personnes |gens |celui )?qui(?: est ce qui)? ${ME} ${DUE}${STILL}(?: (?:quoi|combien|${MONEY}))*$`, () => list()],
    [`^${SHOW}qui (?:ne |n )?(?:${ME} )?a (?:pas|toujours pas|pas encore|encore pas) (?:encore )?(?:${ME} )?${PAID}(?: .*)?$`, () => list()],
    [`^${SHOW}qui (?:est ce qui )?${ME} a (?:fait une |fait des )?(?:${PROMISED}|promesses?)(?: (?:quoi|quelque chose|un truc|des choses))?$`, () => list()],
    [`^${SHOW}(?:toutes )?(?:les |mes )?promesses(?: (?:qu on m a faites|qu on m a fait|des gens|des autres|recues))?$`, () => list()],
    [`^${SHOW}(?:l argent|tout l argent|largent) qu on ${ME} ${DUE}$`, () => list()],
    [`^${SHOW}${WHAT} ${WHO} ${ME} ${DUE}${STILL}(?: comme argent| d argent| en tout)?$`, (g) => list(g.who)],
    [`^${SHOW}${WHAT} ${ME} ${DUE}${STILL} ${WHO}$`, (g) => list(g.who)],
    [`^(?:est ce qu(?:e)? )?${WHO} ${ME} ${DUE}${STILL} (?:quoi|combien)(?: .*)?$`, (g) => list(g.who)],
    [`^est ce qu(?:e)? ${WHO} ${ME} ${DUE}${STILL}(?: .*)?$`, (g) => list(g.who)],
    [`^${SHOW}${WHAT} ${WHO} ${ME} (?:a|ont|avait) ${PROMISED}(?: deja)?$`, (g) => list(g.who)],
    [`^${WHO} ${ME} (?:a|ont|avait) ${PROMISED} (?:quoi|quelque chose)$`, (g) => list(g.who)],
    [`^${WHO} (?:ne |n )?${ME} (?:a|ont) (?:pas|toujours pas|pas encore|jamais) (?:encore |toujours )?${PAID}(?: .*)?$`, (g) => list(g.who)],

    // --- c'est réglé
    [`^(?:c (?:est )?bon |ca y est |voila )?${WHO} (?:ne |n )?${ME} ${DUE} (?:plus )?(?:rien|plus|plus d argent)(?: du tout)?$`, (g) => done(g.who)],
    [`^(?:c (?:est )?bon |ca y est |voila )?${WHO} ${ME} (?:a|ont)(?: enfin| deja| tout| bien)* ${PAID}(?: (?<what>.+))?$`, (g) => done(g.who, g.what)],
    [`^(?:c (?:est )?bon |ca y est |voila )?${WHO} (?:a|ont)(?: enfin| deja| tout| bien)* (?:paye|regle|rembourse|rendu)(?: (?:sa dette|ses dettes|son du|tout|l argent|mon argent))?$`, (g) => done(g.who)],
    [`^(?:efface|supprime|enleve|oublie|retire|annule|raye)(?: moi)? (?:la |les |sa |ses |toute la |toutes les )?(?:dettes?|promesses?)(?: (?:de|d|du|a))? ${WHO}$`, (g) => done(g.who)],
    [`^(?:oublie|efface|supprime|enleve|annule) ${WHAT} ${WHO} ${ME} ${DUE}$`, (g) => done(g.who)],
    [`^c est (?:regle|paye|bon|fini) (?:avec|pour) (?<who>.+?)(?: il| elle)?(?: ${ME} a (?:paye|rembourse))?$`, (g, now, text) => (/regle|paye/.test(text) ? done(g.who) : null)],

    // --- noter
    ...[
        [`${WHO} ${ME} ${DUE}(?: encore| toujours)?(?: (?<what>.+))?`],
        [`${WHO} (?:doit|dois|va|devait) ${ME} (?:rendre|rembourser|redonner|payer|verser|remettre)(?: (?<what>.+))?`, 'de l\'argent'],
        [`${WHO} (?:doit|dois|va|devait) ${ME} (?:donner|envoyer|apporter|ramener|rapporter|livrer|transferer)(?: (?<what>.+))?`],
        [`${WHO} ${ME} (?:a|avait) emprunte(?: (?<what>.+))?`],
        [`j ai (?:prete|avance) (?<what>.+) (?:a|au) (?<who>.+?)`],
        [`${WHO} ${ME} (?:a|avait) ${PROMISED}(?: (?:de|d|que))?(?: (?<what>.+))?`]
    ].map(([source, fallback]) => [`^(?:(?:note|notes|noter|retiens|enregistre|marque|souviens toi|n oublie pas|oublie pas|rappelle moi|sache|garde en tete)(?: bien| moi)*(?: que?| qu)? )?${source}$`,
        (g, now) => add(g.who, g.what, now, fallback)])
].map(([source, make]) => [new RegExp(source), make]);

// « j'ai prêté 5000 à Paul pour le 30 » : la date vient après le nom
function lend(g, now) {
    const found = takeDay(g.who, now);
    if (!found) return g;
    if (found.bad) return { bad: found.bad };
    return { who: found.rest.filter(({ c }) => !/^(?:pour|avant)$/.test(c)), what: [...g.what, ...g.who.filter((word) => !found.rest.includes(word))] };
}

function parsePromise(input, { now = Date.now() } = {}) {
    // « Paul ma rendu 2000 »
    const all = tidy(words(input)).flatMap((word, i, list) => (/^mas?$/.test(word.c) && new RegExp(`^(?:pas|toujours|jamais|deja|enfin|tout|bien|emprunte|${PAID}|${PROMISED})$`).test(list[i + 1]?.c) ? [{ ...word, c: 'm' }, { raw: '', c: 'a' }] : [word]));
    const text = textOf(all);
    // vite : la plupart des phrases parlent d'autre chose
    if (!/(?:^| )(?:doi\w*|dois|doit|dwa|dette|dettes|promesses?|prom\w*|rembours\w*|paye\w*|rendu|rendre|regle\w*|prete|avance|emprunte|argent)(?= |$)/.test(text)) return null;
    for (const [pattern, make] of RULES) {
        let g = find(all, pattern);
        if (!g) continue;
        if (/^\S* ?.*j ai (?:prete|avance)/.test(text) && g.who) {
            g = lend(g, now);
            if (g.bad) return { action: 'promise_add', refused: g.bad };
        }
        const intent = make(g, now, text);
        if (intent) return intent;
    }
    return null;
}

// ---------------------------------------------------------------------------
// Dans un message reçu
// ---------------------------------------------------------------------------

const I = '(?:je|j|on)(?: vais| va| viens| peux| passe| passerai)?(?: juste| bien| aussi)?';
const YOU = '(?:te|t|vous)';
const DIGITS = '\\d[\\d.,]*(?:k|f|fcfa|cfa|€|\\$)?';
const THING = `(?:ca|sa|cela|tout|l argent|largent|ton|ta|tes|votre|vos|le reste|la moitie|les sous|${DIGITS}|cinq|dix|vingt|mille)`;
const BACK = '(?:rembourse|rembourses|rembourser|rembourserai|rembourserais|remboursera)';
const GIVE_BACK = '(?:rends|rend|rendre|rendrai|remets|remettre|remettrai|redonne|redonner|redonnerai)';
const PAY = '(?:paie|paye|payer|paierai|payerai|regle|regler|reglerai|verse|verser|verserai)';
const SEND = '(?:envoie|envoi|envoye|envoies|envoyer|enverrai|enverai|donne|donner|donnerai|apporte|apporter|apporterai|ramene|ramener|ramenerai|rapporte|rapporter|transfere|transferer|transfererai|vire|virer|virerai|depose|deposer|deposerai|livre|livrer|livrerai|fais le depot|fais un depot|fais le transfert)';
// sûr même sans date
const SURE = [
    `(?:^| )${I} ${YOU} (?:(?:le|la|les) )?${BACK}(?: |$)`,
    `(?:^| )${I} ${YOU} (?:(?:le|la|les) ${GIVE_BACK}(?: |$)|${GIVE_BACK} ${THING}(?: |$))`,
    `(?:^| )(?:je|on) ${YOU} (?:dois|doit|doi) (?:encore |toujours |bien )?(?:${DIGITS}|de l argent|ton argent|ca|sa)(?: |$)`,
    `(?:^| )${I} ${YOU} (?:(?:le|la|les) )?${PAY} (?:${THING})(?: |$)`
].map((source) => new RegExp(source));
// promesse seulement avec une date
const DATED = [
    `(?:^| )${I} ${YOU} (?:(?:le|la|les) )?(?:${SEND}|${PAY}|${GIVE_BACK})(?: |$)`,
    '(?:^| )(?:tu|vous) (?:auras|aurez|recevras|recevrez|recois) (?:ton|ta|tes|votre|vos|ca|sa|tout|l argent)(?: |$)',
    '(?:^| )ton argent (?:arrive|sera|vient)(?: |$)'
].map((source) => new RegExp(source));
const CALM = /(?:^| )(?:ne )?(?:t )?(?:inquiete|enerve|stresse|fache)(?: toi)?(?: pas)?(?= |$)|(?:^| )(?:pas de (?:souci|soucis|probleme|problemes|stress|panique)|sans faute|au plus tard|plus tard|en plus|tkt|je n oublie pas|j oublie pas|j ai pas oublie)(?= |$)/g;
const NOT = /(?:^| )(?:pas|plus|jamais|rien|aucun|aucune|si|est ce que?|combien|quand est ce)(?= |$)/;
const VISIT = /(?:^| )(?:rends|rend|rendre|rendrai) (?:visite|compte|service|un service|fou|folle)(?= |$)/;

function detect(message, sent) {
    for (const sentence of String(message || '').split(/(?<=[.!?…])\s+|\n+/)) {
        if (sentence.length > 300 || /\?\s*$/.test(sentence)) continue;
        const list = words(sentence);
        const text = textOf(list).replace(/ ¤/g, '');
        if (NOT.test(text.replace(CALM, ' ')) || VISIT.test(text)) continue;
        const sure = SURE.some((pattern) => pattern.test(text));
        if (!sure && !DATED.some((pattern) => pattern.test(text))) continue;
        const due = takeDay(list, sent);
        const dated = due && !due.bad;
        if (!sure && !dated) continue;
        return { quote: sentence.trim(), ...(dated && { day: due.day, ...(due.time !== undefined && { time: due.time }) }) };
    }
    return null;
}

module.exports = { parsePromise, readDue, detect, REFUSALS };
