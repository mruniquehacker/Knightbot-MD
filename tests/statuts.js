// Ce que partagent les essais du lot 3 : statuts publiés, réponses à un message, carnet et confidentialité.
const { pn, SELF, STATUS, AWA, GODWIN, PAUL, LIDS, image, statusOf } = require('./banc');

// ce qui est vraiment parti vers « mon statut » : [{ id, text, kind, jids }]
const posts = (t) => t.calls.filter(([name, to]) => name === 'relayMessage' && to === STATUS).map(([, , message, options]) => ({
    id: options.messageId, jids: options.statusJidList, message, kind: Object.keys(message).find((key) => /Message$/.test(key)),
    text: message.extendedTextMessage?.text ?? message.imageMessage?.caption ?? message.videoMessage?.caption ?? message.conversation ?? ''
}));
const same = (jid) => LIDS[jid] || `${jid.split('@')[0].slice(-3)}@lid`;
// exactement ces personnes, et moi en dernier
const to = ({ jids }, ...people) => JSON.stringify([...jids.slice(0, -1)].sort()) === JSON.stringify(people.map(same).sort()) && jids.at(-1) === LIDS[SELF];

const photo = (id, more) => image(id, more);
const clip = (id) => ({ videoMessage: { mimetype: 'video/mp4', directPath: id, mediaKey: 'KEY', seconds: 4 } });
// ma phrase, en réponse à un message
const replying = (text, quotedMessage, { id = 'CITE', from = AWA, status = false } = {}) => ({
    extendedTextMessage: { text, contextInfo: { stanzaId: id, participant: status ? LIDS[from] : from, quotedMessage, ...(status && { remoteJid: STATUS }) } }
});
const statusFrom = async (t, who, content) => {
    const id = t.id();
    await t.receive(content, { ...statusOf(who), id });
    await t.wait(150);
    return id;
};

const privacy = async (t, mode, ...userJid) => {
    t.emit('settings.update', { setting: 'statusPrivacy', value: { mode, userJid } });
    await t.wait(60);
};
// Six contacts dans le téléphone, dont deux « Esi »
const BOOK = [[GODWIN, 'Godwin'], [AWA, 'Awa'], [PAUL, 'Paul'], [pn('22890000004'), 'Kofi'], [pn('22890000005'), 'Esi Coiffure'], [pn('22890000006'), 'Esi Boutique']];
const people = async (t) => {
    for (const [jid] of BOOK) t.world.lids[jid] ||= same(jid);
    t.emit('contacts.upsert', BOOK.map(([id, name]) => ({ id, name })));
    await privacy(t, 2);
    await t.wait(150);
};

module.exports = { posts, to, photo, clip, replying, statusFrom, privacy, people };
