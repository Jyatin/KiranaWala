"use client";

import { useEffect, useState } from "react";
import { Shield, LogOut } from "lucide-react";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { clearStoredAuth, getStoredAuth } from "@/lib/auth";

interface AdminOverview {
  totalStores: number;
  totalOrders: number;
  usersByRole: {
    customer: number;
    storeOwner: number;
    deliveryPartner: number;
    admin: number;
  };
}

function AdminDashboardContent() {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const { token } = getStoredAuth();
    if (!token) return;

    fetch("/api/admin/overview", {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || "Failed to load admin overview");
        setOverview(data.overview);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Error loading overview");
      });
  }, []);

  const handleLogout = () => {
    clearStoredAuth();
    window.location.href = "/admin/login";
  };

  return (
    <main className="min-h-screen bg-[#FAF8F5] py-10 text-[#0B051D]">
      <div className="kw-container max-w-4xl mx-auto space-y-6">
        <div className="flex items-center justify-between rounded-3xl bg-white border border-[#E8E2D9] p-6">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#0B051D] text-white">
              <Shield className="h-5 w-5 text-[#FFA8CD]" />
            </div>
            <div>
              <h1 className="font-display text-xl font-black">Platform Admin Console</h1>
              <p className="text-xs text-[#504F5F]">Role-protected marketplace operations overview.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#0B051D] text-white px-4 py-2 text-xs font-bold cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign out</span>
          </button>
        </div>

        {error && (
          <div className="rounded-2xl bg-[#FFF1F2] border border-[#F43F5E]/30 p-4 text-xs font-semibold text-[#E11D48]">
            {error}
          </div>
        )}

        {overview && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
            <div className="rounded-2xl bg-white border border-[#E8E2D9] p-5">
              <div className="text-xs text-[#504F5F]">Total Stores</div>
              <div className="font-display text-2xl font-black mt-1">{overview.totalStores}</div>
            </div>
            <div className="rounded-2xl bg-white border border-[#E8E2D9] p-5">
              <div className="text-xs text-[#504F5F]">Total Orders</div>
              <div className="font-display text-2xl font-black mt-1">{overview.totalOrders}</div>
            </div>
            <div className="rounded-2xl bg-white border border-[#E8E2D9] p-5">
              <div className="text-xs text-[#504F5F]">Customers</div>
              <div className="font-display text-2xl font-black mt-1">{overview.usersByRole.customer}</div>
            </div>
            <div className="rounded-2xl bg-white border border-[#E8E2D9] p-5">
              <div className="text-xs text-[#504F5F]">Store Owners</div>
              <div className="font-display text-2xl font-black mt-1">{overview.usersByRole.storeOwner}</div>
            </div>
            <div className="rounded-2xl bg-white border border-[#E8E2D9] p-5">
              <div className="text-xs text-[#504F5F]">Delivery Partners</div>
              <div className="font-display text-2xl font-black mt-1">{overview.usersByRole.deliveryPartner}</div>
            </div>
            <div className="rounded-2xl bg-white border border-[#E8E2D9] p-5">
              <div className="text-xs text-[#504F5F]">Admins</div>
              <div className="font-display text-2xl font-black mt-1">{overview.usersByRole.admin}</div>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}

export default function AdminDashboardPage() {
  return (
    <AuthGuard requiredRole="admin">
      <AdminDashboardContent />
    </AuthGuard>
  );
}
