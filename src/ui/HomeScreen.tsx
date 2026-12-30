"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";

const KEY = "masar.full";

/**
 * Masar opened from a phone's home screen starts on the follow-up list, also after signing in,
 * which lands on the map. Asking for the whole of Masar from the app is remembered until it is closed.
 */
export function HomeScreen() {
  const pathname = usePathname();
  const router = useRouter();
  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
    if (!standalone) return;
    if (new URLSearchParams(window.location.search).has("full")) sessionStorage.setItem(KEY, "1");
    if (pathname === "/" && !sessionStorage.getItem(KEY)) router.replace("/app");
  }, [pathname, router]);
  return null;
}
