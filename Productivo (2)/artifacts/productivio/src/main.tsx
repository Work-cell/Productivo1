import { createRoot } from 'react-dom/client';
import { Router as WouterRouter } from 'wouter';

import App from './App';
import { ClerkAuthProvider } from '@/components/auth/ClerkAuthProvider';
import { ErrorBoundary } from '@/components/error-boundary';
import { ThemeProvider } from '@/lib/theme-provider';
import { initializeAnalytics } from '@/lib/analytics';
import { getRouterBasePath } from '@/lib/router-base';

import './index.css';

const basePath = getRouterBasePath(import.meta.env.BASE_URL);

initializeAnalytics();

createRoot(document.getElementById('root')!, {
  // Keeps caught errors off reportError(), which would raise the dev overlay.
  onCaughtError: (error, errorInfo) => {
    console.error(error, errorInfo.componentStack);
  },
}).render(
  <ErrorBoundary>
    {/* Outermost so the sign-in screens are themed too, not just the planner. */}
    <ThemeProvider>
      <WouterRouter base={basePath}>
        <ClerkAuthProvider>
          <App />
        </ClerkAuthProvider>
      </WouterRouter>
    </ThemeProvider>
  </ErrorBoundary>,
);
