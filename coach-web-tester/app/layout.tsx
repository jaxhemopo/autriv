import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Autriv Coach — Tester",
  description: "Disposable web tester for the agentic coach.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
