"use client";

import { useState } from "react";
import { useT } from "../../lib/i18n/locale-context";
import { createClient } from "../../lib/supabase/client";

/**
 * Sign out of the mother app.
 *
 * Clears the Supabase session the browser holds (the same session authz-fetch
 * reads to attach the Bearer token), then does a FULL navigation to the landing
 * rather than a client-side route change — a hard load guarantees no signed-in
 * state survives in memory or in a cached React tree.
 *
 * Sign-out is best-effort by design: if the network call fails the local session
 * is still discarded and she still leaves, because the worst outcome here is a
 * shared device that stays logged in.
 */
export function SignOutButton({ className = "mapp-side-item" }: { className?: string }) {
  const t = useT();
  const [busy, setBusy] = useState(false);

  async function signOut() {
    setBusy(true);
    try {
      await createClient().auth.signOut();
    } catch {
      // Ignored on purpose — see the note above.
    }
    window.location.assign("/");
  }

  return (
    <button type="button" className={className} onClick={() => void signOut()} disabled={busy}>
      {busy ? t("mhome.signingOut") : t("mhome.signOut")}
    </button>
  );
}
