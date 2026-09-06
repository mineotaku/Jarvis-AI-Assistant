import React from "react";
import { ShieldAlert, RefreshCw } from "lucide-react";

interface Props {
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("[ErrorBoundary]", error, info);
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="w-screen h-screen bg-slate-950 flex items-center justify-center font-mono">
          <div className="bg-slate-900/80 border border-red-500/30 rounded-lg p-8 max-w-md text-center shadow-[0_0_40px_rgba(239,68,68,0.2)]">
            <ShieldAlert className="w-16 h-16 text-red-400 mx-auto mb-4" />
            <h1 className="text-lg font-bold text-red-400 uppercase tracking-wider mb-2">Critical System Error</h1>
            <p className="text-xs text-slate-400 mb-4 leading-relaxed">
              A core process has encountered an unexpected fault. The subsystem has been isolated to prevent cascading failures.
            </p>
            <div className="bg-slate-950 border border-red-500/10 rounded p-3 mb-4 text-left">
              <span className="text-[9px] text-red-400 font-bold uppercase block mb-1">Error Diagnostics:</span>
              <span className="text-[10px] text-slate-500 font-mono break-all">{this.state.error?.message || "Unknown fault"}</span>
            </div>
            <button
              onClick={this.handleReset}
              className="flex items-center gap-2 px-4 py-2 bg-red-950 border border-red-500/30 text-red-400 rounded text-xs font-bold hover:bg-red-500 hover:text-white transition-all mx-auto cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              RESTART CORE PROCESS
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
