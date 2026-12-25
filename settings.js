require('dotenv').config();

const settings = {
  packname: 'MawuLabs Bot',
  author: 'mawulabs',
  botName: 'MawuLabs Bot',
  botOwner: 'mawulabs',
  ownerNumber: '22898324634', // indicatif + numéro, sans « + » ni espaces
  groupLink: 'https://chat.whatsapp.com/IagVLtcUVJCAcFp3Xr4em0?s=cl&p=a&iam=2',
  giphyApiKey: process.env.GIPHY_API_KEY || '',
  maxStoreMessages: 20,
  storeWriteInterval: 60000,
  description: "Bot WhatsApp MawuLabs : gestion de groupes et commandes automatisées.",
  version: "3.0.6",
};

module.exports = settings;
