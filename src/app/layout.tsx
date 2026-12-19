import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Deception Challenge — Trust-Boundary Decision Engine",
  description:
    "Production-ready policy decision engine separating untrusted customer claims from verified records.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
