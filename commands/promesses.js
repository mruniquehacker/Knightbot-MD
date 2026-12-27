// Ce qu'on me doit et ce qu'on m'a promis. Phrases : lib/langagePromesses.js ; réponses et listes : commands/langage.js.
// promesses.json du compte : { items: [{ id, name, what, quote, msg, day, remindAt, reminded, at }], ignored: [messages], settled: { nom: quand } }
// Tout reste dans ma discussion avec moi-même : le bot n'écrit jamais à la personne.
const account = require('../lib/account');
const archive = require('../lib/archive');
const envois = require('../lib/envois');
const horloge = require('../lib/horloge');
const jsonFile = require('../lib/jsonFile');
const nameSearch = require('../lib/nameSearch');
const { detect, readDue, REFUSALS } = require('../lib/langagePromesses');
const { words } = require('../lib/mots');
const { sayDay, sayTime, startOfDay } = require('../lib/avenir');
const { personName } = require('./memoire');

const REMIND_AT = 8 * 60; // sans heure dite : à 8 h
const PAGE = 5;
const EXAMPLE = '« .bot Jonathan me doit 5000 le 30 »';

const file = () => account.dataPath('promesses.json');
const EMPTY = { items: [], ignored: [], settled: {} };
const load = () => ({ ...structuredClone(EMPTY), ...jsonFile.read(file(), EMPTY) });
const change = (task) => jsonFile.update(file(), EMPTY, (data) => {
    for (const [key, value] of Object.entries(EMPTY)) data[key] ??= structuredClone(value);
    return task(data);
});

const cut = (text, max = 90) => (text.length > max ? `${text.slice(0, max)}…` : text);
const capital = (name) => name.charAt(0).toUpperCase() + name.slice(1);
const thing = (item) => (item.quote ? `« ${cut(item.quote)} »` : item.what);
const owes = (name) => (/ (?:et|and|&) /i.test(name) ? 'te doivent' : 'te doit');
const keyOf = (name) => nameSearch.normalize(name);

// « 5 000 F » -> { value: 5000, unit: 'f' } ; null si ce n'est pas une somme
function amountOf(text) {
    const found = /^(\d{1,3}(?:[ .\u00a0]\d{3})+|\d+(?:[.,]\d{1,2})?) ?(k|mille)? ?(f|fcfa|cfa|francs?|francs? cfa|€|euros?|\$|dollars?)?$/i.exec(String(text || '').trim());
    if (!found) return null;
    const value = (/[ .\u00a0]\d{3}/.test(found[1]) ? Number(found[1].replace(/\D/g, '')) : Number(found[1].replace(',', '.'))) * (found[2] ? 1000 : 1);
    return { value, unit: found[3] || '' };
}

// Quand le rappel partira. null : sans date, ou trop tard pour aujourd'hui.
function reminderFor(day, time, now = Date.now()) {
    if (day === undefined || day === null) return null;
    const at = day + (time ?? REMIND_AT) * 60000;
    if (at > now) return at;
    const evening = day + 18 * 3600000; // « aujourd'hui », dit après 8 h : ce soir
    return time === undefined && evening > now ? evening : null;
}
const sayReminder = ({ day, remindAt }) => (remindAt ? `Je te le rappelle ${sayDay(remindAt, Date.now())} à ${sayTime((remindAt - startOfDay(remindAt)) / 60000)}.`
    : day === null || day === undefined ? 'Sans date, donc sans rappel.' : 'Ce moment est déjà passé, donc pas de rappel.');

function store(item, now = Date.now()) {
    const full = { id: `${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`, at: now, reminded: false, day: null, ...item };
    change((data) => { data.items.push(full); });
    if (!load().items.some(({ id }) => id === full.id)) throw new Error('la note n\'est pas sur le disque');
    return full;
}

// ---------------------------------------------------------------------------
// Ce qu'on m'a écrit, d'après l'archive
// ---------------------------------------------------------------------------

// En privé, ou dans un groupe en réponse à l'un de mes messages : ailleurs, « je te rembourse » parle à un autre
async function written() {
    const { items, ignored, settled } = load();
    const known = new Set([...ignored, ...items.map(({ msg }) => msg)]);
    const found = [];
    for (let before = Number.MAX_SAFE_INTEGER; ;) {
        const rows = archive.all(`SELECT * FROM messages WHERE id < ? AND from_me = 0 AND time >= ? AND text <> ''
            AND (chat NOT LIKE '%@g.us' OR reply_to IN (SELECT msg_id FROM messages WHERE from_me = 1)) ORDER BY id DESC LIMIT 1000`, before, archive.oldest());
        for (const row of rows) {
            if (known.has(row.msg_id)) continue;
            const promise = detect(row.text, row.time);
            if (!promise) continue;
            const name = personName(row);
            if (settled[keyOf(name)] >= row.time) continue;
            found.push({ msg: row.msg_id, name, time: row.time, quote: promise.quote, day: promise.day ?? null, clock: promise.time });
        }
        if (rows.length < 1000) break;
        before = rows.at(-1).id;
        await new Promise((resolve) => setImmediate(resolve)); // les autres comptes passent entre deux parts
    }
    return found.sort((a, b) => b.time - a.time);
}

// ---------------------------------------------------------------------------
// La liste. entries : { note } ou { said }, dans l'ordre des numéros affichés
// ---------------------------------------------------------------------------

const lineOf = (entry, i) => {
    const { note, said } = entry;
    if (note) return `${i + 1}. ${note.name} : ${thing(note)}${note.day === null ? '' : `, pour ${sayDay(note.day, Date.now())}`}`;
    return `${i + 1}. ${said.name}, ${sayDay(said.time, Date.now())} : « ${cut(said.quote)} »`;
};

function show(entries, from, title) {
    const lines = entries.map(lineOf);
    const notes = lines.filter((_, i) => entries[i].note && i >= from);
    const said = lines.map((line, i) => [line, i]).filter(([, i]) => entries[i].said && i >= from).slice(0, PAGE);
    const next = said.length ? said.at(-1)[1] + 1 : entries.length;
    const blocks = [];
    if (title) blocks.push(title);
    if (notes.length) blocks.push(notes.join('\n'));
    if (said.length) blocks.push(`✍️ *Ils te l'ont écrit, à toi de voir :*\n${said.map(([line]) => line).join('\n')}`);
    const help = [];
    if (said.length) help.push(`Je te le rappelle ? Réponds *${said[0][1] + 1}*.`);
    if (notes.length) help.push('Réponds *1 payé* quand c\'est réglé.');
    if (next < entries.length) help.push(`Encore ${entries.length - next} : *suite*.`);
    blocks.push(help.join(' '));
    return { text: blocks.join('\n\n'), waiting: { entries, from: next } };
}

async function list({ target }) {
    const wanted = target && capital(target.name);
    const mine = (all) => (target ? nameSearch.search(target.name, all) : all);
    const notes = mine(load().items).sort((a, b) => (a.day ?? Infinity) - (b.day ?? Infinity) || a.at - b.at);
    const said = mine(await written());
    if (!notes.length && !said.length) {
        return { text: `💰 ${wanted ? `Rien de noté pour ${wanted}` : 'Personne ne te doit rien'}, d'après ce que je sais. Pour noter : ${EXAMPLE}.` };
    }
    return show([...notes.map((note) => ({ note })), ...said.map((one) => ({ said: one }))], 0, `💰 *Ce que ${wanted ? `${wanted} ${owes(wanted)}` : 'l\'on te doit'}*`);
}

// ---------------------------------------------------------------------------
// Noter, régler
// ---------------------------------------------------------------------------

function add(intent) {
    if (intent.refused) return { text: REFUSALS[intent.refused] };
    if (intent.target?.type !== 'name') return { text: `Rien noté : il me faut un nom. Exemple : ${EXAMPLE}.` };
    // la réponse à « … te doit quoi ? » peut contenir la date
    const due = intent.args ? { ...readDue(words(intent.args), Date.now()) } : intent;
    if (due.refused) return { text: REFUSALS[due.refused] };
    const day = due.day ?? intent.day ?? null;
    const time = due.time ?? intent.time;
    const what = due.what || intent.what;
    if (!what) return { text: `Rien noté : dis-moi aussi combien. Exemple : ${EXAMPLE}.` };
    const item = store({ name: capital(intent.target.name), what, day, remindAt: reminderFor(day, time) });
    return { text: `✅ Noté : ${item.name} ${owes(item.name)} ${item.what}${day === null ? '' : `, pour ${sayDay(day, Date.now())}`}. ${sayReminder(item)}` };
}

const forget = (ids) => change((data) => { data.items = data.items.filter(({ id }) => !ids.includes(id)); });

// « Jonathan m'a remboursé » : ses notes sont effacées, et ce qu'il avait écrit avant n'est plus proposé
async function done({ target, what }) {
    const name = capital(target.name);
    // « Awa » : la note « Awa » avant la note « Awa Doe »
    const nearest = (all) => { const same = all.filter((one) => keyOf(one.name) === keyOf(target.name)); return same.length ? same : nameSearch.search(target.name, all); };
    const notes = nearest(load().items);
    const said = nearest(await written());
    if (!notes.length && !said.length) return { text: `Rien de noté pour ${name}.` };
    const namesOf = (all) => [...new Set(all.map((one) => one.name))];
    const people = namesOf(notes).length ? namesOf(notes) : namesOf(said);
    if (people.length > 1) return { text: `Plusieurs personnes : ${people.join(', ')}. Redis-le avec le nom entier.` };

    const paid = amountOf(what);
    const sums = notes.filter((note) => amountOf(note.what));
    if (paid && sums.length > 1 && !sums.some((note) => amountOf(note.what).value === paid.value)) {
        return show(notes.map((note) => ({ note })), 0, `Laquelle est réglée pour ${people[0]} ?`);
    }
    // une partie seulement
    const [debt] = sums;
    if (paid && sums.length === 1 && paid.value < amountOf(debt.what).value) {
        const { value, unit } = amountOf(debt.what);
        const left = `${value - paid.value}${unit ? ` ${unit}` : ''}`;
        change((data) => { data.items.find(({ id }) => id === debt.id).what = left; });
        return { text: `✅ Noté : ${debt.name} ${owes(debt.name)} encore ${left}.` };
    }
    // « m'a rendu 2000 » ou « mon chargeur » : cette dette-là seulement ; sinon toutes
    const exact = what && notes.filter((note) => (paid ? amountOf(note.what)?.value === paid.value : keyOf(note.what || '').includes(keyOf(what)) || keyOf(what).includes(keyOf(note.what || '-'))));
    if (what && !exact.length && notes.length) return show(notes.map((note) => ({ note })), 0, `Je n'ai pas « ${cut(what, 40)} » dans les notes de ${people[0]}. Voici ce que j'ai :`);
    const gone = what && exact.length ? exact.slice(0, 1) : notes;
    forget(gone.map(({ id }) => id));
    if (gone.length === notes.length) change((data) => { for (const who of [people[0], ...namesOf(said)]) data.settled[keyOf(who)] = Date.now(); });
    const left = notes.length - gone.length;
    return { text: `✅ C'est réglé avec ${people[0]}.${left ? ` Il reste ${left} note${left > 1 ? 's' : ''} : « .bot ${people[0]} me doit combien ? ».` : ''}` };
}

// ---------------------------------------------------------------------------
// Les réponses à la liste : « 3 », « 3 vendredi », « 1 payé », « 3 non », « suite ». null : ce n'en est pas une.
// ---------------------------------------------------------------------------

const PAID = /^(?:(?:c['’]?est|est|a été|a ete) )?(?:pay[ée]e?|r[ée]gl[ée]e?|rembours[ée]e?|rendue?|ok|fait|fini|bon|c['’]est bon)$/i;
const DROP = /^(?:non|oublie|ignore|laisse|efface|supprime|enl[eè]ve|retire)$/i;

function reply(text, waiting) {
    const { entries, from } = waiting;
    if (/^(?:la )?suite$/i.test(text)) return from < entries.length ? show(entries, from, '') : { text: 'C\'est tout : la liste est finie.', waiting };
    const said = entries.filter((entry) => entry.said);
    let found = /^(?:le |la |n[°o] ?|numéro )?(\d{1,3})(?:\s+(.+))?$/i.exec(text) || (/^(?:oublie|ignore|efface|supprime|enl[eè]ve|retire) (?:le |la )?(\d{1,3})$/i.exec(text) || []).concat('non');
    if (/^oui\W*$/i.test(text) && said.length) {
        if (said.length > 1) return { text: 'Lequel ? Réponds avec son numéro.', waiting };
        found = [text, String(entries.indexOf(said[0]) + 1)];
    }
    if (!found || !/^\d+$/.test(found[1] || '')) return null;
    const rest = (found[2] || '').trim();
    const due = rest && !PAID.test(rest) && !DROP.test(rest) ? readDue(words(rest), Date.now()) : null;
    if (due && (due.what || (!due.refused && due.day === undefined))) return null; // « 3 bananes » : pas pour moi
    if (due?.refused) return { text: REFUSALS[due.refused], waiting };
    const entry = entries[Number(found[1]) - 1];
    if (!entry) return { text: '❌ Ce numéro n\'est pas dans la liste.', waiting };

    const { note } = entry;
    const current = note && load().items.find(({ id }) => id === note.id);
    if (note && !current) return { text: 'C\'est déjà réglé.', waiting };
    if (PAID.test(rest) || DROP.test(rest)) {
        if (note) forget([note.id]);
        else change((data) => { data.ignored = [...data.ignored.filter((id) => id !== entry.said.msg), entry.said.msg].slice(-2000); });
        return { text: PAID.test(rest) ? `✅ C'est réglé avec ${(note || entry.said).name}.` : '✅ Oublié.', waiting };
    }
    if (note) {
        if (!due) return { text: `Réponds *${found[1]} payé* si c'est réglé, ou *${found[1]} vendredi* pour changer le jour du rappel.`, waiting };
        const next = { day: due.day, remindAt: reminderFor(due.day, due.time), reminded: false };
        change((data) => { Object.assign(data.items.find(({ id }) => id === note.id), next); });
        return { text: `✅ ${note.name}, pour ${sayDay(due.day, Date.now())}. ${sayReminder(next)}`, waiting };
    }
    const { name, quote, msg, time } = entry.said;
    if (load().items.some((item) => item.msg === msg)) return { text: 'C\'est déjà noté.', waiting };
    const day = due ? due.day : entry.said.day;
    const late = day !== null && reminderFor(day, due ? due.time : entry.said.clock) === null;
    if (day === null || late) {
        // pas de date utile : je la demande au lieu d'inventer
        return { text: `${late ? 'Ce jour est passé' : 'Pas de date dans son message'}. Quand veux-tu le rappel ? Exemple : *${found[1]} vendredi*.`, waiting };
    }
    const item = store({ name, quote, msg, said: time, day, remindAt: reminderFor(day, due ? due.time : entry.said.clock) });
    return { text: `✅ D'accord. ${sayReminder(item)}`, waiting };
}

// ---------------------------------------------------------------------------
// Les rappels
// ---------------------------------------------------------------------------

function remind() {
    const now = Date.now();
    for (const item of load().items) {
        if (!item.remindAt || item.reminded || item.remindAt > now) continue;
        const when = startOfDay(item.day) === startOfDay(now) ? 'c\'est aujourd\'hui' : `c'était pour ${sayDay(item.day, now)}`;
        const what = item.quote ? `${item.name} t'a écrit : « ${cut(item.quote)} »` : `${item.name} ${owes(item.name)} ${item.what}`;
        envois.add(`promesse:${item.id}:${item.remindAt}`, `⏰ ${what}, ${when}.\nC'est réglé ? « .bot ${item.name} m'a remboursé »`);
        change((data) => { const kept = data.items.find(({ id }) => id === item.id); if (kept) kept.reminded = true; });
    }
}
horloge.every(remind);

const RUN = { promise_list: list, promise_add: add, promise_done: done };

module.exports = {
    run: (intent) => RUN[intent.action](intent),
    reply, amountOf,
    count: () => load().items.length,
    erase: () => jsonFile.write(file(), EMPTY)
};

// Description pour .menu (lib/menu.js)
module.exports.help = [{
    section: 'echappe', names: ['bot'], title: 'Promesses et dettes',
    phrases: ['qui me doit quoi ?', 'Jonathan me doit 5000 le 30', 'rappelle-moi ce qu\'on m\'a promis', 'Jonathan m\'a remboursé'],
    text: 'Je note ce qu\'on te doit et je te le rappelle le jour dit. Je te montre aussi les « je te rends ça vendredi » qu\'on t\'a écrits. Je n\'écris jamais à la personne.',
    options: ['« 1 payé » : c\'est réglé', '« 3 » : je te le rappelle', 'Une heure en plus : « Awa me doit 2000 vendredi à 18h »']
}];
