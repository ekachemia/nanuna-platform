import type { ReactNode } from "react";
import { AppSidebar, AppTabs } from "./app-nav";

/**
 * Mother-app shell (Specs v2 · HOME · SLOTS · NAV).
 *
 * Wraps every /app route: a 248px sidebar from 900px up, five fixed bottom tabs
 * below it. Scoped under `.mapp` so the shell's tokens and component classes
 * cannot reach the console, staff or auth screens.
 *
 * The inner pages (children, book, bookings, tab) keep their existing styling
 * for now — only the shell and the home dashboard are built to Specs v2. They
 * will look consistent once each is redesigned in turn.
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div className="mapp">
      <AppSidebar />
      <div className="mapp-main">{children}</div>
      <AppTabs />
    </div>
  );
}
