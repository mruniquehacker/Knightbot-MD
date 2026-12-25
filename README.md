# MawuLabs Bot

Bot WhatsApp basé sur [Baileys](https://github.com/WhiskeySockets/Baileys), maintenu par **mawulabs**.

Groupe : https://chat.whatsapp.com/IagVLtcUVJCAcFp3Xr4em0?s=cl&p=a&iam=2

## Prérequis

- Node.js 20 ou plus récent
- ffmpeg
- yt-dlp (pour `.play`, `.video`, etc.)

## Installation

```bash
npm install --legacy-peer-deps
cp .env.example .env   # puis mets tes clés API
npm start
```

Au premier lancement, un QR code s'affiche : WhatsApp > Appareils connectés > Connecter un appareil.

Pour relier avec un code à 8 caractères : `node index.js --pairing-code`.

La commande `.menu` liste les commandes.

## Avertissement

Ce projet n'est ni affilié à WhatsApp ni approuvé par WhatsApp. Un numéro qui utilise un bot non officiel peut être banni. Ne l'utilise pas pour envoyer du spam.

## Licence et crédits

Licence MIT, voir [LICENSE](LICENSE).

Projet dérivé de Knightbot-MD de [Professor](https://github.com/mruniquehacker). Merci aussi à Baileys, TechGod143 et DGXEON (code de liaison).
