import { AlertTriangle, RotateCcw } from 'lucide-react';
import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('CampusX ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      let friendlyMessage = 'Something interrupted your workspace session.';
      if (this.state.message.includes('Missing or insufficient permissions')) {
        friendlyMessage =
          'Your account does not have permission for that workspace record. Please sign in again or refresh.';
      } else if (this.state.message.includes('Quota exceeded')) {
        friendlyMessage = 'Daily database quota reached. Please try again tomorrow.';
      }

      return (
        <div className="flex min-h-screen items-center justify-center bg-[#FAF8FF] p-6">
          <div className="w-full max-w-md rounded-3xl border border-[#EAE4F7] bg-white p-6 shadow-sm">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-50 text-amber-700">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <h2 className="mt-4 text-lg font-semibold text-zinc-900">Workspace needs a refresh</h2>
            <p className="mt-2 text-sm leading-relaxed text-zinc-600">{friendlyMessage}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 inline-flex w-full min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#5B21B6] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#4C1D95]"
            >
              <RotateCcw className="h-4 w-4" />
              Reload CampusX VentureOS
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
