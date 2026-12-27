// Essai EN VRAI de la recherche YouTube (Internet, yt-dlp) : les 3 premiers résultats et leur note. Rien n'est téléchargé.
//
// Jamais sans l'accord du propriétaire du bot : YOUTUBE_EN_VRAI=oui devant la commande.
//
//   node tests/youtube-reel.js                       les 12 phrases ci-dessous
//   node tests/youtube-reel.js "ma phrase" ...       d'autres. « video: » devant : comme .video
const { search } = require('../lib/youtubeSearch');

const PHRASES = [
    'king nasir dance', 'king nasir dance buena vilda',
    'tiakola couer de pirat', 'burnaboy last last', 'remma calme down', 'himra numbe one', 'didi b chinning star',
    'video: magic sistem premié gaou', 'fali ipoupa mayday', 'wizkid esense', 'santrinos rafael', 'video: toofan gueta'
];

if (process.env.YOUTUBE_EN_VRAI !== 'oui') {
    console.error('Cet essai interroge le vrai YouTube, avec la même adresse que le bot : trop d\'essais le font bloquer.\nSeulement avec l\'accord du propriétaire : YOUTUBE_EN_VRAI=oui node tests/youtube-reel.js');
    process.exit(1);
}

(async () => {
    const list = process.argv.length > 2 ? process.argv.slice(2) : PHRASES;
    const out = [];
    const one = async (text) => {
        const video = /^video: */.test(text), query = text.replace(/^video: */, '');
        const from = Date.now();
        try {
            const { results, tries, exact } = await search(query, { music: !video });
            const time = Date.now() - from, again = Date.now();
            await search(query, { music: !video });
            return [`\n## ${video ? '.video' : '.play'} ${query}   (${(time / 1000).toFixed(1)} s, puis ${Date.now() - again} ms ; essais : ${tries.join(' / ')}${exact ? '' : ' ; pas exact'})`,
                ...results.slice(0, 3).map((r, i) => `${i + 1}. [${r.score}] ${r.title} — ${r.channel || '?'}  ${r.duration ? `${Math.floor(r.duration / 60)}:${String(r.duration % 60).padStart(2, '0')}` : '?'}  ${r.views ?? '?'} vues  ${r.id}\n      ${JSON.stringify(r.points)}`)];
        } catch (error) {
            return [`\n## ${query} : ${error.message}`];
        }
    };
    // trois à la fois : ni trop lent, ni trop de demandes d'un coup
    const queue = list.map((text, i) => [text, i]);
    await Promise.all([1, 2, 3].map(async () => { while (queue.length) { const [text, i] = queue.shift(); out[i] = await one(text); } }));
    console.log(out.flat().join('\n'));
    process.exit();
})();
