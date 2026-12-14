// Shared JWT secret. Uses JWT_SECRET when set; falls back to a dev-only
// sentinel so local development works without configuring the env.
// Set a strong JWT_SECRET in any real deployment environment.
function getJwtSecret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  if (process.env.NODE_ENV === "production") {
    throw new Error("JWT_SECRET environment variable is not set");
  }
  return "dev-only-jwt-secret-change-me";
}

// Fail fast at startup in production if JWT_SECRET is missing, instead of
// throwing on the first login/verify request.
function assertJwtSecret() {
  getJwtSecret();
}

module.exports = getJwtSecret;
module.exports.assertJwtSecret = assertJwtSecret;