import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const token = request.cookies.get("kw_token")?.value;
  const role = request.cookies.get("kw_role")?.value;

  const isCustomerRole = role === "customer";
  const isMerchantRole = role === "store-owner" || role === "merchant";
  const isDeliveryRole = role === "delivery-partner";
  const isAdminRole = role === "admin";
  const isAuthenticated = Boolean(token && role);

  const dashboardForRole = () => {
    if (isCustomerRole) return "/shop";
    if (isMerchantRole) return "/merchant/dashboard";
    if (isDeliveryRole) return "/delivery/dashboard";
    if (isAdminRole) return "/admin/dashboard";
    return "/customer/login";
  };

  // 1. Unified /login redirect
  if (pathname === "/login") {
    if (isAuthenticated) {
      return NextResponse.redirect(new URL(dashboardForRole(), request.url));
    }
    return NextResponse.redirect(new URL("/customer/login", request.url));
  }

  // 2. Login & Register pages when already authenticated
  if (
    pathname === "/customer/login" ||
    pathname === "/customer/register" ||
    pathname === "/store-owner/login" ||
    pathname === "/store-owner/register" ||
    pathname === "/merchant/login" ||
    pathname === "/merchant/register" ||
    pathname === "/delivery/login" ||
    pathname === "/admin/login"
  ) {
    if (isAuthenticated) {
      return NextResponse.redirect(new URL(dashboardForRole(), request.url));
    }
    return NextResponse.next();
  }

  // 3. Admin-only routes: /admin/* (except /admin/login)
  if (pathname.startsWith("/admin")) {
    if (!isAuthenticated) {
      return NextResponse.redirect(new URL("/admin/login", request.url));
    }
    if (!isAdminRole) {
      return NextResponse.redirect(new URL(dashboardForRole(), request.url));
    }
    return NextResponse.next();
  }

  // 4. Delivery-partner-only routes: /delivery/* (except /delivery/login)
  if (pathname.startsWith("/delivery")) {
    if (!isAuthenticated) {
      return NextResponse.redirect(new URL("/delivery/login", request.url));
    }
    if (!isDeliveryRole) {
      return NextResponse.redirect(new URL(dashboardForRole(), request.url));
    }
    return NextResponse.next();
  }

  // 5. Merchant-only routes: /merchant/*, /store-owner/dashboard
  const isMerchantPath =
    pathname.startsWith("/merchant") ||
    pathname.startsWith("/store-owner/dashboard");

  if (isMerchantPath) {
    if (!isAuthenticated) {
      return NextResponse.redirect(new URL("/store-owner/login", request.url));
    }
    if (!isMerchantRole) {
      return NextResponse.redirect(new URL(dashboardForRole(), request.url));
    }
    return NextResponse.next();
  }

  // 6. Customer-only protected routes
  const isCustomerPath =
    pathname === "/shop" ||
    pathname.startsWith("/customer/dashboard") ||
    pathname.startsWith("/customer/orders") ||
    pathname.startsWith("/customer/products") ||
    pathname === "/cart" ||
    pathname === "/orders" ||
    pathname === "/profile";

  if (isCustomerPath) {
    if (!isAuthenticated) {
      return NextResponse.redirect(new URL("/customer/login", request.url));
    }
    if (!isCustomerRole) {
      return NextResponse.redirect(new URL(dashboardForRole(), request.url));
    }
    return NextResponse.next();
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/login",
    "/shop",
    "/cart",
    "/orders",
    "/profile",
    "/customer/:path*",
    "/merchant/:path*",
    "/store-owner/:path*",
    "/delivery/:path*",
    "/admin/:path*",
  ],
};
