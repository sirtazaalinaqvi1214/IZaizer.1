import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Izaizer — Humanize your writing",
  description: "Make your writing sound more like you. Humanize text and inspect AI-style signals with Izaizer.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
