import type { Metadata, Viewport } from "next";
import Script from "next/script";
import type { ReactNode } from "react";
import "./globals.css";
import { getSettings } from "@/lib/data";
import { dirOf, pick } from "@/lib/i18n";
import { getLocale } from "@/lib/locale";
import { siteUrl } from "@/lib/supabase/env";

export async function generateMetadata(): Promise<Metadata> {
  const locale = getLocale();
  const settings = await getSettings();
  const title = pick(settings.seo.title, locale) || settings.site.name || "Tarzan Town";
  const description = pick(settings.seo.description, locale) || pick(settings.site.tagline, locale);
  return {
    metadataBase: new URL(siteUrl("/")),
    title: { default: title, template: `%s — ${settings.site.name || "Tarzan Town"}` },
    description,
    icons: { icon: [{ url: "/favicon-32x32.png", sizes: "32x32" }, { url: "/favicon-16x16.png", sizes: "16x16" }], apple: "/apple-touch-icon.png" },
    manifest: "/site.webmanifest",
    openGraph: { title, description, type: "website", siteName: settings.site.name || "Tarzan Town", images: settings.hero.image_url ? [settings.hero.image_url] : [] },
    twitter: { card: "summary_large_image", title, description },
  };
}

export const viewport: Viewport = { themeColor: "#06070b", width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = getLocale();
  const settings = await getSettings();
  const adsense = settings.site.adsense_client?.trim();
  return (
    <html lang={locale} dir={dirOf(locale)}>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Sora:wght@600;700;800&family=Noto+Sans+Arabic:wght@400;600;700&display=swap"
        />
      </head>
      <body>
        {children}
        {adsense && /^ca-pub-\d{10,20}$/.test(adsense) && (
          <Script
            id="adsense"
            async
            strategy="afterInteractive"
            crossOrigin="anonymous"
            src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${adsense}`}
          />
        )}
      </body>
    </html>
  );
}
