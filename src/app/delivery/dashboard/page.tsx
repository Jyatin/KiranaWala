"use client";

import { useEffect, useState, useCallback } from "react";
import { Truck, LogOut, PackageCheck, RefreshCw } from "lucide-react";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { clearStoredAuth, getStoredAuth } from "@/lib/auth";

interface DeliveryOrder {
  _id: string;
  status: string;
  total: number;
  store?: { name?: string };
  deliveryAddress?: { fullName?: string; address?: string };
}

function DeliveryDashboardContent() {
  const [availableOrders, setAvailableOrders] = useState<DeliveryOrder[]>([]);
  const [assignedOrders, setAssignedOrders] = useState<DeliveryOrder[]>([]);
  const [otpInputs, setOtpInputs] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadOrders = useCallback(async () => {
    const { token } = getStoredAuth();
    if (!token) return;
    setLoading(true);
    try {
      const [availRes, mineRes] = await Promise.all([
        fetch("/api/delivery/available", { headers: { Authorization: `Bearer ${token}` } }),
        fetch("/api/delivery/orders", { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      const availData = await availRes.json();
      const mineData = await mineRes.json();
      setAvailableOrders(availData.orders || []);
      setAssignedOrders(mineData.orders || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  const handleClaim = async (orderId: string) => {
    const { token } = getStoredAuth();
    if (!token) return;
    setMessage(null);
    const res = await fetch(`/api/delivery/orders/${orderId}/claim`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json();
    setMessage(data.message || (res.ok ? "Order claimed" : "Could not claim order"));
    await loadOrders();
  };

  const handleStatusUpdate = async (orderId: string, status: string) => {
    const { token } = getStoredAuth();
    if (!token) return;
    setMessage(null);
    const res = await fetch(`/api/delivery/orders/${orderId}/status`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        status,
        ...(status === "delivered" ? { otp: otpInputs[orderId] || "" } : {}),
      }),
    });
    const data = await res.json();
    setMessage(data.message || (res.ok ? `Updated to ${status}` : "Status update failed"));
    await loadOrders();
  };

  const handleLogout = () => {
    clearStoredAuth();
    window.location.href = "/delivery/login";
  };

  return (
    <main className="min-h-screen bg-[#FAF8F5] py-10 text-[#0B051D]">
      <div className="kw-container max-w-4xl mx-auto space-y-6">
        <div className="flex items-center justify-between rounded-3xl bg-white border border-[#E8E2D9] p-6">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#0B051D] text-white">
              <Truck className="h-5 w-5 text-[#FFA8CD]" />
            </div>
            <div>
              <h1 className="font-display text-xl font-black">Delivery Partner Dispatch</h1>
              <p className="text-xs text-[#504F5F]">Claim ready orders and verify customer OTPs at doorstep.</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadOrders}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#E8E2D9] px-3.5 py-2 text-xs font-bold hover:bg-[#F3F3F5] cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#0B051D] text-white px-4 py-2 text-xs font-bold cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign out</span>
            </button>
          </div>
        </div>

        {message && (
          <div className="rounded-2xl bg-white border border-[#E8E2D9] px-4 py-3 text-xs font-semibold">
            {message}
          </div>
        )}

        <section className="rounded-3xl bg-white border border-[#E8E2D9] p-6 space-y-4">
          <h2 className="font-display text-lg font-bold">Ready for Pickup ({availableOrders.length})</h2>
          {loading ? (
            <p className="text-xs text-[#504F5F]">Loading dispatch queue...</p>
          ) : availableOrders.length === 0 ? (
            <p className="text-xs text-[#504F5F]">No ready orders waiting for pickup right now.</p>
          ) : (
            <div className="space-y-3">
              {availableOrders.map((order) => (
                <div
                  key={order._id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-[#E8E2D9] p-4"
                >
                  <div className="space-y-0.5 text-xs">
                    <div className="font-bold">{order.store?.name || "Kirana Store"}</div>
                    <div className="text-[#504F5F]">
                      Dropoff: {order.deliveryAddress?.address || "Customer address"} · ₹{order.total}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleClaim(order._id)}
                    className="rounded-full bg-[#0B051D] text-white px-4 py-2 text-xs font-bold cursor-pointer"
                  >
                    Claim Delivery
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-3xl bg-white border border-[#E8E2D9] p-6 space-y-4">
          <h2 className="font-display text-lg font-bold flex items-center gap-2">
            <PackageCheck className="h-5 w-5" />
            <span>My Assigned Deliveries ({assignedOrders.length})</span>
          </h2>
          {assignedOrders.length === 0 ? (
            <p className="text-xs text-[#504F5F]">No assigned deliveries yet.</p>
          ) : (
            <div className="space-y-3">
              {assignedOrders.map((order) => (
                <div
                  key={order._id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-[#E8E2D9] p-4"
                >
                  <div className="space-y-0.5 text-xs">
                    <div className="font-bold">
                      {order.store?.name || "Store"} · <span className="uppercase">{order.status}</span>
                    </div>
                    <div className="text-[#504F5F]">
                      {order.deliveryAddress?.fullName} — {order.deliveryAddress?.address}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {order.status === "assigned" && (
                      <button
                        type="button"
                        onClick={() => handleStatusUpdate(order._id, "picked_up")}
                        className="rounded-full border border-[#0B051D] px-3 py-1.5 text-xs font-bold cursor-pointer"
                      >
                        Mark Picked Up
                      </button>
                    )}
                    {order.status === "picked_up" && (
                      <button
                        type="button"
                        onClick={() => handleStatusUpdate(order._id, "out_for_delivery")}
                        className="rounded-full border border-[#0B051D] px-3 py-1.5 text-xs font-bold cursor-pointer"
                      >
                        Out for Delivery
                      </button>
                    )}
                    {order.status === "out_for_delivery" && (
                      <>
                        <input
                          type="text"
                          maxLength={4}
                          placeholder="4-digit OTP"
                          value={otpInputs[order._id] || ""}
                          onChange={(e) =>
                            setOtpInputs((prev) => ({ ...prev, [order._id]: e.target.value }))
                          }
                          className="w-28 rounded-full border border-[#E8E2D9] px-3 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => handleStatusUpdate(order._id, "delivered")}
                          className="rounded-full bg-[#046234] text-white px-3.5 py-1.5 text-xs font-bold cursor-pointer"
                        >
                          Verify & Deliver
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

export default function DeliveryDashboardPage() {
  return (
    <AuthGuard requiredRole="delivery-partner">
      <DeliveryDashboardContent />
    </AuthGuard>
  );
}
