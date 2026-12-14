// One-time admin bootstrap for local LabPulse.
//
// Run it yourself in a real terminal (stop the dev server first so the
// startup seeder cannot race this script):
//
//   node scripts/create-admin.js
//
// It prompts for the admin email visibly, then the password hidden
// (typed twice, never echoed, never taken from argv/env/files, never
// logged). Your backend/.env is read (for MONGO_URI) but never written.
// If the email already exists, or ANY admin already exists, it refuses
// and changes nothing — it never promotes an existing account and never
// resets a password. On success it prints one fixed confirmation only.
// If the terminal is ever left echo-off (e.g. SIGKILL mid-prompt), run
// `stty sane` to restore it.
"use strict";

const path = require("node:path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env"), quiet: true });

const mongoose = require("mongoose");
const User = require("../models/User");

const MIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_LENGTH = 256;

// Internal failures carry stable codes; the CLI maps them to fixed,
// non-secret messages. Error messages themselves never contain the
// email, the password, or any part of the connection string.
function codedError(code) {
  const err = new Error(code);
  err.code = code;
  return err;
}

function normaliseEmail(email) {
  return typeof email === "string" ? email.trim().toLowerCase() : email;
}

function isValidEmail(email) {
  if (typeof email !== "string" || email.length === 0 || email.length > 254) return false;
  if (/\s/.test(email)) return false;
  const parts = email.split("@");
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  return local.length > 0 && domain.includes(".") && !domain.startsWith(".") && !domain.endsWith(".");
}

function isValidPassword(password) {
  return (
    typeof password === "string" &&
    password.length >= MIN_PASSWORD_LENGTH &&
    password.length <= MAX_PASSWORD_LENGTH &&
    password.trim().length > 0
  );
}

/**
 * Create the first admin. Pure core: assumes a live mongoose connection,
 * never connects, prompts, or logs. Resolves { role, multipleAdmins };
 * rejects with a coded Error (see codes above).
 */
async function createAdmin({ email, password } = {}) {
  const normalised = normaliseEmail(email);

  // Validate BEFORE any DB query so bad input never touches the database.
  if (!isValidEmail(normalised)) throw codedError("INVALID_EMAIL");
  if (!isValidPassword(password)) throw codedError("INVALID_PASSWORD");

  let byEmail;
  let byRole;
  try {
    byEmail = await User.findOne({ email: normalised }).select("_id role");
    byRole = byEmail ? null : await User.findOne({ role: "admin" }).select("_id");
  } catch {
    throw codedError("DB_ERROR");
  }
  if (byEmail) throw codedError("EMAIL_EXISTS");
  if (byRole) throw codedError("ADMIN_EXISTS");

  let created;
  try {
    // User.create runs the model's pre-save bcrypt hook — the password
    // is hashed here, never stored in plaintext.
    created = await User.create({ email: normalised, password, role: "admin" });
  } catch (err) {
    if (err && err.code === 11000) throw codedError("DUPLICATE_EMAIL");
    const wrapped = codedError("DB_ERROR");
    wrapped.cause = err; // internal only; CLI prints fixed strings, never err.cause
    throw wrapped;
  }

  let verified;
  try {
    const reloaded = await User.findById(created._id).select("+password");
    verified = Boolean(reloaded) && (await reloaded.comparePassword(password));
  } catch {
    verified = false;
  }
  if (!verified) throw codedError("VERIFICATION_FAILED");

  let multipleAdmins = false;
  try {
    multipleAdmins = (await User.countDocuments({ role: "admin" })) > 1;
  } catch {
    multipleAdmins = false;
  }

  return { role: created.role, multipleAdmins };
}

// Visible line prompt (email). Resolves null on EOF/Ctrl-C.
// NOTE: do NOT use readline with process.stdout as output. In that
// mode readline treats stdin as a terminal stream, and on close it
// can emit a synthetic newline that the NEXT prompt (hidden password)
// reads as an instant empty submission -> "Cancelled." Instead this
// reads one line with plain 'data' events in cooked mode (kernel
// echoes + line editing), handling both \r and \n terminators.
function promptLine(question) {
  return new Promise((resolve) => {
    let settled = false;
    let value = "";
    const stdin = process.stdin;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      stdin.removeListener("data", onData);
      stdin.removeListener("end", onEnd);
      resolve(result);
    };
    const onData = (buf) => {
      const text = buf.toString("utf8");
      for (const ch of text) {
        if (ch === "\r" || ch === "\n") return finish(value);
        value += ch;
      }
      if (value.length > 512) value = value.slice(0, 512);
    };
    const onEnd = () => finish(value.length ? value : null);

    process.stdout.write(question);
    stdin.resume();
    stdin.on("data", onData);
    stdin.on("end", onEnd);
  });
}

// Drain any complete lines already buffered in stdin (leftovers from a
// previous prompt), waiting up to `ms` for stragglers, then resume.
// Prevents a stale '\n' from instantly submitting the next prompt.
function drainStaleInput(ms = 50) {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    let timerRef = setTimeout(done, ms);
    function done() {
      clearTimeout(timerRef);
      stdin.removeListener("data", onData);
      resolve();
    }
    function onData() {
      clearTimeout(timerRef);
      timerRef = setTimeout(done, ms);
    }
    stdin.resume();
    stdin.on("data", onData);
  });
}

// Hidden password prompt via raw stdin mode. Resolves the entered string,
// or null on cancel/EOF. Always restores the terminal in `finally`.
function promptHidden(question) {
  return new Promise((resolve) => {
    let settled = false;
    let value = "";
    const stdin = process.stdin;

    const cleanup = () => {
      stdin.removeListener("data", onData);
      if (stdin.isRaw) stdin.setRawMode(false);
      stdin.pause();
    };
    let finish = (result) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };
    const onData = (buf) => {
      for (const byte of buf) {
        if (byte === 0x03 || byte === 0x04) return finish(null); // Ctrl-C / Ctrl-D
        if (byte === 0x15) { value = ""; continue; } // Ctrl-U: clear line
        if (byte === 0x7f || byte === 0x08) { value = value.slice(0, -1); continue; }
        if (byte === 0x0d || byte === 0x0a) return finish(value);
        if (byte < 0x20) continue; // ignore other control bytes
        if (value.length < MAX_PASSWORD_LENGTH) value += String.fromCharCode(byte);
      }
    };
    const onSigint = () => finish(null);

    process.stdout.write(question);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on("data", onData);
    process.once("SIGINT", onSigint);
    process.once("SIGTERM", onSigint);
    // Remove the once-handlers on normal completion so they don't linger.
    const originalFinish = finish;
    finish = (result) => {
      process.removeListener("SIGINT", onSigint);
      process.removeListener("SIGTERM", onSigint);
      originalFinish(result);
    };
  });
}

const FAILURE_MESSAGES = {
  INVALID_EMAIL: "Invalid email address. Use the format name@domain.tld.",
  INVALID_PASSWORD: "Password must be at least 12 characters and not all whitespace.",
  EMAIL_EXISTS: "Refused: that email is already registered. No changes made.",
  DUPLICATE_EMAIL: "Refused: that email is already registered. No changes made.",
  ADMIN_EXISTS: "Refused: an admin account already exists. No changes made.",
  VERIFICATION_FAILED: "Verification failed: the created admin could not be confirmed. No further action was taken.",
  DB_ERROR: "Database error. No changes confirmed; check the server/connection and try again.",
};

async function main() {
  if (!process.env.MONGO_URI) {
    console.error("Config error: MONGO_URI is not set in backend/.env.");
    process.exitCode = 2;
    return;
  }

  if (!process.stdin.isTTY) {
    console.error("Error: run this script interactively in a terminal (it reads a hidden password; piping is refused).");
    process.exitCode = 2;
    return;
  }

  try {
    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 15000 });
  } catch {
    console.error("Database error: could not connect. Check MONGO_URI and network access, then try again.");
    process.exitCode = 1;
    return;
  }

  try {
    console.log(`Connected to database: ${mongoose.connection.name}`);

    const emailInput = await promptLine("Admin email: ");
    if (emailInput === null) {
      console.error("Cancelled.");
      process.exitCode = 2;
      return;
    }

    await drainStaleInput();
    const password = await promptHidden("Admin password: ");
    process.stdout.write("\n");
    if (password === null) {
      console.error("Cancelled.");
      process.exitCode = 2;
      return;
    }

    await drainStaleInput();
    const confirm = await promptHidden("Repeat password: ");
    process.stdout.write("\n");
    if (confirm === null) {
      console.error("Cancelled.");
      process.exitCode = 2;
      return;
    }
    if (confirm !== password) {
      console.error("Passwords do not match. No changes made.");
      process.exitCode = 1;
      return;
    }

    const result = await createAdmin({ email: emailInput, password });
    console.log("Admin account created.");
    if (result.multipleAdmins) {
      console.error("Warning: more than one admin account exists now. Review the users collection.");
    }
    process.exitCode = 0;
  } catch (err) {
    const message = (err && FAILURE_MESSAGES[err.code]) || FAILURE_MESSAGES.DB_ERROR;
    console.error(message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect().catch(() => {});
  }
}

module.exports = { createAdmin };

if (require.main === module) {
  main().catch(() => {
    process.exitCode = 1;
  });
}
