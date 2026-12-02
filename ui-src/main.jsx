import React, { useCallback, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { applyContext, noyau, onContext, onSynced } from "./bridge.js";
import { locale, setLanguage, t } from "./i18n.js";
import "./styles.css";

const pad = (value) => String(value).padStart(2, "0");
const isoDate = (date = new Date()) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const isDone = (todo) => todo.status === "done" || Boolean(todo.completed);

function projectOf(todo, folders, projects) {
  const id = todo.projectId || folders.find((folder) => folder.id === todo.folderId)?.projectId;
  if (!id) return null;
  return projects.find((project) => project.id === id) || { id, name: t("Projet") };
}

// Days an event covers inside the month shown (all-day DTEND is exclusive in iCal).
function eventDays(event) {
  const days = [];
  const start = new Date(`${event.start}T00:00:00`);
  let end = new Date(`${event.end || event.start}T00:00:00`);
  if (event.allDay && end > start) end = new Date(end.getTime() - 86_400_000);
  for (let at = start, guard = 0; at <= end && guard < 62; at = new Date(at.getFullYear(), at.getMonth(), at.getDate() + 1), guard += 1) days.push(isoDate(at));
  return days.length ? days : [event.start];
}

function useCalendarData(online) {
  const [state, setState] = useState({ loading: true, todos: [], folders: [], projects: [], events: [], subscriptions: [], error: "" });
  const load = useCallback(async () => {
    const [todos, projects, events] = await Promise.allSettled([noyau.core("todos.list"), noyau.core("projects.list"), noyau.request("/events")]);
    setState((previous) => ({
      loading: false,
      todos: todos.status === "fulfilled" ? todos.value.todos : previous.todos,
      folders: todos.status === "fulfilled" ? todos.value.folders : previous.folders,
      projects: projects.status === "fulfilled" ? projects.value.projects : previous.projects,
      events: events.status === "fulfilled" ? events.value.events || [] : previous.events,
      subscriptions: events.status === "fulfilled" ? events.value.subscriptions || [] : previous.subscriptions,
      error: todos.status === "rejected" ? todos.reason.message : "",
    }));
  }, []);
  useEffect(() => { void load(); }, [load, online]);
  useEffect(() => onSynced(() => void load()), [load]);
  useEffect(() => {
    const timer = setInterval(() => { if (document.visibilityState !== "hidden") void load(); }, 60_000);
    return () => clearInterval(timer);
  }, [load]);
  return [state, setState, load];
}

function App() {
  const [context, setContext] = useState(null);
  useEffect(() => onContext((next) => { setLanguage(next.language); applyContext(next); setContext(next); }), []);
  useEffect(() => { noyau.context().then((next) => { setLanguage(next.language); applyContext(next); setContext(next); }, () => {}); }, []);
  const online = context?.online !== false;
  const [data, setData, reload] = useCalendarData(online);
  const [month, setMonth] = useState(() => { const now = new Date(); return new Date(now.getFullYear(), now.getMonth(), 1); });
  const [selected, setSelected] = useState(() => isoDate());
  const [filter, setFilter] = useState("all");
  const [panel, setPanel] = useState(false);
  const [notice, setNotice] = useState("");

  const say = (error) => setNotice(error?.message || String(error || ""));
  const queued = (reply) => { if (reply?.queued) setNotice(t("En attente de synchronisation")); };

  const todos = useMemo(() => data.todos.filter((todo) => {
    if (filter === "all") return true;
    const project = projectOf(todo, data.folders, data.projects);
    return filter === "none" ? !project : project?.id === filter;
  }), [data.todos, data.folders, data.projects, filter]);

  const byDay = useMemo(() => {
    const map = new Map();
    const add = (day, item) => { const list = map.get(day) || []; list.push(item); map.set(day, list); };
    for (const todo of todos) if (todo.dueDate) add(todo.dueDate, { kind: "todo", todo });
    for (const event of data.events) for (const day of eventDays(event)) add(day, { kind: "event", event });
    return map;
  }, [todos, data.events]);

  const updateTodo = async (id, patch) => {
    setData((previous) => ({ ...previous, todos: previous.todos.map((todo) => (todo.id === id ? { ...todo, ...patch } : todo)) }));
    try { queued(await noyau.core("todos.update", { id, ...patch })); } catch (error) { say(error); void reload(); }
  };

  const createTodo = async (text, projectId) => {
    try {
      const reply = await noyau.core("todos.create", { text, dueDate: selected, ...(projectId ? { projectId } : {}) });
      queued(reply);
      if (reply.todo) setData((previous) => ({ ...previous, todos: [...previous.todos, reply.todo] }));
      else void reload();
    } catch (error) { say(error); }
  };

  const year = month.getFullYear();
  const first = (month.getDay() + 6) % 7;
  const days = new Date(year, month.getMonth() + 1, 0).getDate();
  const today = isoDate();
  const cells = [...Array(first).fill(null), ...Array.from({ length: days }, (_item, index) => isoDate(new Date(year, month.getMonth(), index + 1)))];
  while (cells.length % 7) cells.push(null);
  const weekdays = Array.from({ length: 7 }, (_item, index) => new Intl.DateTimeFormat(locale(), { weekday: "short" }).format(new Date(2024, 0, 1 + index)));
  const title = new Intl.DateTimeFormat(locale(), { month: "long", year: "numeric" }).format(month);

  return <main className="cal">
    <header className="cal-head">
      <div className="cal-title">
        <button type="button" className="icon" aria-label={t("Mois précédent")} onClick={() => setMonth(new Date(year, month.getMonth() - 1, 1))}>‹</button>
        <h1>{title}</h1>
        <button type="button" className="icon" aria-label={t("Mois suivant")} onClick={() => setMonth(new Date(year, month.getMonth() + 1, 1))}>›</button>
        <button type="button" className="ghost" onClick={() => { const now = new Date(); setMonth(new Date(now.getFullYear(), now.getMonth(), 1)); setSelected(isoDate(now)); }}>{t("Aujourd’hui")}</button>
      </div>
      <div className="cal-tools">
        <select aria-label={t("Projet")} value={filter} onChange={(event) => setFilter(event.target.value)}>
          <option value="all">{t("Tous les projets")}</option>
          <option value="none">{t("Sans projet")}</option>
          {data.projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
        </select>
        <button type="button" className="ghost" onClick={() => setPanel(true)}>{t("Calendriers")}{data.subscriptions.length ? ` · ${data.subscriptions.length}` : ""}</button>
        <button type="button" className="ghost" disabled={!online} onClick={() => noyau.download("/export.ics", "noyau-todos.ics").catch(say)}>{t("Exporter (.ics)")}</button>
      </div>
    </header>
    {!online && <p className="banner">{t("Hors ligne : les changements seront envoyés au retour du réseau.")}</p>}
    {notice && <p className="banner tone" role="status" onClick={() => setNotice("")}>{notice}</p>}
    {data.error && <p className="banner danger" role="alert">{data.error}</p>}
    <div className="cal-body">
      <section className="grid" aria-label={title}>
        {weekdays.map((day) => <div key={day} className="weekday">{day}</div>)}
        {cells.map((day, index) => {
          if (!day) return <div key={`empty-${index}`} className="cell empty" />;
          const items = byDay.get(day) || [];
          return <button type="button" key={day} className={`cell${day === today ? " today" : ""}${day === selected ? " selected" : ""}`} onClick={() => setSelected(day)} aria-pressed={day === selected}>
            <span className="num">{Number(day.slice(8))}</span>
            <span className="chips">
              {items.slice(0, 3).map((item) => item.kind === "todo"
                ? <span key={`t-${item.todo.id}`} className={`chip todo${isDone(item.todo) ? " done" : ""}`}>{item.todo.text}</span>
                : <span key={`e-${item.event.calendarId}-${item.event.uid}`} className="chip event" style={{ "--chip": item.event.color }}>{item.event.title}</span>)}
              {items.length > 3 && <span className="more">{t("{0} de plus", items.length - 3)}</span>}
            </span>
            {items.length > 0 && <span className="dots" aria-hidden="true">{items.slice(0, 4).map((item, dot) => <i key={dot} style={item.kind === "event" ? { background: item.event.color } : undefined} />)}</span>}
          </button>;
        })}
      </section>
      <DayPanel day={selected} items={byDay.get(selected) || []} todos={todos} data={data} loading={data.loading}
        onToggle={(todo) => updateTodo(todo.id, { status: isDone(todo) ? "todo" : "done" })}
        onSchedule={(todo, dueDate) => updateTodo(todo.id, { dueDate })}
        onCreate={createTodo} />
    </div>
    {panel && <Subscriptions list={data.subscriptions} online={online} onClose={() => setPanel(false)} onChange={reload} onError={say} />}
  </main>;
}

function DayPanel({ day, items, todos, data, loading, onToggle, onSchedule, onCreate }) {
  const [text, setText] = useState("");
  const [projectId, setProjectId] = useState("");
  const label = new Intl.DateTimeFormat(locale(), { weekday: "long", day: "numeric", month: "long" }).format(new Date(`${day}T00:00:00`));
  const dayTodos = items.filter((item) => item.kind === "todo").map((item) => item.todo);
  const events = items.filter((item) => item.kind === "event").map((item) => item.event);
  const undated = todos.filter((todo) => !todo.dueDate && !isDone(todo)).slice(0, 50);
  const groups = new Map();
  for (const todo of dayTodos) {
    const project = projectOf(todo, data.folders, data.projects);
    const key = project?.id || "";
    if (!groups.has(key)) groups.set(key, { name: project?.name || t("Sans projet"), todos: [] });
    groups.get(key).todos.push(todo);
  }
  const submit = (event) => {
    event.preventDefault();
    const value = text.trim();
    if (!value) return;
    setText("");
    void onCreate(value, projectId);
  };
  return <aside className="day">
    <h2>{label}</h2>
    <form className="add" onSubmit={submit}>
      <input value={text} maxLength={500} placeholder={t("Ajouter une tâche pour ce jour…")} onChange={(event) => setText(event.target.value)} />
      {data.projects.length > 0 && <select aria-label={t("Projet")} value={projectId} onChange={(event) => setProjectId(event.target.value)}>
        <option value="">{t("Sans projet")}</option>
        {data.projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
      </select>}
      <button type="submit" className="primary" disabled={!text.trim()}>{t("Ajouter")}</button>
    </form>
    {loading && <p className="muted">{t("Chargement…")}</p>}
    {!loading && !dayTodos.length && !events.length && <p className="muted">{t("Rien de prévu ce jour-là.")}</p>}
    {[...groups.values()].map((group) => <section key={group.name} className="group">
      <h3>{group.name}</h3>
      <ul>
        {group.todos.map((todo) => <li key={todo.id} className={isDone(todo) ? "done" : ""}>
          <input type="checkbox" checked={isDone(todo)} aria-label={isDone(todo) ? t("Rouvrir") : t("Marquer comme faite")} onChange={() => onToggle(todo)} />
          <span className="text">{todo.text}</span>
          <button type="button" className="icon small" title={t("Retirer la date")} aria-label={t("Retirer la date")} onClick={() => onSchedule(todo, null)}>×</button>
        </li>)}
      </ul>
    </section>)}
    {events.length > 0 && <section className="group">
      <h3>{t("Événements")}</h3>
      <ul>
        {events.map((event) => <li key={`${event.calendarId}-${event.uid}`}>
          <i className="swatch" style={{ background: event.color }} />
          <span className="text">{event.title}<small>{event.allDay ? t("Toute la journée") : event.calendarName}{event.location ? ` · ${event.location}` : ""}</small></span>
        </li>)}
      </ul>
    </section>}
    {undated.length > 0 && <select className="schedule" value="" aria-label={t("Planifier une tâche sans date…")} onChange={(event) => { const todo = undated.find((item) => item.id === event.target.value); if (todo) onSchedule(todo, day); }}>
      <option value="">{t("Planifier une tâche sans date…")}</option>
      {undated.map((todo) => <option key={todo.id} value={todo.id}>{todo.text.slice(0, 80)}</option>)}
    </select>}
  </aside>;
}

function Subscriptions({ list, online, onClose, onChange, onError }) {
  const [form, setForm] = useState({ name: "", url: "", color: "#3b82f6" });
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState("");
  const run = async (action, payload) => {
    setBusy(true);
    try { await noyau.action(action, payload); await onChange(); } catch (error) { onError(error); } finally { setBusy(false); }
  };
  const share = async (item) => {
    const sharing = await noyau.share({ title: item.name, kindLabel: t("Calendrier"), sharing: item.sharing }).catch((error) => { onError(error); return null; });
    if (sharing) await run("update_subscription", { id: item.id, sharing });
  };
  useEffect(() => {
    const onKey = (event) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return <div className="sheet-backdrop" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="sheet" role="dialog" aria-modal="true" aria-label={t("Calendriers abonnés")}>
      <header><h2>{t("Calendriers abonnés")}</h2><button type="button" className="icon" aria-label={t("Fermer")} onClick={onClose}>×</button></header>
      {!list.length && <p className="muted">{t("Aucun calendrier abonné. Ajoute un lien iCal ou Webcal public (Google Agenda, iCloud, Outlook…).")}</p>}
      <ul className="subs">
        {list.map((item) => <li key={item.id}>
          <i className="swatch" style={{ background: item.color }} />
          <span className="text">{item.name}<small>{item.owner ? item.url : `${t("Partagé avec toi")}${item.access === "read" ? ` · ${t("Lecture seule")}` : ""}`}</small></span>
          {item.access !== "read" && <label className="switch"><input type="checkbox" checked={item.enabled !== false} disabled={busy} onChange={(event) => run("update_subscription", { id: item.id, enabled: event.target.checked })} />{t("Afficher")}</label>}
          {item.owner && <button type="button" className="ghost" disabled={busy || !online} onClick={() => share(item)}>{t("Partager")}</button>}
          {item.owner && (confirm === item.id
            ? <button type="button" className="danger" disabled={busy} onClick={() => { setConfirm(""); void run("remove_subscription", { id: item.id }); }}>{t("Supprimer ce calendrier ?")}</button>
            : <button type="button" className="ghost" disabled={busy} onClick={() => setConfirm(item.id)}>{t("Supprimer")}</button>)}
        </li>)}
      </ul>
      <form className="sub-form" onSubmit={(event) => { event.preventDefault(); void run("add_subscription", form).then(() => setForm({ name: "", url: "", color: form.color })); }}>
        <label>{t("Nom")}<input value={form.name} maxLength={80} placeholder={t("Calendrier perso")} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
        <label>{t("Lien iCal / Webcal")}<input value={form.url} required inputMode="url" placeholder="webcal://…" onChange={(event) => setForm({ ...form, url: event.target.value })} /></label>
        <label className="color">{t("Couleur")}<input type="color" value={form.color} onChange={(event) => setForm({ ...form, color: event.target.value })} /></label>
        <button type="submit" className="primary" disabled={busy || !form.url.trim()}>{t("S’abonner")}</button>
      </form>
    </section>
  </div>;
}

createRoot(document.getElementById("root")).render(<App />);
