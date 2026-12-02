// French is the source language, as in Noyau; English for every other language.
const EN = {
  "Calendrier": "Calendar",
  "Aujourd’hui": "Today",
  "Mois précédent": "Previous month",
  "Mois suivant": "Next month",
  "Tous les projets": "All projects",
  "Sans projet": "No project",
  "Projet": "Project",
  "Calendriers": "Calendars",
  "Exporter (.ics)": "Export (.ics)",
  "Hors ligne : les changements seront envoyés au retour du réseau.": "Offline: changes will be sent when the network is back.",
  "Ajouter une tâche pour ce jour…": "Add a task for this day…",
  "Ajouter": "Add",
  "Rien de prévu ce jour-là.": "Nothing planned that day.",
  "Tâches": "Tasks",
  "Événements": "Events",
  "Retirer la date": "Remove the date",
  "Marquer comme faite": "Mark as done",
  "Rouvrir": "Reopen",
  "Planifier une tâche sans date…": "Schedule an undated task…",
  "Toute la journée": "All day",
  "Calendriers abonnés": "Subscribed calendars",
  "Fermer": "Close",
  "Aucun calendrier abonné. Ajoute un lien iCal ou Webcal public (Google Agenda, iCloud, Outlook…).": "No subscribed calendar. Add a public iCal or Webcal link (Google Calendar, iCloud, Outlook…).",
  "Nom": "Name",
  "Lien iCal / Webcal": "iCal / Webcal link",
  "Couleur": "Colour",
  "S’abonner": "Subscribe",
  "Afficher": "Show",
  "Partager": "Share",
  "Supprimer": "Delete",
  "Enregistrer": "Save",
  "Partagé avec toi": "Shared with you",
  "Lecture seule": "Read only",
  "Calendrier perso": "Personal calendar",
  "Supprimer ce calendrier ?": "Delete this calendar?",
  "Calendrier externe": "External calendar",
  "En attente de synchronisation": "Waiting to sync",
  "Chargement…": "Loading…",
  "Lien de calendrier": "Calendar link",
  "{0} de plus": "{0} more",
  "Ouvrir les tâches": "Open tasks",
  "Toutes les tâches datées apparaissent ici, avec les calendriers auxquels tu es abonné.": "Every dated task shows here, with the calendars you subscribe to.",
};

let language = "fr";
export const setLanguage = (value) => { language = String(value || "fr").slice(0, 2); };
export const locale = () => (language === "fr" ? "fr-FR" : language);
export function t(text, ...values) {
  const base = language === "fr" ? text : EN[text] || text;
  return base.replace(/\{(\d+)\}/g, (_match, index) => String(values[index] ?? ""));
}
