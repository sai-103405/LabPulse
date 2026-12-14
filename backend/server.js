require("dotenv").config();

const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const connectDB = require("./config/db");
const User = require("./models/User");
const { assertJwtSecret } = require("./config/jwtSecret");
const createRateLimiter = require("./middleware/rateLimit");

const app = express();
const PORT = process.env.PORT || 5001;

// Behind Render's proxy in production so req.ip (rate limiting) is the real
// client IP rather than the proxy's.
if (process.env.NODE_ENV === "production") {
  app.set("trust proxy", 1);
}

// CORS: credentialed requests (HttpOnly cookie auth) require an explicit
// origin allowlist — CORS_ORIGIN (comma-separated), defaulting to the Vite
// dev origin. Never wildcard with credentials.
const corsOrigins = (process.env.CORS_ORIGIN || "http://localhost:5173")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
app.use(
  cors({
    credentials: true,
    origin: (origin, callback) => {
      if (!origin || corsOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error("CORS origin not allowed"));
      }
    },
  })
);
app.use(cookieParser());
app.use(express.json());

// Rate-limit auth endpoints (per IP).
const authLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 10 });

// API routes
app.use("/api/auth", authLimiter, require("./routes/authRoutes"));
app.use("/api/computers", require("./routes/computerRoutes"));
app.use("/api/bookings", require("./routes/bookingRoutes"));
app.use("/api/issues", require("./routes/issueRoutes"));

app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    message: "LabPulse backend is running!",
  });
});

// Seed admin user on first run if ADMIN_EMAIL and ADMIN_PASSWORD are set.
// Missing env vars (or seeding errors) warn and skip — never crash startup.
async function seedAdmin() {
  const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;

  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    console.warn("ADMIN_EMAIL/ADMIN_PASSWORD not set — skipping admin seeding.");
    return;
  }

  const adminEmail = ADMIN_EMAIL.trim().toLowerCase();

  try {
    const existingByEmail = await User.findOne({ email: adminEmail }).select("_id role");
    if (existingByEmail && existingByEmail.role === "admin") {
      console.log(`Admin user already exists (${adminEmail}) — seeding skipped.`);
      return;
    }
    if (existingByEmail) {
      // Never silently promote an existing account; flag it for the operator.
      console.warn(
        `Admin seeding skipped: ${adminEmail} is already registered as a ${existingByEmail.role}.`
      );
      return;
    }

    const existingAdmin = await User.findOne({ role: "admin" }).select("_id");
    if (existingAdmin) {
      console.log("Admin user already exists — seeding skipped.");
      return;
    }

    if (typeof ADMIN_PASSWORD !== "string" || ADMIN_PASSWORD.length < 12) {
      console.warn("Admin seeding skipped: ADMIN_PASSWORD must be at least 12 characters long.");
      return;
    }

    await User.create({ email: adminEmail, password: ADMIN_PASSWORD, role: "admin" });
    console.log(`Admin user created: ${adminEmail}`);
  } catch (error) {
    if (error && error.code === 11000) {
      console.warn(`Admin seeding skipped: ${adminEmail} is already registered.`);
      return;
    }
    console.warn("Admin seeding skipped:", error.message);
  }
}

const startServer = async () => {
  assertJwtSecret(); // throws in production if JWT_SECRET is unset
  await connectDB();
  await seedAdmin();

  app.listen(PORT, () => {
    console.log(`LabPulse server running on port ${PORT}`);
  });
};

// Export the app for tests; only auto-start when run directly.
module.exports = app;

if (require.main === module) {
  startServer();
}

