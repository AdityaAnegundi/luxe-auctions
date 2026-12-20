import React from "react";

interface Props {
  fallbackImageUrl?: string | null;
  title: string;
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
}

/** Graceful WebGL ErrorBoundary falling back to studio photography if WebGL is unavailable. */
export class VitrineErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="w-full h-full flex flex-col items-center justify-center bg-[var(--bg-elevated)] p-6 text-center gap-4">
          {this.props.fallbackImageUrl ? (
            <img
              src={this.props.fallbackImageUrl}
              alt={this.props.title}
              className="max-h-[420px] w-auto object-contain rounded-sm border border-[var(--border-subtle)]"
            />
          ) : (
            <div className="font-serif text-3xl text-[var(--accent-gold-ink)]">{this.props.title}</div>
          )}
          <div className="text-xs font-mono text-[var(--text-muted)]">
            Interactive 3D WebGL context unavailable on this device — displaying studio photography fallback.
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
