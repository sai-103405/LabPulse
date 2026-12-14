// Central API client.
//
// Auth tokens live ONLY in the backend's HttpOnly cookie — JavaScript never
// sees or stores a token. Every request sends credentials so the cookie
// rides along, and a 401 (except from /auth/me and /auth/login during the
// initial session check) is reported as a session-expired event so the app
// can return to the login page.

const API_BASE = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const sessionExpiredListeners = new Set();

export function onSessionExpired(listener) {
  sessionExpiredListeners.add(listener);
  return () => sessionExpiredListeners.delete(listener);
}

function notifySessionExpired() {
  sessionExpiredListeners.forEach((listener) => listener());
}

async function request(path, { method = "GET", body, skipSessionExpired = false } = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      credentials: "include",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "Cannot reach the server. Check that the backend is running.");
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (response.status === 401 && !skipSessionExpired) {
    notifySessionExpired();
  }

  if (!response.ok) {
    throw new ApiError(response.status, (data && data.message) || "Something went wrong. Please try again.");
  }

  return data;
}

// ---- Auth ----
export const authApi = {
  // skipSessionExpired: a 401 here just means "not signed in" at startup.
  me: () => request("/api/auth/me", { skipSessionExpired: true }),
  login: ({ email, password }) =>
    request("/api/auth/login", {
      method: "POST",
      body: { email, password },
      skipSessionExpired: true,
    }),
  register: ({ email, password }) =>
    request("/api/auth/register", {
      method: "POST",
      body: { email, password },
      skipSessionExpired: true,
    }),
  logout: () => request("/api/auth/logout", { method: "POST" }),
};

// ---- Computers ----
export const computersApi = {
  list: () => request("/api/computers"),
  create: (payload) => request("/api/computers", { method: "POST", body: payload }),
  update: (id, payload) =>
    request(`/api/computers/${id}`, { method: "PUT", body: payload }),
  remove: (id) => request(`/api/computers/${id}`, { method: "DELETE" }),
};

// ---- Issues ----
// list/setStatus are admin-only server-side (403 for students); the
// analytics panel is only rendered for admins.
export const issuesApi = {
  report: (payload) => request("/api/issues", { method: "POST", body: payload }),
  list: () => request("/api/issues"),
  setStatus: (id, status) =>
    request(`/api/issues/${id}`, { method: "PATCH", body: { status } }),
};

// ---- Bookings ----
// One fixed 1-hour slot per booking (09:00-18:00 starts). Identity is
// forced server-side from the auth cookie — never send it from here.
export const bookingsApi = {
  create: (payload) => request("/api/bookings", { method: "POST", body: payload }),
  // Admin-only: every booking (analytics panel). Students get 403.
  all: () => request("/api/bookings"),
  mine: () => request("/api/bookings/mine"),
  availability: (computerId, date) =>
    request(`/api/bookings/availability?computer=${encodeURIComponent(computerId)}&date=${encodeURIComponent(date)}`),
  cancel: (id) => request(`/api/bookings/${id}`, { method: "DELETE" }),
};
