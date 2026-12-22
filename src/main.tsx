import { Component, StrictMode, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/fraunces';
import '@fontsource-variable/instrument-sans';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import App from './App';
import { LogoMark } from './components/Logo';
import './styles.css';

interface BoundaryState {
  error: Error | null;
}

/** Last line of defense: keep a render failure from leaving a blank, unusable window. */
class ErrorBoundary extends Component<{ children: ReactNode }, BoundaryState> {
  state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: unknown): BoundaryState {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Secure Vault renderer error:', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="window">
        <div className="error-boundary" role="alert">
          <LogoMark size={44} />
          <h1 className="empty-title">Something went wrong</h1>
          <p className="empty-sub">
            The interface hit an unexpected error. Your encrypted vault on disk is unaffected.
            Reload to continue; if the vault was unlocked you will be asked to unlock it again.
          </p>
          <pre className="error-detail">{this.state.error.message}</pre>
          <button type="button" className="btn primary" onClick={() => window.location.reload()}>
            Reload Secure Vault
          </button>
        </div>
      </div>
    );
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
