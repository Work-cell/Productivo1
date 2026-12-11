import { useEffect, useMemo, type ReactNode } from 'react';
import { ClerkProvider, SignIn, SignUp, useUser } from '@clerk/react';
import { publishableKeyFromHost } from '@clerk/react/internal';
import { shadcn } from '@clerk/themes';
import { Link, useLocation } from 'wouter';
import { CircleAlert } from 'lucide-react';
import AuthFrame from './AuthFrame';
import { clearSignUpAttempt, markSignUpStarted } from '@/lib/analytics';
import { configuredClerkKey, isClerkConfigured } from '@/lib/auth-config';
import { getRouterBasePath } from '@/lib/router-base';
import { useAccountSession } from '@/lib/use-account-session';
import { useTheme } from '@/lib/theme-provider';

const basePath = getRouterBasePath(import.meta.env.BASE_URL);
/**
 * `publishableKeyFromHost` lets a custom host supply its own key; it is only
 * consulted when this build actually has a key to begin with.
 */
const clerkPublishableKey: string | null = isClerkConfigured
  ? publishableKeyFromHost(window.location.hostname, configuredClerkKey ?? undefined) ?? null
  : null;
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;

function stripBase(path: string) {
  return basePath && path.startsWith(basePath)
    ? path.slice(basePath.length) || '/'
    : path;
}

/**
 * Clerk's own widgets are themed through its appearance API, which takes plain
 * hex values rather than our CSS variables. These are read from the resolved
 * theme so the sign-in card does not stay cream in dark mode.
 */
function clerkVariables(theme: 'light' | 'dark') {
  return theme === 'dark'
    ? {
        colorPrimary: '#7ec9b6',
        colorForeground: '#e9e6dd',
        colorMutedForeground: '#a8adb5',
        colorDanger: '#f0b7a4',
        colorBackground: '#1b2230',
        colorInput: '#1b2230',
        colorInputForeground: '#e9e6dd',
        colorNeutral: '#3a4250',
      }
    : {
        colorPrimary: '#287867',
        colorForeground: '#26303d',
        colorMutedForeground: '#6d7580',
        colorDanger: '#a45442',
        colorBackground: '#fffdf8',
        colorInput: '#fffdf8',
        colorInputForeground: '#26303d',
        colorNeutral: '#ddd8cd',
      };
}

const baseClerkAppearance = {
  theme: shadcn,
  cssLayerName: 'clerk',
  options: {
    logoPlacement: 'inside' as const,
    logoLinkUrl: basePath || '/',
    logoImageUrl: `${window.location.origin}${basePath}/logo.svg`,
  },
  variables: {
    fontFamily: 'Manrope, sans-serif',
    borderRadius: '0.85rem',
  },
  elements: {
    rootBox: 'w-full flex justify-center',
    cardBox: 'bg-card border border-card-border rounded-2xl w-[440px] max-w-full overflow-hidden shadow-lg',
    card: '!shadow-none !border-0 !bg-transparent !rounded-none',
    footer: '!shadow-none !border-0 !bg-transparent !rounded-none',
    headerTitle: 'font-display text-foreground text-2xl font-bold tracking-[-.04em]',
    headerSubtitle: 'text-muted-foreground',
    socialButtonsBlockButtonText: 'text-foreground font-semibold',
    formFieldLabel: 'text-foreground font-semibold',
    footerActionLink: 'text-primary font-semibold',
    footerActionText: 'text-muted-foreground',
    dividerText: 'text-muted-foreground',
    identityPreviewEditButton: 'text-primary font-semibold',
    formFieldSuccessText: 'text-primary',
    alertText: 'text-foreground',
    logoBox: 'rounded-lg overflow-hidden',
    logoImage: 'h-8 w-8',
    socialButtonsBlockButton: 'border-border bg-background text-foreground hover:bg-secondary',
    formButtonPrimary: 'bg-primary text-primary-foreground shadow-sm hover:bg-primary/90',
    formFieldInput: 'border-input bg-background text-foreground',
    footerAction: 'border-t border-border pt-3',
    dividerLine: 'bg-border',
    alert: 'border-border bg-secondary text-foreground',
    otpCodeFieldInput: 'border-input bg-background text-foreground',
    formFieldRow: 'space-y-1.5',
    main: 'px-1',
  },
};

export function ClerkAuthProvider({ children }: { children: ReactNode }) {
  if (!clerkPublishableKey) {
    // No key: render the app unchanged. It runs in guest mode and says so in
    // the banner, rather than throwing and showing a blank page. This early
    // return is safe because no hooks have run yet.
    return <>{children}</>;
  }
  // Narrowed here so the provider below receives a definite string.
  const publishableKey: string = clerkPublishableKey;
  return <ConfiguredClerkProvider publishableKey={publishableKey}>{children}</ConfiguredClerkProvider>;
}

function ConfiguredClerkProvider({ children, publishableKey }: { children: ReactNode; publishableKey: string }) {
  const [, setLocation] = useLocation();
  const { resolved } = useTheme();
  // Rebuilt on theme change so Clerk's card follows light/dark with everything else.
  const clerkAppearance = useMemo(
    () => ({
      ...baseClerkAppearance,
      variables: { ...baseClerkAppearance.variables, ...clerkVariables(resolved) },
    }),
    [resolved],
  );

  return (
    <ClerkProvider
      publishableKey={publishableKey}
      proxyUrl={clerkProxyUrl}
      appearance={clerkAppearance}
      signInUrl={`${basePath}/sign-in`}
      signUpUrl={`${basePath}/sign-up`}
      localization={{
        signIn: {
          start: {
            title: 'Welcome back',
            subtitle: 'Sign in to continue with your study plan.',
          },
        },
        signUp: {
          start: {
            title: 'Make a little room',
            subtitle: 'Create an account for your student planner.',
          },
        },
      }}
      routerPush={(to) => setLocation(stripBase(to))}
      routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
    >
      {children}
    </ClerkProvider>
  );
}

/**
 * Shown on /sign-in and /sign-up when this build has no Clerk key. Without it
 * those routes rendered Clerk widgets with no provider, which threw.
 */
function AuthUnavailable() {
  return (
    <AuthFrame mode="sign-in">
      <div
        className="rounded-2xl border border-border bg-card p-6 text-center shadow-sm"
        role="status"
        data-testid="auth-unavailable"
      >
        <span className="mx-auto grid h-11 w-11 place-items-center rounded-xl bg-secondary text-primary">
          <CircleAlert size={20} aria-hidden="true" />
        </span>
        <h2 className="mt-4 font-display text-xl font-bold tracking-[-.03em]">Sign-in is not set up in this build</h2>
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          Accounts need a Clerk publishable key. You can still use the planner: open it as a guest and
          your work is saved in this browser.
        </p>
        <Link
          href="/"
          className="mt-5 inline-flex rounded-xl bg-primary px-4 py-3 text-sm font-bold text-primary-foreground"
          data-testid="link-auth-unavailable-home"
        >
          Open the planner
        </Link>
      </div>
    </AuthFrame>
  );
}

export function SignInPage() {
  const { isLoaded, isSignedIn } = useAccountSession();

  useEffect(() => {
    if (isLoaded && isSignedIn) clearSignUpAttempt();
  }, [isLoaded, isSignedIn]);

  if (!isClerkConfigured) return <AuthUnavailable />;

  return (
    <AuthFrame mode="sign-in">
      <SignIn
        routing="path"
        path={`${basePath}/sign-in`}
        signUpUrl={`${basePath}/sign-up`}
      />
    </AuthFrame>
  );
}

export function SignUpPage() {
  const { isLoaded, isSignedIn } = useAccountSession();

  useEffect(() => {
    if (isLoaded && !isSignedIn) markSignUpStarted();
  }, [isLoaded, isSignedIn]);

  if (!isClerkConfigured) return <AuthUnavailable />;

  return (
    <AuthFrame mode="sign-up">
      <SignUp
        routing="path"
        path={`${basePath}/sign-up`}
        signInUrl={`${basePath}/sign-in`}
        forceRedirectUrl={`${basePath}/sign-up-complete`}
      />
    </AuthFrame>
  );
}
