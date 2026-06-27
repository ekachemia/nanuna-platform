"use client";

import { useSearchParams } from "next/navigation";
import { RETURN_TO_PARAM, sanitizeReturnTo } from "../../../lib/auth/return-to";

/**
 * Hidden field carrying the sanitized post-login return destination
 * (us_role_access_control, ux.md: re-login returns the user to the route they
 * were on). The value is re-sanitized here (defense in depth) so an attacker
 * can't smuggle an open-redirect through the URL param. Login submission
 * (us_mother_login) reads this; after re-login authz still re-runs (EDGE-5).
 */
export function ReturnToField() {
  const params = useSearchParams();
  const safe = sanitizeReturnTo(params.get(RETURN_TO_PARAM));
  if (!safe) return null;
  return <input type="hidden" name={RETURN_TO_PARAM} value={safe} />;
}
