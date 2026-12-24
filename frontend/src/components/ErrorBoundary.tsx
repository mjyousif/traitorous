import { AlertTriangle } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { reportClientError } from '../lib/clientErrorReporter';
import { AppCrashScreen } from './AppStatusScreens';
import styles from './ErrorBoundary.module.css';
import { Modal, ModalFooter } from './modal/Modal';
import { Button } from './ui/Button';

export type ErrorBoundaryVariant = 'app' | 'panel' | 'modal';

export interface ErrorBoundaryProps {
  name: string;
  variant?: ErrorBoundaryVariant;
  children: ReactNode;
  onReset?: () => void;
  onBackToLobby?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

/**
 * React ErrorBoundary that isolates render crashes to either the full app shell,
 * an individual board panel (map/sidebar), or a modal, while reporting sanitized
 * diagnostics to `POST /api/client-errors`.
 */
export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    reportClientError({
      message:
        error.message || error.name || `Render error in ${this.props.name}`,
      componentStack: info.componentStack ?? error.stack ?? '',
      source: 'error_boundary',
    });
  }

  private handleReset = (): void => {
    this.setState({ hasError: false });
    this.props.onReset?.();
  };

  private handleReload = (): void => {
    window.location.reload();
  };

  private handleBackToLobby = (): void => {
    if (this.props.onBackToLobby) {
      this.setState({ hasError: false });
      this.props.onBackToLobby();
      return;
    }
    window.location.assign('/');
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const variant = this.props.variant ?? 'panel';

    if (variant === 'app') {
      return (
        <AppCrashScreen
          onReload={this.handleReload}
          onBackToLobby={this.handleBackToLobby}
        />
      );
    }

    if (variant === 'modal') {
      return (
        <Modal
          size="sm"
          onBackdropClick={this.handleReset}
          onEscape={this.handleReset}
          cardProps={{
            role: 'dialog',
            'aria-modal': 'true',
            'aria-label': 'Something went wrong',
          }}
        >
          <div
            className={styles.modalFallbackBody}
            data-testid="modal-error-fallback"
          >
            <h2 className={styles.modalFallbackTitle}>
              <AlertTriangle size={18} aria-hidden="true" />
              Something went wrong
            </h2>
            <p>
              This dialog hit an unexpected error. Your orders are saved on the
              server.
            </p>
            <ModalFooter bordered={false}>
              <Button variant="secondary" onClick={this.handleReset}>
                Close
              </Button>
              <Button variant="primary" onClick={this.handleReload}>
                Reload
              </Button>
            </ModalFooter>
          </div>
        </Modal>
      );
    }

    return (
      <div
        className={styles.panelFallback}
        role="alert"
        data-testid={`panel-error-fallback-${this.props.name}`}
      >
        <p className={styles.panelFallbackTitle}>
          <AlertTriangle size={18} aria-hidden="true" />
          Something went wrong
        </p>
        <p className={styles.panelFallbackCopy}>
          This panel hit an unexpected error. Your orders are already saved on
          the server, so reloading loses nothing.
        </p>
        <div className={styles.panelFallbackActions}>
          <Button variant="secondary" size="sm" onClick={this.handleReset}>
            Retry panel
          </Button>
          <Button variant="primary" size="sm" onClick={this.handleReload}>
            Reload
          </Button>
        </div>
      </div>
    );
  }
}
