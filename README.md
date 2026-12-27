# MawuLabs Bot

Bot WhatsApp basé sur [Baileys](https://github.com/WhiskeySockets/Baileys), maintenu par **mawulabs**.

Groupe : https://chat.whatsapp.com/IagVLtcUVJCAcFp3Xr4em0?s=cl&p=a&iam=2

## Prérequis

- Node.js 22.13 ou plus récent
- ffmpeg (avec ffprobe)
- yt-dlp 2025.11.12 ou plus récent, pour `.play`, `.video`, etc. Avec pip : `pip install -U "yt-dlp[default]"`

## Installation

```bash
npm install --legacy-peer-deps
cp .env.example .env   # puis mets tes clés API
npm start
```

Au premier lancement, un QR code s'affiche : WhatsApp > Appareils connectés > Connecter un appareil.

Pour relier avec un code à 8 caractères : `node index.js --pairing-code`.

La commande `.menu` liste les commandes.

## Avec PM2 : relancé tout seul, et `.restart` depuis WhatsApp

Les comptes doivent déjà être reliés. Arrête d'abord le bot lancé à la main (Ctrl+C) : deux bots se déconnecteraient l'un l'autre.

```bash
npm install -g pm2             # une seule fois
pm2 start ecosystem.config.js  # lancer, depuis le dossier du bot
pm2 logs mawubot               # voir les logs (Ctrl+C pour sortir, le bot continue)
pm2 status                     # en marche ou pas
pm2 stop mawubot               # arrêter
pm2 start mawubot              # relancer après un arrêt
pm2 save && pm2 startup        # facultatif : démarrer avec l'ordinateur (recopie la ligne affichée)
```

PM2 lance `gardien.js`, qui lance le bot depuis une copie du code (`versions/`, jamais dans git). Modifier un fichier ne change donc rien au bot qui tourne : le nouveau code part avec `.restart` ou `pm2 restart mawubot`.

- `.restart` vérifie le code avant de s'arrêter. Une erreur : rien ne s'arrête.
- Le nouveau code plante ou ne se connecte pas en 2 minutes : la version d'avant revient, le nouveau code reste dans le dossier et sur une branche `secours/<date>`.
- 5 plantages d'affilée : tout s'arrête. Corrige, puis `pm2 start mawubot`.
- Le retour en arrière ne concerne que le code du bot : ni `node_modules/`, ni `.env`, ni les données.
- `.restart` ne recharge pas le gardien lui-même (`gardien.js`, `lib/gardien/`) : pour lui, `pm2 restart mawubot`. Pour `ecosystem.config.js` : `pm2 delete mawubot`, puis `pm2 start ecosystem.config.js`.
- `node index.js --add` : fais `pm2 stop mawubot` avant. `.pair` marche sans rien arrêter.

## Plusieurs comptes

Chaque numéro a son dossier `accounts/<numéro>/` (session, réglages, fichiers). Rien n'est partagé entre comptes.

```bash
node index.js --add 22890000000                  # ajoute un compte, liaison par QR code
node index.js --add 22890000000 --pairing-code   # liaison par code à 8 caractères
node index.js                                    # démarre tous les comptes
```

Arrête le bot avant `--add`. Seul le propriétaire du numéro relié peut lancer des commandes.

Les comptes sont répartis en processus de 25 (`ACCOUNTS_PER_PROCESS`), démarrés à 3 secondes d'intervalle (`START_DELAY_MS`).

Tu avais déjà un dossier `session/` ? Copie-le une fois : `node migrer.js`.

## Ajouter une commande

Crée un fichier dans `commands/` : il est chargé au démarrage, rien d'autre à modifier.

```js
// commands/bonjour.js
module.exports.commands = [{
    name: 'bonjour',
    aliases: ['salut'],
    run: (c) => c.sock.sendMessage(c.chatId, { text: `Bonjour ${c.rawArgs}` }, { quoted: c.message })
}];
```

Les options (`access: 'owner'`, `groupOnly`, `botAdmin`, `noArgs`...) sont décrites en tête de [lib/commandLoader.js](lib/commandLoader.js). Le menu (`commands/help.js`) se complète à la main.

## Avertissement

Ce projet n'est ni affilié à WhatsApp ni approuvé par WhatsApp. Un numéro qui utilise un bot non officiel peut être banni. Ne l'utilise pas pour envoyer du spam.

## Licence et crédits

Licence MIT, voir [LICENSE](LICENSE).

Projet dérivé de Knightbot-MD de [Professor](https://github.com/mruniquehacker). Merci aussi à Baileys, TechGod143 et DGXEON (code de liaison).
