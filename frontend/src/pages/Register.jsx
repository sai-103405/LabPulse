import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Activity, Eye, EyeOff, GraduationCap, Lock, Mail } from "lucide-react";
import { useAuth } from "../context/useAuth";
import { ApiError } from "../lib/api";
import AuthVisual from "../components/AuthVisual";

const MIN_PASSWORD_LENGTH = 12;

export default function Register() {
  const { register } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const passwordChecks = {
    length: password.length >= MIN_PASSWORD_LENGTH,
    match: confirmPassword.length > 0 && password === confirmPassword,
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    setError("");

    if (!email.trim()) {
      setError("Enter your email address.");
      return;
    }
    if (!passwordChecks.length) {
      setError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`);
      return;
    }
    if (!passwordChecks.match) {
      setError("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      // Registration always creates a student account (auto-signed-in).
      await register({ email: email.trim(), password });
      navigate("/dashboard", { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setError("An account with this email already exists. Try signing in instead.");
      } else if (err instanceof ApiError && err.status === 429) {
        setError("Too many attempts. Please wait a few minutes and try again.");
      } else {
        setError(err.message || "Could not create your account. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <AuthVisual
        heading="Your seat in the lab, reserved in seconds."
        blurb="Create a free student account to browse live computer availability, book hourly slots, and report problems as you spot them."
      />

      <div className="auth-panel">
      <form className="auth-card" onSubmit={onSubmit} noValidate>
        <div className="auth-brand">
          <span className="auth-brand-icon">
            <Activity size={22} />
          </span>
          <div>
            <h1>LabPulse</h1>
            <p>Smart Campus Lab Management</p>
          </div>
        </div>

        <h2 className="auth-title">
          <GraduationCap size={20} className="auth-title-icon" /> Create a student account
        </h2>
        <p className="auth-subtitle">
          Register to browse lab computers and report issues. Administrator
          accounts are created by the lab team.
        </p>

        {error && (
          <p className="auth-error" role="alert">
            {error}
          </p>
        )}

        <label className="auth-field" htmlFor="register-email">
          Email address
          <span className="auth-input-wrap">
            <Mail size={16} className="auth-input-icon" />
            <input
              id="register-email"
              type="email"
              autoComplete="email"
              placeholder="you@university.edu"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </span>
        </label>

        <label className="auth-field" htmlFor="register-password">
          Password
          <span className="auth-input-wrap">
            <Lock size={16} className="auth-input-icon" />
            <input
              id="register-password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <button
              type="button"
              className="auth-eye"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </span>
        </label>

        <label className="auth-field" htmlFor="register-confirm">
          Confirm password
          <span className="auth-input-wrap">
            <Lock size={16} className="auth-input-icon" />
            <input
              id="register-confirm"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              placeholder="Repeat your password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />
          </span>
        </label>

        <ul className="auth-hints">
          <li className={passwordChecks.length ? "met" : ""}>
            {passwordChecks.length ? "✓" : "•"} At least {MIN_PASSWORD_LENGTH} characters
          </li>
          <li className={passwordChecks.match ? "met" : ""}>
            {passwordChecks.match ? "✓" : "•"} Passwords match
          </li>
        </ul>

        <button className="primary-button auth-submit" type="submit" disabled={submitting}>
          {submitting ? "Creating account…" : "Create account"}
        </button>

        <p className="auth-switch">
          Already have an account? <Link to="/login">Sign in</Link>
        </p>
      </form>
      </div>
    </div>
  );
}
