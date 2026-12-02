/** MySalon connection settings. The PUBLIC key is meant to be in the browser; it only works on the domains registered in the MySalon CRM. NEVER put the secret key (sk_live_…) here. */
export const MYSALON_BASE = "https://api.mysalon.ge/api/integration/v1";
export const MYSALON_PUBLIC_KEY =
  process.env.NEXT_PUBLIC_MYSALON_KEY ?? "pk_live_xkTwqrA1QejUliD9Xg1wKOvG9pmUnCll";
