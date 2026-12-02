// Calendar plugin: due todos on a calendar, public iCal subscriptions (shareable between accounts) and an .ics export.
import { definePlugin } from "@noyau/plugin-sdk";
import { accessLevel, normalizeSharing } from "./lib/access.js";
import { generateICal, parseICal } from "./lib/ical.js";

const KEY = "subscriptions";
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const CACHE_MS = 10 * 60_000;
const MAX_SUBSCRIPTIONS = 200;
const feeds = new Map(); // url -> { at, events }

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const newId = () => `cal-${Date.now().toString(36)}-${Math.random().toString(16).slice(2, 8).padEnd(6, "0")}`;

// Public HTTPS feeds only (webcal:// becomes https://). Noyau also refuses private addresses when the feed is fetched.
export function subscriptionUrl(value) {
  const raw = String(value || "").trim().replace(/^webcal:\/\//i, "https://");
  let url;
  try { url = new URL(raw); } catch { url = null; }
  const host = url?.hostname.toLowerCase().replace(/^\[|\]$/g, "") || "";
  const local = !host || host === "localhost" || /\.(local|localhost|internal|lan|home|arpa)$/.test(host) || !host.includes(".") && !host.includes(":")
    || /^(127|10|0)\./.test(host) || /^169\.254\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host)
    || host.includes(":") && (host === "::1" || host === "::" || /^(fc|fd|fe80)/.test(host) || host.startsWith("::ffff:"));
  if (!url || url.protocol !== "https:" || url.username || url.password || local) throw fail("Adresse de calendrier invalide : lien HTTPS public requis (iCal / Webcal).");
  return url.href;
}

const color = (value, fallback = "#3b82f6") => /^#[0-9a-fA-F]{3,8}$/.test(String(value || "")) ? String(value) : fallback;
const load = async (ctx) => { const list = await ctx.sharedStorage.get(KEY); return Array.isArray(list) ? list : []; };
const save = (ctx, list) => ctx.sharedStorage.set(KEY, list);

// What an account sees of a calendar: the address and sharing stay with its owner.
function visible(subscription, profileId) {
  const access = accessLevel(subscription, profileId);
  if (!access) return null;
  const { url, sharing, ...rest } = subscription;
  const owner = access === "owner";
  return { ...rest, ...(owner ? { url, sharing: sharing || { mode: "private", users: [] } } : {}), owner, access };
}

export async function listSubscriptions(ctx) {
  return (await load(ctx)).map((item) => visible(item, ctx.profile.id)).filter(Boolean);
}

export async function addSubscription(input = {}, ctx) {
  if (!ctx.profile.id) throw fail("Compte inconnu.", 401);
  const list = await load(ctx);
  if (list.length >= MAX_SUBSCRIPTIONS) throw fail("Trop de calendriers abonnés.");
  const subscription = {
    id: newId(),
    name: String(input.name || "").trim().slice(0, 80) || "Calendrier perso",
    url: subscriptionUrl(input.url),
    color: color(input.color),
    enabled: true,
    profileId: ctx.profile.id,
    createdAt: new Date().toISOString(),
  };
  await save(ctx, [...list, subscription]);
  return visible(subscription, ctx.profile.id);
}

export async function updateSubscription(input = {}, ctx) {
  const list = await load(ctx);
  const index = list.findIndex((item) => item.id === input.id);
  const access = index === -1 ? null : accessLevel(list[index], ctx.profile.id);
  if (!access) throw fail("Abonnement calendrier introuvable.", 404);
  if (access === "read") throw fail("Ce calendrier est partagé avec toi en lecture seule.", 403);
  if (access !== "owner" && (input.sharing !== undefined || input.url !== undefined)) throw fail("Seul le propriétaire peut partager ou modifier l’adresse du calendrier.", 403);
  const next = { ...list[index] };
  if (input.name !== undefined) next.name = String(input.name).trim().slice(0, 80) || next.name;
  if (input.url !== undefined) { feeds.delete(next.url); next.url = subscriptionUrl(input.url); }
  if (input.color !== undefined) next.color = color(input.color, next.color);
  if (input.enabled !== undefined) next.enabled = Boolean(input.enabled);
  if (input.sharing !== undefined) next.sharing = normalizeSharing(input.sharing, next.profileId);
  list[index] = next;
  await save(ctx, list);
  return visible(next, ctx.profile.id);
}

export async function removeSubscription(input = {}, ctx) {
  const list = await load(ctx);
  const found = list.find((item) => item.id === input.id);
  const access = found ? accessLevel(found, ctx.profile.id) : null;
  if (!access) throw fail("Abonnement calendrier introuvable.", 404);
  if (access !== "owner") throw fail("Seul le propriétaire peut supprimer ce calendrier.", 403);
  await save(ctx, list.filter((item) => item.id !== input.id));
  feeds.delete(found.url);
  return { success: true };
}

async function feedEvents(subscription, ctx) {
  if (!subscription.enabled || !subscription.url) return [];
  const cached = feeds.get(subscription.url);
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.events;
  try {
    const response = await ctx.fetch(subscriptionUrl(subscription.url), { headers: { "User-Agent": "Noyau-Calendar/2" } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const events = parseICal(await response.text()).map((event) => ({ ...event, calendarId: subscription.id, calendarName: subscription.name, color: subscription.color }));
    feeds.set(subscription.url, { at: Date.now(), events });
    return events;
  } catch (error) {
    ctx.log?.(`calendar feed ${subscription.id}: ${error.message}`);
    return cached ? cached.events : [];
  }
}

const todoList = async (ctx) => { const view = await ctx.noyau.todos.list(); return Array.isArray(view) ? view : view?.todos || []; };

export async function calendarEvents(ctx) {
  const subscriptions = await listSubscriptions(ctx);
  const stored = await load(ctx);
  const events = (await Promise.all(subscriptions.filter((item) => item.enabled).map((item) => feedEvents(stored.find((entry) => entry.id === item.id), ctx)))).flat();
  const todos = (await todoList(ctx)).filter((todo) => todo?.dueDate && DATE.test(todo.dueDate)).map((todo) => ({
    uid: todo.id,
    title: todo.text,
    start: todo.dueDate,
    end: todo.dueDate,
    allDay: true,
    type: "todo",
    status: todo.status || (todo.completed ? "done" : "todo"),
    folderId: todo.folderId,
    commentsCount: todo.comments?.length || 0,
    unread: todo.unread || 0,
  }));
  return { subscriptions, events, todos };
}

// Route errors become a reply with their status, as the former /api/calendar endpoints answered.
const route = (handler) => async (request, ctx) => {
  try { return await handler(request, ctx); }
  catch (error) { return { status: error.status || 500, body: { error: error.message } }; }
};

export default definePlugin({
  tools: {
    calendar: async ({ days } = {}, ctx) => {
      const { events, todos } = await calendarEvents(ctx);
      const span = Math.min(Math.max(Number.parseInt(days, 10) || 7, 1), 90);
      const start = Date.now() - 43_200_000;
      const end = Date.now() + span * 86_400_000;
      const inRange = (item) => { const at = Date.parse(item.start); return Number.isFinite(at) && at >= start && at <= end; };
      return [...events.filter(inRange), ...todos.filter(inRange)]
        .map((item) => ({ title: item.title, start: item.start, end: item.end ?? null, allDay: Boolean(item.allDay), location: item.location || null, type: item.type || "event" }))
        .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
    },
  },
  routes: {
    "GET /events": route((_request, ctx) => calendarEvents(ctx)),
    "GET /subscriptions": route(async (_request, ctx) => ({ subscriptions: await listSubscriptions(ctx) })),
    "POST /subscriptions": route(async (request, ctx) => ({ status: 201, body: await addSubscription(request.body || {}, ctx) })),
    "PATCH /subscriptions/:id": route((request, ctx) => updateSubscription({ ...(request.body || {}), id: request.params.id }, ctx)),
    "DELETE /subscriptions/:id": route((request, ctx) => removeSubscription({ id: request.params.id }, ctx)),
    "GET /export.ics": route(async (_request, ctx) => ({
      status: 200,
      headers: { "content-type": "text/calendar" },
      filename: "noyau-todos.ics",
      body: generateICal(await todoList(ctx), { calendarName: "Noyau Todos" }),
    })),
  },
  // Declared offline in the manifest: made without network, they are queued on the device and replayed on reconnect.
  actions: { add_subscription: addSubscription, update_subscription: updateSubscription, remove_subscription: removeSubscription },
});
