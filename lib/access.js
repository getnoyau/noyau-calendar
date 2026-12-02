// Same sharing rules as the rest of Noyau: owner, everyone (minus excluded accounts) or named accounts.
const LEVELS = new Set(["read", "write"]);

export function accessLevel(subscription, profileId) {
  if (!subscription || !profileId) return null;
  if (subscription.profileId === profileId) return "owner";
  const sharing = subscription.sharing;
  if (!sharing) return null;
  if (sharing.mode === "everyone") return sharing.excluded?.includes(profileId) ? null : LEVELS.has(sharing.access) ? sharing.access : "write";
  if (sharing.mode === "users") return sharing.users?.find((entry) => entry?.id === profileId)?.access || null;
  return null;
}

const accountId = (value) => typeof value === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(value);

// The share dialog of Noyau produces this shape; anything else is reduced to a private calendar.
export function normalizeSharing(input, ownerId) {
  if (!input || typeof input !== "object") return { mode: "private", users: [] };
  if (input.mode === "everyone") {
    const excluded = Array.isArray(input.excluded) ? [...new Set(input.excluded.filter(accountId))].filter((id) => id !== ownerId).slice(0, 200) : [];
    return { mode: "everyone", access: LEVELS.has(input.access) ? input.access : "write", users: [], ...(excluded.length ? { excluded } : {}) };
  }
  if (input.mode === "users") {
    const seen = new Set();
    const users = (Array.isArray(input.users) ? input.users : []).filter((entry) => accountId(entry?.id) && entry.id !== ownerId && !seen.has(entry.id) && seen.add(entry.id)).slice(0, 200)
      .map((entry) => ({ id: entry.id, access: LEVELS.has(entry.access) ? entry.access : "read" }));
    return users.length ? { mode: "users", users } : { mode: "private", users: [] };
  }
  return { mode: "private", users: [] };
}
