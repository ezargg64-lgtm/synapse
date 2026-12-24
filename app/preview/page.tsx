"use client";

import { useState } from "react";
import { SEED_GRAPH } from "@/components/demoData";
import BrainGraph3D from "@/components/BrainGraph3D";

export default function PreviewPage() {
  const [selected, setSelected] = useState<string | null>(null);

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden bg-[#040a0a] text-white">
      <div className="holo-stage absolute inset-0">
        <div className="relative z-[2] h-full w-full">
          <BrainGraph3D
            nodes={SEED_GRAPH.nodes}
            edges={SEED_GRAPH.edges}
            glowTriggers={[]}
            selectedSlug={selected}
            onSelectNode={(n) => setSelected(n?.slug ?? null)}
          />
        </div>
      </div>
    </div>
  );
}
