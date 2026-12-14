import { useState } from "react";
import { Activity, CalendarCheck2, MonitorSmartphone, ShieldCheck } from "lucide-react";

/**
 * Photo panel for the auth pages. The image is a LOCAL asset
 * (/assets/auth-lab.jpg) so it loads without any external dependency;
 * if it ever fails, the navy/violet gradient behind it still renders
 * a finished-looking panel (no broken-image icon).
 */
export default function AuthVisual({ heading, blurb }) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <aside className="auth-visual" aria-hidden="true">
      {!imgFailed && (
        <img
          className="auth-visual-img"
          src="/assets/auth-lab.jpg"
          alt=""
          onError={() => setImgFailed(true)}
        />
      )}
      <div className="auth-visual-overlay" />
      <div className="auth-visual-content">
        <div className="auth-visual-brand">
          <span className="auth-brand-icon">
            <Activity size={22} />
          </span>
          <div>
            LabPulse
            <small>Smart Campus Lab Management</small>
          </div>
        </div>

        <h2>{heading}</h2>
        <p>{blurb}</p>

        <ul className="auth-visual-points">
          <li>
            <CalendarCheck2 size={17} /> Reserve lab computers by the hour
          </li>
          <li>
            <MonitorSmartphone size={17} /> Live inventory across every lab
          </li>
          <li>
            <ShieldCheck size={17} /> Secure sign-in with role-based access
          </li>
        </ul>
      </div>
    </aside>
  );
}
