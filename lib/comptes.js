// Les comptes reliés au bot, et de qui on parle : « Awa et Paul », « 22890000000 22891000000 », « 1 3 », « tout le monde sauf Awa ».
// Pour .pair, .unpair et .comptes (commands/pair.js). Lit les fiches et mon carnet, ne change rien.
//   everyone()                [{ number, name, main, disabled, linked, lid }]   name : mon carnet, sinon son pseudo WhatsApp
//   resolve(texte, options)   { all, people, unclear: [{ said, among }], unknown: [mots], noList }
//        options.adding : aussi mes contacts pas encore reliés ; mentions : identifiants mentionnés ; shown : les numéros de la dernière liste
const account = require('./account');
const nameSearch = require('./nameSearch');

const ALL = /^(?:all|tous?|toutes?|tout le monde|everyone|everybody|(?:les|tous les|toutes les) (?:autres|comptes|utilisateurs|testeurs|clients|numeros|gens|personnes))(?: (?:du|au) bot)?$/;
const EXCEPT = /(?:^|\s)(?:sauf|except[ée]?|hormis|[àa] part|but)\s+/iu;
const ME = /^(?:moi|moi meme|mon compte|me)$/;
const clean = (name) => String(name || '').replace(/[\p{C}*_~`]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
const phoneOf = (contact) => contact.ids.map((id) => /^(\d+)@s\.whatsapp\.net$/.exec(id)?.[1]).find(Boolean);

function everyone() {
    const book = new Map(nameSearch.getContacts().flatMap(({ name, ids }) => ids.map((id) => [id, name])));
    return account.list().map((number) => {
        const { main, disabled, linked, lid, pseudo } = account.info(number);
        const saved = book.get(`${number}@s.whatsapp.net`) || (lid && book.get(lid));
        return { number, name: clean(saved || pseudo), names: [saved, pseudo].filter(Boolean), main: !!main, disabled: disabled || null, linked: !!linked, lid };
    });
}

// Les comptes qui portent ce nom. other : c'est quelqu'un de mon carnet qui n'est pas relié
function byName(text, accounts, adding) {
    const said = text.replace(/^@/, '');
    const mine = new Set(accounts.map(({ number }) => number)), lids = new Set(accounts.map(({ lid }) => lid).filter(Boolean));
    const items = [
        ...accounts.flatMap((person) => person.names.map((name) => ({ name, person }))),
        ...nameSearch.getContacts().filter(({ ids }) => !ids.some((id) => lids.has(id) || mine.has(id.split('@')[0]))).map((contact) => ({ name: contact.name, contact }))
    ];
    const found = nameSearch.search(said, items);
    const exact = found.filter(({ name }) => nameSearch.normalize(name) === nameSearch.normalize(said));
    const best = (list) => { const people = [...new Set(list.map(({ person }) => person).filter(Boolean))]; return people.length > 1 ? people.filter(({ main }) => !main) : people; };
    // le nom exact d'un contact non relié n'est pas un autre compte au nom proche
    const people = exact.length ? best(exact) : best(found);
    if (people.length || !adding) return { people, other: !people.length && found.length > 0 };
    const contacts = (exact.length ? exact : found).map(({ contact }) => ({ number: phoneOf(contact), name: clean(contact.name) })).filter(({ number }) => account.readNumber(number));
    return { people: contacts, other: found.length > 0 };
}

// « 228 90 00 00 00 22891000000 » : où commence chaque numéro ? null si tout ne se découpe pas en numéros entiers
function numbersIn(tokens, isNumber) {
    if (!tokens.length) return [];
    let number = '';
    for (let i = 0; i < tokens.length; i++) {
        if (i && tokens[i].startsWith('+')) break;
        number += tokens[i].replace(/\D/g, '');
        if (number.length > 15) break;
        const rest = number.length >= 8 && isNumber(number) && numbersIn(tokens.slice(i + 1), isNumber);
        if (rest) return [number, ...rest];
    }
    return null;
}

function resolve(text, { adding = false, mentions = [], shown = null } = {}) {
    const accounts = everyone();
    const known = new Map(accounts.map((person) => [person.number, person]));
    const result = { all: false, people: [], unclear: [], unknown: [], noList: false };
    const add = (person) => { if (!result.people.some(({ number }) => number === person.number)) result.people.push(person); };
    const addNumber = (number) => add(known.get(number) || { number, name: '', stranger: true });

    function digits(run) {
        const tokens = run.trim().split(/\s+/).filter((token) => /\d/.test(token));
        const numbers = numbersIn(tokens, (one) => known.has(one)) || numbersIn(tokens, (one) => !!account.readNumber(one));
        if (numbers) return numbers.forEach(addNumber);
        // « 90 00 00 00 » : sans l'indicatif, si un seul compte finit ainsi
        const end = tokens.join('').replace(/\D/g, '');
        const same = end.length >= 8 ? accounts.filter(({ number }) => number.endsWith(end)) : [];
        if (same.length === 1) return add(same[0]);
        if (tokens.every((token) => /^\d{1,3}$/.test(token))) {
            if (!shown) { result.noList = true; return; }
            if (tokens.every((token) => shown[token - 1])) return tokens.forEach((token) => addNumber(shown[token - 1]));
        }
        result.unknown.push(run.trim());
    }
    function named(run) {
        const said = run.replace(/^(?:le |la |les |l')?(?:num[ée]ros?|comptes?|bot)\s+(?:de |du |d')?/iu, '').trim();
        if (!said || ME.test(nameSearch.normalize(said))) return;
        const { people, other } = byName(said, accounts, adding);
        if (people.length === 1) return add(people[0]);
        if (people.length) return result.unclear.push({ said, among: people });
        const parts = other ? [] : said.split(/\s+/);
        const each = parts.map((word) => byName(word, accounts, adding).people);
        if (parts.length > 1 && each.every((list) => list.length === 1)) return each.forEach(([person]) => add(person));
        result.unknown.push(said);
    }
    function read(list) {
        for (const piece of list.split(/\s*[,;\n]\s*|\s+(?:et|and|&)\s+/iu).map((one) => one.trim()).filter(Boolean)) {
            const runs = piece.match(/\+?\d[\d().+-]*(?:\s+\(?\+?\d[\d().+-]*)*(?=\s|$)|\S+(?:\s+(?!\+?\d)\S+)*/gu) || [];
            const whole = /\p{L}/u.test(piece) && runs.length > 1 ? byName(piece, accounts, false).people : [];
            if (whole.length === 1) add(whole[0]); // « Awa 2 » est un nom
            else for (const run of runs) (/^\+?[\d\s().+-]+$/.test(run) ? digits : named)(run);
        }
    }

    // « @Awa » : WhatsApp donne son identifiant
    let said = String(text || '').trim();
    for (const jid of mentions) {
        const id = String(jid).split(/[:@]/)[0];
        said = said.replace(new RegExp(`@${id}(?!\\d)`, 'g'), ' ').trim();
        const person = accounts.find(({ number, lid }) => number === id || lid === jid);
        if (person) add(person);
        else if (!String(jid).endsWith('@lid') && account.readNumber(id)) addNumber(id);
        else result.unknown.push('la personne mentionnée');
    }
    const [who, ...except] = said.split(EXCEPT);
    if (!ALL.test(nameSearch.normalize(who))) {
        read(said);
        return result;
    }
    read(except.join(', '));
    const spared = new Set(result.people.map(({ number }) => number));
    return { ...result, all: true, people: accounts.filter(({ number, main }) => !main && !spared.has(number)), spared: result.people };
}

// Ces mots désignent-ils des comptes, sans aucun doute ?
function knows(text) {
    const { people, unclear, unknown } = resolve(text, { adding: true });
    return (people.length > 0 || unclear.length > 0) && !unknown.length;
}

module.exports = { everyone, resolve, knows };
