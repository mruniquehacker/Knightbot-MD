// Les langues connues de .translate et .tts : code -> noms en français
const LANGUAGES = {
    fr: 'français francais', en: 'anglais', es: 'espagnol', de: 'allemand', it: 'italien', pt: 'portugais', nl: 'néerlandais neerlandais',
    ru: 'russe', ar: 'arabe', zh: 'chinois', ja: 'japonais', ko: 'coréen coreen', hi: 'hindi', tr: 'turc', pl: 'polonais', sw: 'swahili',
    ee: 'ewe éwé', yo: 'yoruba', ha: 'haoussa', ln: 'lingala', wo: 'wolof', bm: 'bambara', ig: 'igbo', ak: 'twi', am: 'amharique',
    uk: 'ukrainien', ro: 'roumain', el: 'grec', he: 'hébreu hebreu', sv: 'suédois suedois', vi: 'vietnamien', th: 'thaï thai', id: 'indonésien', fa: 'persan', la: 'latin', ht: 'créole creole'
};
const languageOf = (word) => {
    const w = String(word || '').toLowerCase();
    return Object.keys(LANGUAGES).find((code) => code === w || LANGUAGES[code].split(' ').includes(w));
};

module.exports = { LANGUAGES, languageOf };
