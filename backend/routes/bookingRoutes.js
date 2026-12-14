const express = require("express");
const mongoose = require("mongoose");
const Booking = require("../models/Booking");
const Computer = require("../models/Computer");
const authMiddleware = require("../middleware/authMiddleware");
const adminMiddleware = require("../middleware/adminMiddleware");

const router = express.Router();

// Bookable slots are fixed 1-hour blocks starting on the hour,
// 09:00-10:00 through 17:00-18:00.
const FIRST_SLOT_HOUR = 9;
const LAST_SLOT_HOUR = 17; // last start; slot runs to 18:00

function pad2(n) {
  return String(n).padStart(2, "0");
}

function todayString(d = new Date()) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

// Parse a strict YYYY-MM-DD date. Returns { dateObj (UTC midnight), parts } or null.
function parseBookingDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [y, m, d] = value.split("-").map(Number);
  const dateObj = new Date(Date.UTC(y, m - 1, d));
  // Reject rollover dates like 2026-02-30.
  if (
    dateObj.getUTCFullYear() !== y ||
    dateObj.getUTCMonth() !== m - 1 ||
    dateObj.getUTCDate() !== d
  ) {
    return null;
  }
  return { dateObj, parts: { y, m, d } };
}

// Validate an hourly slot start "HH:MM". Returns { startTime, endTime, hour } or null.
function parseSlot(startTime) {
  if (typeof startTime !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime)) return null;
  const [hh, mm] = startTime.split(":");
  const hour = Number(hh);
  if (mm !== "00" || hour < FIRST_SLOT_HOUR || hour > LAST_SLOT_HOUR) return null;
  return { startTime, endTime: `${pad2(hour + 1)}:00`, hour };
}

// Interval overlap for zero-padded HH:MM strings (lexicographic == chronological).
function slotsOverlap(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && bStart < aEnd;
}

// Get all bookings (admin only)
router.get("/", authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const bookings = await Booking.find().populate("computer");
    res.json(bookings);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// My bookings (any signed-in user) — must be registered before /:id routes.
router.get("/mine", authMiddleware, async (req, res) => {
  try {
    const bookings = await Booking
      .find({ studentEmail: req.user.email })
      .populate("computer")
      .sort({ bookingDate: -1, startTime: -1 });
    res.json(bookings);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// Taken slot starts for one computer on one date (any signed-in user).
// Lets the UI offer only available slots; POST still enforces overlap.
router.get("/availability", authMiddleware, async (req, res) => {
  try {
    const { computer, date } = req.query;

    if (!computer || !mongoose.Types.ObjectId.isValid(computer)) {
      return res.status(400).json({ message: "Invalid computer id." });
    }
    const parsed = parseBookingDate(date);
    if (!parsed) {
      return res.status(400).json({ message: "Invalid date. Use YYYY-MM-DD." });
    }

    const exists = await Computer.exists({ _id: computer });
    if (!exists) {
      return res.status(404).json({ message: "Computer not found." });
    }

    const bookings = await Booking.find({
      computer,
      bookingDate: parsed.dateObj,
      status: "booked",
    }).select("startTime");

    res.json({
      computer,
      date,
      takenSlots: bookings.map((b) => b.startTime).sort(),
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// Create a booking (any signed-in user). One hourly slot per booking.
// Identity is forced from the token; Computer.status is never changed here.
router.post("/", authMiddleware, async (req, res) => {
  try {
    const { computer, bookingDate, startTime } = req.body || {};

    if (!computer || !mongoose.Types.ObjectId.isValid(computer)) {
      return res.status(400).json({ message: "Invalid computer id." });
    }

    const pc = await Computer.findById(computer);
    if (!pc) {
      return res.status(404).json({ message: "Computer not found." });
    }
    if (pc.status === "maintenance") {
      return res.status(409).json({ message: "This computer is in maintenance and cannot be booked." });
    }

    const parsedDate = parseBookingDate(bookingDate);
    if (!parsedDate) {
      return res.status(400).json({ message: "Invalid booking date. Use YYYY-MM-DD." });
    }
    if (bookingDate < todayString()) {
      return res.status(400).json({ message: "Booking date cannot be in the past." });
    }

    const slot = parseSlot(startTime);
    if (!slot) {
      return res.status(400).json({ message: "Invalid time slot. Choose an hourly slot between 09:00 and 18:00." });
    }

    // For today, the slot must not already have passed (server local time).
    if (bookingDate === todayString()) {
      const { y, m, d } = parsedDate.parts;
      const slotStart = new Date(y, m - 1, d, slot.hour, 0, 0, 0);
      if (slotStart <= new Date()) {
        return res.status(400).json({ message: "This time slot has already passed." });
      }
    }

    // Overlap prevention (authoritative, server-side): any active booking
    // for this computer on this date whose interval intersects the slot.
    const sameDay = await Booking.find({
      computer,
      bookingDate: parsedDate.dateObj,
      status: "booked",
    }).select("startTime endTime");
    const conflict = sameDay.some((b) =>
      slotsOverlap(slot.startTime, slot.endTime, b.startTime, b.endTime)
    );
    if (conflict) {
      return res.status(409).json({ message: "This slot is already booked. Please choose another time." });
    }

    const booking = await Booking.create({
      studentName: req.user.email.split("@")[0],
      studentEmail: req.user.email,
      computer,
      bookingDate: parsedDate.dateObj,
      startTime: slot.startTime,
      endTime: slot.endTime,
      status: "booked",
    });

    res.status(201).json(await booking.populate("computer"));
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// Cancel a booking (owner or admin). Soft-cancel: frees the slot.
router.delete("/:id", authMiddleware, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ message: "Booking not found." });
    }

    const booking = await Booking.findById(req.params.id);
    if (!booking) {
      return res.status(404).json({ message: "Booking not found." });
    }

    const isOwner = booking.studentEmail === req.user.email;
    if (!isOwner && req.user.role !== "admin") {
      return res.status(403).json({ message: "You can only cancel your own bookings." });
    }

    if (booking.status === "cancelled") {
      return res.status(409).json({ message: "This booking is already cancelled." });
    }

    booking.status = "cancelled";
    await booking.save();

    res.json(await booking.populate("computer"));
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

module.exports = router;
