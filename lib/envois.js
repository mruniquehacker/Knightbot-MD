// Ce que le bot m'écrit de lui-même, parce que je l'ai demandé : rappels, rapport du matin, alertes du radar.
// Toujours dans ma discussion avec moi-même. Écrit sur disque avant l'envoi, réessayé pendant une semaine : ni perdu par une coupure,
// ni envoyé deux fois (chaque message a une clé). Son texte ne va jamais dans le terminal.
const account = require('./account');
const alerts = require('./alerts');
const jsonFile = require('./jsonFile');
const live = require('./live');

const KEEP_MS = 7 * 24 * 3600 * 1000; // une clé est retenue une semaine
const FAST_TRIES = 5;                  // ensuite, les essais s'espacent jusqu'à 30 minutes
const file = () => account.dataPath('messages-pour-moi.json');
const state = account.local(() => ({ sending: Promise.resolve() }));

const load = () => ({ waiting: [], sent: {}, ...jsonFile.read(file(), {}, { backup: false }) });
const save = (data) => jsonFile.write(file(), data, { backup: false });

// Renvoie false si ce message a déjà été prévu ou envoyé. Lève une erreur s'il ne peut pas être gardé.
function add(key, text) {
    const data = load();
    if (data.sent[key] || data.waiting.some((item) => item.key === key)) return false;
    for (const [old, at] of Object.entries(data.sent)) if (Date.now() - at > KEEP_MS) delete data.sent[old];
    data.waiting.push({ key, text, tries: 0, at: Date.now() });
    save(data);
    flush();
    return true;
}

const isKnown = (key) => { const { waiting, sent } = load(); return !!sent[key] || waiting.some((item) => item.key === key); };

function settle(key, change) {
    const data = load();
    const item = data.waiting.find((one) => one.key === key);
    if (!item) return; // effacé entre-temps
    change(data, item);
    save(data);
}

async function sendAll() {
    for (const { key, text, next = 0 } of load().waiting) {
        if (next > Date.now()) continue;
        const socket = live.socket();
        if (!socket) return;
        try {
            await socket.sendMessage(`${account.current().number}@s.whatsapp.net`, { text });
        } catch (error) {
            if (live.isCut(error)) return; // repris à la prochaine connexion
            console.error('Message pour moi non envoyé :', error.message);
            settle(key, (data, item) => {
                item.tries++;
                item.at ||= Date.now();
                item.next = item.tries < FAST_TRIES ? 0 : Date.now() + Math.min(2 ** (item.tries - FAST_TRIES), 30) * 60 * 1000;
                if (Date.now() - item.at < KEEP_MS) return;
                data.waiting = data.waiting.filter((one) => one !== item);
                alerts.tell('⚠️ Un rappel ou une alerte n\'a pas pu partir après une semaine d\'essais. Je l\'abandonne.', 'envois');
            });
            continue;
        }
        settle(key, (data, item) => {
            data.waiting = data.waiting.filter((one) => one !== item);
            data.sent[key] = Date.now();
        });
    }
}

function flush() {
    const memory = state();
    memory.sending = memory.sending.then(sendAll).catch((error) => console.error('Messages en attente non envoyés :', error.message));
    return memory.sending;
}

const erase = () => save({ waiting: [], sent: {} });

module.exports = { add, isKnown, flush, erase };
