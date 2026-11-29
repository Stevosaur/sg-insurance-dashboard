import React from 'react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, message: error?.message || 'Unexpected rendering error.' };
  }

  componentDidCatch(error, info) {
    // Surface render failures in the browser console / Vercel log drains instead of failing silently.
    console.error('Dashboard render error', error, info?.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
          <div className="max-w-lg w-full p-6 rounded-2xl bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-800 shadow-lg space-y-4">
            <h1 className="text-lg font-bold text-rose-700 dark:text-rose-400">
              Something went wrong rendering the dashboard
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                if (this.props.onReset) this.props.onReset();
              }}
              className="px-4 py-2 text-sm font-semibold rounded-xl bg-teal-600 hover:bg-teal-700 text-white"
            >
              Reset Dashboard to Safe Defaults
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
