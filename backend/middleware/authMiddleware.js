const jwt = require("jsonwebtoken");
const getJwtSecret = require("../config/jwtSecret");
const User = require("../models/User");

module.exports = async (req, res, next) => {
  try {
    // Primary: HttpOnly cookie (browser). Fallback: Authorization: Bearer.
    let token = req.cookies && req.cookies.labpulse_token;

    if (!token) {
      const authHeader = req.headers["authorization"];
      if (!authHeader) {
        return res.status(401).json({ message: "Authorization header missing" });
      }

      // Require "Bearer <token>" (case-insensitive scheme, exactly one token).
      const parts = authHeader.split(" ");
      if (parts.length !== 2 || parts[0].toLowerCase() !== "bearer" || !parts[1]) {
        return res.status(401).json({ message: "Invalid Authorization header" });
      }
      token = parts[1];
    }

    const decoded = jwt.verify(token, getJwtSecret(), { algorithms: ["HS256"] });

    // Reload the user so role/existence are current (tokens can go stale
    // after a demotion or deletion, up to expiry).
    const user = await User.findById(decoded.id).select("email role _id");
    if (!user) {
      return res.status(401).json({ message: "Invalid or expired token" });
    }

    req.user = { id: user._id, email: user.email, role: user.role };
    next();
  } catch (error) {
    res.status(401).json({ message: "Invalid or expired token" });
  }
};