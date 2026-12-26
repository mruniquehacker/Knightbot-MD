// Listes de textes en français, dans lib/textes/*.json : aucune connexion à Internet.
// Pour en ajouter : une ligne de plus dans le fichier, rien d'autre à modifier.
const account = require('./account');

const listOf = (name) => require(`./textes/${name}.json`);
const decks = account.local(() => ({})); // tirages en cours, par compte

// Tire au hasard sans répéter avant d'avoir fait le tour de la liste
function pick(name) {
    const deck = (decks()[name] ||= []);
    if (!deck.length) {
        deck.push(...listOf(name));
        for (let i = deck.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [deck[i], deck[j]] = [deck[j], deck[i]];
        }
    }
    return deck.pop();
}

module.exports = { pick, listOf };
