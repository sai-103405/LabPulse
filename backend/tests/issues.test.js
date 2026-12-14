// LabPulse issue-status integration tests (admin analytics support).
//
// Boots the exported Express app on an ephemeral port and exercises the
// issue surface against the configured MongoDB (read from env, never
// printed). Only uniquely-named test artifacts are created, and teardown
// deletes exactly those.

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

require("dotenv").config({ quiet: true });

const app = require("../server");
const User = require("../models/User");
const Computer = require("../models/Computer");
const Issue = require("../models/Issue");

const SUFFIX = `${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;
const STUDENT_EMAIL = `issue.student.${SUFFIX}@example.com`;
const ADMIN_EMAIL = `issue.admin.${SUFFIX}@example.com`;
const PASSWORD = "IssueTest12!x";
const PC_NUMBER = `ISSUE-PC-${SUFFIX}`;

let baseUrl;
let server;
let studentCookie = "";
let adminCookie = "";
let computerId = null;
let issueId = null;

function extractCookie(headers) {
  const set = headers && typeof headers.get === "function" ? headers.get("set-cookie") : null;
  return set ? set.split(";")[0] : "";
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
  return { status: res.status, data, headers: res.headers };
}

before(async () => {
  await mongoose.connect(process.env.MONGO_URI);
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  const loginAs = async (email, role) => {
    await User.create({ email, password: PASSWORD, role });
    const r = await api("/api/auth/login", { method: "POST", body: { email, password: PASSWORD } });
    assert.equal(r.status, 200);
    return extractCookie(r.headers);
  };
  studentCookie = await loginAs(STUDENT_EMAIL, "student");
  adminCookie = await loginAs(ADMIN_EMAIL, "admin");

  const pc = await Computer.create({ computerNumber: PC_NUMBER, labName: "Issue Test Lab", status: "available" });
  computerId = pc._id;
});

after(async () => {
  const escaped = SUFFIX.replace(/\./g, "\\.");
  await Issue.deleteMany({ reportedBy: new RegExp(escaped) });
  await Computer.deleteMany({ computerNumber: new RegExp(escaped) });
  await User.deleteMany({ email: new RegExp(escaped) });
  if (server) await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
});

test("student reports an issue; it defaults to status reported", async () => {
  const r = await api("/api/issues", {
    method: "POST",
    cookie: studentCookie,
    body: {
      computer: String(computerId),
      reportedBy: STUDENT_EMAIL,
      description: `Screen flickers [${SUFFIX}]`,
    },
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.status, "reported");
  issueId = r.data._id;
});

test("student cannot list issues (403); admin can (200)", async () => {
  const s = await api("/api/issues", { cookie: studentCookie });
  assert.equal(s.status, 403);

  const a = await api("/api/issues", { cookie: adminCookie });
  assert.equal(a.status, 200);
  assert.ok(Array.isArray(a.data));
  assert.ok(a.data.some((i) => i._id === String(issueId)));
});

test("admin moves an issue reported -> in-progress -> resolved", async () => {
  const p1 = await api(`/api/issues/${issueId}`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { status: "in-progress" },
  });
  assert.equal(p1.status, 200, JSON.stringify(p1.data));
  assert.equal(p1.data.status, "in-progress");

  const p2 = await api(`/api/issues/${issueId}`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { status: "resolved" },
  });
  assert.equal(p2.status, 200);
  assert.equal(p2.data.status, "resolved");
});

test("invalid status value is rejected (400)", async () => {
  const r = await api(`/api/issues/${issueId}`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { status: "bogus" },
  });
  assert.equal(r.status, 400);
});

test("missing issue returns 404", async () => {
  const r = await api("/api/issues/64b64c2f4f1a2b3c4d5e6f70", {
    method: "PATCH",
    cookie: adminCookie,
    body: { status: "resolved" },
  });
  assert.equal(r.status, 404);
});

test("student cannot update issue status (403)", async () => {
  const r = await api(`/api/issues/${issueId}`, {
    method: "PATCH",
    cookie: studentCookie,
    body: { status: "reported" },
  });
  assert.equal(r.status, 403);
});

test("reporting an issue requires authentication (401)", async () => {
  const r = await api("/api/issues", {
    method: "POST",
    body: { computer: String(computerId), reportedBy: "x@example.com", description: "noauth" },
  });
  assert.equal(r.status, 401);
});
