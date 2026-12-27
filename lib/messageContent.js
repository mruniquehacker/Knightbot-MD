// Déballage des messages : la seule fonction du bot qui retire les emballages de WhatsApp.

// Un emballage est un champ qui contient lui-même un message (éphémère, vue unique,
// associatedChildMessage, statut de groupe, sticker avec son...). Aucune liste de noms :
// un nouvel emballage de WhatsApp est ouvert comme les autres. normalizeMessageContent de
// Baileys n'en ouvre qu'une partie, il ne suffit donc pas.
// -> { content, wrappers: noms traversés, association: lien avec un album ou une autre version }
function unwrap(message) {
    const wrappers = [];
    let content = message || undefined;
    let association = null;
    for (let depth = 0; depth < 10 && content; depth++) {
        const link = content.messageContextInfo?.messageAssociation;
        if (!association && link?.parentMessageKey?.id) {
            association = { type: link.associationType, parentId: link.parentMessageKey.id };
        }
        // orderMessage.message, lui, n'est qu'un texte
        const key = Object.keys(content).find((k) => typeof content[k]?.message === 'object' && content[k].message);
        if (!key) break;
        wrappers.push(key);
        content = content[key].message;
    }
    return { content, wrappers, association };
}

// Noms des champs d'un message, sans aucune valeur : structure à noter dans les logs
function shapeOf(value, depth = 0) {
    if (!value || typeof value !== 'object' || ArrayBuffer.isView(value) || depth > 12) return '';
    if (typeof value.toNumber === 'function') return '';
    if (Array.isArray(value)) return shapeOf(value[0], depth + 1);
    return Object.keys(value)
        .filter((key) => value[key] !== null && value[key] !== undefined)
        .map((key) => {
            const inner = shapeOf(value[key], depth + 1);
            if (!inner) return key;
            return Array.isArray(value[key]) ? `${key}[{${inner}}]` : `${key}{${inner}}`;
        })
        .join(', ');
}

// Le message ou le statut auquel celui-ci répond, et ce qu'il dit. Une réaction est aussi une réponse.
function answerOf(message) {
    const { content } = unwrap(message.message);
    if (!content) return {};
    if (content.reactionMessage) return { id: content.reactionMessage.key?.id, text: content.reactionMessage.text, reaction: true };
    const part = Object.values(content).find((value) => value?.contextInfo?.stanzaId);
    return { id: part?.contextInfo.stanzaId, text: part?.text || part?.caption };
}

module.exports = { unwrap, shapeOf, answerOf };
