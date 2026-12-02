import assert from "node:assert/strict";
import test from "node:test";
import { testPlugin } from "@noyau/plugin-sdk";
import plugin, { subscriptionUrl } from "../server.js";
import { accessLevel, normalizeSharing } from "../lib/access.js";
import { generateICal, parseICal } from "../lib/ical.js";

const FEED = [
  "BEGIN:VCALENDAR",
  "BEGIN:VEVENT",
  "UID:e1",
  "SUMMARY:Réunion\\, équipe",
  "DTSTART;VALUE=DATE:20260105",
  "DTEND;VALUE=DATE:20260106",
  "LOCATION:Salle",
  " B",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:e2",
  "SUMMARY:Appel",
  "DTSTART:20260107T090000Z",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

const TODOS = [
  { id: "t1", text: "Rendre le dossier", dueDate: "2026-01-05", status: "todo" },
  { id: "t2", text: "Sans date" },
  { id: "t3", text: "Fait", dueDate: "2026-01-06", status: "done", comments: [{ text: "ok" }] },
];

function bench({ permissions = ["todos:read", "storage:shared", "network:*"], fetch } = {}) {
  let calls = 0;
  const fakeFetch = fetch || (async () => { calls += 1; return new Response(FEED, { status: 200 }); });
  const plugin_ = testPlugin(plugin, { permissions, fetch: fakeFetch, noyau: { todos: { list: async () => ({ todos: TODOS }) } }, profileId: "alice" });
  return Object.assign(plugin_, { fetchCalls: () => calls });
}

test("subscription addresses: public HTTPS only, webcal accepted", () => {
  assert.equal(subscriptionUrl("webcal://example.com/cal.ics"), "https://example.com/cal.ics");
  for (const bad of ["http://example.com/a.ics", "https://localhost/a.ics", "https://192.168.1.3/a.ics", "https://10.0.0.1/a", "https://[::1]/a", "https://intranet/a", "https://user:pw@example.com/a", "ftp://example.com", ""]) {
    assert.throws(() => subscriptionUrl(bad), /HTTPS public/, bad);
  }
});

test("iCal parsing keeps folded lines, escapes and all-day flags; export round-trips", () => {
  const events = parseICal(FEED);
  assert.equal(events.length, 2);
  assert.deepEqual({ title: events[0].title, start: events[0].start, end: events[0].end, allDay: events[0].allDay, location: events[0].location }, { title: "Réunion, équipe", start: "2026-01-05", end: "2026-01-06", allDay: true, location: "SalleB" });
  assert.equal(events[1].allDay, false);
  const ics = generateICal(TODOS, { now: new Date("2026-01-01T00:00:00Z") });
  assert.match(ics, /DTSTART;VALUE=DATE:20260105/);
  assert.match(ics, /SUMMARY:✓ Fait/);
  assert.doesNotMatch(ics, /Sans date/);
  assert.deepEqual(parseICal(ics).map((event) => event.start), ["2026-01-05", "2026-01-06"]);
});

test("subscriptions are stored for the whole instance and filtered by account", async () => {
  const cal = bench();
  const created = await cal.action("add_subscription", { name: "Perso", url: "webcal://example.com/a.ics", color: "#ff0000" });
  assert.equal(created.owner, true);
  assert.equal(created.url, "https://example.com/a.ics");
  assert.equal(cal.sharedStorage().subscriptions.length, 1);
  assert.deepEqual((await cal.route("GET", "/subscriptions", { as: "bob" })).body, { subscriptions: [] });

  await cal.action("update_subscription", { id: created.id, sharing: { mode: "users", users: [{ id: "bob", access: "read" }] } });
  const seen = (await cal.route("GET", "/subscriptions", { as: "bob" })).body.subscriptions;
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, undefined, "the address stays with its owner");
  assert.equal(seen[0].access, "read");
  await assert.rejects(cal.action("update_subscription", { id: created.id, name: "x" }, { as: "bob" }), /lecture seule/);
  await assert.rejects(cal.action("remove_subscription", { id: created.id }, { as: "bob" }), /propriétaire/);

  await cal.action("update_subscription", { id: created.id, sharing: { mode: "everyone" } });
  await cal.action("update_subscription", { id: created.id, enabled: false }, { as: "carol" });
  await assert.rejects(cal.action("update_subscription", { id: created.id, sharing: { mode: "private" } }, { as: "carol" }), /propriétaire/);

  const removed = await cal.route("DELETE", `/subscriptions/${created.id}`);
  assert.deepEqual(removed.body, { success: true });
  assert.equal((await cal.route("PATCH", "/subscriptions/nope", { body: { name: "x" } })).status, 404);
  assert.equal((await cal.route("POST", "/subscriptions", { body: { url: "http://example.com" } })).status, 400);
});

test("events merge feeds and dated todos; feeds are cached and failures keep the page working", async () => {
  const cal = bench();
  await cal.route("POST", "/subscriptions", { body: { url: "https://example.com/b.ics" } });
  const { body } = await cal.route("GET", "/events");
  assert.equal(body.events.length, 2);
  assert.equal(body.events[0].calendarName, "Calendrier perso");
  assert.deepEqual(body.todos.map((todo) => [todo.uid, todo.status]), [["t1", "todo"], ["t3", "done"]]);
  await cal.route("GET", "/events");
  assert.equal(cal.fetchCalls(), 1, "second read comes from the cache");

  const broken = bench({ fetch: async () => new Response("no", { status: 500 }) });
  await broken.route("POST", "/subscriptions", { body: { url: "https://down.example.org/c.ics" } });
  const reply = await broken.route("GET", "/events");
  assert.equal(reply.status, 200);
  assert.deepEqual(reply.body.events, []);
});

test("calendar tool lists the coming days in order", async () => {
  const realNow = Date.now;
  Date.now = () => Date.parse("2026-01-04T12:00:00Z");
  try {
    const cal = bench();
    await cal.action("add_subscription", { url: "https://example.org/d.ics" });
    const items = await cal.tool("calendar", { days: 3 });
    assert.deepEqual(items.map((item) => [item.title, item.type]), [["Réunion, équipe", "event"], ["Rendre le dossier", "todo"], ["Fait", "todo"], ["Appel", "event"]]);
    assert.equal((await cal.tool("calendar", { days: 1 })).length, 2);
  } finally { Date.now = realNow; }
});

test("export is served as an .ics attachment", async () => {
  const reply = await bench().route("GET", "/export.ics");
  assert.equal(reply.status, 200);
  assert.equal(reply.headers["content-type"], "text/calendar");
  assert.equal(reply.filename, "noyau-todos.ics");
  assert.match(reply.body, /^BEGIN:VCALENDAR/);
});

test("missing permissions are refused", async () => {
  const cal = bench({ permissions: ["todos:read"] });
  assert.equal((await cal.route("GET", "/subscriptions")).status, 500);
  await assert.rejects(cal.action("add_subscription", { url: "https://example.com/e.ics" }), /storage:shared/);
});

test("sharing rules", () => {
  const owner = { profileId: "a" };
  assert.equal(accessLevel(owner, "a"), "owner");
  assert.equal(accessLevel(owner, "b"), null);
  assert.equal(accessLevel({ profileId: "a", sharing: { mode: "everyone", excluded: ["c"] } }, "b"), "write");
  assert.equal(accessLevel({ profileId: "a", sharing: { mode: "everyone", excluded: ["c"] } }, "c"), null);
  assert.deepEqual(normalizeSharing({ mode: "users", users: [{ id: "a" }, { id: "b", access: "write" }, { id: "b" }, { id: "../x" }] }, "a"), { mode: "users", users: [{ id: "b", access: "write" }] });
  assert.deepEqual(normalizeSharing({ mode: "users", users: [] }, "a"), { mode: "private", users: [] });
  assert.deepEqual(normalizeSharing("nope", "a"), { mode: "private", users: [] });
});
