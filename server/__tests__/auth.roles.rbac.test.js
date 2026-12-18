"use strict";

const mongoose = require("mongoose");
const request = require("supertest");
const express = require("express");
const jwt = require("jsonwebtoken");

const User = require("../models/user");
const adminRoutes = require("../routes/adminRoutes");
const deliveryRoutes = require("../routes/deliveryRoutes");
const customerRoutes = require("../routes/customerRoutes");
const storeRoutes = require("../routes/storeRoutes");
const { getJwtSecret } = require("../config/jwt");

describe("Multi-Role Authentication & RBAC (Admin, Delivery Partner, Customer, Store Owner)", () => {
  let app;
  let adminUser;
  let deliveryUser;
  let customerUser;
  let merchantUser;

  beforeAll(async () => {
    process.env.NODE_ENV = "test";
    process.env.JWT_SECRET = "kiranawala_rbac_test_secret_32_chars!";

    const mongoUri =
      process.env.MONGO_URI ||
      "mongodb://127.0.0.1:27017/kiranawala_TEST_AUTH_RBAC";
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(mongoUri);
    }

    app = express();
    app.use(express.json());
    app.use("/api/admin", adminRoutes);
    app.use("/api/delivery", deliveryRoutes);
    app.use("/api/customer", customerRoutes);
    app.use("/api/store", storeRoutes);
  });

  afterAll(async () => {
    await User.deleteMany({
      email: {
        $in: [
          "rbac_admin@test.com",
          "rbac_runner@test.com",
          "rbac_customer@test.com",
          "rbac_merchant@test.com",
          "rbac_escalate@test.com",
        ],
      },
    });
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });

  beforeEach(async () => {
    await User.deleteMany({
      email: {
        $in: [
          "rbac_admin@test.com",
          "rbac_runner@test.com",
          "rbac_customer@test.com",
          "rbac_merchant@test.com",
          "rbac_escalate@test.com",
        ],
      },
    });

    adminUser = await User.create({
      username: `rbac_admin_${Date.now()}`,
      email: "rbac_admin@test.com",
      password: "AdminPassword123!",
      role: "admin",
    });

    deliveryUser = await User.create({
      username: `rbac_runner_${Date.now()}`,
      email: "rbac_runner@test.com",
      password: "RunnerPassword123!",
      role: "delivery-partner",
    });

    customerUser = await User.create({
      username: `rbac_cust_${Date.now()}`,
      email: "rbac_customer@test.com",
      password: "CustomerPassword123!",
      role: "customer",
    });

    merchantUser = await User.create({
      username: `rbac_merch_${Date.now()}`,
      email: "rbac_merchant@test.com",
      password: "MerchantPassword123!",
      role: "store-owner",
    });
  });

  test("1. Successful admin login returns valid JWT and role metadata", async () => {
    const res = await request(app).post("/api/admin/login").send({
      email: "rbac_admin@test.com",
      password: "AdminPassword123!",
    });

    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
    expect(res.body.role).toBe("admin");
    expect(res.body.user.email).toBe("rbac_admin@test.com");

    const decoded = jwt.verify(res.body.token, getJwtSecret());
    expect(decoded.role).toBe("admin");
    expect(decoded.id).toBe(adminUser._id.toString());
  });

  test("2. Invalid admin credentials return generic 401", async () => {
    const badPass = await request(app).post("/api/admin/login").send({
      email: "rbac_admin@test.com",
      password: "WrongPassword!",
    });
    expect(badPass.status).toBe(401);
    expect(badPass.body.message).toBe("Invalid email or password");

    const missingUser = await request(app).post("/api/admin/login").send({
      email: "nonexistent_admin@test.com",
      password: "AdminPassword123!",
    });
    expect(missingUser.status).toBe(401);
    expect(missingUser.body.message).toBe("Invalid email or password");
  });

  test("3. Customer cannot authenticate via POST /api/admin/login", async () => {
    const res = await request(app).post("/api/admin/login").send({
      email: "rbac_customer@test.com",
      password: "CustomerPassword123!",
    });

    expect(res.status).toBe(401);
    expect(res.body.token).toBeUndefined();
  });

  test("4. Successful delivery partner login returns valid JWT", async () => {
    const res = await request(app).post("/api/delivery/login").send({
      email: "rbac_runner@test.com",
      password: "RunnerPassword123!",
    });

    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
    expect(res.body.role).toBe("delivery-partner");
    expect(res.body.user.email).toBe("rbac_runner@test.com");
  });

  test("5. Customer cannot authenticate via POST /api/delivery/login", async () => {
    const res = await request(app).post("/api/delivery/login").send({
      email: "rbac_customer@test.com",
      password: "CustomerPassword123!",
    });

    expect(res.status).toBe(401);
    expect(res.body.token).toBeUndefined();
  });

  test("6. Unauthenticated requests to protected admin and delivery routes return 401", async () => {
    const adminRes = await request(app).get("/api/admin/overview");
    expect(adminRes.status).toBe(401);

    const deliveryRes = await request(app).get("/api/delivery/available");
    expect(deliveryRes.status).toBe(401);
  });

  test("7. Cross-role access is strictly blocked with 403", async () => {
    const runnerLogin = await request(app).post("/api/delivery/login").send({
      email: "rbac_runner@test.com",
      password: "RunnerPassword123!",
    });
    const runnerToken = runnerLogin.body.token;

    // Delivery partner cannot access admin, customer, or store-owner routes
    const runnerToAdmin = await request(app)
      .get("/api/admin/overview")
      .set("Authorization", `Bearer ${runnerToken}`);
    expect(runnerToAdmin.status).toBe(403);

    const runnerToCustomer = await request(app)
      .get("/api/customer/orders")
      .set("Authorization", `Bearer ${runnerToken}`);
    expect(runnerToCustomer.status).toBe(403);

    const runnerToStore = await request(app)
      .get("/api/store/orders")
      .set("Authorization", `Bearer ${runnerToken}`);
    expect(runnerToStore.status).toBe(403);

    // Customer cannot access admin or delivery routes
    const custLogin = await request(app).post("/api/customer/login").send({
      email: "rbac_customer@test.com",
      password: "CustomerPassword123!",
    });
    const custToken = custLogin.body.token;

    const custToAdmin = await request(app)
      .get("/api/admin/overview")
      .set("Authorization", `Bearer ${custToken}`);
    expect(custToAdmin.status).toBe(403);

    const custToDelivery = await request(app)
      .get("/api/delivery/available")
      .set("Authorization", `Bearer ${custToken}`);
    expect(custToDelivery.status).toBe(403);

    // Admin CAN access admin overview
    const adminLogin = await request(app).post("/api/admin/login").send({
      email: "rbac_admin@test.com",
      password: "AdminPassword123!",
    });
    const adminToOverview = await request(app)
      .get("/api/admin/overview")
      .set("Authorization", `Bearer ${adminLogin.body.token}`);
    expect(adminToOverview.status).toBe(200);
    expect(adminToOverview.body.success).toBe(true);
  });

  test("8. Expired or invalidly signed JWTs are rejected with 401", async () => {
    const expiredToken = jwt.sign(
      { id: adminUser._id.toString(), role: "admin" },
      getJwtSecret(),
      { expiresIn: "-10s" }
    );
    const expiredRes = await request(app)
      .get("/api/admin/me")
      .set("Authorization", `Bearer ${expiredToken}`);
    expect(expiredRes.status).toBe(401);

    const forgedToken = jwt.sign(
      { id: adminUser._id.toString(), role: "admin" },
      "wrong_signing_secret_completely_invalid!"
    );
    const forgedRes = await request(app)
      .get("/api/admin/me")
      .set("Authorization", `Bearer ${forgedToken}`);
    expect(forgedRes.status).toBe(401);
  });

  test("9. Role escalation via registration body or forged JWT claim is blocked", async () => {
    // Attempt to register with role: "admin" via customer registration
    const regRes = await request(app).post("/api/customer/register").send({
      username: `rbac_escalate_${Date.now()}`,
      email: "rbac_escalate@test.com",
      password: "Password123!",
      role: "admin",
    });
    expect(regRes.status).toBe(201);
    const created = await User.findOne({ email: "rbac_escalate@test.com" });
    expect(created.role).toBe("customer");

    // Attempt to access admin route using customer's DB id even if JWT claims role: "admin"
    const spoofedClaimToken = jwt.sign(
      { id: customerUser._id.toString(), role: "admin" },
      getJwtSecret(),
      { expiresIn: "1h" }
    );
    const spoofRes = await request(app)
      .get("/api/admin/overview")
      .set("Authorization", `Bearer ${spoofedClaimToken}`);
    expect(spoofRes.status).toBe(403);
  });
});
