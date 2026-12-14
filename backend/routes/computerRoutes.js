
const express = require("express");
const mongoose = require("mongoose");
const Computer = require("../models/Computer");
const authMiddleware = require("../middleware/authMiddleware");
const adminMiddleware = require("../middleware/adminMiddleware");

const router = express.Router();

// Viewing the inventory requires any signed-in user (student or admin);
// creating, editing and deleting computers is admin-only.
router.get("/", authMiddleware, async (req, res) => {
  try {
    const computers = await Computer.find().sort({ createdAt: -1 });
    res.status(200).json(computers);
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch computers" });
  }
});

// POST: Add a computer (admin only)
router.post("/", authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { computerNumber, labName } = req.body;

    if (!computerNumber?.trim() || !labName?.trim()) {
      return res.status(400).json({
        message: "Computer number and lab name are required",
      });
    }

    const existing = await Computer.findOne({
      computerNumber: computerNumber.trim(),
    });

    if (existing) {
      return res.status(409).json({
        message: "Computer number already exists",
      });
    }

    const computer = await Computer.create({
      computerNumber: computerNumber.trim(),
      labName: labName.trim(),
    });

    res.status(201).json(computer);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// PUT: Update a computer (admin only)
router.put("/:id", authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { computerNumber, labName, status } = req.body;

    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid computer ID" });
    }

    const updates = {};

    if (computerNumber !== undefined) {
      if (!computerNumber.trim()) {
        return res.status(400).json({ message: "Computer number is required" });
      }
      updates.computerNumber = computerNumber.trim();
    }

    if (labName !== undefined) {
      if (!labName.trim()) {
        return res.status(400).json({ message: "Lab name is required" });
      }
      updates.labName = labName.trim();
    }

    if (status !== undefined) {
      if (!["available", "booked", "maintenance"].includes(status)) {
        return res.status(400).json({ message: "Invalid computer status" });
      }
      updates.status = status;
    }

    if (updates.computerNumber) {
      const duplicate = await Computer.findOne({
        computerNumber: updates.computerNumber,
        _id: { $ne: req.params.id },
      });

      if (duplicate) {
        return res.status(409).json({
          message: "Computer number already exists",
        });
      }
    }

    const computer = await Computer.findByIdAndUpdate(
      req.params.id,
      updates,
      { new: true, runValidators: true }
    );

    if (!computer) {
      return res.status(404).json({ message: "Computer not found" });
    }

    res.json(computer);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// DELETE: Remove a computer (admin only)
router.delete("/:id", authMiddleware, adminMiddleware, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid computer ID" });
    }

    const computer = await Computer.findByIdAndDelete(req.params.id);

    if (!computer) {
      return res.status(404).json({ message: "Computer not found" });
    }

    res.json({ message: "Computer deleted successfully" });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

module.exports = router;
