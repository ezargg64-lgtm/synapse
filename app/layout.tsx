import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import MainShell from "@/components/MainShell";
import NavShell from "@/components/NavShell";
import "./globals.css";

const geistSans = { variable: GeistSans.variable };
const geistMono = { variable: GeistMono.variable };

export const metadata: Metadata = {
  title: "Synapse",
  description: "One shared brain for every AI agent you run.",
};

export const viewport: Viewport = {
  themeColor: "#060b0b",
  colorScheme: "dark",
};

function NavFallback() {
  return (
    <header className="sticky top-0 z-30 w-full border-b border-line bg-[rgba(6,11,11,0.72)]">
      <div className="mx-auto flex h-[60px] max-w-6xl items-center justify-between px-4 sm:px-6">
        <span className="text-[15px] font-semibold tracking-[-0.02em] text-fg">Synapse</span>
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
      <body className="min-h-full flex flex-col text-fg">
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
