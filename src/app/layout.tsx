import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  title: {
    default: "Serdar Asan Hair Lounge | Kendine Özgü Stil",
    template: "%s | Serdar Asan Hair Lounge",
  },
  description: "Kişisel stiline, saçının dokusuna ve gününe uyum sağlayan berber deneyimi. Online randevunu oluştur.",
  openGraph: {
    title: "Serdar Asan Hair Lounge",
    description: "Kendine özgü stil, ustalıkla şekillensin.",
    type: "website",
    locale: "tr_TR",
  },
  robots: { index: true, follow: true },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="tr">
      <body>{children}</body>
    </html>
  );
}
