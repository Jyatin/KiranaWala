"use strict";

const express = require("express");
const router = express.Router();
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const Order = require("../models/order");
const User = require("../models/user");
const Store = require("../models/store");
const Delivery = require("../models/delivery");
const crypto = require("crypto");
const { getJwtSecret, JWT_EXPIRES_IN } = require("../config/jwt");
const { authenticateToken, requireRole } = require("../middleware/authMiddleware");

// POST /api/delivery/login - Authenticate onboarded delivery partner (no public registration)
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
    const user = await User.findOne({
      email: normalizedEmail,
      role: "delivery-partner",
    });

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

// Timing-safe OTP comparison handling length mismatches without throwing
function verifyOtpTimingSafe(actualOtp, providedOtp) {
  if (!actualOtp || !providedOtp) return false;
  const actualStr = String(actualOtp).trim();
  const providedStr = String(providedOtp).trim();
  const actualBuf = Buffer.from(actualStr, "utf8");
  const providedBuf = Buffer.from(providedStr, "utf8");
  if (actualBuf.length !== providedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(actualBuf, providedBuf);
}

// Allowed delivery state progression
const VALID_DELIVERY_TRANSITIONS = {
  ready: ["assigned"],
  assigned: ["picked_up", "cancelled"],
  picked_up: ["out_for_delivery", "cancelled"],
  out_for_delivery: ["delivered", "cancelled"],
  delivered: [],
  cancelled: [],
};

// GET /api/delivery/orders - List orders assigned to logged-in runner
router.get(
  "/orders",
  authenticateToken,
  requireRole("delivery-partner", "admin"),
  async (req, res) => {
    try {
      const runnerId = req.user.id || req.user.userId;
      const { status } = req.query;

      const filter = { deliveryPartner: runnerId };
      if (status) {
        filter.status = status;
      }

      const orders = await Order.find(filter)
        .sort({ updatedAt: -1 })
        .populate("store", "name category location address")
        .populate("customer", "username phone");

      res.json({
        success: true,
        count: orders.length,
        orders,
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }
);

// GET /api/delivery/available - List orders ready for runner pickup in area
router.get(
  "/available",
  authenticateToken,
  requireRole("delivery-partner", "admin"),
  async (req, res) => {
    try {
      const availableOrders = await Order.find({
        status: "ready",
        deliveryPartner: null,
      })
        .sort({ createdAt: 1 })
        .populate("store", "name category location address")
        .populate("customer", "username phone");

      res.json({
        success: true,
        count: availableOrders.length,
        orders: availableOrders,
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }
);

// PATCH /api/delivery/orders/:id/claim - Claim/Accept an available order
router.patch(
  "/orders/:id/claim",
  authenticateToken,
  requireRole("delivery-partner", "admin"),
  async (req, res) => {
    try {
      const { id } = req.params;
      const runnerId = req.user.id || req.user.userId;

      if (!id || !mongoose.Types.ObjectId.isValid(id)) {
        return res.status(400).json({ success: false, message: "Invalid order ID" });
      }

      const runner = await User.findById(runnerId).select("username phone");

      const order = await Order.findOneAndUpdate(
        { _id: id, status: "ready", deliveryPartner: null },
        {
          $set: {
            deliveryPartner: runnerId,
            status: "assigned",
            deliveryEtaMinutes: 20,
          },
          $push: {
            timeline: {
              status: "assigned",
              note: `Assigned to delivery partner ${runner ? runner.username : "Runner"}`,
              timestamp: new Date(),
            },
          },
        },
        { new: true }
      )
        .populate("store", "name location address")
        .populate("customer", "username phone");

      if (!order) {
        return res.status(400).json({
          success: false,
          message: "Order is no longer available to claim (already assigned or not ready)",
        });
      }

      // Upsert delivery tracking model
      await Delivery.findOneAndUpdate(
        { order: order._id },
        {
          order: order._id,
          runner: runnerId,
          store: order.store._id,
          customer: order.customer._id,
          status: "assigned",
          pickupAddress: order.store.name,
          dropoffAddress: order.deliveryAddress.address,
          earnings: 45, // ₹45 base delivery fee per drop
          timeline: [
            {
              status: "assigned",
              note: "Runner accepted delivery task",
              timestamp: new Date(),
            },
          ],
        },
        { upsert: true }
      );

      res.json({
        success: true,
        message: "Delivery order claimed successfully",
        order,
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }
);

// PATCH /api/delivery/orders/:id/status - Runner/Merchant status transition
router.patch(
  "/orders/:id/status",
  authenticateToken,
  requireRole("delivery-partner", "admin", "store-owner"),
  async (req, res) => {
    try {
      const { id } = req.params;
      const { status, otp } = req.body;
      const userId = req.user.id || req.user.userId;
      const userRole = req.user.role;

      if (!id || !mongoose.Types.ObjectId.isValid(id)) {
        return res.status(400).json({ success: false, message: "Invalid order ID" });
      }

      // Enforce ownership strictly inside the database query
      const orderFilter = { _id: id };

      if (userRole === "store-owner") {
        const store = await Store.findOne({ owner: userId });
        if (!store) {
          return res.status(404).json({ success: false, message: "Order not found" });
        }
        orderFilter.store = store._id;
      } else if (userRole === "delivery-partner") {
        orderFilter.deliveryPartner = userId;
      } else if (userRole === "admin") {
        // Platform admin can transition any order
      } else {
        return res.status(404).json({ success: false, message: "Order not found" });
      }

      const order = await Order.findOne(orderFilter).select("+deliveryOtp");
      if (!order) {
        return res.status(404).json({ success: false, message: "Order not found" });
      }

      const currentStatus = order.status;
      const allowedNext = VALID_DELIVERY_TRANSITIONS[currentStatus] || [];

      if (!allowedNext.includes(status)) {
        return res.status(400).json({
          success: false,
          message: `Invalid state transition from '${currentStatus}' to '${status}'. Allowed: [${allowedNext.join(", ")}]`,
        });
      }

      // If transitioning to delivered, verify delivery OTP with rate limiting & constant-time check
      if (status === "delivered") {
        if (!order.deliveryOtp) {
          return res.status(400).json({
            success: false,
            message: "Order cannot be marked delivered without a valid delivery OTP configuration",
          });
        }

        // Check lockout status (15-minute cooldown after 5 failed attempts)
        const OTP_LOCKOUT_MS = 15 * 60 * 1000; // 15-minute cooldown
        if (order.otpLockedUntil && new Date(order.otpLockedUntil) > new Date()) {
          return res.status(429).json({
            success: false,
            message: "Too many failed OTP attempts. Order verification is locked for 15 minutes.",
          });
        }
        if (order.otpAttempts >= 5 && (!order.otpLockedUntil || new Date(order.otpLockedUntil) > new Date())) {
          return res.status(429).json({
            success: false,
            message: "Too many failed OTP attempts. Order verification is locked for 15 minutes.",
          });
        }

        // OTP is strictly required whenever order.deliveryOtp exists
        if (!otp) {
          const updated = await Order.findOneAndUpdate(
            { _id: order._id },
            { $inc: { otpAttempts: 1 } },
            { new: true }
          );
          if (updated && updated.otpAttempts >= 5) {
            await Order.updateOne(
              { _id: order._id },
              { $set: { otpLockedUntil: new Date(Date.now() + OTP_LOCKOUT_MS) } }
            );
          }
          return res.status(400).json({
            success: false,
            message: "Delivery OTP is required to mark order as delivered",
          });
        }

        const isValidOtp = verifyOtpTimingSafe(order.deliveryOtp, otp);
        if (!isValidOtp) {
          const updated = await Order.findOneAndUpdate(
            { _id: order._id },
            { $inc: { otpAttempts: 1 } },
            { new: true }
          );
          if (updated && updated.otpAttempts >= 5) {
            await Order.updateOne(
              { _id: order._id },
              { $set: { otpLockedUntil: new Date(Date.now() + OTP_LOCKOUT_MS) } }
            );
            return res.status(429).json({
              success: false,
              message: "Too many failed OTP attempts. Order verification is locked for 15 minutes.",
            });
          }
          return res.status(400).json({
            success: false,
            message: "Invalid Delivery OTP provided by customer",
          });
        }

        // Correct OTP: reset failed attempts
        order.otpAttempts = 0;
        order.otpLockedUntil = null;
      }

      order.status = status;
      order.timeline = order.timeline || [];
      order.timeline.push({
        status,
        note: `Status updated to ${status} by delivery partner`,
        timestamp: new Date(),
      });

      if (status === "delivered") {
        order.deliveredAt = new Date();
      }

      await order.save();

      // Update Delivery model
      await Delivery.findOneAndUpdate(
        { order: order._id },
        {
          status,
          ...(status === "delivered" ? { completedAt: new Date() } : {}),
          $push: {
            timeline: {
              status,
              note: `Delivery status updated to ${status}`,
              timestamp: new Date(),
            },
          },
        }
      );

      res.json({
        success: true,
        message: `Order status updated to ${status}`,
        order,
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }
);

// GET /api/delivery/orders/:id/track - Authenticated, Role-Scoped Tracking Timeline
router.get("/orders/:id/track", authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.id || req.user.userId;
    const userRole = req.user.role;

    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid order ID" });
    }

    // Enforce ownership strictly inside the database query
    const orderFilter = { _id: id };

    if (userRole === "customer") {
      orderFilter.customer = userId;
    } else if (userRole === "store-owner") {
      const store = await Store.findOne({ owner: userId });
      if (!store) {
        return res.status(404).json({ success: false, message: "Order not found" });
      }
      orderFilter.store = store._id;
    } else if (userRole === "delivery-partner") {
      orderFilter.deliveryPartner = userId;
    } else if (userRole === "admin") {
      // Platform administrator can query any order by ID
    } else {
      orderFilter.customer = userId;
    }

    const order = await Order.findOne(orderFilter)
      .select("+deliveryOtp")
      .populate("store", "name category location address rating phone")
      .populate("deliveryPartner", "username phone");

    if (!order) {
      // Return 404 for unauthorized or non-existent orders to prevent ID enumeration
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    // Progression state steps
    const stages = [
      { key: "placed", label: "Order Placed", done: true },
      {
        key: "confirmed",
        label: "Store Confirmed",
        done: ["confirmed", "packing", "ready", "assigned", "picked_up", "out_for_delivery", "delivered"].includes(order.status),
      },
      {
        key: "packing",
        label: "Store Packing",
        done: ["packing", "ready", "assigned", "picked_up", "out_for_delivery", "delivered"].includes(order.status),
      },
      {
        key: "picked_up",
        label: "Runner Picked Up",
        done: ["picked_up", "out_for_delivery", "delivered"].includes(order.status),
      },
      {
        key: "out_for_delivery",
        label: "Out for Delivery",
        done: ["out_for_delivery", "delivered"].includes(order.status),
      },
      {
        key: "delivered",
        label: "Delivered",
        done: order.status === "delivered",
      },
    ];

    /**
     * Data visibility and PII access matrix for order tracking:
     * - Customer (Buyer): Receives store info, runner info (name, phone, rating, vehicle),
     *   order stages, timeline, deliveryEtaMinutes, and `deliveryOtp` (for verification at delivery).
     * - Store Owner (Merchant): Receives store info, runner info, order stages, timeline,
     *   deliveryEtaMinutes. `deliveryOtp` is STRIPPED (only customer must possess OTP).
     * - Delivery Partner (Runner): Receives store info, runner info, order stages, timeline,
     *   deliveryEtaMinutes. `deliveryOtp` is STRIPPED (must collect verbally from customer).
     * - Admin: Operational tracking timeline. `deliveryOtp` is STRIPPED.
     */
    const isOwningCustomer =
      (userRole === "customer" || userRole === "buyer") &&
      Boolean(order.customer && order.customer.toString() === userId.toString());

    res.json({
      success: true,
      orderId: order._id,
      currentStatus: order.status,
      stages,
      etaMinutes: order.deliveryEtaMinutes || 18,
      ...(isOwningCustomer && { deliveryOtp: order.deliveryOtp }),
      store: order.store,
      runner: order.deliveryPartner
        ? {
            name: order.deliveryPartner.username,
            phone: order.deliveryPartner.phone || "+91 98765 43210",
            rating: 4.8,
            vehicle: "Electric Scooter",
          }
        : null,
      timeline: order.timeline || [],
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/delivery/earnings - Runner metrics
router.get(
  "/earnings",
  authenticateToken,
  requireRole("delivery-partner"),
  async (req, res) => {
    try {
      const runnerId = req.user.id || req.user.userId;

      const completedDeliveries = await Order.countDocuments({
        deliveryPartner: runnerId,
        status: "delivered",
      });

      const activeDeliveries = await Order.countDocuments({
        deliveryPartner: runnerId,
        status: { $in: ["assigned", "picked_up", "out_for_delivery"] },
      });

      const totalEarnings = completedDeliveries * 45; // ₹45 per delivery

      res.json({
        success: true,
        stats: {
          completedDeliveries,
          activeDeliveries,
          baseRate: 45,
          totalEarnings,
          todayEarnings: completedDeliveries > 0 ? Math.min(totalEarnings, 180) : 0,
          rating: 4.85,
        },
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }
);

module.exports = router;
