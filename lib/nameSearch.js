// Carnet des contacts enregistrés (contacts.json du compte) et recherche tolérante par nom.
const account = require('./account');
const jsonFile = require('./jsonFile');

// Un carnet par compte
const state = account.local(() => ({ contacts: null, saveTimer: null, seen: null }));
const fileOf = () => account.dataPath('contacts.json');

function load() {
    const book = state();
    if (book.contacts) return book.contacts;
    try {
        const data = jsonFile.read(fileOf(), []);
        book.contacts = Array.isArray(data) ? data : [];
    } catch (error) {
        console.error('Carnet de contacts illisible :', error.message);
        book.contacts = [];
    }
    return book.contacts;
}

function scheduleSave() {
    const book = state();
    if (book.saveTimer) return;
    const file = fileOf();
    book.saveTimer = setTimeout(() => {
        book.saveTimer = null;
        try {
            jsonFile.write(file, book.contacts);
        } catch (error) {
            console.error('Enregistrement des contacts échoué :', error.message);
        }
    }, 1000);
    if (book.saveTimer.unref) book.saveTimer.unref();
}

const isPersonJid = (jid) => typeof jid === 'string' && (jid.endsWith('@s.whatsapp.net') || jid.endsWith('@lid'));

// Seuls les contacts qui ont un nom sont gardés. saved : le contact vient du répertoire du téléphone
// (synchronisation WhatsApp), et non de l'historique, qui nomme aussi des numéros non enregistrés.
function addContacts(list, saved = false) {
    const book = load();
    for (const contact of list || []) {
        if (!contact?.name) continue;
        const ids = [contact.id, contact.lid, contact.phoneNumber].filter(isPersonJid);
        if (!ids.length) continue;
        // un nom égal au pseudo public n'a pas été choisi dans le répertoire
        const inBook = saved && contact.name !== contact.username;
        const { seen } = state();
        if (seen && inBook) ids.forEach((id) => seen.add(id));
        const known = book.find((entry) => entry.ids.some((id) => ids.includes(id)));
        if (known) {
            known.name = contact.name;
            known.ids = [...new Set([...known.ids, ...ids])];
            if (inBook) known.saved = true;
        } else {
            book.push({ name: contact.name, ids: [...new Set(ids)], ...(inBook ? { saved: true } : {}) });
        }
        scheduleSave();
    }
}

// Contact supprimé sur le téléphone : Baileys envoie son nom et son pseudo explicitement vides
const isRemoval = (c) => !!c && 'name' in c && 'notify' in c && c.name === undefined && c.notify === undefined;

function removeWhere(test) {
    const book = load();
    for (let i = book.length - 1; i >= 0; i--) {
        if (!test(book[i])) continue;
        book.splice(i, 1);
        scheduleSave();
    }
}

function applyChanges(list, saved) {
    const gone = new Set((list || []).filter(isRemoval).map((c) => c.id));
    if (gone.size) removeWhere((entry) => entry.ids.some((id) => gone.has(id)));
    addContacts(list, saved);
}

// Synchronisation complète : à la fin, les contacts qui n'ont pas été reçus sortent du carnet.
// Renvoie la fonction à appeler à la fin ; rien n'est retiré si la liste est incomplète ou vide.
function beginRebuild() {
    state().seen = new Set();
    return (complete) => {
        const { seen } = state();
        state().seen = null;
        if (complete && seen?.size) removeWhere((entry) => !entry.ids.some((id) => seen.has(id)));
    };
}

function bind(ev) {
    ev.on('contacts.upsert', (list) => applyChanges(list, true));
    ev.on('contacts.update', (list) => applyChanges(list, false));
    ev.on('messaging-history.set', ({ contacts: list }) => addContacts(list));
}

// --- Recherche -------------------------------------------------------------

// "𝔾𝕠𝕕𝕨𝕚𝕟 🔥 Élève" -> "godwin eleve"
function normalize(text) {
    return String(text || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

const emojisOf = (text) => String(text || '').match(/\p{Extended_Pictographic}/gu) || [];
const rawKey = (text) => String(text || '').replace(/\uFE0F/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

// Nombre de fautes entre deux mots (ajout, oubli, remplacement, lettres inversées)
function distance(a, b) {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 0; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
        for (let j = 1; j <= b.length; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
                d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
            }
        }
    }
    return d[a.length][b.length];
}

const allowed = (word) => (word.length <= 3 ? 0 : word.length <= 6 ? 1 : 2);

// items : [{ name, ... }] -> ceux qui correspondent le mieux à la recherche
function search(query, items) {
    const exact = items.filter((item) => rawKey(item.name) === rawKey(query));
    const q = normalize(query);
    const wantedEmojis = emojisOf(query);
    const hasEmojis = (item) => wantedEmojis.every((e) => String(item.name).includes(e));

    if (!q) return wantedEmojis.length ? items.filter(hasEmojis) : [];
    const words = q.split(' ');
    const compact = words.join('');
    if (compact.length < 2) return exact;

    // 1) mots (ou débuts de mots) présents dans le nom
    let found = items.filter((item) => {
        const name = normalize(item.name);
        const nameWords = name.split(' ');
        return words.every((w) => nameWords.some((n) => n.startsWith(w))) ||
            (compact.length >= 3 && name.replace(/ /g, '').includes(compact));
    });

    // 2) sinon, on tolère les fautes de frappe : on garde les noms les plus proches
    if (!found.length) {
        const scored = [];
        for (const item of items) {
            const name = normalize(item.name);
            if (!name) continue;
            const nameWords = name.split(' ');
            let total = 0;
            const every = words.every((w) => {
                const best = Math.min(...nameWords.map((n) => distance(w, n)));
                total += best;
                return best <= allowed(w);
            });
            const whole = distance(compact, nameWords.join(''));
            if (every) scored.push({ item, score: total });
            else if (whole <= allowed(compact)) scored.push({ item, score: whole });
        }
        const best = Math.min(...scored.map((s) => s.score));
        found = scored.filter((s) => s.score === best).map((s) => s.item);
    }

    // 3) les emojis tapés servent à départager
    if (found.length > 1 && wantedEmojis.length) {
        if (exact.length === 1) return exact;
        const withEmojis = found.filter(hasEmojis);
        if (withEmojis.length) return withEmojis;
    }
    return found;
}

// « 👤 Godwin (+228...) » -> « Godwin »
const nameOfLabel = (label) => label.replace(/^\S+\s+/u, '').replace(/\s*\((\+\d+|numéro masqué|\d+ membres)\)$/, '');

module.exports = { nameOfLabel, bind, addContacts, beginRebuild, getContacts: load, search, normalize, distance };
