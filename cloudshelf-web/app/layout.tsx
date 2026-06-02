import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CloudShelf",
  description: "A serverless personal RAG library for trusted study materials."
};

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}

