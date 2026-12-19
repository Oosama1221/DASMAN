import React from 'react';
import { DasmanLogo } from './DasmanLogo';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || 'Unexpected application error' };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('DASMAN ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#0E0F12] text-zinc-100 p-6">
          <div className="max-w-md w-full bg-[#181920] border border-zinc-800 rounded-2xl p-8 text-center space-y-5">
            <div className="flex justify-center">
              <DasmanLogo size={52} />
            </div>
            <h1 className="text-xl font-bold font-display">حدث خطأ غير متوقع / Something went wrong</h1>
            <p className="text-sm text-zinc-400 break-words leading-relaxed">
              {this.state.message.slice(0, 220)}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-sm font-medium transition-colors"
            >
              إعادة تحميل التطبيق / Reload
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
