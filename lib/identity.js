// Une même personne a deux identifiants : son numéro (…@s.whatsapp.net) et un identifiant masqué (…@lid).
// Toute comparaison entre personnes passe par ici.
const account = require('./account');

// Retire le numéro d'appareil : 228..:12@s.whatsapp.net -> 228..@s.whatsapp.net
function normalizeJid(jid) {
    const [user, server] = String(jid || '').split('@');
    return user && server ? `${user.split(':')[0]}@${server}` : null;
}

// Tous les identifiants connus d'une personne ou d'un groupe (numéro ET @lid)
async function identitiesOf(sock, jids) {
    const ids = new Set();
    for (const raw of jids) {
        const jid = normalizeJid(raw);
        if (!jid) continue;
        ids.add(jid);
        try {
            const mapping = sock.signalRepository?.lidMapping;
            const other = jid.endsWith('@lid') ? await mapping?.getPNForLID(jid)
                : jid.endsWith('@s.whatsapp.net') ? await mapping?.getLIDForPN(jid)
                    : null;
            if (other) ids.add(normalizeJid(other));
        } catch (_) { /* correspondance inconnue : on garde l'identifiant reçu */ }
    }
    return [...ids];
}

// Les identifiants d'un membre dans la liste du groupe
const idsOfMember = (member) => [member.id, member.lid, member.phoneNumber].map(normalizeJid).filter(Boolean);
const findMember = (members, ids) => members.find((member) => idsOfMember(member).some((id) => ids.includes(id)));

// Mes propres identifiants
const ownIds = (sock) => [`${account.current().number}@s.whatsapp.net`, sock.user?.id, sock.user?.lid].map(normalizeJid).filter(Boolean);

// « @22890000000 tu viens ? » -> « @toi tu viens ? »
const nameMe = (sock, text) => text && ownIds(sock).reduce((out, id) => out.replace(new RegExp(`@${id.split('@')[0]}(?!\\d)`, 'g'), '@toi'), text);

// Celui qui a écrit un message : tous les identifiants donnés par WhatsApp
const senderOf = (key) => (String(key.remoteJid).endsWith('@g.us') || key.participant
    ? [key.participant, key.participantAlt] : [key.remoteJid, key.remoteJidAlt]).filter(Boolean);

module.exports = { normalizeJid, identitiesOf, idsOfMember, findMember, ownIds, nameMe, senderOf };
