// Une erreur de Node, sur plusieurs lignes, résumée en une seule : « commands/x.js ligne 12 : Unexpected token '}' »
const PLACE = /((?:commands|lib)\/[^:\s()]+|(?:index|worker|main|gardien|config|settings)\.js):(\d+)/;
const ERROR = /^(?:Uncaught )?(?:\w*Error|\w*Exception)(?: \[\w+\])?: (.+)$/;

function inOneLine(text) {
    const lines = String(text || '').split('\n');
    // la dernière erreur écrite : c'est elle qui a tout arrêté
    const at = lines.findLastIndex((line) => ERROR.test(line));
    if (at < 0) return lines.map((line) => line.trim()).findLast(Boolean)?.slice(0, 200) || '';
    const [, message] = ERROR.exec(lines[at]);
    // une faute d'écriture : le fichier est au-dessus ; une panne : juste en dessous
    const below = lines.slice(at + 1).find((line) => /^\s+at /.test(line) && !line.includes('node_modules') && PLACE.test(line));
    const above = lines.slice(Math.max(0, at - 6), at).find((line) => /^\/.*:\d+$/.test(line) && PLACE.test(line));
    const place = PLACE.exec((lines[at].startsWith('SyntaxError') && above) || below || above || '');
    return `${place ? `${place[1]} ligne ${place[2]} : ` : ''}${message}`.slice(0, 250);
}

module.exports = { inOneLine };
