import { Component, type ReactNode } from 'react';
import { adapter } from '../../core/fs/adapter';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('R-Files render crash:', error);
    console.error('Component stack:', errorInfo.componentStack);
    this.setState({ hasError: true, error });
  }

  handleReload = () => {
    window.location.reload();
  };

  handleReset = async () => {
    await adapter.resetDemo();
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="error-boundary">
          <div className="error-card">
            <h2>Something went wrong</h2>
            <p className="text-secondary">
              R-Files hit an unexpected error. Your files are safe in browser storage.
            </p>
            {this.state.error && (
              <code className="error-detail">{this.state.error.message}</code>
            )}
            <div className="error-actions">
              <button className="btn btn-primary" onClick={this.handleReload}>Reload</button>
              <button className="btn btn-secondary" onClick={this.handleReset}>Reset Demo Data</button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
