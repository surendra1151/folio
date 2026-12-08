import { Suspense } from "react";
import { StudioRoute } from "@/components/studio/route";

export default function PiecePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-background px-6">
          <p className="text-sm text-muted-foreground">Opening this piece.</p>
        </div>
      }
    >
      <StudioRoute />
    </Suspense>
  );
}
