const path = require('path')
const account = require('./account')
const jsonFile = require('./jsonFile')

// Config: keep last 20 messages per chat (configurable) - More aggressive for lower RAM
let MAX_MESSAGES = 20

// Try to read config from settings
try {
    const settings = require('../settings.js')
    if (settings.maxStoreMessages && typeof settings.maxStoreMessages === 'number') {
        MAX_MESSAGES = settings.maxStoreMessages
    }
} catch (e) {
    // Use default if settings not available
}

// Un magasin par compte
function createStore(file) {
  const store = {
    messages: {},
    contacts: {},
    chats: {},
    dirty: false, // on n'écrit le fichier que s'il y a du nouveau

    readFromFile(filePath = file) {
        try {
            const data = jsonFile.read(filePath, null, { backup: false })
            if (data) {
                this.contacts = data.contacts || {}
                this.chats = data.chats || {}
                this.messages = data.messages || {}
                
                // Clean up any existing data to match new format
                this.cleanupData()
            }
        } catch (e) {
            console.warn('Failed to read store file:', e.message)
        }
    },

    writeToFile(filePath = file) {
        try {
            jsonFile.write(filePath, {
                contacts: this.contacts,
                chats: this.chats,
                messages: this.messages
            }, { backup: false, durable: false })
            this.dirty = false
        } catch (e) {
            console.warn('Failed to write store file:', e.message)
        }
    },

    // « efface toutes mes données » : lève une erreur si le fichier n'a pas pu être réécrit
    clear() {
        this.messages = {}
        this.contacts = {}
        this.chats = {}
        jsonFile.write(file, { contacts: {}, chats: {}, messages: {} }, { backup: false })
        this.dirty = false
    },

    saveIfDirty() {
        if (this.dirty) this.writeToFile()
    },

    cleanupData() {
        // Convert old format messages to new format if needed
        if (this.messages) {
            Object.keys(this.messages).forEach(jid => {
                if (typeof this.messages[jid] === 'object' && !Array.isArray(this.messages[jid])) {
                    // Old format - convert to new format
                    const messages = Object.values(this.messages[jid])
                    this.messages[jid] = messages.slice(-MAX_MESSAGES)
                }
            })
        }
    },

    bind(ev) {
        ev.on('messages.upsert', ({ messages }) => {
            messages.forEach(msg => {
                if (!msg.key?.remoteJid) return
                this.dirty = true
                const jid = msg.key.remoteJid
                this.messages[jid] = this.messages[jid] || []

                // push new message (a second delivery replaces the first)
                const known = this.messages[jid].findIndex(m => m.key?.id && m.key.id === msg.key.id)
                if (known >= 0) {
                    if (msg.message) this.messages[jid][known] = msg
                    return
                }
                this.messages[jid].push(msg)

                // trim old ones
                if (this.messages[jid].length > MAX_MESSAGES) {
                    this.messages[jid] = this.messages[jid].slice(-MAX_MESSAGES)
                }
            })
        })

        ev.on('contacts.update', (contacts) => {
            this.dirty = true
            contacts.forEach(contact => {
                if (contact.id) {
                    this.contacts[contact.id] = {
                        id: contact.id,
                        name: contact.notify || contact.name || ''
                    }
                }
            })
        })

        ev.on('chats.set', (chats) => {
            this.chats = {}
            chats.forEach(chat => {
                this.chats[chat.id] = { id: chat.id, subject: chat.subject || '' }
            })
        })
    },

    async loadMessage(jid, id) {
        return this.messages[jid]?.find(m => m.key.id === id) || null
    },

    // Get store statistics
    getStats() {
        let totalMessages = 0
        let totalContacts = Object.keys(this.contacts).length
        let totalChats = Object.keys(this.chats).length
        
        Object.values(this.messages).forEach(chatMessages => {
            if (Array.isArray(chatMessages)) {
                totalMessages += chatMessages.length
            }
        })
        
        return {
            messages: totalMessages,
            contacts: totalContacts,
            chats: totalChats,
            maxMessagesPerChat: MAX_MESSAGES
        }
    }
}

  return store
}

// Le magasin du compte en cours
const current = account.local(() => {
    const store = createStore(path.join(account.current().dir, 'store.json'))
    store.readFromFile()
    return store
})

module.exports = { createStore, current }
