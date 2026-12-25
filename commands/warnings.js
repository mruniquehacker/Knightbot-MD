const account = require('../lib/account');
const fs = require('fs');
const path = require('path');

const warningsFilePath = () => account.dataPath('warnings.json');

function loadWarnings() {
    if (!fs.existsSync(warningsFilePath())) {
        fs.writeFileSync(warningsFilePath(), JSON.stringify({}), 'utf8');
    }
    const data = fs.readFileSync(warningsFilePath(), 'utf8');
    return JSON.parse(data);
}

async function warningsCommand(sock, chatId, mentionedJidList) {
    const warnings = loadWarnings();

    if (mentionedJidList.length === 0) {
        await sock.sendMessage(chatId, { text: 'Please mention a user to check warnings.' });
        return;
    }

    const userToCheck = mentionedJidList[0];
    const warningCount = warnings[userToCheck] || 0;

    await sock.sendMessage(chatId, { text: `User has ${warningCount} warning(s).` });
}

module.exports = warningsCommand;

module.exports.commands = [
    { name: 'warnings', run: (c) => warningsCommand(c.sock, c.chatId, c.mentioned) }
];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "groupes",
        "names": [
            "warnings"
        ],
        "text": "Affiche les avertissements d’une personne.",
        "example": ".warnings @nom",
        "part": "Membres"
    }
];
