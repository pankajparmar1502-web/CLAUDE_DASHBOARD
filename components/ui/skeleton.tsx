import { Card, CardBody } from "@/components/ui/card";

/**
 * What a screen shows while its data is on the way.
 *
 * These pages read tens of thousands of rows, so a second or two is honest
 * work. Without a skeleton the browser simply holds the old screen until the
 * new one is ready, and a navigation that is working looks like one that is
 * stuck. The shapes below are deliberately plain: they stand in for the page,
 * they do not pretend to be it.
 */
export function Bar({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded bg-ink-100 ${className}`} />;
}

export function PageSkeleton({ cards = 4, rows = 8 }: { cards?: number; rows?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading">
      <Bar className="mb-4 h-7 w-48" />

      {cards ? (
        <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: cards }).map((_, i) => (
            <Card key={i}>
              <CardBody>
                <Bar className="h-3 w-24" />
                <Bar className="mt-2 h-6 w-20" />
                <Bar className="mt-2 h-3 w-28" />
              </CardBody>
            </Card>
          ))}
        </div>
      ) : null}

      <Card>
        <CardBody className="space-y-2.5">
          {Array.from({ length: rows }).map((_, i) => (
            <div key={i} className="flex items-center gap-3">
              <Bar className="h-4 flex-1" />
              <Bar className="h-4 w-24" />
              <Bar className="h-4 w-16" />
            </div>
          ))}
        </CardBody>
      </Card>
    </div>
  );
}
