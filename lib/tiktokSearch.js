// Recherche large de vidéos TikTok, quand le compte exact n'est pas connu. TikTok n'ouvre pas sa recherche sans compte :
// on demande à DuckDuckGo les pages de vidéos TikTok (une seule demande par recherche, sans clé).
const VIDEO = /^https:\/\/(?:www\.)?tiktok\.com\/@([\w.-]+)\/video\/(\d+)/i;
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ' };
const plain = (html) => html.replace(/<[^>]*>/g, '')
    .replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, code, name) => (name ? NAMED[name.toLowerCase()] ?? all : String.fromCodePoint(hex ? parseInt(hex, 16) : Number(code))))
    .replace(/\s+/g, ' ').trim();

// [{ title, account, url }], le plus proche d'abord. Vide : rien trouvé. Lève une erreur si le moteur refuse ou ne répond pas.
async function searchTiktok(words) {
    const response = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(`site:tiktok.com ${words}`)}`, {
        headers: { 'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'fr' }, signal: AbortSignal.timeout(20000)
    });
    const page = await response.text();
    // 202 : la page demande de prouver qu'on n'est pas un robot
    if (response.status !== 200 || /anomaly-modal/.test(page)) throw new Error(`DuckDuckGo refuse la recherche (${response.status})`);
    const found = new Map();
    for (const [, href, title] of page.matchAll(/class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
        const target = new URL(plain(href), 'https://duckduckgo.com').searchParams.get('uddg') || '';
        const video = VIDEO.exec(target);
        if (!video || found.has(video[2])) continue;
        found.set(video[2], { title: plain(title).replace(/\s*[|-]\s*TikTok$/i, '').slice(0, 90) || 'Sans titre', account: video[1], url: video[0] });
    }
    return [...found.values()];
}

module.exports = { searchTiktok };
