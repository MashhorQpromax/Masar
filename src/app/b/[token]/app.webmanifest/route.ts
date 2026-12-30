import { BROKER_TOKEN, brokerPath } from "@/domain/brokers";

/**
 * What a phone needs to keep a broker's page on its home screen: it opens on their own page, where
 * the link is the key, and stays inside it. Nothing is read here: the address only says itself back.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> {
  const { token } = await params;
  if (!BROKER_TOKEN.test(token)) return new Response(null, { status: 404 });
  const home = brokerPath(token);
  return new Response(
    JSON.stringify({
      name: "مسار",
      short_name: "مسار",
      description: "معاملاتي",
      lang: "ar",
      dir: "rtl",
      id: home,
      start_url: home,
      scope: home,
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
    { headers: { "Content-Type": "application/manifest+json; charset=utf-8", "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" } },
  );
}
