// Ce qui change dans un groupe : départs, exclusions, nouveaux admins, nom, photo.
// WhatsApp l'annonce comme un message sans contenu, reçu aussi après une coupure.
//   read(message) -> { kind, people: [[identifiants]], actor: [identifiants], alone, detail, time } ou null
//     kind : 'left' | 'admin' | 'name' | 'photo' ; alone : parti de lui-même ; detail : le nouveau nom, ou 'removed' (photo retirée)
const { proto } = require('@whiskeysockets/baileys');
const { normalizeJid } = require('./identity');

const { GROUP_PARTICIPANT_REMOVE: REMOVE, GROUP_PARTICIPANT_LEAVE: LEAVE, GROUP_PARTICIPANT_PROMOTE: PROMOTE,
    GROUP_CHANGE_SUBJECT: SUBJECT, GROUP_CHANGE_ICON: ICON } = proto.WebMessageInfo.StubType;
const KINDS = new Map([[REMOVE, 'left'], [LEAVE, 'left'], [PROMOTE, 'admin'], [SUBJECT, 'name'], [ICON, 'photo']]);

const toNumber = (value) => (typeof value?.toNumber === 'function' ? value.toNumber() : Number(value) || 0);
const known = (jids) => [...new Set(jids.map(normalizeJid).filter(Boolean))];

function read(message) {
    const kind = KINDS.get(message?.messageStubType);
    const { key } = message || {};
    if (!kind || !key?.id || !String(key.remoteJid).endsWith('@g.us')) return null;
    const params = message.messageStubParameters || [];
    const actor = known([key.participant, key.participantAlt, message.participant]);
    const time = Math.min(toNumber(message.messageTimestamp) * 1000 || Date.now(), Date.now());
    const move = { kind, id: key.id, chat: key.remoteJid, people: [], actor, alone: false, detail: null, time };
    if (kind === 'name') return { ...move, detail: String(params[0] || '') };
    if (kind === 'photo') return { ...move, detail: params.length ? null : 'removed' };
    for (const text of params) {
        const { id, phoneNumber, lid } = JSON.parse(text);
        const person = known([id, phoneNumber, lid]);
        if (person.length) move.people.push(person);
    }
    move.alone = kind === 'left' && (message.messageStubType === LEAVE || (move.people.length === 1 && move.people[0].some((id) => actor.includes(id))));
    return move.people.length ? move : null;
}

module.exports = { read };
