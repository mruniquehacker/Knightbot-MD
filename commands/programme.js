// « .bot publie ça en statut demain à 7h » : le statut est gardé sur le serveur, puis publié à l'heure (GMT+0).
// Phrases : lib/langageProgramme.js ; qui le verra, publication et suppression : commands/publier.js et commands/repost.js.
//   programmes.json : { list: [{ id, at, state, entry, file, thumbnail, note, what, audience, lock, keyId, failure }] }
//        state : 'wait' ; 'sending' (envoi commencé) ; 'late' (heure passée sans moi) ; 'failed' (rien n'est parti) ;
//        'unsure' (WhatsApp n'a pas confirmé). Les trois derniers attendent « publie-le maintenant » ou « annule ».
// Jamais deux fois : l'état est écrit avant l'envoi, et un envoi douteux n'est jamais refait tout seul.
const crypto = require('crypto');
const fs = require('fs');
const account = require('../lib/account');
const archive = require('../lib/archive');
const envois = require('../lib/envois');
const horloge = require('../lib/horloge');
const jsonFile = require('../lib/jsonFile');
const live = require('../lib/live');
const reserve = require('../lib/reserve');
const { sayDay, sayTime, startOfDay } = require('../lib/avenir');
const { REFUSALS, readWhen } = require('../lib/langageProgramme');
const { prepare } = require('./signature');
const publier = require('./publier');
const repost = require('./repost');

const STARTED = Date.now();
const MINUTE = 60 * 1000;
const GRACE_MS = 5 * MINUTE; // petite coupure d'Internet ; au-delà, ou si j'étais éteint à l'heure prévue, je demande
const MAX = 20;
const MAX_BYTES = 200 * 1024 * 1024;

const file = () => account.dataPath('programmes.json');
const memory = account.local(() => ({ list: null, running: false }));
// lu une fois : l'horloge passe ici toutes les 30 secondes
const plans = () => (memory().list ||= jsonFile.read(file(), {}).list || []);
function save(list = plans()) {
    jsonFile.write(file(), { list });
    memory().list = list;
}
const byTime = () => [...plans()].sort((a, b) => a.at - b.at);
const forget = (plan) => {
    save(plans().filter(({ id }) => id !== plan.id));
    if (plan.file) reserve.remove(plan.file);
};

const minutesOf = (at) => Math.floor((at - startOfDay(at)) / MINUTE);
const sayWhen = (at) => `${sayDay(at, Date.now())} à ${sayTime(minutesOf(at))}`;
const andList = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} et ${names.at(-1)}`);
const namesOf = (people) => (people.length <= 5 ? andList(people.map(({ name }) => name)) : `${people.length} personnes`);
const forWhom = ({ only, except }) => (only ? `pour ${namesOf(only)}` : except.length ? `sauf ${namesOf(except)}` : '');
// « photo « Soldes », pour Awa »
function nameOf({ entry, audience, lock }) {
    const words = entry.text.split('\n')[0].replace(/\u200e/g, '').trim();
    const short = words.length > 40 ? `${words.slice(0, 40)}…` : words;
    return [`${{ image: 'photo', video: 'vidéo' }[entry.type] || 'texte'}${short ? ` « ${short} »` : ''}`, lock && `verrouillé (${lock.code})`, forWhom(audience)].filter(Boolean).join(', ');
}

// ---------------------------------------------------------------------------
// Programmer
// ---------------------------------------------------------------------------

const LATER = 'Rien programmé : je n\'ai pas compris l\'heure. Réécris la phrase en entier : « .bot publie ça en statut demain à 7h ».';
// L'heure a été demandée : elle est dans args
function timed(intent) {
    if (intent.refused) return { ...intent, refused: REFUSALS[intent.refused] };
    if (intent.at) return intent;
    const said = /^\s*\d{1,2}\s*$/.test(intent.args || '') ? `${intent.args.trim()}h` : intent.args || '';
    const when = readWhen(said, Date.now(), intent.day);
    if (when?.bad) return { ...intent, refused: REFUSALS[when.bad] };
    return when?.at ? { ...intent, at: when.at } : { ...intent, refused: LATER };
}

function refusal(size = 0) {
    if (plans().length >= MAX) return `❌ Rien programmé : tu as déjà ${MAX} statuts programmés. Pour en enlever un : « .bot annule le statut programmé 1 ».`;
    if (plans().reduce((total, plan) => total + (plan.size || 0), size) > MAX_BYTES) return '❌ Rien programmé : tes statuts programmés prennent déjà trop de place. Attends qu\'un soit publié, ou annules-en un.';
    return null;
}
const reasonOf = (error) => (error instanceof repost.Refusal ? error.message : `${archive.reasonOf(error)}.`);

// La question, avec le jour, l'heure et qui le verra
async function ask(sock, message, intent, audience) {
    const refused = refusal();
    if (refused) return { refused };
    try {
        return await publier.question(sock, message, intent, audience, { when: `${sayWhen(intent.at)} (heure GMT+0)`, none: 'programmé' });
    } catch (error) {
        return { refused: `❌ Rien programmé : ${reasonOf(error)}` };
    }
}

// Après mon « oui »
async function add(sock, message, intent) {
    if (intent.at <= Date.now()) return `❌ ${REFUSALS.past}`;
    let name = null;
    try {
        const status = await prepare(sock, message, intent);
        if (status.refused || status.other) return (status.refused || `❌ ${REFUSALS.other}`).replace('Rien publié', 'Rien programmé');
        const { entry, bytes, thumbnail, note } = status;
        const refused = refusal(bytes?.length);
        if (refused) return refused;
        const id = crypto.randomBytes(6).toString('hex');
        if (bytes) name = reserve.put(`programme-${id}`, bytes);
        const plan = {
            id, at: intent.at, state: 'wait', entry, file: name, size: bytes?.length || 0, note, audience: intent.audience, lock: intent.lock, survey: intent.survey,
            ...(thumbnail?.length && { thumbnail: Buffer.from(thumbnail).toString('base64') })
        };
        save([...plans(), plan]);
        // relu sur le disque avant de dire « programmé »
        if (!jsonFile.read(file(), {}).list?.some((one) => one.id === id) || (name && !reserve.file(name))) throw new Error('le statut n\'a pas pu être relu');
        return `✅ Programmé ${sayWhen(plan.at)} : ${nameOf(plan)}.\nPour l'annuler : « .bot annule le statut programmé ».`;
    } catch (error) {
        console.error('Statut non programmé :', error.message);
        if (name && !plans().some((plan) => plan.file === name)) reserve.remove(name);
        return `❌ Rien programmé : ${reasonOf(error)}`;
    }
}

// ---------------------------------------------------------------------------
// À l'heure
// ---------------------------------------------------------------------------

const CHOOSE = (n) => `Pour le publier : « .bot publie ${n ? `le ${n}` : 'le'} maintenant ». Pour l'oublier : « .bot annule le statut programmé${n ? ` ${n}` : ''} ».`;
const choose = (plan) => CHOOSE(plans().length > 1 ? byTime().indexOf(plan) + 1 : 0).replace('publie le maintenant', 'publie-le maintenant');
// text : lu une fois l'état écrit. La clé change à chaque essai : un même souci peut être dit deux jours de suite.
function wait(plan, state, text) {
    plan.state = state;
    save();
    envois.add(`programme:${plan.id}:${state}:${Date.now()}`, `${text}\n${choose(plan)}`);
}

// Publie ce statut. Renvoie ce qui est arrivé, en une phrase.
async function publish(sock, plan) {
    let sent = null, done = false, text, failure = null;
    Object.assign(plan, { state: 'sending', keyId: null });
    save();
    try {
        const bytes = plan.file ? fs.readFileSync(reserve.file(plan.file) || missing()) : null;
        const status = { entry: plan.entry, bytes, note: plan.note || '', thumbnail: plan.thumbnail && Buffer.from(plan.thumbnail, 'base64') };
        text = await publier.send(sock, status, plan, {
            track: { sending: ({ id }) => { sent = plan.keyId = id; save(); }, refused: () => { sent = plan.keyId = null; save(); } }, done: () => { done = true; }
        });
    } catch (error) {
        failure = error;
    }
    if (done) { forget(plan); return { state: 'done', text }; }
    if (failure) console.error('Statut programmé non publié :', failure.message);
    const why = failure ? reasonOf(failure) : text.replace(/^❌ [^:]+ : /, '');
    // rien n'est parti : on peut réessayer. Parti sans confirmation : surtout pas.
    return sent ? { state: 'unsure', why } : { state: 'failed', why };
}
const missing = () => { throw new Error('le fichier gardé a disparu du serveur'); };

const said = (plan) => `⏰ Statut programmé ${sayWhen(plan.at)} (${nameOf(plan)})`;
async function tick() {
    const state = memory();
    if (state.running || !plans().length) return;
    state.running = true;
    try {
        for (const plan of byTime()) {
            const sock = live.socket();
            if (!sock) return;
            if (!plans().includes(plan)) continue; // annulé entre-temps
            // arrêté net pendant l'envoi : peut-être parti
            if (plan.state === 'sending') {
                if (plan.keyId) wait(plan, 'unsure', `${said(plan)} : j'ai été coupé pendant l'envoi. Regarde tes statuts : il y est peut-être déjà.`);
                else plan.state = 'wait'; // rien n'était parti
            }
            if (plan.state !== 'wait' || plan.at > Date.now()) continue;
            const late = Date.now() - plan.at;
            if (late > GRACE_MS || plan.at < STARTED) {
                wait(plan, 'late', plan.failure ? `${said(plan)} : pas publié. ${plan.failure}` : `${said(plan)} : pas publié, je n'étais pas connecté à l'heure prévue. Je le publie quand même ?`);
                continue;
            }
            const { state: end, text, why } = await publish(sock, plan);
            if (end === 'done') envois.add(`programme:${plan.id}:fait`, `${text}\nIl était programmé pour ${sayTime(minutesOf(plan.at))}.`);
            else if (end === 'unsure') wait(plan, 'unsure', `${said(plan)} : ❓ ${why} Regarde tes statuts avant de recommencer.`);
            // rien n'est parti : réessayé à chaque passage pendant 5 minutes, puis je demande
            else { Object.assign(plan, { state: 'wait', failure: `Raison : ${why}` }); save(); }
        }
    } finally {
        state.running = false;
    }
}
horloge.every(tick);

// ---------------------------------------------------------------------------
// Voir, annuler, publier tout de suite
// ---------------------------------------------------------------------------

const STATES = { sending: 'en train de partir', late: '⚠️ heure passée, pas publié', failed: '⚠️ pas publié', unsure: '❓ peut-être déjà publié' };
const line = (plan, i) => `${i + 1}. ${sayWhen(plan.at)} : ${nameOf(plan)}${STATES[plan.state] ? ` (${STATES[plan.state]})` : ''}`;
const HOW = 'Pour en programmer un, réponds à une photo : « .bot publie ça en statut demain à 7h ».';

async function run(sock, { action, n, all, confirmed, ids }) {
    try {
        const list = byTime();
        if (!list.length) return { text: action === 'plan_now' ? 'Aucun statut programmé. Pour publier quelque chose maintenant, réponds-lui avec « .bot publie ça en statut ».' : `Aucun statut programmé. ${HOW}` };
        const shown = list.map(line).join('\n');
        if (action === 'plan_list') return { text: `⏰ *Statuts programmés* (heure GMT+0)\n${shown}\n\nPour en annuler un : « .bot annule le statut programmé${list.length > 1 ? ' 1' : ''} ».` };
        if (n && !list[n - 1]) return { text: `❌ Il n'y a pas de numéro ${n}.\n${shown}` };

        if (action === 'plan_cancel') {
            if (all && list.length > 1 && !confirmed) return { question: `⚠️ Annuler ces ${list.length} statuts programmés ?\n${shown}\n\nRéponds *oui* (5 minutes).`, ids: list.map(({ id }) => id) };
            if (!n && !all && list.length > 1) return { text: `Lequel ?\n${shown}\n\nÉcris par exemple « .bot annule le statut programmé 1 ».` };
            const chosen = confirmed ? list.filter(({ id }) => ids.includes(id)) : n ? [list[n - 1]] : list;
            const free = chosen.filter(({ state }) => state !== 'sending');
            for (const plan of free) forget(plan);
            if (free.length < chosen.length) return { text: `${free.length ? `🗑️ ${free.length} annulé${free.length > 1 ? 's' : ''}. ` : ''}Un statut est en train de partir : trop tard pour l'annuler. Pour l'enlever ensuite : « .bot supprime le dernier repost ».` };
            return { text: free.length === 1 ? `🗑️ Annulé : ${nameOf(free[0])}, prévu ${sayWhen(free[0].at)}. Il ne sera pas publié.` : `🗑️ ${free.length} statuts programmés annulés. Aucun ne sera publié.` };
        }

        // « publie-le maintenant » : celui dont l'heure est passée, sinon le seul programmé
        const stuck = list.filter(({ state }) => ['late', 'failed', 'unsure'].includes(state));
        const from = confirmed ? list.filter(({ id }) => ids.includes(id)) : n ? [list[n - 1]] : stuck.length ? stuck : list;
        if (!from.length) return { text: 'Ce statut n\'est plus programmé.' };
        if (from.length > 1) return { text: `Lequel ?\n${shown}\n\nÉcris par exemple « .bot publie le ${list.indexOf(from[0]) + 1} maintenant ».` };
        const [plan] = from;
        if (plan.state === 'sending' || memory().running) return { text: 'Un statut est en train de partir. Regarde « .bot mes statuts programmés » dans un moment.' };
        if (plan.state === 'wait' && !confirmed) return { question: `Publier maintenant, au lieu de ${sayWhen(plan.at)} : ${nameOf(plan)} ?\n\nRéponds *oui* (5 minutes).`, ids: [plan.id] };
        memory().running = true;
        try {
            const { state, text, why } = await publish(sock, plan);
            if (state === 'done') return { text };
            plan.state = state;
            save();
            return { text: `${state === 'unsure' ? '❓' : '❌ Pas publié :'} ${why}\n${state === 'unsure' ? 'Regarde tes statuts avant de recommencer. ' : ''}${choose(plan)}` };
        } finally {
            memory().running = false;
        }
    } catch (error) {
        console.error('Statuts programmés :', error.message);
        return { text: `❌ Ça n'a pas marché : ${reasonOf(error)}` };
    }
}

module.exports = { timed, ask, add, run };

// Description pour .menu (lib/menu.js)
module.exports.help = [{
    section: 'statuts', names: ['bot'], title: 'Statut programmé',
    phrases: ['publie ça en statut demain à 7h', 'publie ça samedi à 18h30 seulement pour Awa et Paul', 'mes statuts programmés', 'annule le statut programmé', 'publie-le maintenant'],
    text: 'Publie ta photo, ta vidéo ou ton texte à l’heure de ton choix (GMT+0). Je te montre qui le verra, et j’attends ton « oui ».',
    options: ['« dans 2 heures », « ce soir à 20h », « le 30/12 à midi »', 'Marche aussi avec « sauf ma famille », ta signature et un statut verrouillé'],
    tip: 'Je dois être allumé à l’heure prévue. Sinon je te demande avant de publier en retard.'
}];
