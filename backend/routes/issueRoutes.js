const express = require("express");
const mongoose = require("mongoose");
const Issue = require("../models/Issue");
const authMiddleware = require("../middleware/authMiddleware");
const adminMiddleware = require("../middleware/adminMiddleware");

const ISSUE_STATUSES = ["reported", "in-progress", "resolved"];

const router = express.Router();

// Get all reported issues (admin only)
router.get("/", authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const issues = await Issue.find().populate("computer");
    res.json(issues);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// Report a new issue (any signed-in user)
router.post("/", authMiddleware, async (req, res) => {
  try {
    const issue = await Issue.create(req.body);
    res.status(201).json(issue);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});

// Update an issue's status (admin only): reported -> in-progress -> resolved
router.patch("/:id", authMiddleware, adminMiddleware, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ message: "Issue not found." });
    }

    const { status } = req.body || {};
    if (!ISSUE_STATUSES.includes(status)) {
      return res.status(400).json({
        message: `Invalid status. Use one of: ${ISSUE_STATUSES.join(", ")}.`,
      });
    }

    const issue = await Issue.findByIdAndUpdate(
      req.params.id,
      { status },
      { new: true, runValidators: true }
    ).populate("computer");

    if (!issue) {
      return res.status(404).json({ message: "Issue not found." });
    }

    res.json(issue);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

module.exports = router;