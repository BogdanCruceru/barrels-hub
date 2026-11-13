import type { ReactNode } from "react";

export function SetupGuidance({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="setup-guidance" aria-label={title}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}
