import { useAuth, useClerk, useUser } from '@clerk/react';
import { isClerkConfigured } from './auth-config';

type AccountUser = {
  id: string;
  fullName?: string | null;
  username?: string | null;
  primaryEmailAddress?: { emailAddress: string } | null;
  imageUrl?: string;
};

export type AccountSession = {
  isLoaded: boolean;
  isSignedIn: boolean;
  user: AccountUser | null;
  signOut: (options?: { redirectUrl?: string }) => Promise<void>;
  getToken: () => Promise<string | null>;
};

/**
 * A configured build reads the real Clerk session.
 *
 * Without a Clerk key there is no session to read, and calling `useUser`
 * outside a `ClerkProvider` throws. Reporting "loaded, signed out, no user"
 * instead lets the workspace fall back to guest mode instead of failing.
 */
function useClerkSession(): AccountSession {
  const { getToken } = useAuth();
  const { isLoaded, isSignedIn, user } = useUser();
  const { signOut } = useClerk();
  return {
    isLoaded,
    isSignedIn: Boolean(isSignedIn),
    user: (user as AccountUser | null) ?? null,
    signOut: signOut as AccountSession['signOut'],
    getToken,
  };
}

const offlineSession: AccountSession = {
  isLoaded: true,
  isSignedIn: false,
  user: null,
  signOut: async () => {},
  getToken: async () => null,
};

function useOfflineSession(): AccountSession {
  return offlineSession;
}

/**
 * Which hook to use is decided once, at module load, from a build-time
 * constant — so hook order never changes between renders of one page.
 */
export const useAccountSession: () => AccountSession = isClerkConfigured
  ? useClerkSession
  : useOfflineSession;
