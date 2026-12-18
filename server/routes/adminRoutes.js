"use strict";

const express = require("express");
const router = express.Router();
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const User = require("../models/user");
const Store = require("../models/store");
const Order = require("../models/order");
const { getJwtSecret, JWT_EXPIRES_IN } = require("../config/jwt");
const { authenticateToken, requireAdmin } = require("../middleware/authMiddleware");

// POST /api/admin/login - Authenticate platform administrator (no public registration)
router.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body || {};

    if (
      typeof email !== "string" ||
      typeof password !== "string" ||
      !email.trim() ||
      !password
    ) {
      return res.status(400).json({ message: "Email and password are required" });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail, role: "admin" });

    if (!user || !user.isActive) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    const validPassword = await bcrypt.compare(password, user.password);
    if (!validPassword) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    const secret = getJwtSecret();
    const token = jwt.sign(
      { userId: user._id, id: user._id, role: user.role, email: user.email },
      secret,
      { expiresIn: JWT_EXPIRES_IN }
    );

    res.json({
      token,
      role: user.role,
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
        role: user.role,
      },
    });
  } catch (error) {
    res.status(500).json({ message: "Internal server error" });
  }
});

// GET /api/admin/me - Verify authenticated admin session
router.get("/me", authenticateToken, requireAdmin, async (req, res) => {
  try {
    const userId = req.user.id || req.user.userId;
    const user = await User.findById(userId).select("username email role isActive createdAt");
    if (!user) {
      return res.status(404).json({ message: "Admin user not found" });
    }
    res.json({ success: true, user });
  } catch (error) {
    res.status(500).json({ message: "Internal server error" });
  }
});

// GET /api/admin/overview - Platform operational metrics (admin only)
router.get("/overview", authenticateToken, requireAdmin, async (req, res) => {
  try {
    const [
      totalStores,
      totalOrders,
      customerCount,
      merchantCount,
      deliveryPartnerCount,
      adminCount,
    ] = await Promise.all([
      Store.countDocuments({}),
      Order.countDocuments({}),
      User.countDocuments({ role: "customer" }),
      User.countDocuments({ role: "store-owner" }),
      User.countDocuments({ role: "delivery-partner" }),
      User.countDocuments({ role: "admin" }),
    ]);

    res.json({
      success: true,
      overview: {
        totalStores,
        totalOrders,
        usersByRole: {
          customer: customerCount,
          storeOwner: merchantCount,
          deliveryPartner: deliveryPartnerCount,
          admin: adminCount,
        },
      },
    });
  } catch (error) {
    res.status(500).json({ message: "Internal server error" });
  }
});

module.exports = router;
