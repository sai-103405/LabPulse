// LabPulse backend auth integration tests.
//
// Boots the exported Express app on an ephemeral port and exercises the
// real HTTP surface against the configured MongoDB (read from env, never
// printed). Only uniquely-named test artifacts are created, and teardown
// deletes exactly those — existing data is never touched.
//
// The /api/auth rate limiter (10 req/IP/15min in server.js) applies to
// these tests too, so the suite is written to stay well under that budget
// per run. If a run hits 429s, wait a few minutes or restart nothing —
// the limiter is in-memory per process and each test process is fresh.

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

require("dotenv").config({ quiet: true });

// Importing server.js must NOT auto-listen or connect (require.main guard).
const app = require("../server");
const User = require("../models/User");
const Computer = require("../models/Computer");

const SUFFIX = `${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;
const STUDENT_EMAIL = `test.student.${SUFFIX}@example.com`;
const STUDENT_PASSWORD = "TestStudent12!x";
const ADMIN_EMAIL = `test.admin.${SUFFIX}@example.com`;
const ADMIN_PASSWORD = "TestAdmin12!x!";
const COMPUTER_NUMBER = `TEST-PC-${SUFFIX}`;

let baseUrl;
let server;
let studentCookie = "";
let adminCookie = "";
let computerId = null;

function extractCookie(res) {
  const set = res.headers.get("set-cookie");
  if (!set) return "";
  // Keep only the name=value pair; attributes are asserted separately.
  return set.split(";")[0];
}

async function api(path, { method = "GET", body, cookie } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { status: res.status, data, headers: res.headers, setCookie: res.headers.get("set-cookie") };
}

before(async () => {
  await mongoose.connect(process.env.MONGO_URI);
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  // Remove ONLY artifacts owned by this test run.
  await User.deleteMany({ email: new RegExp(SUFFIX.replace(/\./g, "\\.")) });
  await Computer.deleteMany({ computerNumber: new RegExp(SUFFIX.replace(/\./g, "\\.")) });
  if (server) await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
});

test("register creates a student and sets an HttpOnly cookie", async () => {
  const r = await api("/api/auth/register", {
    method: "POST",
    body: { email: STUDENT_EMAIL, password: STUDENT_PASSWORD, role: "admin" },
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.user.role, "student", "role escalation must be impossible");
  assert.equal(r.data.user.email, STUDENT_EMAIL);
  assert.ok(!("token" in r.data), "token must not be returned in the body");
  assert.ok(r.setCookie && r.setCookie.includes("labpulse_token="), "auth cookie set");
  assert.match(r.setCookie, /HttpOnly/i, "cookie must be HttpOnly");
  assert.match(r.setCookie, /SameSite=Lax/i);
  studentCookie = extractCookie({ headers: r.headers });
});

test("duplicate registration is rejected with 409", async () => {
  const r = await api("/api/auth/register", {
    method: "POST",
    body: { email: STUDENT_EMAIL, password: STUDENT_PASSWORD },
  });
  assert.equal(r.status, 409);
});

test("GET /api/auth/me works with the cookie (session restore)", async () => {
  const r = await api("/api/auth/me", { cookie: studentCookie });
  assert.equal(r.status, 200);
  assert.equal(r.data.email, STUDENT_EMAIL);
  assert.equal(r.data.role, "student");
  assert.ok(!("password" in r.data), "password hash must never be exposed");
});

test("GET /api/auth/me without a cookie is 401", async () => {
  const r = await api("/api/auth/me");
  assert.equal(r.status, 401);
});

test("students can view the computer inventory", async () => {
  const r = await api("/api/computers", { cookie: studentCookie });
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.data));
});

test("students cannot create computers (403)", async () => {
  const r = await api("/api/computers", {
    method: "POST",
    cookie: studentCookie,
    body: { computerNumber: COMPUTER_NUMBER, labName: "Test Lab" },
  });
  assert.equal(r.status, 403);
});

test("login with wrong password is 401", async () => {
  const r = await api("/api/auth/login", {
    method: "POST",
    body: { email: STUDENT_EMAIL, password: "WrongPassword123!" },
  });
  assert.equal(r.status, 401);
});

test("login sets the HttpOnly cookie and returns only the user", async () => {
  const r = await api("/api/auth/login", {
    method: "POST",
    body: { email: STUDENT_EMAIL, password: STUDENT_PASSWORD },
  });
  assert.equal(r.status, 200);
  assert.equal(r.data.user.email, STUDENT_EMAIL);
  assert.ok(!("token" in r.data), "token must not be returned in the body");
  assert.match(r.setCookie || "", /HttpOnly/i);
  studentCookie = extractCookie({ headers: r.headers });
});

test("admin fixture can create and delete computers", async () => {
  // Fixture admin created directly in the DB (never via public registration).
  await User.create({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD, role: "admin" });

  const login = await api("/api/auth/login", {
    method: "POST",
    body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  });
  assert.equal(login.status, 200);
  assert.equal(login.data.user.role, "admin");
  adminCookie = extractCookie({ headers: login.headers });

  const created = await api("/api/computers", {
    method: "POST",
    cookie: adminCookie,
    body: { computerNumber: COMPUTER_NUMBER, labName: "Test Lab" },
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  computerId = created.data._id;

  const removed = await api(`/api/computers/${computerId}`, {
    method: "DELETE",
    cookie: adminCookie,
  });
  assert.equal(removed.status, 200);
  computerId = null;
});

test("logout clears the cookie and /me then returns 401", async () => {
  const r = await api("/api/auth/logout", { method: "POST", cookie: studentCookie });
  assert.equal(r.status, 200);
  assert.match(r.setCookie || "", /Expires=Thu, 01 Jan 1970/i);

  const me = await api("/api/auth/me", { cookie: "" });
  assert.equal(me.status, 401);
});

test("CORS preflight allows the configured dev origin with credentials", async () => {
  const res = await fetch(`${baseUrl}/api/computers`, {
    method: "OPTIONS",
    headers: {
      Origin: "http://localhost:5173",
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "content-type",
    },
  });
  assert.equal(res.status, 204);
  assert.equal(res.headers.get("access-control-allow-origin"), "http://localhost:5173");
  assert.equal(res.headers.get("access-control-allow-credentials"), "true");
});

test("stored passwords are bcrypt hashes, never plaintext", async () => {
  const user = await User.findOne({ email: STUDENT_EMAIL }).select("+password");
  assert.ok(user, "student fixture exists");
  assert.match(user.password, /^\$2[aby]\$/, "password must be a bcrypt hash");
  assert.notEqual(user.password, STUDENT_PASSWORD);
  assert.equal(await bcrypt.compare(STUDENT_PASSWORD, user.password), true);
});
