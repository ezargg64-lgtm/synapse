import type { Metadata } from "next";
import { Suspense } from "react";
import { Geist, Geist_Mono } from "next/font/google";
import MainShell from "@/components/MainShell";
import NavShell from "@/components/NavShell";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Synapse",
  description: "One shared brain for every AI agent you run.",
};

function NavFallback() {
  return (
    <header className="sticky top-0 z-30 w-full bg-dark text-white border-b border-teal/25">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-3 sm:px-6">
        <span className="font-semibold tracking-tight text-white">Synapse</span>
      </div>
    </header>
  );
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-canvas-bg text-ink">
        <Suspense fallback={<NavFallback />}>
          <NavShell />
        </Suspense>
        <Suspense fallback={<main className="flex-1 w-full min-w-0">{children}</main>}>
          <MainShell>{children}</MainShell>
        </Suspense>
      </body>
    </html>
  );
}
