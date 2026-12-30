import type { MetadataRoute } from "next";

/** What a phone needs to keep Masar on its home screen: it opens on the follow-up list, without the browser's bars. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "مسار",
    short_name: "مسار",
    description: "متابعة المعاملات",
    lang: "ar",
    dir: "rtl",
    id: "/app",
    start_url: "/app",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#eef0f3",
    theme_color: "#eef0f3",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
