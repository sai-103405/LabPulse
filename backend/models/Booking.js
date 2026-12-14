const mongoose = require("mongoose");

const bookingSchema = new mongoose.Schema(
  {
    studentName: {
      type: String,
      required: true,
    },
    studentEmail: {
      type: String,
      required: true,
    },
    computer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Computer",
      required: true,
    },
    bookingDate: {
      type: Date,
      required: true,
    },
    startTime: {
      type: String,
      required: true,
    },
    endTime: {
      type: String,
      required: true,
    },
    status: {
      type: String,
      enum: ["booked", "cancelled"],
      default: "booked",
    },
  },
  { timestamps: true }
);

// Supports the overlap query (same computer + date + slot, active bookings).
bookingSchema.index({ computer: 1, bookingDate: 1, startTime: 1, status: 1 });

module.exports = mongoose.model("Booking", bookingSchema);