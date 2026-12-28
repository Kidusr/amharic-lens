"use strict";

// Works out which holiday is near a date. Holidays that move are found in their own calendar.
const DAY = 86400000, formats = {};

/** Month and day of a date in any calendar the browser knows, such as "ethiopic" or "islamic-umalqura". */
function monthDay(date, calendar) {
  const f = (formats[calendar] ||= new Intl.DateTimeFormat(`en-u-ca-${calendar}-nu-latn`, { month: "numeric", day: "numeric", timeZone: "UTC" }));
  const part = Object.fromEntries(f.formatToParts(date).map((p) => [p.type, p.value]));
  return [+part.month, +part.day];
}

/** Easter Sunday, by the Orthodox (Julian) or the Western reckoning, as a UTC date. */
function easter(year, orthodox) {
  const a = year % 19;
  if (orthodox) {
    const d = (19 * a + 15) % 30, e = (2 * (year % 4) + 4 * (year % 7) - d + 34) % 7, n = d + e + 114;
    const shift = Math.floor(year / 100) - Math.floor(year / 400) - 2; // days between the two calendars
    return new Date(Date.UTC(year, Math.floor(n / 31) - 1, (n % 31) + 1 + shift));
  }
  const b = Math.floor(year / 100), c = year % 100, h = (19 * a + b - (b >> 2) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30, l = (32 + 2 * (b % 4) + 2 * (c >> 2) - h - (c % 4)) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
  return new Date(Date.UTC(year, Math.floor(n / 31) - 1, (n % 31) + 1));
}

/** Days from today to the holiday, if today falls in the days around it; otherwise null. */
function away(rule, today) {
  if (rule.easter) {
    const days = Math.round((easter(today.getUTCFullYear(), rule.easter === "orthodox") - today) / DAY);
    return days <= rule.before && -days <= rule.after ? days : null;
  }
  for (let n = 0; n <= Math.max(rule.before, rule.after); n++) for (const days of [n, -n]) {
    if (days > rule.before || -days > rule.after) continue;
    const [month, day] = monthDay(new Date(+today + days * DAY), rule.calendar);
    if (month === rule.month && day === rule.day) return days;
  }
  return null;
}

/** The season for a moment in the visitor's own time zone. The nearest holiday wins; null on ordinary days. */
function seasonOn(list, now = new Date()) {
  const today = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  let best = null, least = Infinity;
  for (const s of list) for (const rule of s.when) {
    const days = away(rule, today);
    if (days !== null && Math.abs(days) < least) { best = s; least = Math.abs(days); }
  }
  return best;
}
