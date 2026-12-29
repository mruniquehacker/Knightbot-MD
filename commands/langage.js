// ".bot <phrase>" : lib/langage.js comprend la phrase (sinon lib/langageProche.js cherche la plus proche), puis les fonctions des commandes existantes
// font le travail. Réservé au numéro relié (message envoyé par moi), comme .repost, .sup et .vv.
// Les questions se posent dans la discussion où la phrase a été écrite ; les résultats des réglages
// et de la republication arrivent, comme d'habitude, dans la discussion avec moi-même.
const { pending, pack, unpack, inSelfChat, chatOf } = require('../lib/questions');
const { parse, complete, describe } = require('../lib/langage');
const { REFUSALS, MAX_PEOPLE } = require('../lib/langageStatuts');
const { understand } = require('../lib/langageProche');
const { SOON } = require('../lib/langageBientot');
const { isOwn } = require('../lib/nouveautes');
const account = require('../lib/account');
const comptes = require('../lib/comptes');
const { restOf, isDemand } = require('../lib/langageBot');
const phrases = require('../lib/phrases');
const { mayRestart } = require('./redemarrer');
const viewonce = require('./viewonce');
const antidelete = require('./antidelete');
const repost = require('./repost');
const monStatut = require('./monstatut');
const credit = require('./credit');
const anticall = require('./anticall');
const song = require('./song');
const video = require('./video');
const tiktok = require('./tiktok');
const instagram = require('./instagram');
const sticker = require('./sticker');
const facebook = require('./facebook');
const helpCommand = require('./help');
const { rubriqueIn } = require('../lib/menu');
const archive = require('../lib/archive');
const myData = require('../lib/myData');
const memoire = require('./memoire');
const modifies = require('./modifies');
const promesses = require('./promesses');
const rapport = require('./rapport');
const radar = require('./radar');
const vu = require('./vu');
const sorties = require('./sorties');
const publier = require('./publier');
const verrouille = require('./verrouille');
const fans = require('./fans');
const coffre = require('./coffre');
const programme = require('./programme');
const question = require('./question');
const bilan = require('./bilan');
const carte = require('./carte');
const wrapped = require('./wrapped');
const amitie = require('./amitie');
const flammes = require('./flammes');
const proches = require('./proches');
const nouveautes = require('./nouveautes');
const nameSearch = require('../lib/nameSearch');
const { unwrap } = require('../lib/messageContent');
const choix = require('../lib/choix');
const { buildContext, withCommand } = require('../lib/context');
const { findMember } = require('../lib/identity');
const { reasonOf } = require('../lib/groupMembers');

// lit les exemples dès le démarrage : la première phrase ne fait pas attendre le bot (les tests s'en passent : 0,6 s à chaque faux bot)
if (!process.env.SANS_PRECHAUFFE) understand('tu es là');

const MAX_SENT = 30; // statuts envoyés d'un coup, au plus
const BOT = /^\.\s*bot(?![\p{L}\p{N}_-])/iu;

const NOT_UNDERSTOOD = 'Je ne sais pas encore faire ça. Écris .menu pour voir la liste.';

const textOf = (message) => (message.message?.conversation || message.message?.extendedTextMessage?.text || '').trim();
// une phrase peut aussi être la légende d'une photo ou d'une vidéo
const captionOf = (message) => (message.message?.imageMessage?.caption || message.message?.videoMessage?.caption || '').trim();
const contextOf = (message) => message.message?.extendedTextMessage?.contextInfo;
const quotedTextOf = (message) => {
    const { content } = unwrap(contextOf(message)?.quotedMessage);
    return (content?.conversation || content?.extendedTextMessage?.text || content?.imageMessage?.caption || content?.videoMessage?.caption || '').trim();
};
const wordsIn = (text) => text.split(/\s+/).filter(Boolean).length;

// La mémoire du bot : questions, listes et réponses vont toujours dans ma discussion avec moi-même,
// même si la phrase est écrite ailleurs. La réponse (« oui ») y est donc attendue aussi.
// Pareil pour mes statuts envoyés à quelqu'un : personne d'autre ne voit à qui.
const PRIVATE = ['status_send', 'data_show', 'data_erase', 'data_keep', 'archive_search', 'archive_deleted', 'missed_show', 'choices_forget',
    'promise_list', 'promise_add', 'promise_done', 'report_now', 'report_set', 'report_state', 'radar_add', 'radar_off', 'radar_list', 'seen_show', 'moves_show',
    'post_send', 'lists_create', 'lists_add', 'lists_remove', 'lists_erase', 'lists_show', 'lock_show', 'lock_stop', 'fans_show',
    'vault_put', 'vault_list', 'vault_get', 'vault_drop', 'vault_empty', 'plan_add', 'plan_list', 'plan_cancel', 'plan_now', 'survey_show', 'survey_image',
    'recap_make', 'wrap_make', 'card_make', 'bond_show', 'flames_show', 'flames_set', 'close_show', 'news_show', 'news_set', 'news_send'];
const isRestart = (intent) => intent?.action === 'command' && intent.name === 'restart';
const isAccounts = (intent) => intent?.action === 'command' && ['pair', 'unpair', 'comptes'].includes(intent.name);
const isOwners = (intent) => isRestart(intent) || isAccounts(intent) || intent?.action === 'news_send'; // le propriétaire du bot seulement
// .pair, .unpair et .comptes : le compte principal, comme la commande tapée (access: 'server')
const mayDo = (intent) => !isOwners(intent) || (isAccounts(intent) ? account.current().main : mayRestart());
const isPrivate = (intent) => PRIVATE.includes(intent?.action) || isRestart(intent) || isAccounts(intent) || (intent?.action === 'message_edited' && intent.mode === 'once');
const waitingIn = (ctx, intent) => (isPrivate(intent) ? 'moi' : chatOf(ctx.sock, ctx.message));

const say = (ctx, text) => (isPrivate(ctx.intent) ? tell(ctx, text) : ctx.sock.sendMessage(ctx.message.key.remoteJid, { text }));
// Résultat d'un réglage : dans ma discussion avec moi-même, rien chez les autres
const tell = (ctx, text) => ctx.sock.sendMessage(viewonce.getOwnerJid(ctx.sock), { text });

const nameOfTarget = (target) => nameSearch.nameOfLabel(target.label);
// Hors de ma discussion, une liste ne montre pas les numéros en entier
const discreet = (ctx, label) => (inSelfChat(ctx.sock, ctx.message) ? label
    : label.replace(/\+(\d+)/, (_, digits) => `…${digits.slice(-4)}`));

// ---------------------------------------------------------------------------
// Qui est visé ?
// ---------------------------------------------------------------------------

// Cherche chaque nom l'un après l'autre : le nom entier d'abord, puis ses parties.
// Plusieurs contacts possibles : liste numérotée. Après la réponse, la demande est reprise du début,
// avec le choix fait (ctx.chosen).
async function findTargets(ctx, queries, options, done, found = []) {
    if (!queries.length) return done(found);
    const [query, ...rest] = queries;
    const next = (target) => findTargets(ctx, rest, options, done, [...found, { ...target, role: query.role }]);
    const id = [query.role, query.kind, query.name].join('|');
    if (ctx.chosen?.[id]) return next(ctx.chosen[id]);

    const name = ctx.renamed?.[id] || query.name;
    const result = await viewonce.resolveTarget(ctx.sock, ctx.message, name, 'on',
        { command: '.bot', peopleOnly: query.peopleOnly ?? options.peopleOnly, what: options.what });

    if (result.choices) {
        // « du groupe X » ou « du contact X » départage
        const wanted = { group: 'chat', contact: 'contact' }[query.kind];
        const narrowed = result.choices.filter((choice) => choice.scope === wanted);
        const choices = narrowed.length ? narrowed : result.choices;
        if (choices.length === 1) return next(choices[0]);
        repost.clearChoice(); // le prochain « 1 » répond à cette liste-ci
        pending.set(waitingIn(ctx, ctx.intent), {
            kind: 'choice', message: pack(ctx.message), choices, id, intent: ctx.intent, chosen: ctx.chosen || {}, renamed: ctx.renamed
        });
        const lines = choices.map((c, i) => `${i + 1}. ${discreet(ctx, c.label)}${c.detail || ''}`);
        const more = !narrowed.length && result.total > choices.length ? `\n… et ${result.total - choices.length} autres : précise le nom.` : '';
        return say(ctx, `Plusieurs résultats pour « ${name} » :\n${lines.join('\n')}${more}\n\nRéponds juste avec le numéro (5 minutes).`);
    }
    if (result.error) {
        if (query.parts?.length > 1) {
            const parts = query.parts.map((name) => ({ name, role: query.role, kind: query.kind }));
            return findTargets(ctx, [...parts, ...rest], options, done, found);
        }
        if (!options.failed) return say(ctx, result.error); // une seule personne introuvable : rien n'est fait
        // un statut : rien ne part, et je demande qui c'est au lieu de faire retaper toute la phrase
        repost.clearChoice();
        pending.set(waitingIn(ctx, ctx.intent), { kind: 'who', message: pack(ctx.message), id, intent: ctx.intent, chosen: ctx.chosen || {}, renamed: ctx.renamed || {} });
        return say(ctx, `${options.failed}${result.error}\n\nC'est qui ? Réponds avec son nom ou son numéro, ou *non* (5 minutes).`);
    }
    return next(result);
}

const queryOf = (target) => {
    if (target?.type === 'here') return [{ name: 'ici' }];
    if (target?.type === 'name') return [{ name: target.name, parts: target.names, kind: target.kind }];
    return [];
};

// ---------------------------------------------------------------------------
// Les actions
// ---------------------------------------------------------------------------

function play(ctx, { query, video: wantsVideo }) {
    return (wantsVideo ? video : song)(ctx.sock, ctx.message.key.remoteJid, ctx.message, query);
}

let commands = null;
const commandList = () => (commands ||= require('../lib/commandLoader').loadCommands()); // chargé au premier besoin : ce fichier en fait partie

// Mon message, avec la commande à la place de la phrase. La photo, la citation et les mentions restent.
function asCommand(message, text, people) {
    const content = message.message || {};
    const media = ['imageMessage', 'videoMessage'].find((type) => content[type]);
    if (media) return { ...message, message: { ...content, [media]: { ...content[media], caption: text } } };
    const contextInfo = { ...content.extendedTextMessage?.contextInfo, ...(people.length ? { mentionedJid: people } : {}) };
    return { ...message, message: { extendedTextMessage: { ...content.extendedTextMessage, text, contextInfo } } };
}

// Lance une vraie commande, avec ses vérifications habituelles. Ses réponses citent ma phrase, pas la commande.
async function launch(ctx, { name, args }, people) {
    const { runCommand } = require('../lib/commandLoader');
    const { message } = ctx;
    const asked = asCommand(message, `.${name}${args ? ` ${args}` : ''}`, people);
    if (ctx.answeredAt) asked.messageTimestamp = ctx.answeredAt; // « 1 » à une proposition : la demande date de maintenant
    const sock = Object.create(ctx.sock, {
        sendMessage: { value: (to, content, options) => ctx.sock.sendMessage(to, content, options?.quoted === asked ? { ...options, quoted: message } : options) }
    });
    const context = buildContext(sock, asked, message.key.participant || message.key.remoteJid, true);
    const found = commandList().find(context.userMessage);
    if (!found) throw new Error(`commande .${name} introuvable`);
    try {
        await runCommand(found.command, withCommand(context, found));
    } catch (error) {
        console.error(`Phrase traduite en .${name}, échec :`, error);
        await say(ctx, `❌ Ça n'a pas marché : ${reasonOf(error)}.`);
    }
}

// Une commande dite en phrase. « exclus Paul » : Paul est cherché dans mes contacts, puis dans le groupe.
function runNamed(ctx, intent) {
    const chatId = ctx.message.key.remoteJid;
    const isGroup = chatId.endsWith('@g.us');
    if (intent.group && !isGroup) return say(ctx, 'Écris cette phrase dans le groupe concerné.');
    if (intent.people) return launch(ctx, intent, intent.people);
    return findTargets(ctx, queryOf(intent.target), { peopleOnly: true }, async (targets) => {
        const members = targets.length && isGroup ? (await ctx.sock.groupMetadata(chatId)).participants || [] : [];
        const people = [];
        for (const target of targets) {
            const member = findMember(members, target.ids);
            // les autres commandes n'ont de sens que pour un membre ; .ban vaut partout
            if (isGroup && !member && !['ban', 'unban'].includes(intent.name)) return say(ctx, `❌ ${nameOfTarget(target)} n'est pas dans ce groupe.`);
            people.push(member?.id || target.ids[0]);
        }
        // trouvée par son nom : je montre qui j'ai compris avant d'exclure
        if (intent.name === 'kick' && people.length) {
            return confirm(ctx, { ...intent, people }, `Exclure ${targets.map((target) => discreet(ctx, target.label)).join(' et ')} du groupe ?\nRéponds *oui* (5 minutes).`);
        }
        return launch(ctx, intent, people);
    });
}

async function download(ctx, url) {
    const { sock, message } = ctx;
    const chatId = message.key.remoteJid;
    let host = '';
    try {
        host = new URL(url).hostname.toLowerCase();
    } catch (_) { /* lien mal écrit : traité comme un site inconnu */ }
    const from = (...domains) => domains.some((domain) => host === domain || host.endsWith(`.${domain}`));

    if (from('tiktok.com')) return tiktok(sock, chatId, message);
    if (from('instagram.com', 'instagr.am')) return instagram(sock, chatId, message);
    if (from('facebook.com', 'fb.watch')) return facebook(sock, chatId, message, url);
    if (from('youtube.com', 'youtu.be')) return video(sock, chatId, message, url);
    return say(ctx, 'Je sais télécharger les liens TikTok, Instagram, Facebook et YouTube.');
}

function republish(ctx, intent) {
    if (intent.mode === 'reply') return repost.respond(ctx.sock, () => repost.repostQuoted(ctx.sock, ctx.message));
    const { type, count, index } = intent.selection;
    const selector = type === 'index' ? { kind: 'index', n: index } : { kind: type, n: count };
    return findTargets(ctx, queryOf(intent.target), { peopleOnly: true }, (targets) =>
        repost.respond(ctx.sock, async () => {
            const replies = [];
            for (const target of targets) replies.push(await repost.repostFrom(ctx.sock, target, selector));
            return replies.join('\n');
        }));
}

// « envoie mon dernier statut à Josias » : tout le monde est trouvé avant le premier envoi
function sendMine(ctx, intent) {
    const { error, list } = monStatut.pick(intent, contextOf(ctx.message));
    if (error) return tell(ctx, error);
    if (intent.to.type === 'me') return repost.respond(ctx.sock, () => monStatut.sendToMe(ctx.sock, list));
    const { name, names } = intent.to;
    // « Awa et Fils » peut être un seul contact
    const whole = names?.length > 1 && nameSearch.getContacts().some((contact) => nameSearch.normalize(contact.name) === nameSearch.normalize(name));
    const queries = intent.to.type === 'here' ? [{ name: 'ici' }] : (whole ? [name] : names).map((one) => ({ name: one }));
    if (queries.length > MAX_PEOPLE) return tell(ctx, REFUSALS.many);
    return findTargets(ctx, queries, { peopleOnly: true, what: 'Mes statuts' }, (targets) => repost.respond(ctx.sock, () => monStatut.send(ctx.sock, list, targets)));
}

function cancelRepost(ctx, intent) {
    const { type, count } = intent.selection;
    // l'historique ne garde que le nom de l'auteur
    const names = intent.target ? [intent.target.name, ...intent.target.names] : [];
    const match = (entry) => !names.length || names.some((name) => nameSearch.search(name, [{ name: entry.name || '' }]).length);
    return repost.respond(ctx.sock, () => repost.cancel(ctx.sock, { count: type === 'all' ? 100 : count, match }));
}

// Statuts enregistrés d'une personne (ou de tout le monde), du plus ancien au plus récent
async function statusesOf(sock, ids) {
    const wanted = ids && new Set(ids);
    const found = [];
    for (const status of antidelete.statusStore.all()) {
        if (status.entry.revoked || status.entry.type === 'album') continue;
        if (!wanted || (await viewonce.identitiesOf(sock, status.entry.senderIds)).some((id) => wanted.has(id))) found.push(status);
    }
    return found.sort((a, b) => a.entry.time - b.entry.time || a.entry.received - b.entry.received);
}

// Renvoie combien sont partis ; s'arrête au premier échec
async function sendStatuses(sock, list) {
    let sent = 0;
    for (const { name, entry } of list.slice(-MAX_SENT)) {
        try {
            await antidelete.sendStatus(sock, name, entry);
            sent++;
        } catch (error) {
            console.error('Envoi d\'un statut enregistré échoué :', error.message);
            break;
        }
    }
    return { sent, asked: Math.min(list.length, MAX_SENT), left: Math.max(0, list.length - MAX_SENT) };
}

const sentLine = ({ sent, asked, left }, who) => {
    const of = who ? ` de ${who}` : '';
    if (sent < asked) return `❌ ${sent} statut(s)${of} envoyé(s) sur ${asked}, puis l'envoi a échoué.`;
    const rest = left ? ` Les ${left} plus anciens ne sont pas envoyés : demande par contact.` : '';
    return `✅ ${sent === 1 ? `Statut${of} envoyé` : `${sent} statuts${of} envoyés`} dans ta discussion.${rest}`;
};

// « envoie-moi le dernier statut de X » : ce qui est déjà enregistré, une seule fois
function fetchStatuses(ctx, intent) {
    const { type, count, index } = intent.selection;
    const pick = (list) => repost.select(list, type === 'index' ? { kind: 'index', n: index } : { kind: type, n: count });
    const run = async (targets) => {
        const lines = [];
        for (const target of targets) {
            const list = pick(await statusesOf(ctx.sock, target.ids));
            const who = target.ids ? nameOfTarget(target) : '';
            if (!list.length) lines.push(`❌ Aucun statut actif enregistré${who ? ` pour ${who}` : ''}.`);
            else lines.push(sentLine(await sendStatuses(ctx.sock, list), who));
        }
        return tell(ctx, lines.join('\n'));
    };
    if (intent.target.type === 'all') return run([{}]);
    return findTargets(ctx, queryOf(intent.target), { peopleOnly: true }, run);
}

// « ce statut » : celui auquel la phrase répond
async function fetchQuoted(ctx) {
    const id = contextOf(ctx.message)?.stanzaId;
    const status = id && antidelete.statusStore.all()
        .find((s) => s.name === antidelete.statusStore.nameOf(id) || s.entry.copies?.includes(id));
    if (!status || status.entry.revoked) {
        return say(ctx, '❌ Je n\'ai pas ce statut : plus de 24 h, supprimé par son auteur, ou non enregistré par le bot.');
    }
    return tell(ctx, sentLine(await sendStatuses(ctx.sock, [status]), ''));
}

// general(on), rule(cible, on) : changent le réglage et renvoient la réponse ; rules() : nombre d'exceptions
const ofAntidelete = (name, peopleOnly) => ({
    peopleOnly,
    general: (on) => antidelete.setGeneral(name, on),
    rule: (target, on) => antidelete.applyRule(name, target, on ? 'on' : 'off'),
    rules: () => antidelete.ruleCount(name)
});
const ofModule = (plugin, peopleOnly) => ({
    peopleOnly,
    general: plugin.setGeneral,
    rule: (target, on) => plugin.applyRule(target, on ? 'on' : 'off'),
    rules: plugin.ruleCount
});
const SETTINGS = {
    status_save: ofAntidelete('statutsave', true),
    status_deleted: ofAntidelete('statutsup', true),
    message_deleted: ofAntidelete('sup', false),
    message_edited: ofModule(modifies, false),
    view_once: ofModule(viewonce, false),
    calls: { ...ofModule(anticall, true), what: 'Les appels' }
};

// Réglage permanent : on / off, pour tous, une discussion ou des contacts, avec des exceptions
function setting(ctx, intent) {
    const { peopleOnly, what, general, rule, rules } = SETTINGS[intent.action];
    const queries = [...queryOf(intent.target), ...(intent.except || []).map((n) => ({ name: n, role: 'except' }))];

    // toutes les personnes sont trouvées avant de changer quoi que ce soit
    return findTargets(ctx, queries, { peopleOnly, what }, async (found) => {
        const targets = found.filter((t) => t.role !== 'except');
        const excepted = found.filter((t) => t.role === 'except');
        const lines = [];
        if (intent.target.type === 'all') lines.push(general(intent.on));
        else for (const target of targets) lines.push(rule(target, intent.on));
        for (const target of excepted) rule(target, !intent.on);

        if (excepted.length) {
            const names = excepted.map(nameOfTarget);
            const older = rules() > excepted.length + targets.length ? ' Tes anciennes exceptions restent valables.' : '';
            lines.splice(0, lines.length, `✅ ${describe({ ...intent, except: names })}${older}`);
        }
        // « enregistre tous les statuts de X » : aussi ceux déjà reçus
        if (intent.includeCurrent) {
            const ids = intent.target.type === 'all' ? null : targets.flatMap((t) => t.ids);
            const skipped = new Set(excepted.flatMap((t) => t.ids));
            const waiting = [];
            for (const status of await statusesOf(ctx.sock, ids)) {
                if (status.entry.saved) continue;
                const sender = await viewonce.identitiesOf(ctx.sock, status.entry.senderIds);
                if (!sender.some((id) => skipped.has(id))) waiting.push(status);
            }
            if (waiting.length) lines.push(sentLine(await sendStatuses(ctx.sock, waiting), ''));
        }
        return tell(ctx, lines.join('\n'));
    });
}

// Une action sans retour attend « oui »
function confirm(ctx, intent, question) {
    pending.set(waitingIn(ctx, intent), { kind: 'confirm', message: pack(ctx.message), intent });
    return say({ ...ctx, intent }, question);
}

// Une liste tirée de l'archive : envoyée dans ma discussion, puis en attente de « suite » ou de « le 3 »
async function present(ctx, { text, list }) {
    await tell(ctx, text);
    if (!list) return;
    repost.clearChoice(); // le prochain numéro répond à cette liste-ci
    pending.set('moi', { kind: 'list', message: pack(ctx.message), intent: { action: ctx.intent.action, mode: 'once' }, list });
}

// Une demande sur ce qu'on me doit : une seule réponse, dans ma discussion. waiting : ce que « 3 » ou « suite » voudra dire.
async function answerPromise(ctx, task) {
    let answer;
    try {
        answer = await task();
    } catch (error) {
        console.error('Promesses :', error.message);
        answer = { text: `❌ Ça n'a pas marché : ${archive.reasonOf(error)}.` };
    }
    if (!answer) return false;
    await tell(ctx, answer.text);
    if (answer.waiting) {
        repost.clearChoice(); // le prochain numéro répond à cette liste-ci
        pending.set('moi', { kind: 'promises', message: pack(ctx.message), intent: { action: 'promise_list' }, ...answer.waiting });
    } else if (ctx.listed) pending.set('moi', ctx.listed); // « 2 payé » marche encore après « .bot Jonathan m'a remboursé »
    return true;
}

// « Un rapport à 7h » : une fois, ou tous les matins ? Rien d'automatique avant un oui.
async function answerReport(ctx, intent) {
    if (intent.unsure && !intent.confirmed) return confirm(ctx, intent, rapport.question(intent));
    let answer;
    try {
        answer = await rapport.run(ctx.sock, intent);
    } catch (error) {
        console.error('Rapport :', error.message);
        answer = { text: `❌ Ça n'a pas marché : ${archive.reasonOf(error)}.` };
    }
    return present(ctx, answer);
}

// « Qui a quitté le groupe ? », « préviens-moi quand quelqu'un part » : le groupe nommé, sinon celui où j'écris, sinon tous
function answerMoves(ctx, intent) {
    const chat = ctx.message.key.remoteJid;
    const answer = async (found) => {
        let result;
        try {
            const of = (role) => { const target = found.find((one) => one.role === role); return target && { ids: target.ids, name: nameOfTarget(target) }; };
            const near = intent.place?.type !== 'all' && chat.endsWith('@g.us') && { ids: [chat], name: await viewonce.getGroupName(ctx.sock, chat) };
            result = await sorties.run(ctx.sock, intent, { who: of('who'), place: of('place') || near || null });
            result ||= radar.run(ctx.sock, intent, { who: of('who'), place: of('place') || near || null, hidden: await sorties.hiddenNote(ctx.sock, of('place') || near) });
        } catch (error) {
            console.error('Sorties :', error.message);
            result = { text: `❌ Ça n'a pas marché : ${archive.reasonOf(error)}.` };
        }
        return tell(ctx, result.text);
    };
    if (intent.refused) return answer([]);
    return findTargets(ctx, [
        ...queryOf(intent.target).map((q) => ({ ...q, role: 'who', peopleOnly: true })),
        ...(intent.place?.type === 'name' ? queryOf(intent.place).map((q) => ({ ...q, role: 'place' })) : [])
    ], {}, answer);
}

// « Préviens-moi si Awa dit argent dans ce groupe » : la personne et le groupe sont trouvés avant de noter l'alerte
function answerRadar(ctx, intent) {
    if (intent.moves || intent.refused === 'joined') return answerMoves(ctx, intent);
    const answer = async (found) => {
        let result;
        try {
            const of = (role) => { const target = found.find((one) => one.role === role); return target && { ids: target.ids, name: nameOfTarget(target) }; };
            const who = of('who');
            if (who && intent.target?.type === 'here') who.name = memoire.nameOf(who.ids); // « Godwin », pas « Discussion avec +228… »
            result = radar.run(ctx.sock, intent, { who, place: of('place') });
        } catch (error) {
            console.error('Radar :', error.message);
            result = { text: `❌ Ça n'a pas marché : ${archive.reasonOf(error)}.` };
        }
        if (result.ask) {
            const next = { ...intent, name: undefined, missing: 'words', ask: result.ask };
            pending.set('moi', { kind: 'question', message: pack(ctx.message), intent: next, sentence: textOf(ctx.message) });
        }
        return tell(ctx, result.ask || result.text);
    };
    const { sock, message } = ctx;
    // « dès qu'il me répond » : la personne de cette discussion privée
    const him = intent.target?.type === 'here';
    if (him && (inSelfChat(sock, message) || message.key.remoteJid.endsWith('@g.us'))) return tell(ctx, 'Qui ? Écris son nom : « .bot préviens-moi dès que Awa me répond ».');
    if ((intent.action !== 'radar_add' && !him) || intent.refused) return answer([]);
    return findTargets(ctx, [
        ...queryOf(intent.target).map((q) => ({ ...q, role: 'who', peopleOnly: true })),
        ...queryOf(intent.place).map((q) => ({ ...q, role: 'place' }))
    ], {}, answer);
}

// « Garde ça dans mon coffre sous le nom recettes ». Effacer attend toujours un « oui ».
async function answerVault(ctx, intent) {
    if (['vault_drop', 'vault_empty'].includes(intent.action) && !intent.confirmed) {
        const { text, question, ids } = coffre.ask(intent);
        return text ? tell(ctx, text) : confirm(ctx, { ...intent, ids }, question);
    }
    const text = await coffre.run(ctx.sock, ctx.message, intent);
    return text && tell(ctx, text);
}

// « Annonce la mise à jour » : l'aperçu, puis rien sans « envoie »
function answerNews(ctx, intent) {
    if (!nouveautes.isBotOwner()) return tell(ctx, NOT_UNDERSTOOD);
    let answer;
    try {
        answer = intent.confirmed ? { refused: nouveautes.launch(intent) } : nouveautes.preview();
    } catch (error) {
        console.error('Annonce :', error.stack);
        answer = { refused: `❌ Ça n'a pas marché : ${archive.reasonOf(error)}.` };
    }
    return answer.refused ? tell(ctx, answer.refused) : confirm(ctx, { ...intent, text: answer.text }, answer.question);
}

// « Qui regarde le plus mes statuts ? »
function answerFans(ctx, intent) {
    return findTargets(ctx, queryOf(intent.target), { peopleOnly: true, what: 'Les vues' }, async ([target]) => {
        let text;
        try {
            text = await fans.run(ctx.sock, intent, { quoted: contextOf(ctx.message)?.stanzaId, who: target && asPerson(target) });
        } catch (error) {
            console.error('Vues des statuts :', error.message);
            text = `❌ Ça n'a pas marché : ${archive.reasonOf(error)}.`;
        }
        return tell(ctx, text);
    });
}

// Bilan, carte, amitié, flammes, proches : des chiffres ou une image, dans ma discussion seulement
function answerMirror(ctx, intent, { run }) {
    return findTargets(ctx, intent.refused ? [] : queryOf(intent.target), { peopleOnly: true, what: 'Ces chiffres' }, async ([target]) => {
        let text;
        try {
            text = await run(ctx.sock, intent, target && asPerson(target));
        } catch (error) {
            console.error('Miroir :', error.stack);
            text = `❌ Ça n'a pas marché : ${archive.reasonOf(error)}.`;
        }
        return text && tell(ctx, text);
    });
}

const asPerson = (target) => ({ role: target.role, ids: target.ids, name: memoire.nameOf(target.ids) || nameOfTarget(target) });

// « Publie ça seulement pour Awa et Paul » : tout le monde est trouvé, puis je montre qui le verra et j'attends « oui »
async function answerPost(ctx, intent) {
    if (intent.refused) return tell(ctx, (intent.survey && question.REFUSALS[intent.refused]) || publier.REFUSALS[intent.refused]);
    if (intent.confirmed) return repost.respond(ctx.sock, () => publier.publish(ctx.sock, ctx.message, intent));
    const { error, people, queries } = publier.spread(intent);
    if (error) return tell(ctx, `❌ Rien publié. ${error}`);
    return findTargets(ctx, queries, { peopleOnly: true, what: 'Mes statuts', failed: '❌ Rien publié. ' }, async (found) => {
        const audience = publier.audienceOf(intent, [...people, ...found.map(asPerson)]);
        let answer;
        try {
            answer = await publier.question(ctx.sock, ctx.message, intent, audience);
        } catch (failure) {
            return repost.respond(ctx.sock, () => { throw failure; }); // la raison, dans les mots de .repost
        }
        return answer.refused ? tell(ctx, answer.refused) : confirm(ctx, { ...intent, audience }, answer.text);
    });
}

// « Publie ça en statut demain à 7h » : comme ci-dessus, avec l'heure ; rien n'est gardé sans « oui »
async function answerPlan(ctx, asked) {
    const intent = programme.timed(asked);
    if (intent.refused) return tell(ctx, intent.refused);
    if (intent.confirmed) return tell(ctx, await programme.add(ctx.sock, ctx.message, intent));
    const { error, people, queries } = publier.spread(intent);
    if (error) return tell(ctx, `❌ Rien programmé. ${error}`);
    return findTargets(ctx, queries, { peopleOnly: true, what: 'Mes statuts', failed: '❌ Rien programmé. ' }, async (found) => {
        const audience = publier.audienceOf(intent, [...people, ...found.map(asPerson)]);
        const answer = await programme.ask(ctx.sock, ctx.message, intent, audience);
        return answer.refused ? tell(ctx, answer.refused) : confirm(ctx, { ...intent, audience }, answer.text);
    });
}

// « Les réponses à ma question », « fais-en une image »
async function answerSurvey(ctx, intent) {
    const text = await question.run(ctx.sock, intent, contextOf(ctx.message)?.stanzaId);
    return text && tell(ctx, text);
}

// « Mes statuts programmés », « annule le statut programmé », « publie-le maintenant »
async function answerPlanned(ctx, intent) {
    const answer = await programme.run(ctx.sock, intent);
    return answer.question ? confirm(ctx, { ...intent, ids: answer.ids }, answer.question) : tell(ctx, answer.text);
}

// « Crée la liste famille avec maman, Kofi et Esi »
async function answerList(ctx, intent) {
    const answer = (found) => {
        try {
            return tell(ctx, publier.runList(intent, found.map(asPerson)));
        } catch (error) {
            console.error('Listes :', error.message);
            return tell(ctx, `❌ Ça n'a pas marché : ${archive.reasonOf(error)}.`);
        }
    };
    if (intent.refused || !['lists_create', 'lists_add'].includes(intent.action)) return answer([]);
    const { error, queries } = publier.spread({ people: intent.people, whole: intent.whole });
    return error ? tell(ctx, error) : findTargets(ctx, queries, { peopleOnly: true, what: 'Les listes' }, answer);
}

// « Qui a lu mon message sans répondre ? » : le message cité, sinon le dernier que j'ai écrit dans cette discussion
function answerSeen(ctx, intent) {
    const answer = async ([place]) => {
        let text;
        try {
            text = await vu.run(ctx.sock, intent, { quoted: contextOf(ctx.message)?.stanzaId, place: place?.ids || (!inSelfChat(ctx.sock, ctx.message) && [ctx.message.key.remoteJid, ctx.message.key.remoteJidAlt]) });
        } catch (error) {
            console.error('Lectures :', error.message);
            text = `❌ Ça n'a pas marché : ${archive.reasonOf(error)}.`;
        }
        return tell(ctx, text);
    };
    return intent.refused || intent.place?.type !== 'name' ? answer([]) : findTargets(ctx, queryOf(intent.place).map((q) => ({ ...q, role: 'place' })), {}, answer);
}

function listEdited(ctx, intent) {
    return findTargets(ctx, queryOf(intent.target), {}, async ([target]) =>
        present(ctx, await memoire.edited(ctx.sock, { target, name: target && nameOfTarget(target), period: intent.period })));
}

function searchArchive(ctx, intent) {
    const queries = [
        ...queryOf(intent.target).map((q) => ({ ...q, role: 'who', peopleOnly: true })),
        ...queryOf(intent.place).map((q) => ({ ...q, role: 'place' }))
    ];
    return findTargets(ctx, queries, {}, async (found) => {
        const people = found.filter((target) => target.role === 'who');
        const place = found.find((target) => target.role === 'place');
        const show = intent.action === 'archive_deleted' ? memoire.deleted : memoire.find;
        return present(ctx, await show(ctx.sock, {
            ...intent, place, placeLabel: place && nameOfTarget(place),
            who: people.length ? { ids: people.flatMap((target) => target.ids) } : undefined,
            name: people.map(nameOfTarget).join(' et ')
        }));
    });
}

function keepFor(ctx, intent) {
    const { days } = intent;
    if (!archive.CHOICES.includes(days)) return tell(ctx, 'Je peux garder le texte de tes messages 7, 30 ou 90 jours. Par exemple : « .bot garde mes messages 30 jours ».');
    const lost = days < archive.days() ? archive.countOlder(days) : 0;
    if (lost && !intent.confirmed) {
        return confirm(ctx, intent, `⚠️ Garder ${days} jours efface tout de suite, pour toujours, ${myData.plural(lost, 'message')} plus ancien${lost > 1 ? 's' : ''}.

Réponds *oui* pour continuer (5 minutes).`);
    }
    archive.setDays(days);
    return tell(ctx, `✅ Je garde le texte de tes messages ${days} jours. Ceux qui sont plus anciens s'effacent tout seuls.
Les médias ne changent pas : 3 jours pour les messages, 24 h pour les statuts.`);
}

// Ce que les commandes existantes ne savent pas faire : on le dit, et on n'exécute rien
function unsupported(intent) {
    // promesses, rapport et radar ont leurs propres raisons, dites par leur fichier
    if (intent.refused) return /^(?:promise|report|radar|seen|moves|post|lists|fans|vault|plan|survey|recap|wrap|card|bond|flames|close)_/.test(intent.action) ? null : REFUSALS[intent.refused];
    const once = intent.mode === 'once' || intent.mode === 'reply';
    if (once && (intent.action === 'message_deleted' || intent.action === 'status_deleted')) {
        return intent.action === 'message_deleted'
            ? 'Pour revoir ce qui a été supprimé : « .bot montre-moi ce que Awa a supprimé », puis « le 3 » pour recevoir le numéro 3.'
            : 'Un statut supprimé t\'arrive au moment de la suppression ; je ne peux pas le renvoyer ensuite.';
    }
    if (intent.action === 'view_once' && intent.mode === 'once') {
        return 'Je ne garde pas les anciennes vues uniques : réponds à celle que tu veux avec « .bot récupère cette vue unique ».';
    }
    if (intent.action === 'repost_cancel' && !['last', 'all'].includes(intent.selection?.type)) {
        return 'Je sais supprimer les derniers reposts (« les 2 derniers ») ou tous.';
    }
    return null;
}

async function execute(ctx, intent) {
    ctx = { ...ctx, intent }; // pour reprendre la demande après une liste (findTargets)
    switch (intent.action) {
        case 'command': return runNamed(ctx, intent);
        case 'play': return play(ctx, intent);
        case 'download': return download(ctx, intent.url);
        case 'repost': return republish(ctx, intent);
        case 'status_send': return sendMine(ctx, intent);
        case 'repost_cancel': return cancelRepost(ctx, intent);
        case 'view_once':
            if (intent.mode === 'reply') {
                const sent = await viewonce(ctx.sock, ctx.message.key.remoteJid, ctx.message, '.vv');
                return sent === true && say(ctx, '✅ Voilà la vue unique.');
            }
            return setting(ctx, intent);
        case 'status_save':
            if (intent.mode === 'reply') return fetchQuoted(ctx);
            if (intent.mode === 'once') return fetchStatuses(ctx, intent);
            return setting(ctx, intent);
        case 'status_deleted':
        case 'message_deleted':
        case 'calls': return setting(ctx, intent);
        case 'credit': return tell(ctx, credit.setEnabled(ctx.sock, intent.on));
        case 'message_edited': return intent.mode === 'auto' ? setting(ctx, intent) : listEdited(ctx, intent);
        case 'archive_deleted':
        case 'archive_search': return searchArchive(ctx, intent);
        case 'data_show': return tell(ctx, myData.describe());
        case 'data_erase': return intent.confirmed ? tell(ctx, myData.erase()) : confirm(ctx, intent, myData.question());
        case 'data_keep': return keepFor(ctx, intent);
        case 'missed_show': return tell(ctx, phrases.report());
        case 'choices_forget': return tell(ctx, phrases.forget() ? '✅ J\'ai oublié tes choix : je te proposerai de nouveau 1, 2 ou 3.' : 'Je n\'ai retenu aucun choix.');
        case 'promise_list':
        case 'promise_add':
        case 'promise_done': return answerPromise(ctx, () => promesses.run(intent));
        case 'report_now':
        case 'report_set':
        case 'report_state': return answerReport(ctx, intent);
        case 'post_send': return answerPost(ctx, intent);
        case 'plan_add': return answerPlan(ctx, intent);
        case 'plan_list':
        case 'plan_cancel':
        case 'plan_now': return answerPlanned(ctx, intent);
        case 'survey_show':
        case 'survey_image': return answerSurvey(ctx, intent);
        case 'vault_put':
        case 'vault_list':
        case 'vault_get':
        case 'vault_drop':
        case 'vault_empty': return answerVault(ctx, intent);
        case 'fans_show': return answerFans(ctx, intent);
        case 'recap_make': return answerMirror(ctx, intent, bilan);
        case 'wrap_make': return answerMirror(ctx, intent, wrapped);
        case 'card_make': return answerMirror(ctx, intent, carte);
        case 'bond_show': return answerMirror(ctx, intent, amitie);
        case 'flames_show':
        case 'flames_set': return answerMirror(ctx, intent, flammes);
        case 'close_show': return answerMirror(ctx, intent, proches);
        case 'news_send': return answerNews(ctx, intent);
        case 'news_show':
        case 'news_set': return answerMirror(ctx, intent, { run: () => nouveautes.run(intent) });
        case 'lock_show':
        case 'lock_stop': return tell(ctx, verrouille.run(intent));
        case 'lists_create':
        case 'lists_add':
        case 'lists_remove':
        case 'lists_erase':
        case 'lists_show': return answerList(ctx, intent);
        case 'moves_show': return answerMoves(ctx, intent);
        case 'seen_show': return answerSeen(ctx, intent);
        case 'radar_add':
        case 'radar_off':
        case 'radar_list': return answerRadar(ctx, intent);
        case 'menu': return helpCommand({ sock: ctx.sock, chatId: ctx.message.key.remoteJid, message: ctx.message, isOwner: true, args: '' });
        case 'soon': return say(ctx, SOON);
        default: return say(ctx, NOT_UNDERSTOOD);
    }
}

// Exécute, ou pose la question qui manque et attend la réponse
async function proceed(ctx, intent, sentence) {
    const refused = unsupported(intent);
    if (refused) return say(ctx, refused);
    if (!intent.missing) return execute(ctx, intent);
    // une chanson sans titre, chez quelqu'un d'autre : rien ne s'écrit là-bas
    if (intent.missing === 'query' && !inSelfChat(ctx.sock, ctx.message)) return tell(ctx, 'Écris le titre dans la même phrase. Exemple : .bot joue Cœur de pirate');
    // « reply » et « single » : il faut retaper la demande, aucune réponse n'est attendue
    if (!['reply', 'single'].includes(intent.missing)) {
        pending.set(waitingIn(ctx, intent), { kind: 'question', message: pack(ctx.message), intent, sentence });
    }
    return say(ctx, describe(intent));
}

// Comment la phrase était écrite : en réponse à un message, en légende
const optionsOf = (message) => ({
    isReply: !!unwrap(contextOf(message)?.quotedMessage).content, hasMedia: !!captionOf(message), quotedText: quotedTextOf(message), learned: phrases.recall,
    contacts: nameSearch.getContacts().map(({ name }) => name), vault: coffre.names(), survey: question.any()
});

// Pas sûr d'avoir compris : je propose, rien n'est fait avant la réponse
function propose(ctx, choices, sentence) {
    // une seule proposition privée, et toute la liste va dans ma discussion
    const intent = (choices.find((choice) => isPrivate(choice.intent)) || {}).intent;
    repost.clearChoice(); // le prochain numéro répond à cette liste-ci
    pending.set(waitingIn(ctx, intent), {
        kind: 'proposal', message: pack(ctx.message), intent, sentence, missed: phrases.miss(sentence.replace(BOT, '').trim(), true),
        choices: choices.map(({ sentence: words, careful }) => ({ sentence: words, careful }))
    });
    const lines = choices.map((choice, i) => `${i + 1}. ${choice.sentence}`);
    return say({ ...ctx, intent }, `Tu voulais dire :\n${lines.join('\n')}\n\nRéponds avec le numéro, ou *non* (5 minutes).`);
}

// La réponse à une question, si ce message en est une. Sinon il reste un message ordinaire.
async function takeAnswer(sock, message, text) {
    const chat = chatOf(sock, message);
    const waiting = pending.get(chat);
    if (!waiting) return false;
    if (waiting.kind === 'sticker' && await sticker.takeMedia(sock, message, waiting)) return true; // la photo ou l'audio attendu
    if (!text) return false;
    const ctx = { sock, message: unpack(waiting.message), intent: waiting.intent, answeredAt: message.messageTimestamp };

    if (/^(non|annule[rz]?|stop|rien|laisse( tomber)?)$/i.test(text)) {
        pending.delete(chat);
        await say(ctx, 'D\'accord, je ne fais rien.');
        return true;
    }

    if (waiting.kind === 'confirm') {
        if (waiting.intent.action === 'news_send') { // tous les comptes : le mot exact
            if (/^oui\W*$/i.test(text)) return tell(ctx, 'Rien n\'est parti. Réponds *envoie* ou *non*.').then(() => true);
            if (!/^envoie[sz]?\W*$/i.test(text)) return false;
        } else if (!/^oui\W*$/i.test(text)) return false;
        pending.delete(chat);
        await execute(ctx, { ...waiting.intent, confirmed: true });
        return true;
    }

    if (waiting.kind === 'list') {
        const number = /^(?:le |la |n[°o] ?|numéro )?(\d{1,3})$/i.exec(text);
        if (!number && !/^(la )?suite$/i.test(text)) return false;
        const answer = number ? await memoire.content(sock, waiting.list, Number(number[1])) : await memoire.more(sock, waiting.list);
        if (!answer.sent) await tell(ctx, answer.text);
        pending.set(chat, { ...waiting, list: answer.list || waiting.list }); // la liste reste là pour le numéro suivant
        return true;
    }

    // « 3 », « 3 vendredi », « 1 payé », « suite »
    if (waiting.kind === 'promises') return answerPromise(ctx, () => promesses.reply(text, waiting));

    // « Tu voulais dire : 1… 2… 3… ? » : retenu pour la prochaine fois, puis lancé comme si je l'avais écrit
    if (waiting.kind === 'proposal') {
        const number = /^(?:le |la |n[°o] ?|numéro )?(\d{1,2})$/i.exec(text);
        if (!number) return false;
        const picked = waiting.choices[Number(number[1]) - 1];
        if (!picked) {
            await say(ctx, '❌ Ce numéro n\'est pas dans la liste.');
            return true;
        }
        pending.delete(chat); // un second « 1 » ne fait pas la chose deux fois
        try {
            phrases.learn(waiting.sentence, picked);
            phrases.solved(waiting.missed);
        } catch (error) {
            console.error('Choix non retenu :', error.message); // la demande est faite quand même
        }
        const intent = parse(picked.sentence, optionsOf(ctx.message));
        await proceed({ ...ctx, intent }, intent, `.bot ${picked.sentence}`);
        return true;
    }

    if (waiting.kind === 'choice') {
        if (!/^\d{1,2}$/.test(text)) return false;
        const picked = waiting.choices[Number(text) - 1];
        if (!picked) await say(ctx, '❌ Ce numéro n\'est pas dans la liste.');
        else {
            pending.delete(chat); // un second « 1 » ne fait pas la chose deux fois
            await execute({ ...ctx, chosen: { ...waiting.chosen, [waiting.id]: picked }, renamed: waiting.renamed }, waiting.intent);
        }
        return true;
    }

    // Le bon nom, à la place de celui qui était introuvable. La publication attend toujours « oui » ensuite.
    if (waiting.kind === 'who') {
        if (wordsIn(text) > 5 || /[?!\n]|https?:/.test(text) || /^(?:oui|ok|merci|d'accord)\W*$/i.test(text)) return false;
        pending.delete(chat);
        await execute({ ...ctx, chosen: waiting.chosen, renamed: { ...waiting.renamed, [waiting.id]: text } }, waiting.intent);
        return true;
    }

    const { intent, sentence } = waiting;
    if (!intent) return false;
    let next = null;
    if (intent.missing === 'target' && wordsIn(text) <= 8) {
        next = complete(intent, text);
        if (next === intent) return false;
        if (next.target.type !== 'name' && intent.action === 'command') {
            await say(ctx, 'Donne le nom d\'une personne.');
            return true;
        }
        if (next.target.type === 'all' && !(isPrivate(intent) && !intent.mytho)) {
            await say(ctx, intent.mytho ? 'Donne le nom d\'une seule personne.' : 'Donne le nom d\'un contact : je ne republie pas ceux de tout le monde d\'un coup.');
            return true;
        }
    } else if (intent.missing === 'to' && wordsIn(text) <= 12) {
        next = complete(intent, text);
        if (next === intent) return false;
    } else if (intent.missing === 'count' && wordsIn(text) <= 3 && /^(les\s+)?(\d{1,3}|tous|toutes|tout|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix)(\s+derniers?)?$/i.test(text)) {
        next = complete(intent, text);
        if (next.missing === 'count') return false;
    } else if (intent.missing === 'action' && wordsIn(text) <= 4) {
        next = parse(`.bot ${text} ${sentence.replace(BOT, '')}`);
        if (next.action === 'unknown' || next.missing === 'action') return false;
    } else if (intent.missing === 'link') {
        next = complete(intent, text);
        if (next === intent) return false;
    } else if (intent.missing === 'topic' && wordsIn(text) <= 8) {
        next = complete(intent, text);
    } else if (intent.missing === 'words' && wordsIn(text) <= 100) {
        next = complete(intent, text);
    } else if (intent.missing === 'query' && wordsIn(text) <= 15) {
        next = { action: 'play', video: intent.video, query: text };
    }
    if (!next) return false;

    pending.delete(chat);
    await proceed(ctx, next, sentence);
    return true;
}

// Renvoie true si le message était pour ".bot". Ne lève jamais d'erreur.
async function handleSentence(sock, message) {
    if (!message.key.fromMe) return false;
    const caption = captionOf(message);
    const text = BOT.test(caption) ? caption : textOf(message);
    if (isOwn(text)) return true; // mon annonce des nouveautés, avec ses phrases « .bot » : rien à faire
    try {
        if (!BOT.test(text)) {
            if (text.startsWith('.')) { // une autre commande annule la question en cours
                pending.delete(chatOf(sock, message));
                return false;
            }
            if (restOf(text) !== null) return false; // « bot c'est nul » : pas une réponse à ma question non plus
            // « pas le bon », en réponse à une chanson ou une vidéo
            if (await choix.takeRefusal(sock, message, text, contextOf(message)?.stanzaId)) return true;
            return await takeAnswer(sock, message, text);
        }
        // « .bot suite », « .bot le 3 », « .bot 2 » : la réponse à une liste, même écrite comme une phrase
        const rest = text.replace(BOT, '').trim();
        if (['list', 'proposal', 'promises'].includes(pending.get(chatOf(sock, message))?.kind) && await takeAnswer(sock, message, rest)) return true;
        if (await choix.takeRefusal(sock, message, rest, contextOf(message)?.stanzaId)) return true;
        const before = pending.get('moi');
        pending.delete(chatOf(sock, message));
        if (!rest) return false; // ".bot" seul : le menu habituel
        const rubrique = rubriqueIn(rest, optionsOf(message));
        if (rubrique) return await helpCommand.open(sock, message, rubrique).then(() => true);
        const { intent, choices: found } = understand(rest, { ...optionsOf(message), isPrivate: inSelfChat(sock, message) ? undefined : isPrivate });
        // le redémarrage n'existe que pour le propriétaire du bot : pour les autres, ni proposé, ni fait, ni dit
        const choices = found?.filter((choice) => mayDo(choice.intent));
        if (isRestart(intent) && !mayRestart()) return true;
        if (found && !choices.length) return await say({ sock, message }, NOT_UNDERSTOOD).then(() => true);
        if (choices) return await propose({ sock, message }, choices, text).then(() => true);
        if (intent.action === 'unknown' && !intent.missing) phrases.miss(rest);
        await proceed({ sock, message, intent, ...(before?.kind === 'promises' && { listed: before }) }, intent, text);
    } catch (error) {
        console.error('Phrase ".bot" échouée :', error);
        await sock.sendMessage(message.key.remoteJid, { text: '❌ Ça n\'a pas marché. Regarde le terminal du bot.' })
            .catch((failure) => console.error('Réponse ".bot" non envoyée :', failure.message));
    }
    return true;
}

// Une phrase écrite pendant une coupure : seulement une chanson, une vidéo, le menu ou une recherche, bien comprise, sans rien demander
const LATE = ['play', 'menu', 'archive_search'];
// « bot joue Calm Down », sans le point : le même message, écrit « .bot joue Calm Down ». Tel quel si ce n'est pas clairement une
// demande : personne ne saura jamais que le bot l'a lu.
function withDot(sock, message) {
    const caption = captionOf(message), text = textOf(message) || caption;
    const rest = message.key.fromMe ? restOf(text) : null;
    if (!rest || !isAsked(sock, message, rest)) return message;
    const content = message.message, key = ['conversation', 'extendedTextMessage', 'imageMessage', 'videoMessage'].find((one) => content[one]), words = `.bot ${rest}`;
    const value = key === 'conversation' ? words : { ...content[key], [key === 'extendedTextMessage' ? 'text' : 'caption']: words };
    return { ...message, message: { ...content, [key]: value } };
}
const readOnce = account.local(() => new Map()); // l'archive, puis la réponse : la même phrase n'est lue qu'une fois
function isAsked(sock, message, rest) {
    try {
        // la réponse à une liste, ou « bot pas le bon » en réponse à une chanson
        if (['list', 'proposal', 'promises'].includes(pending.get(chatOf(sock, message))?.kind) && /^(?:(?:le |la |n[°o] ?|numéro )?\d{1,3}|(?:la )?suite)$/i.test(rest)) return true;
        if (choix.isRefusal(rest, contextOf(message)?.stanzaId)) return true;
        const id = message.key.id, asked = readOnce();
        if (!asked.has(id)) asked.set(id, isDemand(rest, {
            ...optionsOf(message), isPrivate: inSelfChat(sock, message) ? undefined : isPrivate,
            knows: (name) => nameSearch.search(name, nameSearch.getContacts()).length > 0 || (account.current().main && comptes.knows(name)), forbidden: (intent) => !mayDo(intent)
        }));
        if (asked.size > 200) asked.delete(asked.keys().next().value);
        return !!asked.get(id);
    } catch (error) {
        console.error('Phrase « bot » non lue :', error); // dans le doute, rien
        return false;
    }
}
// Pour ne pas compter une demande comme une conversation : la mienne, ou celle d'une autre personne reliée au bot
const isBareDemand = (sock, message, text) => { const rest = restOf(text); return !!rest && isAsked(sock, message, rest); };

function mayRunLate(sock, message) {
    const rest = textOf(message).replace(BOT, '').trim();
    if (!BOT.test(textOf(message)) || !rest) return false;
    if (rubriqueIn(rest, optionsOf(message))) return true;
    const { intent, choices } = understand(rest, { ...optionsOf(message), isPrivate: inSelfChat(sock, message) ? undefined : isPrivate });
    if (choices || !intent || intent.missing || intent.refused) return false;
    return LATE.includes(intent.action) || (intent.action === 'command' && !!commandList().byName.get(intent.name)?.late);
}

module.exports = { handleSentence, mayRunLate, withDot, isBareDemand };
module.exports.intercept = handleSentence;
// doit voir passer les autres commandes, pour abandonner sa question en cours
module.exports.interceptFirst = true;
