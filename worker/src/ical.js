/* 2.3 · Calendario de la tuna en formato iCalendar (RFC 5545): lo leen Apple, Google y Outlook.
 * Solo lleva fecha, hora, lugar y nombre, más el enlace a TunApp (donde hace falta la contraseña). */
const TZ = ["BEGIN:VTIMEZONE", "TZID:Europe/Madrid",
  "BEGIN:DAYLIGHT", "TZOFFSETFROM:+0100", "TZOFFSETTO:+0200", "TZNAME:CEST", "DTSTART:19700329T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU", "END:DAYLIGHT",
  "BEGIN:STANDARD", "TZOFFSETFROM:+0200", "TZOFFSETTO:+0100", "TZNAME:CET", "DTSTART:19701025T030000", "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU", "END:STANDARD", "END:VTIMEZONE"];
const te = new TextEncoder();
const esc = (s) => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n").replace(/[\x00-\x1f\x7f]/g, "");
// líneas de 75 bytes como mucho, sin partir un carácter (tildes, emojis)
function fold(l) {
  let out = "", n = 0;
  for (const ch of l) { const b = te.encode(ch).length; if (n + b > 74) { out += "\r\n "; n = 1; } out += ch; n += b; }
  return out;
}
const pad = (n) => String(n).padStart(2, "0");
const utc = (ms) => { const d = new Date(ms); return d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) + "T" + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + pad(d.getUTCSeconds()) + "Z"; };
// suma minutos a una fecha y hora «de reloj» (sin zona)
function wall(date, time, addMin) {
  const [y, m, d] = date.split("-").map(Number), [h, i] = (time || "00:00").split(":").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d, h, i + (addMin || 0)));
  return t.getUTCFullYear() + pad(t.getUTCMonth() + 1) + pad(t.getUTCDate()) + "T" + pad(t.getUTCHours()) + pad(t.getUTCMinutes()) + "00";
}
function vevent(x, stamp, app) {
  const l = ["BEGIN:VEVENT", "UID:" + x.id + "@tunapp-derecho-murcia", "DTSTAMP:" + utc(stamp), "LAST-MODIFIED:" + utc(stamp), "SEQUENCE:" + Math.floor(stamp / 1000 - 1.7e9)];
  if (x.time) {
    l.push("DTSTART;TZID=Europe/Madrid:" + wall(x.date, x.time));
    // sin hora de fin: 2 horas; si el fin es «menor», acaba al día siguiente (rondas de madrugada)
    l.push("DTEND;TZID=Europe/Madrid:" + (x.end ? wall(x.date, x.end, x.end <= x.time ? 1440 : 0) : wall(x.date, x.time, 120)));
  } else {
    l.push("DTSTART;VALUE=DATE:" + wall(x.date).slice(0, 8), "DTEND;VALUE=DATE:" + wall(x.date, "00:00", 1440).slice(0, 8));
  }
  // «CANCELADO» va en el nombre: así se ve igual en Apple, Google y Outlook
  l.push("SUMMARY:" + esc((x.cancel ? "❌ CANCELADO · " : "") + x.title));
  if (x.place) l.push("LOCATION:" + esc(x.place));
  l.push("DESCRIPTION:" + esc("Detalles en TunApp: " + app + "#/ev/" + x.id), "URL:" + app + "#/ev/" + x.id, "TRANSP:" + (x.cancel ? "TRANSPARENT" : "OPAQUE"), "END:VEVENT");
  return l;
}
export function ics(items, stamp, app, feed) {
  const l = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//TunApp//Tuna de Derecho de Murcia//ES", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
  if (feed) l.push("X-WR-CALNAME:Tuna de Derecho de Murcia", "NAME:Tuna de Derecho de Murcia", "X-WR-TIMEZONE:Europe/Madrid", "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H");
  l.push(...TZ);
  items.forEach((x) => l.push(...vevent(x, stamp, app)));
  l.push("END:VCALENDAR");
  return l.map(fold).join("\r\n") + "\r\n";
}
