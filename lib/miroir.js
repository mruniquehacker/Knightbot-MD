// Ce que partagent les fonctions du « miroir » (bilan, carte, amitié, flammes, proches) : les chiffres du compte, leur date de
// départ, les noms, et l'envoi d'une image dans ma discussion avec moi-même. Rien n'est publié.
const archive = require('./archive');
const compteurs = require('./compteurs');
const live = require('./live');
const nameSearch = require('./nameSearch');

const DAY = archive.DAY;
const MARK = '🪞'; // début des légendes : ce ne sont pas mes mots, commands/signature.js ne les publie pas
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

const number = (n) => Math.round(n).toLocaleString('fr-FR').replace(/\s/g, ' ');
const plural = (n, one, many = `${one}s`) => `${number(n)} ${n > 1 ? many : one}`;
const today = () => compteurs.dayOf(Date.now());
// « 27 décembre 2026 »
const longDate = (when) => { const [y, m, d] = (typeof when === 'string' ? when : compteurs.dayOf(when)).split('-').map(Number); return `${d === 1 ? '1er' : d} ${MONTHS[m - 1]} ${y}`; };
// « 40 s », « 4 min », « 1 h 20 »
function duration(ms) {
    const minutes = Math.round(ms / 60000);
    if (minutes < 1) return `${Math.max(1, Math.round(ms / 1000))} s`;
    return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${String(minutes % 60).padStart(2, '0')}` : ''}`;
}

// D'où partent ces chiffres. from : le premier jour demandé ; first : le jour du plus ancien message compté, celui qui est affiché.
// since : depuis quand je compte, même sans aucun message. history : avant, seulement ce que WhatsApp a donné à la liaison.
function coverage(q, from, first = compteurs.oldest(q, from)) {
    const start = compteurs.dayOf(compteurs.since(q).at), { history } = compteurs.since(q);
    const day = first || (start > from ? start : from);
    const partial = start > from, older = partial && history && day < start;
    return {
        partial, day, since: partial && day < start ? day : start, history: partial && history, line: `Depuis le ${longDate(day)}`,
        note: older ? `Tout est compté depuis le ${longDate(start)} ; avant, j'ai seulement ce que WhatsApp m'a donné.` : ''
    };
}

// Le nom d'une personne : celui de mon carnet, sinon celui qu'elle s'est donné. known : false, un numéro seulement
function person(jid) {
    const { nameOf } = require('../commands/memoire');
    const contact = nameSearch.getContacts().find(({ ids }) => ids.includes(jid));
    const name = nameOf(contact ? [jid, ...contact.ids.filter((id) => id !== jid)] : [jid]);
    return { jid, name, known: !/^\+?\d|numéro masqué/.test(name) };
}

const ownerJid = (sock) => require('../commands/viewonce').getOwnerJid(sock);
// Une image normale, dans ma discussion seulement
const sendImage = (sock, image, caption) => (live.socket() || sock).sendMessage(ownerJid(sock), { image, caption: `${MARK} ${caption}` });

module.exports = { DAY, MARK, MONTHS, number, plural, today, longDate, duration, coverage, person, sendImage };
