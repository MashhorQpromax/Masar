/**
 * What a phone needs to keep the brokers' side on its home screen: it opens on the broker's own
 * requests, where they are asked to sign in when they are not, and stays inside that side. Nothing
 * is read here and nothing in it is anyone's.
 */
export function GET(): Response {
  return new Response(
    JSON.stringify({
      name: "مسار",
      short_name: "مسار",
      description: "معاملاتي",
      lang: "ar",
      dir: "rtl",
      id: "/b",
      start_url: "/b",
      scope: "/b",
      display: "standalone",
      orientation: "portrait",
      background_color: "#eef0f3",
      theme_color: "#eef0f3",
      icons: [
        { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
        { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
        { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      ],
    }),
    { headers: { "Content-Type": "application/manifest+json; charset=utf-8", "Cache-Control": "public, max-age=3600", "X-Robots-Tag": "noindex" } },
  );
}
