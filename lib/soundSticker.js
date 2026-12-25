// Sticker avec son : audioStickerMessage > message > stickerMessage, et le son est dans
// stickerMessage.audioMessage (champ de la définition officielle de WhatsApp).

// Noms des champs d'un message, sans aucune valeur : pour vérifier la structure reçue
function shapeOf(value, depth = 0) {
    if (!value || typeof value !== 'object' || ArrayBuffer.isView(value) || depth > 6) return '';
    if (Array.isArray(value) || typeof value.toNumber === 'function') return '';
    return Object.keys(value)
        .filter((key) => value[key] !== null && value[key] !== undefined)
        .map((key) => {
            const inner = shapeOf(value[key], depth + 1);
            return inner ? `${key}{${inner}}` : key;
        })
        .join(', ');
}

module.exports = { shapeOf };
