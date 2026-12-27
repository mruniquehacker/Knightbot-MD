// « Qui a quitté le groupe ? », « préviens-moi quand quelqu'un part ». La partie de lib/langage.js qui comprend ces phrases.
// Aucune IA, aucun réseau. moves : ce qui est demandé, parmi 'left' (départs et exclusions), 'admin', 'name', 'photo'.
//   { action: 'moves_show', moves, target, place, period }   la liste
//   { action: 'radar_add' | 'radar_off', moves, target, place }   l'alerte, gardée avec celles du radar (commands/radar.js)
//        place : { type: 'name' } | { type: 'here' } « ce groupe » | { type: 'all' } « mes groupes » ;
//                absente : ce groupe si la phrase y est écrite, sinon tous
//   refused : une clé de REFUSALS
// « préviens quand quelqu'un quitte le groupe », sans « moi », est le message d'au revoir (.goodbye) : pas ici.
const { words, find, written, tidy, textOf } = require('./mots');
const { takePeriod } = require('./periode');
const { forPeriod } = require('./langageRapport');
const { WARN, WHEN, SOMEONE, OFF, turn } = require('./langageRadar');

const ALL = ['left', 'admin', 'name', 'photo'];
const REFUSALS = {
    leave: 'Je ne quitte pas un groupe à ta place : fais-le sur ton téléphone. Pour voir les départs : « .bot qui a quitté le groupe ? ».',
    joined: 'Je note les départs, pas encore les arrivées. Tu peux demander : « .bot qui a quitté le groupe ? ».',
    here: 'Quel groupe ? Écris-le dans le groupe, ou donne son nom : « .bot qui a quitté le groupe Famille ? ».'
};

const GONE = '(?:vires?|virer|exclus?|exclue|exclure|retires?|retirer|ejectes?|ejecter|kick|kicke|kicker|sortis?|bannis?|bannir|renvoyes?|degages?)';
const LEAVE = `(?:quittent?|quitter|quitte|part|partent|pars|parte|sort|sortent|s en va|se barre|se casse|disparait|(?:est|a ete|s est fait|se fait|soit) (?:${GONE}|partis?|sortis?)|a quitte)`;
const LEFT = `(?:(?:a|ont|vient de|viennent de) (?:deja )?(?:quittes?|quitter)|(?:est|sont) (?:partis?|sortis?|partie|sortie)|(?:s est|se sont) (?:barres?|casses?|tires?|sauves?)|(?:a ete|ont ete|s est fait|se sont fait|est|sont) ${GONE}|n est plus|ne sont plus|n est plus la)`;
const PHOTO = '(?:photos?|pp|image|icone|profil|photo de profil)';
const DEPARTURES = '(?:departs?|sorties?|exclusions?)(?: discretes?| discrets?)?';
const WHO = '(?:(?:dis|montre|donne)(?: moi)? )?(?:c est qui (?:qui )?|qui est ce qui |est ce qu(?:e quelqu un| on) |y a qui qui |(?:tous )?(?:ceux|les gens|les personnes) qui |la liste de ceux qui |qui |combien de (?:personnes|gens|membres) )';
const JOIN = '(?:rejoint|rejoignent|entre|arrive|arrivent|est (?:ajoute|entre|arrive|rentre)|a rejoint|ont rejoint|integre)';

// [motif, ce qui est demandé, place obligatoire]
const QUESTIONS = [
    [`^${WHO}${JOIN}$`, 'joined', true],
    [`^${WHO}${LEFT}$`, ['left']],
    [`^(?:(?:montre|donne|dis|affiche|liste)(?: moi)? |il y a eu |y a eu )?(?:les |des |mes |tous les |quels sont les |la liste des |derniers )*${DEPARTURES}$`, ['left']],
    [`^${WHO}a ${GONE} (?<who>.+)$`, ['left']],
    [`^(?:est ce que |c est vrai que )?(?<who>.+?) (?:a|vient de) (?:quitte|quitter)$`, ['left'], true],
    [`^(?:est ce que |c est vrai que )?(?<who>.+?) (?:est parti|est partie|a ete ${GONE}|s est fait ${GONE})(?: par qui)?$`, ['left'], true],
    [`^${WHO}(?:est|sont|a ete|ont ete|vient d etre) (?:devenus?|devenue|passes?|nommes?|mis|promus?)(?: nouvel| nouveaux?)? admins?$`, ['admin']],
    [`^${WHO}a (?:nomme|mis|promu|ajoute) (?:quelqu un |un |un nouvel |des )?admins?$`, ['admin']],
    ['^(?:(?:montre|donne|dis)(?: moi)? |qui sont |c est qui |c est quoi |y a )?(?:les |le |des |un )?(?:nouveaux?|nouvel|derniers?) admins?$', ['admin']],
    [`^${WHO}(?:a |ont )(?:change|modifie|renomme|touche)(?: a)?(?: le| de)? (?:nom|titre)$|^${WHO}a renomme$`, ['name'], true],
    [`^${WHO}(?:a |ont )(?:change|modifie|mis|enleve|retire|supprime|touche)(?: a)?(?: la| une| de)?(?: nouvelle)? ${PHOTO}$`, ['photo'], true],
    ['^(?:(?:dis|montre)(?: moi)? )?(?:qu est ce qui|ce qui|il y a quoi qui|quoi) (?:a|s est) (?:change|bouge|modifie)$|^(?:montre(?: moi)? )?(?:les |tous les )?(?:changements|mouvements|nouveautes)$', ALL, true]
].map(([source, ...rest]) => [new RegExp(source), ...rest]);

const EVENTS = [
    [`^(?:${SOMEONE}|.+) ${JOIN}$|^(?:il y a |y a )(?:un nouveau|des nouveaux|un nouvel arrivant)(?: membres?)?$`, 'joined'],
    [`^${SOMEONE} (?:nous )?${LEAVE}$`, ['left']],
    [`^${SOMEONE} (?:vire|exclut|exclu|retire|ejecte|sort) (?:quelqu un|un membre|une personne)$|^(?:il y a |y a )?(?:un |des |les )?${DEPARTURES}$`, ['left']],
    [`^${SOMEONE} (?:devient|est nomme|est mis|passe|est|est promu|nomme|met) (?:un |quelqu un )?(?:nouvel |nouveau )?admin$|^(?:il y a |y a )?(?:un |des |les )?(?:nouvel|nouveaux?) admins?$`, ['admin']],
    [`^(?:${SOMEONE} (?:change|modifie|touche)(?: au| le| de)? nom|le nom (?:change|est change|est modifie))$|^${SOMEONE} renomme$`, ['name'], true],
    [`^(?:${SOMEONE} (?:change|modifie|enleve|retire|touche)(?: a)?(?: la| de)? ${PHOTO}|la photo (?:change|est changee?|est modifiee?))$`, ['photo'], true],
    ['^(?:quelque chose|ca|tout|quoi que ce soit|tout ce qui|il y a du) ?(?:change|bouge|changement|mouvement)?$|^(?:il y a |y a )?(?:un |des |les |tous les |du )?(?:changements?|mouvements?)$', ALL, true],
    [`^(?<who>.+?) ${LEAVE}$`, ['left'], true]
].map(([source, ...rest]) => [new RegExp(source), ...rest]);

const nameOf = (list) => {
    const name = list && written(list);
    return name && list.length <= 5 && !list.some(({ c }) => /^(?:qui|que|quoi|quelqu|si|ne|pas|je|tu|il|elle|n|a|est|me|m|mon|ma|mes|sa|son|ses|le|la|les|un|une|ce)$/.test(c)) ? { type: 'name', name, names: [name] } : null;
};

// « … le groupe Famille » -> la phrase, et où
function split(list) {
    const cutAt = (pattern) => find(list, pattern)?.rest;
    let rest = cutAt(/^(?<rest>.+?)(?: (?:de|dans|sur|a))? (?:mes|tous les|tous mes|les|n importe quel|un) groupes?$/);
    if (rest) return { rest, place: { type: 'all' } };
    rest = cutAt(/^(?<rest>.+?) (?:ici|(?:de |dans |sur |a )?(?:ce|cet|notre) groupe(?: ci| la)?)$/);
    if (rest) return { rest, place: { type: 'here' } };
    const found = find(list, /^(?<rest>.+?)(?: (?:de|dans|sur|a))? (?:le|du|au) groupe(?: (?<name>.+))?$/);
    if (!found) return { rest: list };
    const name = found.name && written(found.name);
    return { rest: found.rest, near: true, ...(name && { place: { type: 'name', name, names: [name], kind: 'group' } }) };
}

function match(rules, { rest, place, near }) {
    const text = textOf(rest);
    for (const [pattern, moves, needsGroup] of rules) {
        if (!pattern.test(text) || (needsGroup && !place && !near)) continue;
        if (moves === 'joined') return { refused: 'joined' };
        const { who } = find(rest, pattern) || {};
        const target = who && nameOf(who);
        if (who && !target) continue;
        return { moves, ...(target && { target }), ...(place && { place }) };
    }
    return null;
}

const slice = (list, pattern) => find(list, pattern)?.what;
const LEAD = new RegExp(`^(?=.* moi )${WARN} (?:${WHEN}|pour|de|des) (?<what>.+)$`);
const STOP = new RegExp(`^${OFF} (?:${WHEN} |pour |sur |de |des )?(?<what>.+)$`);
const WATCH = /^(?:surveille|guette)(?: moi)?(?: (?<what>.+))?$/;

function parseMoves(input, { now = Date.now() } = {}) {
    let list = turn(tidy(words(input)).filter(({ c }) => c !== '¤'));
    // « la photo du groupe change » -> « la photo change du groupe »
    const inside = find(list, /^(?<a>.* (?:la photo|le nom)) (?<g>du groupe) (?<b>(?:change|est changee?|est modifiee?))$/);
    if (inside) list = [...inside.a, ...inside.b, ...inside.g];
    const text = textOf(list);

    const stop = slice(list, STOP);
    if (stop) {
        // « arrête de surveiller le groupe »
        const group = /surveill|guett/.test(text) && find(stop, /^(?<rest>(?:le|ce) groupe)(?: (?<name>.+))?$/);
        if (group) return { action: 'radar_off', moves: ALL, ...(group.name && { place: { type: 'name', name: written(group.name), names: [written(group.name)], kind: 'group' } }) };
        const found = match(EVENTS, split(stop));
        return found && !found.refused ? { action: 'radar_off', ...found } : null;
    }
    const what = slice(list, LEAD);
    if (what) {
        const found = match(EVENTS, split(what));
        return found && { action: 'radar_add', ...found };
    }
    if (WATCH.test(text)) {
        const wanted = slice(list, WATCH) || [];
        const group = find(wanted, /^(?<rest>(?:le|ce) groupe)(?: (?<name>.+))?$/);
        if (group) return { action: 'radar_add', moves: ALL, ...(group.name && { place: { type: 'name', name: written(group.name), names: [written(group.name)], kind: 'group' } }) };
        const found = wanted.length && match(EVENTS, split(wanted));
        return found && !found.refused && !found.target ? { action: 'radar_add', ...found } : null;
    }

    if (/^(?:quitte|quitter|sors|sort)(?: moi)? (?:de )?(?:le|du|ce|ces|mes|les) groupes?(?: .+)?$/.test(text)) return { action: 'moves_show', refused: 'leave' };
    const { period, rest } = takePeriod(forPeriod(list), now) || {};
    const found = match(QUESTIONS, split(period ? rest : list));
    return found && { action: 'moves_show', ...found, ...(period && { period }) };
}

module.exports = { parseMoves, REFUSALS, ALL };
