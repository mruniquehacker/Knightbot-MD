// « Publie ça en statut seulement pour Awa et Paul », « … pour tout le monde sauf ma famille », et les listes de
// personnes (« crée la liste famille avec maman, Kofi et Esi »). La partie de lib/langage.js qui comprend ces phrases.
// Aucune IA, aucun réseau.
//   { action: 'post_send', only: [qui], except: [qui], everyone, words, signed, onImage }
//        qui : { name, kind: 'list' | 'contact' | undefined } ; whole : les noms d'un seul tenant (« Awa et Fils »)
//   { action: 'lists_create' | 'lists_add' | 'lists_remove', list, people, whole }
//   { action: 'lists_erase' | 'lists_show', list }
//   refused : une clé de REFUSALS
// « Publie ça en statut », sans dire pour qui, n'est pas ici : c'est commands/signature.js.
// Dans le doute sur les personnes, refused : jamais « tout le monde » par défaut.
const { words, find, written, tidy, textOf, plain } = require('./mots');
const { distance } = require('./nameSearch');

const REFUSALS = {
    who: 'Rien publié : je ne suis pas sûr de qui doit le voir. Écris par exemple « .bot publie ça en statut seulement pour Awa et Paul » ou « .bot publie ça pour tout le monde sauf Paul ».',
    people: 'Avec qui ? Écris la phrase en entier : « .bot crée la liste famille avec maman, Kofi et Esi ».'
};

const PUBLISH = 'publie|publier|poste|poster|post|republie|republier|reposte|reposter';
const PUT = 'mets|met|mettre|partage|partager|share|envoie|envoyer|balance|ajoute|affiche'; // seulement avec « statut »
const fixed = ['publie', 'publier', 'poste', 'statut', 'seulement', 'uniquement', 'signature', 'liste', 'sauf'];
// « publi », « statutt », « seulment »
const FAULTS = new Map(Object.entries({
    publi: 'publie', publies: 'publie', publiez: 'publie', pubie: 'publie', pblie: 'publie', postes: 'poste', status: 'statut', statuts: 'statut', statu: 'statut', stat: 'statut', story: 'statut', stories: 'statut',
    seulment: 'seulement', slmt: 'seulement', slt: 'seulement', seulemen: 'seulement', only: 'seulement', uniqment: 'uniquement', sof: 'sauf', sof2: 'sauf', sauff: 'sauf', saufe: 'sauf', except: 'sauf', excepte: 'sauf', hormis: 'sauf',
    everybody: 'toutlemonde', everyone: 'toutlemonde', tlm: 'toutlemonde', sa: 'ca', cela: 'ca', ceci: 'ca', list: 'liste', this: 'ca', my: 'mon', for: 'pour', listes: 'listes', cree: 'cree', cre: 'cree', creer: 'cree', crer: 'cree', creez: 'cree'
}));
const right = (c) => FAULTS.get(c) || (c.length >= 5 && !fixed.includes(c) && fixed.find((word) => word.length >= 5 && word[0] === c[0] && Math.abs(word.length - c.length) <= 1 && distance(word, c) <= 1)) || c;
const read = (input) => tidy(words(input).map((word) => ({ ...word, c: right(word.c) })).filter(({ c }) => c !== '¤'));

// « mes amis », « les gens » n'y sont pas : il faut une liste. Jamais tout le monde sans le lire en toutes lettres.
// Ce qui est publié et où : retiré de la phrase, le reste dit pour qui
const THING = '(?:ca|le|la|(?:ce|cet|cette|la|le|ma|mon|l) (?:photo|image|video|texte|message|statut|truc|clip)(?: la| ci)?)';
const WHERE = '(?:(?:en|dans|sur|comme|au|a|on) (?:un |mon |ma |mes |le |la )?statut)';
const SIGNED = '(?:avec|et) (?:(?:ma |la )?signature|mon nom)(?<stamp> sur (?:l |la |cette )?(?:image|photo))?';
const EVERYONE = '(?:toutlemonde|tout le monde|tous|toutes|tout le reste|(?:tous )?(?:mes|les) contacts|les autres)';
const ONLY = '(?:seulement|juste|uniquement|exclusivement|rien que|que|seul|seule|seuls)';

const cut = (list, pattern) => {
    const text = textOf(list);
    const found = new RegExp(`(?:^| )(${pattern})(?= |$)`, 'd').exec(text);
    if (!found) return null;
    const [from, to] = found.indices[1];
    const first = text.slice(0, from).split(' ').length - 1;
    return { list: [...list.slice(0, first), ...list.slice(first + text.slice(from, to).split(' ').length)], found, first };
};

// « Awa, Paul et ma famille » -> { names: [{ name, kind }], whole }. Un mot de NOT_NAMES : la phrase dit autre chose qu'un nom.
const NOT_NAMES = /^(?:qui|quoi|quand|si|parce|car|je|tu|il|elle|on|publie|poste|demain|statut|moi)$/;
const BEFORE = /^(?:pour|a|au|aux|avec|chez|de|que|sauf|sans|pas|ni)$/, ARTICLE = /^(?:l|le|la|les|mon|ma|mes|tout|toute|tous|toutes)$/;
function readPeople(list) {
    if (!list?.length || list.length > 60 || list.some(({ c }) => NOT_NAMES.test(c))) return null;
    const groups = [[]];
    for (const word of list) {
        // « Awa ac Paul » : un autre nom
        if (/^(?:et|and|puis|ou|ni)$/.test(word.c) || (BEFORE.test(word.c) && groups.at(-1).length && word.c === 'avec')) { groups.push([]); continue; }
        groups.at(-1).push(word);
        if (/[,;+&]$/.test(word.raw)) groups.push([]);
    }
    const nameOf = (words) => {
        while (words.length > 1 && BEFORE.test(words[0].c)) words = words.slice(1);
        const listed = find(words, /^(?:(?:tous )?(?:les gens|ceux) (?:de )?)?(?:(?:la|ma|toute la|toute ma) )?liste (?:(?:de|des|du|d) )?(?<name>.+)$/);
        if (listed) return { name: written(listed.name), kind: 'list' };
        const contact = find(words, /^(?:(?:le|mon) )?(?:contact|numero) (?<name>.+)$/);
        if (contact) return { name: written(contact.name), kind: 'contact' };
        while (words.length > 1 && ARTICLE.test(words[0].c)) words = words.slice(1);
        return { name: written(words) };
    };
    const names = groups.filter((group) => group.length).map(nameOf).filter(({ name }) => name);
    while (list.length > 1 && BEFORE.test(list[0].c)) list = list.slice(1);
    return names.length ? { names, whole: written(list) } : null;
}

// « seulement pour Awa sauf Paul » -> { only, except, everyone } ; null : rien sur les personnes ; false : pas compris
function audienceOf(list) {
    if (!list.length) return null;
    const EXCEPT = '(?:mais )?(?:sauf|a part|sans que|sans|mais pas|cache(?: le| la| ca)?|pas|moins)(?: (?:pour|a|au|aux|avec|chez))?';
    const SEES = '(?: (?:ne )?(?:(?:le|la|l) )?(?:voie?|voit|voient|regarde|sache)(?: pas)?(?: ca)?)';
    const text = textOf(list);
    const result = {};
    // « que Paul ne voie pas », « Paul ne doit pas le voir »
    const hide = find(list, new RegExp(`^(?<base>.*?)(?:^| )(?:mais )?(?:(?:pour )?que )?(?<who>(?:(?!mais|que|et que).)+?) ne (?:(?:le|la|l) )?(?:voie?|voit|voient|doi(?:t|vent) pas (?:le |la )?voir)(?: pas)?(?: ca)?$`));
    let base = list, except = null;
    if (hide?.who) [base, except] = [hide.base || [], hide.who];
    else {
        const at = new RegExp(`(?:^| )(${EXCEPT}) `, 'd').exec(`${text} `);
        if (at) {
            const start = text.slice(0, at.indices[1][0]).split(' ').length - 1;
            base = list.slice(0, start);
            except = list.slice(start + at[1].split(' ').length);
            except = find(except, new RegExp(`^(?<who>.+?)${SEES}$`))?.who || except;
        }
    }
    if (except) {
        const people = readPeople(except);
        if (!people) return false;
        result.except = people.names;
        result.exceptWhole = people.whole;
    }
    while (base.length && /^(?:mais|et|donc)$/.test(base.at(-1).c)) base = base.slice(0, -1);
    const said = textOf(base);
    if (!said || new RegExp(`^(?:(?:pour|a|avec|chez|visible (?:par|pour)) )?${EVERYONE}$`).test(said)) {
        if (!except && !said) return null;
        return { ...result, everyone: true };
    }
    const wanted = find(base, new RegExp(`^(?:(?:pour )?que ${ONLY} (?<a>.+?)${SEES}|(?:${ONLY} )?(?:(?:et )?visible )?(?:seulement )?(?:pour|a|au|aux|avec|chez|par) (?:${ONLY} )?(?!que |personne d autre)(?<b>.+?)(?: (?:seulement|uniquement|juste|et personne d autre|et c est tout))?|${ONLY} (?<c>.+?)(?:${SEES})?|(?:pour |a )?(?:que )?personne d autre que (?<d>.+?)(?:${SEES})?)$`));
    const who = wanted && (wanted.a || wanted.b || wanted.c || wanted.d);
    if (!who) return false;
    const people = readPeople(who);
    if (!people) return false;
    return { ...result, only: people.names, onlyWhole: people.whole };
}

// La phrase jusqu'aux deux-points ; après, le texte à publier. « 7:30 » et « https: » n'en sont pas.
function atColon(input) {
    const at = /(?<!\d)\s*:(?!\/\/)(?!\d)\s*(?=\S)|(?<=\d)\s+:\s+(?=\S)/.exec(input);
    return at ? [input.slice(0, at.index), input.slice(at.index + at[0].length).trim()] : [input, ''];
}

function parsePost(input, { isReply = false } = {}) {
    const [head, after] = atColon(input);
    let list = read(head);
    if (!list.length) return null;
    const verb = cut(list, `${PUBLISH}|${PUT}`);
    if (!verb) return null;
    const strong = new RegExp(`^(?:${PUBLISH})$`).test(verb.found[1]);
    const again = /^re/.test(verb.found[1]);
    // « ne publie pas ça », « arrête de publier »
    const before = textOf(list.slice(0, verb.first));
    const not = /(?:^| )(?:ne|n|arrete|arreter|evite)(?: |$)/.test(before) || /^(?:pas|plus|jamais)$/.test(verb.list[verb.first]?.c || '');
    if (not) return null;
    if (verb.first > 0 && !/^(?:(?:seulement|juste|uniquement|pour|a|sauf|sans)(?: |$)|tu peux$|je veux$|faut$|bot$|bien$)/.test(before)) return null;
    list = verb.list;
    if (/^(?:moi|nous|me)$/.test(list[verb.first]?.c)) list = [...list.slice(0, verb.first), ...list.slice(verb.first + 1)];

    const signature = cut(list, SIGNED);
    if (signature) list = signature.list;
    const where = cut(list, WHERE);
    if (where) list = where.list;
    // l'objet suit le verbe ou le statut ; « le », « la » seuls peuvent commencer un nom
    let thing = null;
    const at = Math.min(verb.first, list.length);
    const object = new RegExp(`^${THING}(?= |$)`).exec(textOf(list.slice(at)));
    if (object && !(/^(?:le|la)$/.test(object[0]) && !/-(?:le|la)(?![\p{L}])/iu.test(head))) {
        thing = object[0];
        list = [...list.slice(0, at), ...list.slice(at + thing.split(' ').length)];
    } else {
        const later = cut(list, 'ca');
        if (later) [thing, list] = ['ca', later.list];
    }
    if (!strong && !where) return null;
    // « republie le dernier statut de Paul » : commands/repost.js. « republie ce statut pour Awa » : ici, en réponse à ce statut.
    if (again && !(thing && /^(?:ca|le|la|ce |cet)/.test(thing) && isReply)) return null;

    const audience = audienceOf(list);
    if (audience === null) return null;
    const post = { action: 'post_send', ...(after && { words: after }), ...(signature && (signature.found.groups.stamp ? { onImage: true } : { signed: true })) };
    if (!audience) {
        // rien ne parle de personnes : cette phrase est à une autre fonction
        return /(?:^| )(?:seulement|uniquement|juste|sauf|a part|toutlemonde|tout le monde|visible|cache|sans|voie?|voit|voient|personne)(?: |$)/.test(textOf(list)) ? { ...post, refused: 'who' } : null;
    }
    // « publie la photo de Paul », « publie Paul »
    if (!thing && !where && !after && !isReply && audience.only && !/(?:^| )(?:pour|a|avec|seulement|uniquement|juste)(?: |$)/.test(textOf(list))) return null;
    return { ...post, ...audience };
}

// --- Les listes de personnes

const RESERVED = /^(?:admins?|membres?|groupes?|commandes?|contacts?|mots?|phrases?|statuts?|alertes?|promesses|avertissements?|reposts?|bannis|musiques?|chansons?|videos?)(?: |$)/;
const LIST = '(?:(?:la|ma|une|cette|un|l) )?(?:nouvelle )?(?:liste|groupe de personnes)';
const NAMED = `${LIST}(?: (?:de |des |du |d )?(?:nommee? |appelee? |qui s appelle )?(?<list>.+?))`;
const LIST_RULES = [
    ['lists_create', `^(?:cree|fais|faire|fabrique|enregistre|note|prepare|ouvre|commence|make)(?: moi)? ${NAMED} (?:avec|contenant|composee? de|dedans il y a|with) (?<people>.+)$`],
    ['lists_create', `^${NAMED} (?:avec|contenant|with) (?<people>.+)$`],
    ['lists_create', `^(?:cree|fais|fabrique|prepare|commence|make)(?: moi)? ${NAMED}$`],
    ['lists_add', `^(?:ajoute|ajouter|rajoute|mets|met|mettre|inclus|add)(?: aussi)? (?<people>.+?) (?:a|dans|sur|to) ${NAMED}$`],
    ['lists_remove', `^(?:enleve|enlever|retire|retirer|supprime|supprimer|efface|vire|sors|ote|remove)(?: aussi)? (?<people>.+?) (?:de|dans|from) ${NAMED}$`],
    ['lists_erase', `^(?:supprime|supprimer|efface|effacer|enleve|retire|jette|delete)(?: moi)? ${NAMED}$`],
    ['lists_show', `^(?:(?:montre|affiche|donne|dis|voir|ouvre)(?: moi)? )?(?:qui (?:est|sont|il y a|y a) (?:dans|sur) |qui (?:il )?y a (?:dans|sur) |c est qui dans |les (?:gens|personnes) de )${NAMED}$`],
    ['lists_show', `^(?:montre|affiche|donne|voir)(?: moi)? ${NAMED}$`],
    ['lists_show', '^(?:(?:montre|affiche|donne|dis|voir|c est quoi|quelles sont|liste)(?: moi)? )?(?:toutes )?mes listes(?: de (?:personnes|gens|contacts))?$|^(?:quelles listes|combien de listes)(?: est ce que)? j ai$|^j ai quelles listes$']
].map(([action, source]) => [action, new RegExp(source)]);

function parseLists(input) {
    if (!/\blist/i.test(plain(input))) return null;
    // « liste famille : maman, Kofi »
    const list = read(input.replace(/\s*:\s*(?=\S)/, ' avec '));
    for (const [action, pattern] of LIST_RULES) {
        if (!pattern.test(textOf(list))) continue;
        const found = find(list, pattern) || {};
        const name = found.list && written(found.list).replace(/^(?:(?:pour|de|des|du|les|la|le|mes|ma|mon)\s+)+(?=\S)/i, '');
        if (found.list && (!name || found.list.length > 4 || RESERVED.test(textOf(found.list)))) return null;
        // « la liste des admins » : une autre fonction
        if (action === 'lists_show' && name && /liste (?:des|du) /.test(textOf(list))) return null;
        const people = found.people && readPeople(found.people);
        if (found.people && !people) return null;
        if (/^lists_(?:add|remove)$/.test(action) && people.names.some(({ name: one }) => one.length < 2)) return null;
        return { action, ...(name && { list: name }), ...(people && { people: people.names, whole: people.whole }), ...(action === 'lists_create' && !people && { refused: 'people' }) };
    }
    return null;
}

const parsePublish = (input, options) => parseLists(input) || parsePost(input, options);

module.exports = { parsePublish, REFUSALS };
