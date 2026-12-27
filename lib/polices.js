// Les polices des images, livrées avec le bot (assets/polices) : même rendu partout, même sur un serveur sans aucune police.
// À charger avant le premier dessin : ensuite, la bibliothèque d'images ne relit plus ce réglage.
const path = require('path');

process.env.FONTCONFIG_FILE ||= path.join(__dirname, '..', 'assets', 'polices', 'fonts.conf');
