const { resolveViewOnce, toPayload } = require('./viewonce');

function dmJid(message, senderId) {
  let jid = senderId || message.key.participant || message.key.remoteJid || '';
  if (String(jid).endsWith('@g.us')) {
    jid = message.key.participant || '';
  }
  return String(jid).replace(/:\d+@/, '@');
}

async function vv2Command(sock, chatId, message, senderId) {
  const fail = (text) => sock.sendMessage(chatId, { text }, { quoted: message });

  try {
    const dest = dmJid(message, senderId);
    if (!dest || dest.endsWith('@g.us') || dest.endsWith('@broadcast')) {
      return fail('❌ Could not find your DM.');
    }

    const got = await resolveViewOnce(sock, chatId, message, 'vv2');
    if (!got) return;

    await sock.sendMessage(dest, toPayload(got));

    if (dest !== chatId) {
      await sock.sendMessage(chatId, { text: '✅ Sent to your DM.' }, { quoted: message });
    }
  } catch (error) {
    console.error('[vv2]', error?.message || error);
    await fail('❌ Error processing view-once message: ' + (error.message || 'Unknown error'));
  }
}

module.exports = vv2Command;
