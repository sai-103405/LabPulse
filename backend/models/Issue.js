const mongoose = require("mongoose");

const issueSchema = new mongoose.Schema(
  {
    computer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Computer",
      required: true,
    },
    reportedBy: {
      type: String,
      required: true,
    },
    description: {
      type: String,
      required: true,
    },
    status: {
      type: String,
      enum: ["reported", "in-progress", "resolved"],
      default: "reported",
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Issue", issueSchema);