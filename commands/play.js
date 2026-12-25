// .music faisait exactement la même chose que .play/.song, avec une autre API cassée (apis-keith).
// On réutilise désormais le même code pour les deux, au lieu de maintenir deux versions.
module.exports = require('./song');
