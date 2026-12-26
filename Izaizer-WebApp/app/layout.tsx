import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Izaizer — Humanize your writing",
  description: "Make your writing sound more like you. Humanize text and inspect AI-style signals with Izaizer.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><head><link rel="preconnect" href="https://fonts.googleapis.com" /><link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" /><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=DM+Mono:wght@400;500&amp;family=DM+Sans:wght@400;500;600;700&amp;family=Manrope:wght@400;500;600;700;800&amp;display=swap" /></head><body>{children}</body></html>;
}
