const { unwrapViewOnce, logNoKey, NO_KEY_TEXT, getViewOnceMedia } = require('../lib/viewOnce');

function getQuotedContext(message) {
    const m = message.message;
    return m?.extendedTextMessage?.contextInfo
        || m?.imageMessage?.contextInfo
        || m?.videoMessage?.contextInfo
        || m?.buttonsResponseMessage?.contextInfo
        || m?.listResponseMessage?.contextInfo;
}

function isViewOnce(q) {
    return !!(q.viewOnceMessageV2 || q.viewOnceMessageV2Extension || q.viewOnceMessage || q.viewOnce
        || q.imageMessage?.viewOnce || q.videoMessage?.viewOnce || q.audioMessage?.viewOnce);
}

function toPayload({ buffer, mtype, caption }) {
    if (/video/.test(mtype)) return { video: buffer, caption, mimetype: 'video/mp4' };
    if (/image/.test(mtype)) return { image: buffer, caption, mimetype: 'image/jpeg' };
    return { audio: buffer, ptt: true, mimetype: 'audio/ogg; codecs=opus' };
}

/** Shared by .vv and .vv2: the quoted view-once's media, or sends the error and returns null */
async function resolveViewOnce(sock, chatId, message, cmd) {
    const fail = (text) => sock.sendMessage(chatId, { text }, { quoted: message }).then(() => null);
    const ctx = getQuotedContext(message);
    if (!ctx?.quotedMessage || !ctx?.stanzaId) {
        return fail(cmd === 'vv2'
            ? '🗑️ Reply to a *view-once* message.\nIt will be sent to your DM.'
            : '🗑️ Reply to a *view-once* message to reveal it.');
    }
    if (!isViewOnce(ctx.quotedMessage)) return fail('❌ This is not a view-once message!');

    const { actualMsg, mtype } = unwrapViewOnce(ctx.quotedMessage);
    const got = await getViewOnceMedia(ctx, actualMsg, mtype);
    if (!got && !mtype) return fail('❌ Unsupported view-once message type.');
    if (!got) {
        logNoKey(cmd, message, ctx, actualMsg[mtype]);
        return fail(NO_KEY_TEXT.replace('.vv', '.' + cmd));
    }
    return got;
}

async function viewonceCommand(sock, chatId, message) {
    try {
        const got = await resolveViewOnce(sock, chatId, message, 'vv');
        if (got) await sock.sendMessage(chatId, toPayload(got), { quoted: message });
    } catch (error) {
        console.error('[vv]', error?.message || error);
        await sock.sendMessage(chatId, { text: '❌ Error processing view-once message: ' + (error.message || 'Unknown error') }, { quoted: message });
    }
}

module.exports = viewonceCommand;
module.exports.resolveViewOnce = resolveViewOnce;
module.exports.toPayload = toPayload;
