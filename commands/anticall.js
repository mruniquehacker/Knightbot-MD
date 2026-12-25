const account = require('../lib/account');
const fs = require('fs');

const anticallPath = () => account.dataPath('anticall.json');

function readState() {
    try {
        if (!fs.existsSync(anticallPath())) return { enabled: false };
        const raw = fs.readFileSync(anticallPath(), 'utf8');
        const data = JSON.parse(raw || '{}');
        return { enabled: !!data.enabled };
    } catch {
        return { enabled: false };
    }
}

function writeState(enabled) {
    try {
        fs.writeFileSync(anticallPath(), JSON.stringify({ enabled: !!enabled }, null, 2));
    } catch {}
}

async function anticallCommand(sock, chatId, message, args) {
    const state = readState();
    const sub = (args || '').trim().toLowerCase();

    if (!sub || (sub !== 'on' && sub !== 'off' && sub !== 'status')) {
        await sock.sendMessage(chatId, { text: '*ANTICALL*\n\n.anticall on  - Enable auto-block on incoming calls\n.anticall off - Disable anticall\n.anticall status - Show current status' }, { quoted: message });
        return;
    }

    if (sub === 'status') {
        await sock.sendMessage(chatId, { text: `Anticall is currently *${state.enabled ? 'ON' : 'OFF'}*.` }, { quoted: message });
        return;
    }

    const enable = sub === 'on';
    writeState(enable);
    await sock.sendMessage(chatId, { text: `Anticall is now *${enable ? 'ENABLED' : 'DISABLED'}*.` }, { quoted: message });
}

module.exports = { anticallCommand, readState };

module.exports.commands = [
    { name: 'anticall', run: (c) => {
        if (!c.isOwner) return c.sock.sendMessage(c.chatId, { text: 'Only the owner can use anticall.' }, { quoted: c.message });
        return anticallCommand(c.sock, c.chatId, c.message, c.userMessage.split(' ').slice(1).join(' '));
    } }
];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "reglages",
        "names": [
            "anticall"
        ],
        "text": "Rejette les appels et bloque l’appelant.",
        "example": ".anticall on",
        "options": [
            "on / off",
            "status : voir l’état"
        ],
        "tip": "Attention : les personnes qui appellent sont bloquées.",
        "who": "owner"
    }
];
