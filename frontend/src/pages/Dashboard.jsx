import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  CalendarDays, CalendarPlus, ChartColumn, ChartPie,
  Check, ChevronLeft, ChevronRight, CircleCheck, Clock, Flag,
  ListChecks, LogOut, Monitor, Pencil, Plus, RefreshCw, Sparkles, Trash2,
  Wrench, X,
} from "lucide-react";
import { useAuth } from "../context/useAuth";
import { bookingsApi, computersApi, issuesApi } from "../lib/api";

// Fixed bookable slots: 09:00-10:00 through 17:00-18:00.
const SLOT_STARTS = Array.from({ length: 9 }, (_, i) => {
  const h = 9 + i;
  return `${String(h).padStart(2, "0")}:00`;
});

function slotLabel(start) {
  const h = Number(start.slice(0, 2));
  const end = h + 1;
  const fmt = (x) => (x > 12 ? `${x - 12}pm` : x === 12 ? "12pm" : `${x}am`);
  return `${fmt(h)}-${fmt(end)}`;
}

function todayLocal() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function shiftDate(dateStr, days) {
  const d = new Date(`${dateStr}T12:00:00`);
  d.setDate(d.getDate() + days);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function isPastSlot(dateStr, startTime) {
  if (dateStr !== todayLocal()) return false;
  const [h, m] = startTime.split(":").map(Number);
  const slotStart = new Date();
  slotStart.setHours(h, m, 0, 0);
  return slotStart <= new Date();
}

const ISSUE_NEXT = { reported: "in-progress", "in-progress": "resolved", resolved: "reported" };
const ISSUE_ACTION = {
  reported: "Start work",
  "in-progress": "Mark resolved",
  resolved: "Reopen",
};

export default function Dashboard() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const isAdmin = user?.role === "admin";

  const [computers, setComputers] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [computerNumber, setComputerNumber] = useState("");
  const [labName, setLabName] = useState("");
  const [status, setStatus] = useState("available");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [reportingId, setReportingId] = useState(null);
  const [issueDescription, setIssueDescription] = useState("");

  // Booking flow state
  const [myBookings, setMyBookings] = useState([]);
  const [bookingComputer, setBookingComputer] = useState(null);
  const [bookingDate, setBookingDate] = useState(todayLocal());
  const [bookingSlot, setBookingSlot] = useState("");
  const [takenSlots, setTakenSlots] = useState([]);
  const [bookingError, setBookingError] = useState("");
  const [submittingBooking, setSubmittingBooking] = useState(false);

  // Hero image: local asset with graceful gradient fallback on error.
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  // Admin analytics state (admins only; endpoints 403 for students anyway)
  const [allBookings, setAllBookings] = useState([]);
  const [allIssues, setAllIssues] = useState([]);

  const loadComputers = async () => {
    try {
      setLoading(true);
      const data = await computersApi.list();
      setComputers(data);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // Load on mount without a synchronous setState cascade: defer to a
    // microtask so the loading flag is set after the effect commits.
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) loadComputers();
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const onLogout = async () => {
    await logout();
    navigate("/login", { replace: true });
  };

  const openAddForm = () => {
    setEditingId(null);
    setComputerNumber("");
    setLabName("");
    setStatus("available");
    setMessage("");
    setShowForm(true);
  };

  const openEditForm = (computer) => {
    setEditingId(computer._id);
    setComputerNumber(computer.computerNumber);
    setLabName(computer.labName);
    setStatus(computer.status);
    setMessage("");
    setShowForm(true);
  };

  const saveComputer = async (e) => {
    e.preventDefault();
    setSaving(true);
    setMessage("");

    const isEditing = Boolean(editingId);

    try {
      if (isEditing) {
        await computersApi.update(editingId, {
          computerNumber,
          labName,
          status,
        });
      } else {
        await computersApi.create({ computerNumber, labName });
      }

      setShowForm(false);
      setMessage(
        isEditing
          ? "Computer updated successfully!"
          : "Computer added successfully!"
      );

      await loadComputers();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setSaving(false);
    }
  };

  const deleteComputer = async (id) => {
    const confirmed = window.confirm(
      "Are you sure you want to delete this computer?"
    );

    if (!confirmed) return;

    try {
      await computersApi.remove(id);
      setMessage("Computer deleted successfully!");
      await loadComputers();
    } catch (error) {
      setMessage(error.message);
    }
  };

  const changeStatus = async (computer, newStatus) => {
    try {
      const data = await computersApi.update(computer._id, { status: newStatus });
      setComputers((previous) =>
        previous.map((pc) => (pc._id === computer._id ? data : pc))
      );
      setMessage("Computer status updated!");
    } catch (error) {
      setMessage(error.message);
    }
  };

  const submitIssue = async (e) => {
    e.preventDefault();
    if (!reportingId || !issueDescription.trim()) return;

    try {
      await issuesApi.report({
        computer: reportingId,
        reportedBy: user?.email || "student",
        description: issueDescription.trim(),
      });
      setReportingId(null);
      setIssueDescription("");
      setMessage("Issue reported. Thank you!");
    } catch (error) {
      setMessage(error.message);
    }
  };

  // ---- Booking flow ----
  const loadMyBookings = async () => {
    try {
      setMyBookings(await bookingsApi.mine());
    } catch {
      // Non-fatal: bookings section stays empty on failure.
    }
  };

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) loadMyBookings();
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Fetch taken slots whenever the booking modal's computer/date changes.
  useEffect(() => {
    if (!bookingComputer || !bookingDate) return;
    let cancelled = false;
    (async () => {
      try {
        const data = await bookingsApi.availability(bookingComputer._id, bookingDate);
        if (!cancelled) setTakenSlots(data.takenSlots || []);
      } catch (error) {
        if (!cancelled) setBookingError(error.message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [bookingComputer, bookingDate]);

  const openBooking = (computer) => {
    setBookingComputer(computer);
    setBookingDate(todayLocal());
    setBookingSlot("");
    setTakenSlots([]);
    setBookingError("");
    setMessage("");
  };

  const closeBooking = () => {
    setBookingComputer(null);
    setBookingError("");
  };

  const submitBooking = async (e) => {
    e.preventDefault();
    setBookingError("");
    if (!bookingComputer || !bookingDate || !bookingSlot) {
      setBookingError("Choose a date and a time slot to book.");
      return;
    }
    setSubmittingBooking(true);
    try {
      await bookingsApi.create({
        computer: bookingComputer._id,
        bookingDate,
        startTime: bookingSlot,
      });
      setMessage(
        `Booked ${bookingComputer.computerNumber} on ${bookingDate}, ${slotLabel(bookingSlot)}.`
      );
      closeBooking();
      await loadMyBookings();
    } catch (error) {
      setBookingError(error.message);
    } finally {
      setSubmittingBooking(false);
    }
  };

  const cancelBooking = async (id) => {
    try {
      await bookingsApi.cancel(id);
      setMessage("Booking cancelled.");
      await loadMyBookings();
      if (isAdmin) loadAnalytics();
    } catch (error) {
      setMessage(error.message);
    }
  };

  // ---- Admin analytics (real data; admin endpoints only) ----
  const loadAnalytics = async () => {
    try {
      const [bookings, issues] = await Promise.all([
        bookingsApi.all(),
        issuesApi.list(),
      ]);
      setAllBookings(bookings);
      setAllIssues(issues);
    } catch {
      // Non-fatal: panel stays empty on failure (e.g. transient network).
    }
  };

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) loadAnalytics();
    });
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  const cycleIssueStatus = async (issue) => {
    const next = ISSUE_NEXT[issue.status] || "in-progress";
    try {
      const updated = await issuesApi.setStatus(issue._id, next);
      setAllIssues((prev) =>
        prev.map((i) => (i._id === issue._id ? updated : i))
      );
      setMessage(`Issue marked ${next}.`);
    } catch (error) {
      setMessage(error.message);
    }
  };

  const available = computers.filter((pc) => pc.status === "available").length;
  const booked = computers.filter((pc) => pc.status === "booked").length;
  const maintenance = computers.filter((pc) => pc.status === "maintenance").length;

  // Booking date navigation: never before today.
  const canGoPrevDay = bookingDate > todayLocal();
  const goDay = (days) => {
    const next = shiftDate(bookingDate, days);
    if (next < todayLocal()) return;
    setBookingDate(next);
    setBookingSlot("");
    setBookingError("");
  };

  // ---- Analytics derivations (real data only) ----
  const totalForDonut = Math.max(computers.length, 1);
  const donutSegments = [
    { key: "available", label: "Available", count: available, color: "var(--ok)" },
    { key: "booked", label: "Booked", count: booked, color: "var(--warn)" },
    { key: "maintenance", label: "Maintenance", count: maintenance, color: "var(--bad)" },
  ];
  let donutOffset = 0;
  const DONUT_R = 34;
  const DONUT_C = 2 * Math.PI * DONUT_R;

  const last7Days = Array.from({ length: 7 }, (_, i) => {
    const date = shiftDate(todayLocal(), i - 6);
    const count = allBookings.filter(
      (b) => String(b.bookingDate).slice(0, 10) === date && b.status === "booked"
    ).length;
    const d = new Date(`${date}T12:00:00`);
    const label = d.toLocaleDateString(undefined, { weekday: "narrow" });
    return { date, count, label };
  });
  const maxBar = Math.max(...last7Days.map((d) => d.count), 1);

  const openIssues = allIssues.filter((i) => i.status !== "resolved");
  const resolvedIssues = allIssues.filter((i) => i.status === "resolved");
  const recentBookings = [...allBookings]
    .filter((b) => b.status === "booked")
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 5);
  const recentIssues = [...allIssues]
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 5);

  return (
    <div className="app">
      <header className="topbar">
        <div>
          <h1>LabPulse Dashboard</h1>
          <p>Smart Campus Lab Management</p>
        </div>

        <div className="topbar-actions">
          {isAdmin && (
            <button className="primary-button" onClick={openAddForm}>
              <Plus size={18} /> Add Computer
            </button>
          )}

          <div className="user-chip">
            <span className="user-chip-email" title={user?.email}>
              {user?.email}
            </span>
            <span className={`role-badge ${isAdmin ? "admin" : "student"}`}>
              {isAdmin ? "Admin" : "Student"}
            </span>
            <button className="row-button logout-button" onClick={onLogout} title="Log out">
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </header>

      <section className="hero">
        {!heroImgFailed && (
          <img
            className="hero-img"
            src="/assets/dashboard-hero.jpg"
            alt=""
            onError={() => setHeroImgFailed(true)}
          />
        )}
        <div className="hero-overlay" />
        <div className="hero-content">
          <span className="hero-eyebrow">
            <Sparkles size={13} /> Campus Computer Labs
          </span>
          <h2>
            {isAdmin ? "Keep every lab running smoothly." : "Find a free computer, book your hour."}
          </h2>
          <p>
            {isAdmin
              ? "Track inventory health, booking trends and open issues across all labs from one place."
              : "Browse live availability, reserve the slot that suits you, and flag anything that needs fixing."}
          </p>
          <div className="hero-stats">
            <div className="hero-stat">
              <strong>{computers.length}</strong>
              <span>Total PCs</span>
            </div>
            <div className="hero-stat">
              <strong>{available}</strong>
              <span>Available</span>
            </div>
            <div className="hero-stat">
              <strong>{myBookings.filter((b) => b.status === "booked").length}</strong>
              <span>My bookings</span>
            </div>
            {isAdmin && (
              <div className="hero-stat">
                <strong>{openIssues.length}</strong>
                <span>Open issues</span>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="stats">
        <article className="stat-card">
          <span className="stat-icon"><Monitor size={20} /></span>
          <div>
            <p>Total Computers</p>
            <h2>{computers.length}</h2>
          </div>
        </article>

        <article className="stat-card">
          <span className="stat-icon ok"><CircleCheck size={20} /></span>
          <div>
            <p>Available</p>
            <h2>{available}</h2>
          </div>
        </article>

        <article className="stat-card">
          <span className="stat-icon warn"><Clock size={20} /></span>
          <div>
            <p>Booked</p>
            <h2>{booked}</h2>
          </div>
        </article>

        <article className="stat-card">
          <span className="stat-icon bad"><Wrench size={20} /></span>
          <div>
            <p>Maintenance</p>
            <h2>{maintenance}</h2>
          </div>
        </article>
      </section>

      {message && <p className="message">{message}</p>}

      <section className="panel">
        <div className="panel-heading">
          <div>
            <h3>Computer Inventory</h3>
            <p>
              {isAdmin
                ? "Manage your laboratory computers"
                : "Browse laboratory computers — report any issues you spot"}
            </p>
          </div>

          <button
            className="refresh-button"
            onClick={loadComputers}
            title="Refresh computers"
          >
            <RefreshCw size={17} />
          </button>
        </div>

        {loading ? (
          <p className="empty-note">Loading computers...</p>
        ) : computers.length === 0 ? (
          <p className="empty-note">No computers added yet.</p>
        ) : (
          <div className="inventory-grid">
            {computers.map((pc) => (
              <article className="pc-card" key={pc._id}>
                <div className="pc-card-top">
                  <span className={`pc-tile ${pc.status}`}>
                    <Monitor size={22} />
                  </span>

                  {isAdmin ? (
                    <select
                      className={`status-select ${pc.status}`}
                      value={pc.status}
                      onChange={(e) => changeStatus(pc, e.target.value)}
                      aria-label={`Status of ${pc.computerNumber}`}
                    >
                      <option value="available">Available</option>
                      <option value="booked">Booked</option>
                      <option value="maintenance">Maintenance</option>
                    </select>
                  ) : (
                    <span className={`status ${pc.status}`}>{pc.status}</span>
                  )}
                </div>

                <div className="pc-info">
                  <strong>{pc.computerNumber}</strong>
                  <span>{pc.labName}</span>
                </div>

                <div className="pc-card-actions">
                  {isAdmin ? (
                    <>
                      <button
                        className="row-button edit-button"
                        onClick={() => openEditForm(pc)}
                        title="Edit computer"
                        aria-label={`Edit ${pc.computerNumber}`}
                      >
                        <Pencil size={17} />
                      </button>

                      <button
                        className="row-button delete-button"
                        onClick={() => deleteComputer(pc._id)}
                        title="Delete computer"
                        aria-label={`Delete ${pc.computerNumber}`}
                      >
                        <Trash2 size={17} />
                      </button>
                    </>
                  ) : (
                    <>
                      {pc.status !== "maintenance" && (
                        <button
                          className="row-button book-button"
                          onClick={() => openBooking(pc)}
                          title={`Book ${pc.computerNumber}`}
                          aria-label={`Book ${pc.computerNumber}`}
                        >
                          <CalendarPlus size={16} />
                        </button>
                      )}
                      <button
                        className="row-button report-button"
                        onClick={() => {
                          setReportingId(pc._id);
                          setIssueDescription("");
                          setMessage("");
                        }}
                        title="Report an issue with this computer"
                        aria-label={`Report an issue with ${pc.computerNumber}`}
                      >
                        <Flag size={16} />
                      </button>
                    </>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {showForm && isAdmin && (
        <div className="modal-overlay">
          <form className="modal" onSubmit={saveComputer}>
            <div className="modal-heading">
              <h2>{editingId ? "Edit Computer" : "Add Computer"}</h2>

              <button
                type="button"
                onClick={() => setShowForm(false)}
                aria-label="Close form"
              >
                <X />
              </button>
            </div>

            <label>Computer Number</label>
            <input
              value={computerNumber}
              onChange={(e) => setComputerNumber(e.target.value)}
              placeholder="Example: PC-002"
              required
            />

            <label>Lab Name</label>
            <input
              value={labName}
              onChange={(e) => setLabName(e.target.value)}
              placeholder="Example: Computer Lab A"
              required
            />

            {editingId && (
              <>
                <label>Computer Status</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  <option value="available">Available</option>
                  <option value="booked">Booked</option>
                  <option value="maintenance">Maintenance</option>
                </select>
              </>
            )}

            <button
              className="primary-button"
              type="submit"
              disabled={saving}
            >
              {saving
                ? "Saving..."
                : editingId
                  ? "Update Computer"
                  : "Save Computer"}
            </button>
          </form>
        </div>
      )}

      {reportingId && (
        <div className="modal-overlay">
          <form className="modal" onSubmit={submitIssue}>
            <div className="modal-heading">
              <h2>Report an issue</h2>

              <button
                type="button"
                onClick={() => setReportingId(null)}
                aria-label="Close form"
              >
                <X />
              </button>
            </div>

            <label>What is wrong with this computer?</label>
            <textarea
              value={issueDescription}
              onChange={(e) => setIssueDescription(e.target.value)}
              placeholder="Example: Monitor does not turn on"
              rows={4}
              required
            />

            <button
              className="primary-button"
              type="submit"
              disabled={!issueDescription.trim()}
            >
              Submit report
            </button>
          </form>
        </div>
      )}
      {bookingComputer && (
        <div className="modal-overlay">
          <form className="modal wide" onSubmit={submitBooking}>
            <div className="modal-heading">
              <h2>Book {bookingComputer.computerNumber}</h2>

              <button
                type="button"
                onClick={closeBooking}
                aria-label="Close booking form"
              >
                <X />
              </button>
            </div>

            {bookingError && (
              <p className="booking-error" role="alert">
                {bookingError}
              </p>
            )}

            <label htmlFor="booking-date">Date</label>
            <div className="slot-nav">
              <button
                type="button"
                className="slot-nav-button"
                onClick={() => goDay(-1)}
                disabled={!canGoPrevDay}
                aria-label="Previous day"
              >
                <ChevronLeft size={18} />
              </button>
              <input
                id="booking-date"
                type="date"
                min={todayLocal()}
                value={bookingDate}
                onChange={(e) => {
                  setBookingDate(e.target.value);
                  setBookingSlot("");
                  setBookingError("");
                }}
                required
              />
              <button
                type="button"
                className="slot-nav-button"
                onClick={() => goDay(1)}
                aria-label="Next day"
              >
                <ChevronRight size={18} />
              </button>
            </div>

            <label>Time slot (1 hour)</label>
            <div className="slot-grid" role="group" aria-label="Available time slots">
              {SLOT_STARTS.map((start) => {
                const taken = takenSlots.includes(start);
                const past = isPastSlot(bookingDate, start);
                const disabled = taken || past;
                const selected = bookingSlot === start;
                return (
                  <button
                    key={start}
                    type="button"
                    className={`slot-tile${selected ? " selected" : ""}`}
                    disabled={disabled}
                    aria-pressed={selected}
                    onClick={() => {
                      setBookingSlot(start);
                      setBookingError("");
                    }}
                  >
                    {slotLabel(start)}
                    <small>
                      {taken ? "Taken" : past ? "Passed" : selected ? "Selected" : "Available"}
                    </small>
                  </button>
                );
              })}
            </div>

            <button
              className="primary-button"
              type="submit"
              disabled={submittingBooking || !bookingSlot}
            >
              {submittingBooking
                ? "Booking..."
                : bookingSlot
                  ? `Confirm booking — ${slotLabel(bookingSlot)}`
                  : "Pick a time slot"}
            </button>
          </form>
        </div>
      )}

      <section className="my-bookings">
        <div className="section-heading">
          <div>
            <h2>My bookings</h2>
            <p>Your reserved slots — one hour each</p>
          </div>
        </div>

        {myBookings.length === 0 ? (
          <p className="empty-note">You have no bookings yet — pick a computer above to reserve an hour.</p>
        ) : (
          myBookings.map((b) => (
            <div className="booking-row" key={b._id}>
              <div className="pc-info">
                <strong>{b.computer?.computerNumber || "Computer"}</strong>
                <span>
                  {String(b.bookingDate).slice(0, 10)} · {b.startTime}-{b.endTime}
                </span>
              </div>

              <span className={`status ${b.status === "booked" ? "booked" : "cancelled"}`}>
                {b.status}
              </span>

              {b.status === "booked" && (
                <button
                  className="row-button cancel-booking-button"
                  onClick={() => cancelBooking(b._id)}
                  title="Cancel this booking"
                  aria-label="Cancel this booking"
                >
                  <X size={16} />
                </button>
              )}
            </div>
          ))
        )}
      </section>

      {isAdmin && (
        <section className="panel analytics">
          <div className="panel-heading">
            <div>
              <h3>Admin analytics</h3>
              <p>Live numbers from the lab database</p>
            </div>
            <button
              className="refresh-button"
              onClick={loadAnalytics}
              title="Refresh analytics"
              aria-label="Refresh analytics"
            >
              <RefreshCw size={17} />
            </button>
          </div>

          <div className="analytics-grid">
            <div className="analytics-card">
              <h4><ChartPie size={16} /> Computer status</h4>
              <div className="donut-wrap">
                <svg width="110" height="110" viewBox="0 0 84 84" role="img" aria-label="Computer status distribution">
                  <circle cx="42" cy="42" r={DONUT_R} fill="none" stroke="#e8ebf2" strokeWidth="11" />
                  {donutSegments.map((seg) => {
                    const frac = seg.count / totalForDonut;
                    const dash = frac * DONUT_C;
                    const offset = donutOffset;
                    donutOffset += dash;
                    return (
                      <circle
                        key={seg.key}
                        cx="42"
                        cy="42"
                        r={DONUT_R}
                        fill="none"
                        stroke={seg.color}
                        strokeWidth="11"
                        strokeDasharray={`${dash} ${DONUT_C - dash}`}
                        strokeDashoffset={-offset}
                        transform="rotate(-90 42 42)"
                      />
                    );
                  })}
                  <text x="42" y="40" textAnchor="middle" fontSize="15" fontWeight="800" fill="var(--text-strong)">
                    {computers.length}
                  </text>
                  <text x="42" y="53" textAnchor="middle" fontSize="8.5" fill="var(--muted)">
                    PCs
                  </text>
                </svg>
                <div className="donut-legend">
                  {donutSegments.map((seg) => (
                    <div key={seg.key}>
                      <span className={`legend-dot ${seg.key}`} />
                      {seg.label}: <strong>{seg.count}</strong>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="analytics-card">
              <h4><ChartColumn size={16} /> Bookings — last 7 days</h4>
              <div className="bars">
                {last7Days.map((d) => (
                  <div className="bar-col" key={d.date} title={`${d.date}: ${d.count} booking(s)`}>
                    <div
                      className="bar"
                      style={{ height: `${Math.max((d.count / maxBar) * 100, d.count > 0 ? 4 : 0)}%` }}
                    />
                    <span>{d.label}</span>
                  </div>
                ))}
              </div>
              <p className="empty-note">
                {allBookings.filter((b) => b.status === "booked").length} active booking(s) total ·{" "}
                {openIssues.length} open issue(s) · {resolvedIssues.length} resolved
              </p>
            </div>

            <div className="analytics-card">
              <h4><ListChecks size={16} /> Recent issues</h4>
              {recentIssues.length === 0 ? (
                <p className="empty-note">No issues reported yet.</p>
              ) : (
                recentIssues.map((issue) => (
                  <div className="issue-row" key={issue._id}>
                    <div className="pc-info">
                      <strong>{issue.computer?.computerNumber || "Computer"}</strong>
                      <span>
                        {issue.description} · {issue.reportedBy}
                      </span>
                    </div>
                    <span className={`status ${issue.status}`}>{issue.status}</span>
                    <button
                      className="issue-toggle"
                      onClick={() => cycleIssueStatus(issue)}
                      title={`Move to ${ISSUE_NEXT[issue.status] || "in-progress"}`}
                    >
                      <Check size={13} /> {ISSUE_ACTION[issue.status] || "Update"}
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="analytics-card">
              <h4><CalendarDays size={16} /> Recent bookings</h4>
              {recentBookings.length === 0 ? (
                <p className="empty-note">No bookings yet.</p>
              ) : (
                recentBookings.map((b) => (
                  <div className="recent-row" key={b._id}>
                    <div className="pc-info">
                      <strong>{b.computer?.computerNumber || "Computer"}</strong>
                      <span>
                        {String(b.bookingDate).slice(0, 10)} · {b.startTime}-{b.endTime}
                      </span>
                    </div>
                    <span className="status booked">{b.studentEmail}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
