// Small pieces shared by the landing page and the app.

export const primaryButton =
  "inline-flex items-center justify-center gap-2 rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-50 disabled:pointer-events-none";

export const secondaryButton =
  "inline-flex items-center justify-center gap-2 rounded-md bg-kumo-base px-3 py-1.5 text-sm font-medium text-kumo-default ring-1 ring-kumo-line hover:ring-kumo-default disabled:opacity-50 disabled:pointer-events-none";

export function Divider() {
  return <div aria-hidden="true" className="dash-x relative w-full" />;
}

/** Small monospace section label, e.g. "[01] THE PROBLEM". */
export function Label({
  n,
  children
}: {
  n?: number;
  children: React.ReactNode;
}) {
  return (
    <div className="font-mono text-xs uppercase tracking-wider text-kumo-subtle">
      {n !== undefined && <span className="text-accent">[0{n}] </span>}
      {children}
    </div>
  );
}
