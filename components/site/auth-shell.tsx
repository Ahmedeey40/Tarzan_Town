import type { ReactNode } from "react";

export default function AuthShell({ title, text, children, footer }: { title: string; text: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <section className="relative overflow-hidden py-16 sm:py-24">
      <div className="bg-grid absolute inset-0 [mask-image:radial-gradient(ellipse_at_center,black,transparent_70%)]" aria-hidden="true" />
      <div className="wrap relative flex justify-center">
        <div className="card w-full max-w-md p-6 sm:p-8">
          <h1 className="font-display text-2xl font-bold text-white">{title}</h1>
          <p className="mb-6 mt-2 text-sm text-muted">{text}</p>
          {children}
          {footer && <div className="mt-6 border-t border-line pt-5 text-center text-sm text-muted">{footer}</div>}
        </div>
      </div>
    </section>
  );
}
