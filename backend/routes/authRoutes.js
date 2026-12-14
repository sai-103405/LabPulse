const express = require("express");
const bcrypt = require("bcryptjs");
const User = require("../models/User");
const jwt = require("jsonwebtoken");
const getJwtSecret = require("../config/jwtSecret");
const authMiddleware = require("../middleware/authMiddleware");

const router = express.Router();

// Normalise email the same way the schema stores it (lowercase + trim),
// so duplicate checks and logins are case-insensitive.
const normaliseEmail = (email) =>
  typeof email === "string" ? email.trim().toLowerCase() : email;

// Dummy hash so login does equivalent bcrypt work for unknown users
// (prevents user enumeration via response timing).
const DUMMY_HASH = bcrypt.hashSync("dummy-password-for-timing-equalisation", 10);

const AUTH_COOKIE = "labpulse_token";
const TOKEN_TTL_MS = 60 * 60 * 1000; // matches the 1h JWT expiry

// Cookie options: HttpOnly (JS cannot read the token); Secure + SameSite=None
// over HTTPS in production, Lax on localhost development.
function cookieOptions(maxAge = TOKEN_TTL_MS) {
  const isProd = process.env.NODE_ENV === "production";
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? "none" : "lax",
    path: "/",
    maxAge,
  };
}

function signToken(user) {
  return jwt.sign(
    { id: user._id, email: user.email, role: user.role },
    getJwtSecret(),
    { expiresIn: "1h" }
  );
}

function sendAuthCookie(res, user) {
  res.cookie(AUTH_COOKIE, signToken(user), cookieOptions());
}

// Register: students only
router.post("/register", async (req, res) => {
  try {
    const { password } = req.body || {};
    const email = normaliseEmail((req.body || {}).email);

    if (typeof email !== "string" || typeof password !== "string" || !email || !password) {
      return res.status(400).json({ message: "Email and password are required" });
    }
    if (password.length < 12) {
      return res.status(400).json({ message: "Password must be at least 12 characters long" });
    }

    const existing = await User.findOne({ email }).select("_id");
    if (existing) {
      return res.status(409).json({ message: "Email already registered" });
    }

    const user = await User.create({ email, password, role: "student" });
    // Auto-login: set the HttpOnly cookie so the client lands signed in.
    sendAuthCookie(res, user);
    res.status(201).json({ user: { id: user._id, email: user.email, role: user.role } });
  } catch (error) {
    // Race with a concurrent registration hits the unique index.
    if (error && error.code === 11000) {
      return res.status(409).json({ message: "Email already registered" });
    }
    console.error("Register failed:", error.message);
    res.status(500).json({ message: "Registration failed. Please try again later." });
  }
});

// Login
router.post("/login", async (req, res) => {
  try {
    const { password } = req.body || {};
    const email = normaliseEmail((req.body || {}).email);

    if (typeof email !== "string" || typeof password !== "string" || !email || !password) {
      return res.status(400).json({ message: "Email and password are required" });
    }

    const user = await User.findOne({ email }).select("+password");
    if (!user) {
      // Equalise timing so attackers cannot enumerate emails.
      await bcrypt.compare(password, DUMMY_HASH);
      return res.status(401).json({ message: "Invalid credentials" });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    // The token goes ONLY into the HttpOnly cookie — never in the body.
    sendAuthCookie(res, user);

    res.json({ user: { id: user._id, email: user.email, role: user.role } });
  } catch (error) {
    console.error("Login failed:", error.message);
    res.status(500).json({ message: "Login failed. Please try again later." });
  }
});

// Logout: clear the auth cookie
router.post("/logout", (req, res) => {
  res.clearCookie(AUTH_COOKIE, { ...cookieOptions(0), maxAge: undefined, expires: new Date(0) });
  res.json({ message: "Logged out" });
});

// Current user (requires a valid JWT)
router.get("/me", authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select("email role _id");
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }
    res.json({ id: user._id, email: user.email, role: user.role });
  } catch (error) {
    console.error("Get current user failed:", error.message);
    res.status(500).json({ message: "Could not fetch current user. Please try again later." });
  }
});

module.exports = router;