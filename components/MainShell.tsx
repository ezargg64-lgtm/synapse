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
    <main className="flex-1 w-full mx-auto max-w-6xl px-3 sm:px-6 py-4 sm:py-6 min-w-0">
      {children}
    </main>
  );
}
