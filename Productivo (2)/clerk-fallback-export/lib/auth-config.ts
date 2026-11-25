/**
 * Whether this build can actually talk to Clerk.
 *
 * The publishable key is baked in at build time, so a missing key is a
 * deploy-time configuration problem, not something a visitor can fix. The app
 * used to throw on import, which produced a blank white page with no clue what
 * had gone wrong. Instead the key is checked here, once, and everything that
 * needs auth asks this module first so it can fall back to guest mode and say
 * so on screen.
 */

const rawKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

/**
 * A Clerk publishable key is `pk_test_…` or `pk_live_…` followed by a
 * base64-encoded frontend API host. Anything else — an empty string, a
 * `CLERK_PUBLISHABLE_KEY` pasted without the `VITE_` prefix (which Vite never
 * exposes), or an obvious placeholder — cannot be used, so it is treated as
 * absent rather than handed to Clerk to fail obscurely later.
 */
export function isUsableClerkKey(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const key = value.trim();
  if (!/^pk_(test|live)_[A-Za-z0-9+/=_-]{8,}$/.test(key)) return false;
  if (/placeholder|your[_-]?key|changeme/i.test(key)) return false;
  return true;
}

const clerkPublishableKey = isUsableClerkKey(rawKey) ? rawKey.trim() : null;

/** True when a real Clerk key is present and auth is therefore available. */
export const isClerkConfigured = clerkPublishableKey !== null;

/** The usable publishable key, or `null` when auth is not configured. */
export const configuredClerkKey = clerkPublishableKey;

/**
 * Human-readable explanation for the banner. Kept short: it is a status line,
 * not a setup guide, and the full instructions belong in the project README.
 */
export const clerkConfigMessage =
  'Accounts are offline: this build has no Clerk publishable key, so sign-in is unavailable and your planner is saved in this browser only.';
