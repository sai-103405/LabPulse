const mongoose = require("mongoose");

const computerSchema = new mongoose.Schema(
  {
    computerNumber: {
      type: String,
      required: true,
      unique: true,
    },
    labName: {
      type: String,
      required: true,
    },
    status: {
      type: String,
      enum: ["available", "booked", "maintenance"],
      default: "available",
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Computer", computerSchema);