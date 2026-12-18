import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "HANDY Golden App",
  description: "Standardized full-stack Next.js + Prisma(SQLite) baseline for HANDY M0",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
