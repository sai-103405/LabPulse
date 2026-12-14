// LabPulse create-admin script tests.
//
// Exercises the exported createAdmin() core against the configured MongoDB
// (credentials read from env, never printed) plus spawned-CLI refusal
// behaviour. Only uniquely-named artifacts are created, and teardown
// deletes exactly those — existing data (including any real admin) is
// never touched.
//
// HAPPY-PATH PRECONDITION: createAdmin refuses when ANY admin exists, so
// the creation tests require a database with no admin; they skip loudly
// if one is present (and never delete it).

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { spawn } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

require("dotenv").config({ quiet: true });

const { createAdmin } = require("../scripts/create-admin");
const User = require("../models/User");

const SUFFIX = `${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;
const ADMIN_EMAIL = `test.admin.${SUFFIX}@example.com`;
const ADMIN_PASSWORD = "TestAdmin12!"; // exactly 12 chars — lower boundary
const STUDENT_EMAIL = `test.student.${SUFFIX}@example.com`;
const STUDENT_PASSWORD = "TestStudent12!x";
const SECOND_EMAIL = `test.second.${SUFFIX}@example.com`;
const SCRIPT = path.join(__dirname, "..", "scripts", "create-admin.js");
const ENV_PATH = path.join(__dirname, "..", ".env");

let adminCountAtStart = 0;
let envSnapshotAtStart = null;

function snapshotEnvFile() {
  if (!fs.existsSync(ENV_PATH)) return null;
  const content = fs.readFileSync(ENV_PATH);
  return {
    hash: crypto.createHash("sha256").update(content).digest("hex"),
    mtimeMs: fs.statSync(ENV_PATH).mtimeMs,
  };
}

// Spawn the CLI with piped stdin. envOverrides value null removes the var.
function runScript({ input = "", envOverrides = {} } = {}) {
  return new Promise((resolve) => {
    const runEnv = { ...process.env, ...envOverrides };
    for (const [k, v] of Object.entries(envOverrides)) {
      if (v === null) delete runEnv[k];
    }
    const child = spawn(process.execPath, [SCRIPT], {
      env: runEnv,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, 20000);
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.stdin.on("error", () => {});
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    });
    if (input) child.stdin.write(input);
    child.stdin.end();
  });
}

async function expectCode(promise, code) {
  await assert.rejects(promise, (err) => err && err.code === code);
}

before(async () => {
  await mongoose.connect(process.env.MONGO_URI);
  adminCountAtStart = await User.countDocuments({ role: "admin" });
  envSnapshotAtStart = snapshotEnvFile();
});

after(async () => {
  await User.deleteMany({ email: new RegExp(SUFFIX.replace(/\./g, "\\.")) });
  await mongoose.disconnect();
});

test("validation refuses before any DB write", async () => {
  const before2 = await User.countDocuments({});
  await expectCode(createAdmin({ email: ADMIN_EMAIL, password: "short" }), "INVALID_PASSWORD");
  await expectCode(createAdmin({ email: ADMIN_EMAIL, password: "            " }), "INVALID_PASSWORD");
  await expectCode(createAdmin({ email: ADMIN_EMAIL, password: "x".repeat(257) }), "INVALID_PASSWORD");
  await expectCode(createAdmin({ email: ADMIN_EMAIL, password: 123456789012 }), "INVALID_PASSWORD");
  await expectCode(createAdmin({ email: "not-an-email", password: ADMIN_PASSWORD }), "INVALID_EMAIL");
  await expectCode(createAdmin({ email: "two@@example.com", password: ADMIN_PASSWORD }), "INVALID_EMAIL");
  await expectCode(createAdmin({ email: "", password: ADMIN_PASSWORD }), "INVALID_EMAIL");
  await expectCode(createAdmin({ email: 42, password: ADMIN_PASSWORD }), "INVALID_EMAIL");
  await expectCode(createAdmin({}), "INVALID_EMAIL");
  assert.equal(await User.countDocuments({}), before2, "no users created by invalid input");
});

test("existing student email is refused without promotion", async () => {
  await User.create({ email: STUDENT_EMAIL, password: STUDENT_PASSWORD, role: "student" });
  await expectCode(
    createAdmin({ email: STUDENT_EMAIL, password: ADMIN_PASSWORD }),
    "EMAIL_EXISTS"
  );
  const student = await User.findOne({ email: STUDENT_EMAIL }).select("+password role");
  assert.equal(student.role, "student", "must not be promoted");
  assert.equal(await student.comparePassword(STUDENT_PASSWORD), true, "original password unchanged");
});

test("duplicate-key race maps to a generic refusal", async (t) => {
  // The 11000 mapping only fires when createAdmin reaches User.create —
  // i.e. no pre-existing admin short-circuits it with ADMIN_EXISTS. When
  // another suite's admin fixture is present (shared DB), assert that
  // guard instead; the mapping itself is covered when no admin exists.
  if (await User.exists({ role: "admin" })) {
    await expectCode(
      createAdmin({ email: SECOND_EMAIL, password: ADMIN_PASSWORD }),
      "ADMIN_EXISTS"
    );
    return;
  }
  const original = User.create;
  User.create = async () => {
    const err = new Error("E11000 duplicate key");
    err.code = 11000;
    throw err;
  };
  try {
    await expectCode(
      createAdmin({ email: SECOND_EMAIL, password: ADMIN_PASSWORD }),
      "DUPLICATE_EMAIL"
    );
  } finally {
    User.create = original;
  }
});

test("failed verification rejects with VERIFICATION_FAILED", async (t) => {
  if (adminCountAtStart > 0) {
    t.skip(`pre-existing admin present (count=${adminCountAtStart}); creation paths skipped`);
    return;
  }
  const originalFindById = User.findById;
  let createdId = null;
  const originalCreate = User.create;
  // Mongoose statics require `this` === Model; call through User.apply.
  User.create = async (...args) => {
    const doc = await originalCreate.apply(User, args);
    createdId = doc._id;
    // Pin comparePassword to false on the created instance: the reload
    // stub returns this same object via findById, so verification fails
    // deterministically. (Mongoose docs are not plain objects, so the
    // stub must expose the created doc, not a fresh literal.)
    doc.comparePassword = async () => false;
    return doc;
  };
  User.findById = (id) => ({
    select: async () => {
      // Return the created instance (comparePassword pinned above);
      // fall back to a literal with a failing compare for any other id.
      if (createdId && String(id) === String(createdId)) {
        const doc = await originalFindById(id).select("+password");
        if (doc) doc.comparePassword = async () => false;
        return doc;
      }
      return { comparePassword: async () => false };
    },
  });
  try {
    await expectCode(
      createAdmin({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
      "VERIFICATION_FAILED"
    );
  } finally {
    User.findById = originalFindById;
    User.create = originalCreate;
  }
  // The stubbed run leaves a real admin behind — remove only that artifact.
  if (createdId) await User.findByIdAndDelete(createdId);
});

test("creates the first admin with a bcrypt-verified password; second email refused", async (t) => {
  if (adminCountAtStart > 0) {
    t.skip(`pre-existing admin present (count=${adminCountAtStart}); happy path skipped`);
    return;
  }

  const result = await createAdmin({ email: ADMIN_EMAIL.toUpperCase(), password: ADMIN_PASSWORD });
  assert.equal(result.role, "admin");
  assert.equal(result.multipleAdmins, false);
  assert.ok(!("email" in result) && !("password" in result), "result must not leak credentials");

  const stored = await User.findOne({ email: ADMIN_EMAIL }).select("+password role");
  assert.ok(stored, "admin persisted with normalised email");
  assert.equal(stored.role, "admin");
  assert.match(stored.password, /^\$2[aby]\$/, "stored password is a bcrypt hash");
  assert.notEqual(stored.password, ADMIN_PASSWORD);
  assert.equal(await stored.comparePassword(ADMIN_PASSWORD), true);

  await expectCode(
    createAdmin({ email: SECOND_EMAIL, password: ADMIN_PASSWORD }),
    "ADMIN_EXISTS"
  );
});

test("spawned CLI refuses piped stdin (exit 2) and creates nothing", async () => {
  const before2 = await User.countDocuments({});
  const r = await runScript({ input: `${SECOND_EMAIL}\n` });
  assert.equal(r.timedOut, false);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /interactively/);
  const combined = r.stdout + r.stderr;
  assert.ok(!combined.includes("mongodb"), "no connection string in output");
  assert.ok(!combined.includes(SECOND_EMAIL), "no email echoed");
  assert.equal(await User.countDocuments({}), before2, "nothing created");
});

test("spawned CLI with missing MONGO_URI exits 2 with a fixed message", async () => {
  const r = await runScript({ envOverrides: { MONGO_URI: "" } });
  assert.equal(r.code, 2);
  assert.match(r.stderr + r.stdout, /MONGO_URI is not set/);
});

test(".env file is unchanged by all of the above", () => {
  assert.deepEqual(snapshotEnvFile(), envSnapshotAtStart);
});
