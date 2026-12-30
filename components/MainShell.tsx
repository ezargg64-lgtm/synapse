"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/**
 * Allows the Brain route (/) to occupy the full viewport as a continuous
 * 3D stage while keeping secondary reading/management routes centered.
 */
export default function MainShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const isBrain = pathname === "/";

  if (isBrain) {
    return <main className="flex-1 w-full min-w-0">{children}</main>;
  }

  return (
    <main className="flex-1 w-full mx-auto max-w-6xl px-4 sm:px-6 pt-8 sm:pt-12 pb-16 min-w-0">
      {children}
    </main>
  );
}
