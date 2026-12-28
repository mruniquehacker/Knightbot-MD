const account = require('../lib/account');
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const jsonFile = require('../lib/jsonFile');
const { normalizeJid, identitiesOf, ownIds, senderOf } = require('../lib/identity');

// Une seule réponse par personne et par heure, tous groupes confondus.
// mentionReplies.json : { identifiant: heure de la réponse }
const HOUR = 3600 * 1000;
const repliesPath = () => account.dataPath('mentionReplies.json');

// true si c'est mon tour de répondre à cette personne ; l'heure est notée avant l'envoi, pour que
// deux mentions reçues ensemble n'aient qu'une réponse
function takeTurn(ids) {
	const now = Date.now();
	const recent = Object.entries(jsonFile.read(repliesPath(), {}, { backup: false })).filter(([, at]) => now - at < HOUR);
	if (recent.some(([id]) => ids.includes(id))) return false;
	jsonFile.write(repliesPath(), Object.fromEntries([...recent, ...ids.map((id) => [id, now])]), { backup: false });
	return true;
}

function loadState() {
	try {
		const state = jsonFile.read(account.dataPath('mention.json'), { enabled: false, assetPath: '', type: 'text' });
        // If using the built-in default asset, treat it as no custom asset and default to text "Hi"
        if (state && typeof state.assetPath === 'string' && state.assetPath.endsWith('assets/mention_default.webp')) {
            return { enabled: !!state.enabled, assetPath: '', type: 'text' };
        }
        return state;
	} catch {
        // Default: disabled; when enabled without custom asset, reply as plain text
        return { enabled: false, assetPath: '', type: 'text' };
	}
}

const assetFile = (assetPath) => assetPath.startsWith('assets/')
    ? path.join(__dirname, '..', assetPath)
    : account.dataPath(assetPath);

function saveState(state) {
	jsonFile.write(account.dataPath('mention.json'), state);
}

async function ensureDefaultSticker(state) {
	try {
		const assetPath = path.join(__dirname, '..', state.assetPath);
		if (state.assetPath.endsWith('mention_default.webp') && !fs.existsSync(assetPath)) {
			// Create a simple default sticker instead of downloading from external URL
			const defaultStickerPath = path.join(__dirname, '..', 'assets', 'stickintro.webp');
			if (fs.existsSync(defaultStickerPath)) {
				// Copy existing sticker as default
				fs.copyFileSync(defaultStickerPath, assetPath);
			} else {
				// Create assets directory if it doesn't exist
				const assetsDir = path.dirname(assetPath);
				if (!fs.existsSync(assetsDir)) {
					fs.mkdirSync(assetsDir, { recursive: true });
				}
				// Create a simple text file as fallback
				fs.writeFileSync(assetPath.replace('.webp', '.txt'), 'Default mention sticker not available');
			}
		}
	} catch (e) {
		console.warn('ensureDefaultSticker failed:', e?.message || e);
	}
}

async function handleMentionDetection(sock, chatId, message) {
	try {
		if (message.key?.fromMe) return;

		const state = loadState();
		await ensureDefaultSticker(state);
		if (!state.enabled) return;

		// Mon numéro et mon identifiant masqué
		const own = ownIds(sock);

		// Extract contextInfo from multiple message types
		const msg = message.message || {};
		const contexts = [
			msg.extendedTextMessage?.contextInfo,
			msg.imageMessage?.contextInfo,
			msg.videoMessage?.contextInfo,
			msg.documentMessage?.contextInfo,
			msg.stickerMessage?.contextInfo,
			msg.buttonsResponseMessage?.contextInfo,
			msg.listResponseMessage?.contextInfo
		].filter(Boolean);

		let mentioned = [];
		for (const c of contexts) {
			if (Array.isArray(c.mentionedJid)) {
				mentioned = mentioned.concat(c.mentionedJid);
			}
		}

		// Also capture direct mentionedJid arrays on messages (some clients/placeholders set it here)
		const directMentionLists = [
			msg.extendedTextMessage?.mentionedJid,
			msg.mentionedJid
		].filter(Array.isArray);
		for (const arr of directMentionLists) mentioned = mentioned.concat(arr);

		// Réponse seulement si c'est moi qui suis mentionné
		const written = (msg.conversation || msg.extendedTextMessage?.text || msg.imageMessage?.caption ||
			msg.videoMessage?.caption || '').match(/@\d+/g) || [];
		const isMe = mentioned.some((jid) => own.includes(normalizeJid(jid))) ||
			(!mentioned.length && written.some((word) => own.some((id) => id.split('@')[0] === word.slice(1))));
		if (!isMe) return;
		if (!takeTurn(await identitiesOf(sock, senderOf(message.key)))) return;

		// Send custom asset or default fallback
		if (!state.assetPath) {
			await sock.sendMessage(chatId, { text: 'Hi' }, { quoted: message });
			return;
		}
		const assetPath = assetFile(state.assetPath);
        // If configured asset does not exist, send plain text "Hi" as a safe default
        if (!fs.existsSync(assetPath)) {
            await sock.sendMessage(chatId, { text: 'Hi' }, { quoted: message });
            return;
        }
        try {
            if (state.type === 'sticker') {
                await sock.sendMessage(chatId, { sticker: fs.readFileSync(assetPath) }, { quoted: message });
                return;
            }
            const payload = {};
            if (state.type === 'image') payload.image = fs.readFileSync(assetPath);
            else if (state.type === 'video') {
                payload.video = fs.readFileSync(assetPath);
                if (state.gifPlayback) payload.gifPlayback = true;
            }
            else if (state.type === 'audio') {
                payload.audio = fs.readFileSync(assetPath);
                if (state.mimetype) payload.mimetype = state.mimetype; else payload.mimetype = 'audio/mpeg';
                if (typeof state.ptt === 'boolean') payload.ptt = state.ptt;
            }
            else if (state.type === 'text') payload.text = fs.readFileSync(assetPath, 'utf8');
            else payload.text = 'Hi';
            await sock.sendMessage(chatId, payload, { quoted: message });
        } catch (e) {
            await sock.sendMessage(chatId, { text: 'Hi' }, { quoted: message });
        }
	} catch (err) {
		console.error('handleMentionDetection error:', err);
	}
}

function setGeneral(on) {
	saveState({ ...loadState(), enabled: on });
}

async function mentionToggleCommand(sock, chatId, message, args, isOwner) {
	if (!isOwner) return sock.sendMessage(chatId, { text: 'Only the owner can use this command.' }, { quoted: message });
	const onoff = (args || '').trim().toLowerCase();
	if (!onoff || !['on','off'].includes(onoff)) {
		return sock.sendMessage(chatId, { text: 'Usage: .mention on|off' }, { quoted: message });
	}
	const state = loadState();
	state.enabled = onoff === 'on';
	saveState(state);
	return sock.sendMessage(chatId, { text: `Mention reply ${state.enabled ? 'enabled' : 'disabled'}.` }, { quoted: message });
}

async function setMentionCommand(sock, chatId, message, isOwner) {
	if (!isOwner) return sock.sendMessage(chatId, { text: 'Only the owner can use this command.' }, { quoted: message });
	const ctx = message.message?.extendedTextMessage?.contextInfo;
	const qMsg = ctx?.quotedMessage;
	if (!qMsg) return sock.sendMessage(chatId, { text: 'Reply to a message or media (sticker/image/video/audio/document).' }, { quoted: message });

	// Determine type and media key
	let type = 'sticker', buf, dataType;
	if (qMsg.stickerMessage) { dataType = 'stickerMessage'; type = 'sticker'; }
	else if (qMsg.imageMessage) { dataType = 'imageMessage'; type = 'image'; }
	else if (qMsg.videoMessage) { dataType = 'videoMessage'; type = 'video'; }
	else if (qMsg.audioMessage) { dataType = 'audioMessage'; type = 'audio'; }
	else if (qMsg.documentMessage) { dataType = 'documentMessage'; type = 'file'; }
	else if (qMsg.conversation || qMsg.extendedTextMessage?.text) { type = 'text'; }
	else return sock.sendMessage(chatId, { text: 'Unsupported. Reply to text/sticker/image/video/audio/document.' }, { quoted: message });

	// Download or capture text
	if (type === 'text') {
		buf = Buffer.from(qMsg.conversation || qMsg.extendedTextMessage?.text || '', 'utf8');
		if (!buf.length) return sock.sendMessage(chatId, { text: 'Empty text.' }, { quoted: message });
	} else {
		try {
			const media = qMsg[dataType];
			if (!media) throw new Error('No media');
			const kind = type === 'sticker' ? 'sticker' : type;
			const stream = await downloadContentFromMessage(media, kind);
			const chunks = [];
			for await (const chunk of stream) chunks.push(chunk);
			buf = Buffer.concat(chunks);
		} catch (e) {
			console.error('download error', e);
			return sock.sendMessage(chatId, { text: 'Failed to download media.' }, { quoted: message });
		}
	}

	// Size limit 1MB
	if (buf.length > 1024 * 1024) {
		return sock.sendMessage(chatId, { text: 'File too large. Max 1 MB.' }, { quoted: message });
	}

	// Decide extension and flags by mimetype
	let mimetype = qMsg[dataType]?.mimetype || '';
	let ptt = !!qMsg.audioMessage?.ptt;
	let gifPlayback = !!qMsg.videoMessage?.gifPlayback;
	let ext = 'bin';
	if (type === 'sticker') ext = 'webp';
	else if (type === 'image') ext = mimetype.includes('png') ? 'png' : 'jpg';
	else if (type === 'video') ext = 'mp4';
	else if (type === 'audio') {
		if (mimetype.includes('ogg') || mimetype.includes('opus')) { ext = 'ogg'; mimetype = 'audio/ogg; codecs=opus'; }
		else if (mimetype.includes('mpeg') || mimetype.includes('mp3')) { ext = 'mp3'; mimetype = 'audio/mpeg'; }
		else if (mimetype.includes('aac')) { ext = 'aac'; mimetype = 'audio/aac'; }
		else if (mimetype.includes('wav')) { ext = 'wav'; mimetype = 'audio/wav'; }
		else if (mimetype.includes('m4a') || mimetype.includes('mp4')) { ext = 'm4a'; mimetype = 'audio/mp4'; }
		else { ext = 'mp3'; mimetype = 'audio/mpeg'; }
	}
	else if (type === 'text') ext = 'txt';

    // Remove previous custom asset(s): keep only one mention_custom.*
    for (const f of fs.readdirSync(account.current().dataDir)) {
        if (f.startsWith('mention_custom.')) fs.rmSync(account.dataPath(f), { force: true });
    }

    // Save into the account folder
    const outName = `mention_custom.${ext}`;
	try { fs.writeFileSync(account.dataPath(outName), buf); } catch (e) {
		console.error('write error', e);
		return sock.sendMessage(chatId, { text: 'Failed to save file.' }, { quoted: message });
	}

	const state = loadState();
	state.assetPath = outName;
	state.type = type;
	if (type === 'audio') state.mimetype = mimetype;
	if (type === 'audio') state.ptt = ptt;
	if (type === 'video') state.gifPlayback = gifPlayback;
	saveState(state);
	return sock.sendMessage(chatId, { text: 'Mention reply media updated.' }, { quoted: message });
}

module.exports = { isOn: () => loadState().enabled === true, setGeneral, handleMentionDetection, mentionToggleCommand, setMentionCommand };

module.exports.commands = [
    { name: 'mention', needsArgs: true, run: (c) => mentionToggleCommand(c.sock, c.chatId, c.message, c.userMessage.split(' ').slice(1).join(' '), c.isOwner) },
    { name: 'setmention', noArgs: true, run: (c) => setMentionCommand(c.sock, c.chatId, c.message, c.isOwner) }
];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "reglages",
        "names": [
            "setmention"
        ],
        "phrases": ["réponds avec ça quand on me mentionne"],
        "text": "Choisit ce que le bot envoie quand on te mentionne.",
        "example": ".setmention",
        "tip": "En réponse au texte, sticker, image, vidéo ou audio voulu.",
        "who": "owner"
    },
    {
        "section": "reglages",
        "names": [
            "mention"
        ],
        "phrases": ["réponds quand on me mentionne", "ne réponds plus quand on me mentionne"],
        "text": "Active ou coupe cette réponse aux mentions. Une réponse par personne et par heure.",
        "example": ".mention on",
        "options": [
            "on / off"
        ],
        "who": "owner"
    }
];
