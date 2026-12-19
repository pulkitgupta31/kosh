// Calendar file (.ics) with a reminder the evening before each due date.
import { occurrences } from './agenda.js';
import { inr } from './util.js';

const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const ymd = (d) => d.replace(/-/g, '');
const next = (d) => {
  const [y, m, day] = d.split('-').map(Number);
  const x = new Date(y, m - 1, day + 1);
  return `${x.getFullYear()}${String(x.getMonth() + 1).padStart(2, '0')}${String(x.getDate()).padStart(2, '0')}`;
};
const enc = new TextEncoder();
// Lines longer than 75 octets continue on the next line after a space (RFC 5545), never splitting a character.
function fold(line) {
  if (enc.encode(line).length <= 75) return line;
  const parts = [];
  let cur = '', size = 0, limit = 75;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (size + n > limit) { parts.push(cur); cur = ''; size = 0; limit = 74; }
    cur += ch; size += n;
  }
  parts.push(cur);
  return parts.join('\r\n ');
}

export function buildICS({ months = 12, reminder = true } = {}) {
  const items = occurrences({ months });
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Kosh//Money reminders//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Kosh money reminders'];
  for (const x of items) {
    const amount = x.amount != null ? inr(x.amount, { dec: x.amount % 1 !== 0 }) : '';
    L.push('BEGIN:VEVENT', `UID:${x.uid}@kosh`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${ymd(x.date)}`, `DTEND;VALUE=DATE:${next(x.date)}`,
      `SUMMARY:${esc(amount ? `${x.title} · ${amount}` : x.title)}`, 'TRANSP:TRANSPARENT');
    if (amount) L.push(`DESCRIPTION:${esc(`Amount: ${amount}. From Kosh.`)}`);
    if (reminder) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(x.title)}`, 'TRIGGER:-PT15H', 'END:VALARM');
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return { text: L.map(fold).join('\r\n') + '\r\n', count: items.length };
}
