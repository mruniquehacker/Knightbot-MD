// « hier », « cette semaine », « depuis lundi », « du 1er au 15 »... Heures en GMT+0.
// takePeriod(mots, now) retire la période des mots et renvoie { from, to, label } (to exclu, en ms), ou null.
// mots : [{ c: mot sans accent, raw }]
const DAY = 24 * 3600 * 1000;
const HOUR = 3600 * 1000;
const WEEKDAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MONTHS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
const COUNTS = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10 };

const startOfDay = (ms) => Math.floor(ms / DAY) * DAY;
const monthStart = (now, shift = 0) => { const d = new Date(now); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + shift, 1); };

// Un jour du mois : le plus récent qui soit déjà passé. null s'il n'existe pas (31 février).
function dayOfMonth(now, day, month, year) {
    const today = new Date(now);
    for (let back = 0; back < 13; back++) {
        const base = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - back, 1));
        if (month !== undefined && base.getUTCMonth() !== month) continue;
        const date = Date.UTC(year ?? base.getUTCFullYear(), base.getUTCMonth(), day);
        if (new Date(date).getUTCDate() !== day) { if (month !== undefined) return null; continue; }
        if (year !== undefined || date <= now) return date;
    }
    return null;
}

const DATE = `(1er|\\d{1,2})(?: (${MONTHS.join('|')}))?`;
const SLASH = '(\\d{1,2})/(\\d{1,2})(?:/(\\d{2,4}))?';
const LEAD = '(?:(?:de|du|d|pendant|durant|dans|en) )?';
const wholeDay = (start) => ({ from: start, to: start + DAY });

// [expression, (résultat, now, today) => { from, to } ou null]
const RULES = [
    [`${LEAD}hier (soir|matin)`, ([, part], now, today) => (part === 'soir' ? { from: today - 7 * HOUR, to: today } : { from: today - DAY, to: today - 12 * HOUR })],
    [`${LEAD}hier`, (m, now, today) => wholeDay(today - DAY)],
    [`${LEAD}avanthier`, (m, now, today) => wholeDay(today - 2 * DAY)],
    [`${LEAD}aujourdhui`, (m, now, today) => wholeDay(today)],
    [`${LEAD}ce (matin|soir)`, ([, part], now, today) => (part === 'matin' ? { from: today, to: today + 12 * HOUR } : { from: today + 17 * HOUR, to: today + DAY })],
    [`${LEAD}cette nuit`, (m, now, today) => ({ from: today - 3 * HOUR, to: today + 8 * HOUR })],
    [`${LEAD}cette semaine(?: ci)?|${LEAD}cette semaineci`, (m, now, today) => ({ from: today - ((new Date(now).getUTCDay() + 6) % 7) * DAY, to: null })],
    [`${LEAD}la semaine (?:derniere|passee)`, (m, now, today) => { const monday = today - ((new Date(now).getUTCDay() + 6) % 7) * DAY; return { from: monday - 7 * DAY, to: monday }; }],
    [`${LEAD}ce mois(?: ?ci)?`, (m, now) => ({ from: monthStart(now), to: null })],
    [`${LEAD}(?:le )?mois (?:dernier|passe)`, (m, now) => ({ from: monthStart(now, -1), to: monthStart(now) })],
    [`(?:${LEAD}(?:les|ces|des) |depuis )(\\d+|${Object.keys(COUNTS).join('|')})(?: derniers| dernieres)? (jours?|heures?|semaines?)(?: derniers| dernieres)?`,
        ([, n, unit], now) => ({ from: now - (Number(n) || COUNTS[n]) * (/^h/.test(unit) ? HOUR : /^s/.test(unit) ? 7 * DAY : DAY), to: null })],
    [`il y a (\\d+|${Object.keys(COUNTS).join('|')}) jours?`, ([, n], now, today) => wholeDay(today - (Number(n) || COUNTS[n]) * DAY)],
    [`du ${DATE} au ${DATE}`, ([, a, am, b, bm], now) => {
        const month = bm ? MONTHS.indexOf(bm) : undefined;
        const end = dayOfMonth(now, parseInt(b, 10), month) ?? null;
        const first = am ? MONTHS.indexOf(am) : end === null ? undefined : new Date(end).getUTCMonth();
        const start = dayOfMonth(end ?? now, parseInt(a, 10), first);
        return start === null || end === null || start > end ? null : { from: start, to: end + DAY };
    }],
    [`(?:depuis |${LEAD})(?:le )?(${WEEKDAYS.join('|')})(?: (?:dernier|passe))?`, ([all, day], now, today) => {
        const back = (new Date(now).getUTCDay() - WEEKDAYS.indexOf(day) + 7) % 7 || (/(dernier|passe)$/.test(all) ? 7 : 0);
        return wholeDay(today - back * DAY);
    }],
    [`(?:depuis le|le|du) ${SLASH}`, ([, d, m, y], now) => { const day = dayOfMonth(now, Number(d), Number(m) - 1, y ? Number(y.length === 2 ? `20${y}` : y) : undefined); return day === null ? null : wholeDay(day); }],
    [`(?:depuis le|le|du) ${DATE}`, ([, d, m], now) => { const day = dayOfMonth(now, parseInt(d, 10), m ? MONTHS.indexOf(m) : undefined); return day === null ? null : wholeDay(day); }],
    [`depuis (hier|avanthier)`, ([, w], now, today) => ({ from: today - (w === 'hier' ? 1 : 2) * DAY, to: null })]
].map(([source, make]) => [new RegExp(`^(?:${source})(?= |$)`), make]);

function periodAt(list, i, now) {
    const rest = list.slice(i).map((t) => (/^\d{1,2}\/\d{1,2}(\/\d{2,4})?$/.test(t.raw) ? t.raw : t.c)).join(' ');
    for (const [pattern, make] of RULES) {
        const match = pattern.exec(rest);
        const range = match && make(match, now, startOfDay(now));
        if (!range) continue;
        if (/^depuis /.test(match[0])) range.to = null;
        const length = match[0].split(' ').length;
        const label = list.slice(i, i + length).map((t) => t.raw).join(' ').replace(/['’] /g, '\'').replace(/^(d'|(de|du(?= mois)|pendant|durant|dans|en) )/i, '').replace(/[.,;:!?]+$/, '');
        return { period: { ...range, label }, length };
    }
    return null;
}

// skip(i) : mot où une période ne doit pas être cherchée
function takePeriod(list, now, skip = () => false) {
    for (let i = 0; i < list.length; i++) {
        const found = skip(i) ? null : periodAt(list, i, now);
        if (found) return { period: found.period, rest: [...list.slice(0, i), ...list.slice(i + found.length)] };
    }
    return { period: null, rest: list };
}

module.exports = { takePeriod, periodAt, WEEKDAYS };
