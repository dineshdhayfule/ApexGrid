import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
  scope?: string;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected rendering error.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`[ApexGrid:${this.props.scope ?? 'app'}]`, error, info.componentStack);
  }

  private handleReloadView = () => {
    this.setState({ hasError: false, errorMessage: '' });
    if (this.props.onReset) {
      this.props.onReset();
    }
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const label = this.props.scope ? `${this.props.scope.toUpperCase()} VIEW` : 'APPLICATION';
    return (
      <div className="panel error-boundary-card" role="alert">
        <div className="error-boundary-head">
          <AlertTriangle size={18} className="error-boundary-icon" aria-hidden="true" />
          <div>
            <div className="error-boundary-title">{label} FAILED TO RENDER</div>
            <p className="error-boundary-sub">
              A runtime or archive-schema error interrupted this screen. Your saved preferences are intact.
            </p>
          </div>
        </div>
        {this.state.errorMessage && (
          <code className="error-boundary-detail">{this.state.errorMessage}</code>
        )}
        <div className="error-boundary-actions">
          <button type="button" className="export-btn" onClick={this.handleReloadView}>
            <RotateCcw size={12} aria-hidden="true" />
            <span>RELOAD VIEW</span>
          </button>
          <button
            type="button"
            className="export-btn"
            onClick={() => window.location.reload()}
          >
            <span>HARD REFRESH</span>
          </button>
        </div>
      </div>
    );
  }
}
