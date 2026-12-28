require('dotenv').config();

const settings = {
  packname: 'MawuLabs Bot',
  author: 'mawulabs',
  botName: 'MawuLabs Bot',
  botOwner: 'mawulabs',
  ownerNumber: '22898324634', // indicatif + numéro, sans « + » ni espaces
  groupLink: 'https://chat.whatsapp.com/IagVLtcUVJCAcFp3Xr4em0?s=cl&p=a&iam=2',
  maxStoreMessages: 20,
  storeWriteInterval: 60000,
  menuVersion: 'D', // l'affichage du menu : 'A' liste, 'B' boutons, 'C' sondage, 'D' texte avec des numéros (.testmenu les montre)
  description: "Bot WhatsApp MawuLabs : gestion de groupes et commandes automatisées.",
  version: "3.0.6",
};

module.exports = settings;
