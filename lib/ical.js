// iCal reading and writing, kept dependency-free: feeds come from any public calendar provider.
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const unescape = (value) => value.replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1");
const escape = (value) => String(value).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

export function parseICalDate(value) {
  const raw = String(value || "").trim();
  if (/^\d{8}$/.test(raw)) return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`;
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z?$/.exec(raw);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : null;
}

let fallbackId = 0;
export function parseICal(text) {
  const events = [];
  // Folded lines start with a space or a tab (RFC 5545 §3.1).
  const lines = String(text || "").replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "").split("\n");
  let current = null;
  for (const raw of lines) {
    const line = raw.trim();
    if (line === "BEGIN:VEVENT") { current = {}; continue; }
    if (line === "END:VEVENT") {
      if (current?.summary !== undefined && current.start) {
        events.push({
          uid: current.uid || `event-${++fallbackId}`,
          title: current.summary || "Événement sans titre",
          start: current.start,
          end: current.end || current.start,
          description: current.description || "",
          location: current.location || "",
          allDay: Boolean(current.allDay),
        });
      }
      current = null;
      continue;
    }
    if (!current) continue;
    const colon = line.indexOf(":");
    if (colon === -1) continue;
    const head = line.slice(0, colon);
    const value = line.slice(colon + 1).trim();
    const key = head.split(";")[0].toUpperCase();
    if (key === "UID") current.uid = value;
    else if (key === "SUMMARY") current.summary = unescape(value);
    else if (key === "DESCRIPTION") current.description = unescape(value);
    else if (key === "LOCATION") current.location = unescape(value);
    else if (key === "DTSTART") { current.start = parseICalDate(value); current.allDay = /VALUE=DATE(?!-)/i.test(head) || /^\d{8}$/.test(value); }
    else if (key === "DTEND") current.end = parseICalDate(value);
  }
  return events;
}

export function generateICal(todos = [], { calendarName = "Noyau Todos", now = new Date() } = {}) {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Noyau//Calendar//EN", `X-WR-CALNAME:${escape(calendarName)}`, "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
  for (const todo of todos) {
    if (!todo?.dueDate || !DATE.test(todo.dueDate)) continue;
    const done = todo.status === "done" || Boolean(todo.completed);
    const comments = (todo.comments || []).map((comment) => comment?.text).filter(Boolean);
    lines.push(
      "BEGIN:VEVENT",
      `UID:${escape(todo.id)}@noyau.local`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${todo.dueDate.replace(/-/g, "")}`,
      `SUMMARY:${done ? "✓ " : ""}${escape(todo.text || "Tâche Noyau")}`,
      `STATUS:${done ? "COMPLETED" : "CONFIRMED"}`,
      `DESCRIPTION:${comments.length ? escape(comments.join("\n")) : "Tâche issue de Noyau"}`,
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}
