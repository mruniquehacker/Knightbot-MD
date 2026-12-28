// Un écran du menu (lib/menu.js) -> le message WhatsApp, en 4 versions. settings.menuVersion choisit.
//   A  liste (« list » : « single_select » est invisible sur iPhone)      B  boutons, 10 au plus
//   C  sondage à un seul choix                                             D  texte avec des numéros
// Un choix revient toujours sous la forme « menu:<jeton>:<numéro> » (A, B), l'empreinte de l'option (C) ou « 3 » (D).
const crypto = require('crypto');
const { getInteractiveResponse } = require('@whiskeysockets/baileys');

const VERSIONS = ['A', 'B', 'C', 'D'];
const labelOf = ({ emoji, label }) => `${emoji} ${label}`;
const headingOf = ({ heading, news }, letter) => [letter ? `*${letter}*  ${heading}` : heading, news && `🆕 ${news} : bot nouveautés`].filter(Boolean).join('\n');
// Le titre, puis la phrase et l'exemple d'une fiche
const bodyOf = (view, letter) => [headingOf(view, letter), view.text && `\n${view.text}\n🗣️ ${view.example}`, view.state].filter(Boolean).join('\n');

const render = {
    A: (view, token, letter) => ({
        list: {
            body: bodyOf(view, letter), buttonText: 'Choisir', ...(view.short && { footer: view.short }),
            sections: [{ title: view.heading.replace(/\*/g, ''), rows: view.choices.map((choice) => ({ id: `menu:${token}:${choice.n}`, title: labelOf(choice) })) }]
        }
    }),
    B: (view, token, letter) => ({
        replyButtons: {
            body: bodyOf(view, letter), ...(view.short && { footer: view.short }),
            buttons: view.choices.map((choice) => ({ id: `menu:${token}:${choice.n}`, text: labelOf(choice) }))
        }
    }),
    C: (view, token, letter) => ({
        poll: { name: [bodyOf(view, letter), view.short].filter(Boolean).join('\n'), values: pollChoices(view).map(labelOf), selectableCount: 1 }
    }),
    D: (view, token, letter) => ({
        text: [bodyOf(view, letter), '', ...view.choices.map((choice) => `*${choice.n}*  ${labelOf(choice)}`), view.short && `_${view.short}_`].filter((line) => line || line === '').join('\n')
    })
};

// WhatsApp veut deux options au moins dans un sondage : une fiche avec « Retour » seul propose aussi l'accueil
const HOME_CHOICE = { n: 9, emoji: '🏠', label: 'Accueil', to: 'accueil' };
const pollChoices = (view) => (view.choices.length > 1 ? view.choices : [...view.choices, HOME_CHOICE]);

const message = (version, view, token, letter) => render[version](view, token, letter);

// Le clic sur une liste ou un bouton : { token, n }, ou null
function clicked(received) {
    const [, token, n] = /^menu:([0-9a-f]+):(\d+)$/.exec(getInteractiveResponse(received)?.id || '') || [];
    return token ? { token, n: Number(n) } : null;
}

// L'option votée, retrouvée par son empreinte
const print = (text) => crypto.createHash('sha256').update(text).digest('hex');
function voted(view, vote) {
    const [chosen] = vote?.selectedOptions || [];
    return (chosen && pollChoices(view).find((choice) => print(labelOf(choice)) === Buffer.from(chosen).toString('hex'))) || null;
}

module.exports = { VERSIONS, message, clicked, voted };
