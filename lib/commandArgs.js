// « .play Tiakola » -> « Tiakola »
const commandArgs = (message) => (message.message?.conversation || message.message?.extendedTextMessage?.text || '').trim().split(/\s+/).slice(1).join(' ');

module.exports = { commandArgs };
