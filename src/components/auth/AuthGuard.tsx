"use client";

import { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import {
  getStoredAuth,
  getDashboardPathForRole,
  isAdmin,
  isCustomer,
  isDeliveryPartner,
  isMerchant,
} from "@/lib/auth";

interface AuthGuardProps {
  children: React.ReactNode;
  requiredRole: "customer" | "merchant" | "delivery-partner" | "admin";
}

export function AuthGuard({ children, requiredRole }: AuthGuardProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [isAuthorized, setIsAuthorized] = useState<boolean | null>(null);

  useEffect(() => {
    const { token, role } = getStoredAuth();

    // 1. Unauthenticated user
    if (!token || !role) {
      setIsAuthorized(false);
      const loginTarget =
        requiredRole === "merchant"
          ? "/store-owner/login"
          : requiredRole === "delivery-partner"
          ? "/delivery/login"
          : requiredRole === "admin"
          ? "/admin/login"
          : "/customer/login";
      router.replace(loginTarget);
      return;
    }

    const roleMatches =
      (requiredRole === "customer" && isCustomer(role)) ||
      (requiredRole === "merchant" && isMerchant(role)) ||
      (requiredRole === "delivery-partner" && isDeliveryPartner(role)) ||
      (requiredRole === "admin" && isAdmin(role));

    if (!roleMatches) {
      setIsAuthorized(false);
      router.replace(getDashboardPathForRole(role));
      return;
    }

    setIsAuthorized(true);
  }, [pathname, requiredRole, router]);

  // Loading state prevents flashing unauthorized UI before redirect
  if (isAuthorized !== true) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#FAF8F5] text-[#0B051D]">
        <div className="flex flex-col items-center gap-4">
          <div className="h-10 w-10 animate-spin rounded-full border-3 border-[#E2E2E7] border-t-[#0B051D]" />
          <p className="text-sm font-semibold text-[#504F5F] tracking-wide">
            Verifying secure session...
          </p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
