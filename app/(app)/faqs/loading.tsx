import { Skeleton } from "@/components/ui/surface";

export default function Loading() {
  return (
    <div className="xm-container pt-[calc(1.5rem+env(safe-area-inset-top))] md:pt-10" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-12 w-40" />
      <Skeleton className="mt-4 h-5 w-full max-w-xl" />
      <Skeleton className="mt-10 h-14 w-full max-w-2xl rounded-pill" />
      <div className="mt-8 max-w-3xl space-y-3">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-16 rounded-lg" />
        ))}
      </div>
    </div>
  );
}
