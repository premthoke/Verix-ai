export const TOKEN_KEY = "verix_token";
export const USER_KEY = "verix_user";

/**
 * Validate a persisted user ID.
 * PostgreSQL users.id is SERIAL (positive finite integer), while external/test
 * shapes may supply a non-empty string ID.
 */
export function isValidUserId(id) {
  if (typeof id === "string") {
    return id.trim().length > 0;
  }
  return Number.isInteger(id) && id > 0;
}

/**
 * Safely read the persisted JWT from storage.
 */
export function readStoredToken(
  storage = typeof localStorage !== "undefined" ? localStorage : null
) {
  try {
    const raw = storage?.getItem(TOKEN_KEY);
    return typeof raw === "string" && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

/**
 * Safely parse the persisted user object from storage.
 * Accepts valid objects with a string or integer numeric id; returns null otherwise.
 */
export function readStoredUser(
  storage = typeof localStorage !== "undefined" ? localStorage : null
) {
  try {
    const raw = storage?.getItem(USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    if (!isValidUserId(parsed.id)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function persistAuthSession(
  token,
  user,
  storage = typeof localStorage !== "undefined" ? localStorage : null
) {
  try {
    storage?.setItem(TOKEN_KEY, token);
    storage?.setItem(USER_KEY, JSON.stringify(user));
  } catch {
    // Storage may be unavailable in restricted environments.
  }
}

export function clearAuthSession(
  storage = typeof localStorage !== "undefined" ? localStorage : null
) {
  try {
    storage?.removeItem(TOKEN_KEY);
    storage?.removeItem(USER_KEY);
  } catch {
    // Ignore storage removal errors.
  }
}
