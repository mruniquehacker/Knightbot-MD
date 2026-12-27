// « Qui a lu mon message sans répondre ? ». La partie de lib/langage.js qui comprend ces phrases. Aucune IA, aucun réseau.
//   { action: 'seen_show', all, place }   all : la question est « qui a lu ? », sans parler de réponse
//        place : { type: 'name' } « dans le groupe Famille » ; absente : le message cité, ou cette discussion
//   refused : une clé de REFUSALS
const { words, find, written, tidy, textOf } = require('./mots');

const REFUSALS = {
    status: 'Je ne sais pas encore dire qui regarde tes statuts. Ton téléphone le montre : ouvre ton statut, puis l\'œil en bas.',
    unread: 'Je ne peux pas te dire qui n\'a PAS lu : certains ont coupé leurs confirmations de lecture. Je peux te dire qui a lu : « .bot qui a lu mon message sans répondre ? ».'
};

const WHO = '(?:(?:dis|montre|donne)(?: moi)? )?(?:c est qui (?:qui )?|qui est ce qui |est ce que quelqu un |y a qui qui |(?:tous )?(?:ceux|les gens) qui |la liste de ceux qui |qui )';
const READ = '(?:deja )?(?:lu|lus|lue|vu|vus|vue|ouvert|regarde|consulte|ecoute)';
const MESSAGE = '(?:(?:mon|ce|le|mes|ces|les|ma|dernier|derniers|petit) )*(?:messages?|vocal|vocaux|photo|video|sms)(?: la)?';
const REPLY = '(?:repondre|reponse|repondu|repond|reagir|rien dire|rien ecrire|me repondre|donner de reponse)';
const SILENT = `(?:sans (?:meme )?(?:me |y |m )?${REPLY}|(?:et|mais) (?:qui )?(?:n |ne |m |me |y )*(?:a |ont |est |veut )?(?:pas |rien )+(?:encore )?(?:${REPLY}|dit|ecrit)|(?:et |mais )?(?:rien|pas de reponse|pas repondu|silence))`;
const RULES = [
    [`^${WHO}(?:n |ne )?(?:a|ont) (?:pas|jamais|toujours pas) (?:encore )?${READ}(?: ${MESSAGE})?$`, () => ({ refused: 'unread' })],
    [`^${WHO}(?:m )?(?:a|ont) ${READ} (?:${MESSAGE} )?(?:et |mais )?${SILENT}$`, () => ({})],
    [`^${WHO}(?:a|ont) ${READ} ${MESSAGE}$`, () => ({ all: true })],
    [`^${WHO}(?:l )?(?:a|ont) (?:lu|vu) ca$`, () => ({ all: true })],
    // « mis en vu », « laissé en vu »
    [`^${WHO}(?:m |me |nous )?(?:a|ont) (?:mis|mit|laisse|laisser|laisses|mettre) (?:${MESSAGE} )?(?:en|sur|au) (?:vu|vue|lu)(?: ${SILENT})?$`, () => ({})],
    [`^${WHO}(?:me |m )(?:met|mets|laisse|laissent|mettent) en (?:vu|vue|lu)$`, () => ({})],
    [`^${WHO}(?:ne |n )?(?:m |y )?(?:a|ont) (?:pas|toujours pas|jamais|rien) (?:encore )?(?:repondu|repondre)(?: a ${MESSAGE})?$`, () => ({})],
    [`^${WHO}ignore(?:nt)? ${MESSAGE}$`, () => ({})],
    ['^(?:les )?(?:vus?|lus?) (?:mais )?sans (?:reponse|repondre)$', () => ({})]
].map(([source, make]) => [new RegExp(source), make]);

// « … dans le groupe Famille » -> la phrase, et où
function split(list) {
    const here = find(list, /^(?<rest>.+?) (?:ici|(?:dans|sur) (?:ce|cette|cet|le) (?:groupe|discussion|conversation|chat))$/);
    if (here) return { rest: here.rest };
    const found = find(list, /^(?<rest>.+?) (?:dans|sur|du) (?:le )?groupe (?<name>.+)$/);
    if (!found) return { rest: list };
    const name = written(found.name);
    return { rest: found.rest, place: { type: 'name', name, names: [name], kind: 'group' } };
}

function parseSeen(input) {
    const { rest, place } = split(tidy(words(input)).filter(({ c }) => c !== '¤'));
    const text = textOf(rest);
    if (!/(?:^| )(?:qui|ceux|vus?|lus?)(?: |$)/.test(text)) return null;
    if (new RegExp(`^${WHO}(?:(?:a|ont) ${READ}|regardent?) (?:mon|mes|ce) (?:dernier |derniers )?statuts?$`).test(text)) return { action: 'seen_show', refused: 'status' };
    for (const [pattern, make] of RULES) if (pattern.test(text)) return { action: 'seen_show', ...make(), ...(place && { place }) };
    return null;
}

module.exports = { parseSeen, REFUSALS };
