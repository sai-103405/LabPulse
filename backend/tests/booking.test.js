// LabPulse booking integration tests.
//
// Boots the exported Express app on an ephemeral port and exercises the
// booking surface against the configured MongoDB (read from env, never
// printed). Only uniquely-named test artifacts are created, and teardown
// deletes exactly those — existing data is never touched.

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

require("dotenv").config({ quiet: true });

// Importing server.js must NOT auto-listen or connect (require.main guard).
const app = require("../server");
const User = require("../models/User");
const Computer = require("../models/Computer");
const Booking = require("../models/Booking");

const SUFFIX = `${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;
const STUDENT_EMAIL = `book.student.${SUFFIX}@example.com`;
const STUDENT2_EMAIL = `book.student2.${SUFFIX}@example.com`;
const ADMIN_EMAIL = `book.admin.${SUFFIX}@example.com`;
const PASSWORD = "BookingTest12!x";

const PC_AVAILABLE = `BOOK-PC-A-${SUFFIX}`;
const PC_MAINT = `BOOK-PC-M-${SUFFIX}`;

function futureDate(daysAhead) {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

let baseUrl;
let server;
let studentCookie = "";
let student2Cookie = "";
let adminCookie = "";
let availableId = null;
let maintId = null;
let firstBooking = null;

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

  // Fixtures: two students, one admin, and two computers (available + maintenance).
  const loginAs = async (email, role) => {
    await User.create({ email, password: PASSWORD, role });
    const r = await api("/api/auth/login", { method: "POST", body: { email, password: PASSWORD } });
    assert.equal(r.status, 200);
    return extractCookie(r.headers);
  };
  studentCookie = await loginAs(STUDENT_EMAIL, "student");
  student2Cookie = await loginAs(STUDENT2_EMAIL, "student");
  adminCookie = await loginAs(ADMIN_EMAIL, "admin");

  const a = await Computer.create({ computerNumber: PC_AVAILABLE, labName: "Booking Test Lab", status: "available" });
  availableId = a._id;
  const m = await Computer.create({ computerNumber: PC_MAINT, labName: "Booking Test Lab", status: "maintenance" });
  maintId = m._id;
});

after(async () => {
  const escaped = SUFFIX.replace(/\./g, "\\.");
  await Booking.deleteMany({ studentEmail: new RegExp(escaped) });
  await Computer.deleteMany({ computerNumber: new RegExp(escaped) });
  await User.deleteMany({ email: new RegExp(escaped) });
  if (server) await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
});

test("student can create a booking; identity is forced server-side", async () => {
  const r = await api("/api/bookings", {
    method: "POST",
    cookie: studentCookie,
    body: {
      computer: String(availableId),
      bookingDate: futureDate(1),
      startTime: "10:00",
      studentEmail: "attacker@example.com",
      studentName: "Attacker",
    },
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.studentEmail, STUDENT_EMAIL, "client-supplied identity must be ignored");
  assert.equal(r.data.startTime, "10:00");
  assert.equal(r.data.endTime, "11:00", "end derived server-side (+1h)");
  assert.equal(r.data.status, "booked");
  firstBooking = r.data;
});

test("double-booking the same slot is rejected with 409", async () => {
  const r = await api("/api/bookings", {
    method: "POST",
    cookie: student2Cookie,
    body: { computer: String(availableId), bookingDate: futureDate(1), startTime: "10:00" },
  });
  assert.equal(r.status, 409);
  assert.match(r.data.message, /already booked/);
});

test("adjacent non-overlapping slot on the same computer succeeds", async () => {
  const r = await api("/api/bookings", {
    method: "POST",
    cookie: student2Cookie,
    body: { computer: String(availableId), bookingDate: futureDate(1), startTime: "11:00" },
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
});

test("maintenance computer cannot be booked (409)", async () => {
  const r = await api("/api/bookings", {
    method: "POST",
    cookie: studentCookie,
    body: { computer: String(maintId), bookingDate: futureDate(1), startTime: "09:00" },
  });
  assert.equal(r.status, 409);
});

test("invalid inputs are rejected with useful errors", async () => {
  const past = await api("/api/bookings", {
    method: "POST",
    cookie: studentCookie,
    body: { computer: String(availableId), bookingDate: futureDate(-1), startTime: "10:00" },
  });
  assert.equal(past.status, 400);
  assert.match(past.data.message, /past/);

  const offGrid = await api("/api/bookings", {
    method: "POST",
    cookie: studentCookie,
    body: { computer: String(availableId), bookingDate: futureDate(2), startTime: "10:30" },
  });
  assert.equal(offGrid.status, 400);

  const outOfHours = await api("/api/bookings", {
    method: "POST",
    cookie: studentCookie,
    body: { computer: String(availableId), bookingDate: futureDate(2), startTime: "20:00" },
  });
  assert.equal(outOfHours.status, 400);

  const badId = await api("/api/bookings", {
    method: "POST",
    cookie: studentCookie,
    body: { computer: "not-an-id", bookingDate: futureDate(2), startTime: "09:00" },
  });
  assert.equal(badId.status, 400);

  const missing = await api("/api/bookings", {
    method: "POST",
    cookie: studentCookie,
    body: { computer: "64b64c2f4f1a2b3c4d5e6f70", bookingDate: futureDate(2), startTime: "09:00" },
  });
  assert.equal(missing.status, 404);
});

test("booking requires authentication (401 without cookie)", async () => {
  const r = await api("/api/bookings", {
    method: "POST",
    body: { computer: String(availableId), bookingDate: futureDate(3), startTime: "09:00" },
  });
  assert.equal(r.status, 401);
});

test("availability lists taken slots only", async () => {
  const r = await api(`/api/bookings/availability?computer=${availableId}&date=${futureDate(1)}`, {
    cookie: studentCookie,
  });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.takenSlots, ["10:00", "11:00"]);

  const bad = await api(`/api/bookings/availability?computer=nope&date=${futureDate(1)}`, {
    cookie: studentCookie,
  });
  assert.equal(bad.status, 400);
});

test("GET /mine returns only the caller's bookings", async () => {
  const mine = await api("/api/bookings/mine", { cookie: studentCookie });
  assert.equal(mine.status, 200);
  assert.ok(mine.data.length >= 1);
  assert.ok(mine.data.every((b) => b.studentEmail === STUDENT_EMAIL));

  const mine2 = await api("/api/bookings/mine", { cookie: student2Cookie });
  assert.ok(mine2.data.every((b) => b.studentEmail === STUDENT2_EMAIL));
  assert.ok(mine2.data.length >= 1);
});

test("student cannot list all bookings (403); admin can", async () => {
  const s = await api("/api/bookings", { cookie: studentCookie });
  assert.equal(s.status, 403);

  const a = await api("/api/bookings", { cookie: adminCookie });
  assert.equal(a.status, 200);
  assert.ok(Array.isArray(a.data));
});

test("another student cannot cancel someone else's booking (403)", async () => {
  const r = await api(`/api/bookings/${firstBooking._id}`, {
    method: "DELETE",
    cookie: student2Cookie,
  });
  assert.equal(r.status, 403);
});

test("owner cancel frees the slot for rebooking", async () => {
  const cancelled = await api(`/api/bookings/${firstBooking._id}`, {
    method: "DELETE",
    cookie: studentCookie,
  });
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.data));
  assert.equal(cancelled.data.status, "cancelled");

  const rebook = await api("/api/bookings", {
    method: "POST",
    cookie: student2Cookie,
    body: { computer: String(availableId), bookingDate: futureDate(1), startTime: "10:00" },
  });
  assert.equal(rebook.status, 201, JSON.stringify(rebook.data));

  const again = await api(`/api/bookings/${firstBooking._id}`, {
    method: "DELETE",
    cookie: studentCookie,
  });
  assert.equal(again.status, 409, "double-cancel rejected");
});

test("admin can cancel any booking", async () => {
  const mine2 = await api("/api/bookings/mine", { cookie: student2Cookie });
  const target = mine2.data.find((b) => b.startTime === "11:00" && b.status === "booked");
  assert.ok(target, "expected an active 11:00 booking for student2");
  const r = await api(`/api/bookings/${target._id}`, { method: "DELETE", cookie: adminCookie });
  assert.equal(r.status, 200);
  assert.equal(r.data.status, "cancelled");
});

test("booking does not change Computer.status", async () => {
  const pc = await Computer.findById(availableId);
  assert.equal(pc.status, "available");
});
