// Mes statuts en chiffres, pour les images (commands/wrapped.js, commands/carte.js). Seulement ce que WhatsApp m'a envoyé, gardé
// 30 jours par lib/archive.js : un statut sans aucun accusé reçu n'est pas compté, et une donnée absente reste null.
const archive = require('./archive');

const DAY = archive.DAY;
const FEW = 5;                     // vues, au moins, pour parler d'habitudes
const SETTLED = DAY;               // un statut n'a toutes ses vues qu'au bout de 24 h

// from, to : des jours, compris. now : jusqu'où regarder (pour comparer avec la même durée, une période plus tôt)
async function facts(sock, from, to, now = Date.now()) {
    const { gather } = require('../commands/fans');
    const all = archive.myStatuses().filter(({ time }) => time >= Date.parse(from) && time < Date.parse(to) + DAY && time <= now);
    const counted = all.filter(({ heard }) => heard).map((one) => ({ ...one, views: one.views.filter(({ time }) => time <= now) }));
    const people = (await gather(sock, counted)).sort((a, b) => b.seen.length - a.seen.length || b.first - a.first);
    const views = people.flatMap(({ ids, seen }) => seen.map(({ status, time }) => ({ ids, status, time, wait: time - status.time })));
    const per = counted.map((status) => ({ status, n: views.filter((one) => one.status.id === status.id).length })).sort((a, b) => b.n - a.n || b.status.time - a.status.time);
    const kinds = [...Map.groupBy(per, ({ status }) => status.type)].filter(([, list]) => list.length > 1).map(([type, list]) => ({ type, average: list.reduce((sum, { n }) => sum + n, 0) / list.length })).sort((a, b) => b.average - a.average);
    const hours = Array(24).fill(0);
    for (const { time } of views) hours[new Date(time).getUTCHours()]++;
    const quick = views.filter(({ wait }) => wait >= 0).sort((a, b) => a.wait - b.wait);
    const settled = quick.filter(({ status }) => now - status.time >= SETTLED);
    return {
        posted: all.length, counted: counted.length, unheard: all.length - counted.length, views: views.length, people,
        // fidèles : ont vu au moins la moitié de mes statuts
        loyal: counted.length > 1 ? people.filter(({ seen }) => seen.length * 2 >= counted.length).length : null,
        best: per[0]?.n ? per[0] : null, kind: kinds.length > 1 && kinds[0].average > kinds[1].average ? kinds[0] : null,
        hours: views.length >= FEW ? hours : null, fastest: quick[0] || null, half: settled.length >= FEW ? settled[Math.floor((settled.length - 1) / 2)].wait : null,
        ...archive.statusEchoes(counted.map(({ id }) => id))
    };
}

module.exports = { facts };
