import { Navigate } from "react-router-dom";
import { useAuth } from "../context/useAuth";

// Pages that require a signed-in user.
export function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="auth-loading" role="status" aria-live="polite">
        Checking your session…
      </div>
    );
  }

  if (!user) return <Navigate to="/login" replace />;
  return children;
}

// Pages only for signed-out visitors (login/register) — signed-in users go
// straight to the dashboard.
export function PublicOnlyRoute({ children }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="auth-loading" role="status" aria-live="polite">
        Checking your session…
      </div>
    );
  }

  if (user) return <Navigate to="/dashboard" replace />;
  return children;
}
