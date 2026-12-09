import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Chapter One Cafe — WhatsApp CRM Desktop",
  description: "Independent WhatsApp CRM & Customer Messaging Desktop for Chapter One Cafe"
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="h-screen w-screen overflow-hidden antialiased">{children}</body>
    </html>
  );
}
