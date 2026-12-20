import React from "react";

interface Props {
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
  errorMessage: string | null;
}

/** Keep WebGL failures visible and let the viewer retry the stage. */
export class VitrineErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, errorMessage: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error?.message || "Unexpected WebGL or 3D stage error.",
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("3D vitrine failed to render", error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div role="alert" className="w-full h-full flex flex-col items-center justify-center bg-[#ECE6DB] p-6 text-center gap-3">
          <div className="font-serif uppercase text-3xl text-[#161513]">3D stage unavailable</div>
          <div className="text-xs font-mono text-[#6B655C]">
            Retry the stage or select 3× Loupe to view the studio photo.
          </div>
          {this.state.errorMessage && (
            <div className="max-w-md px-3 py-1.5 bg-[#F8F5EE] border border-[#D8D0C3] text-[10.5px] font-mono text-[#A82424] break-words">
              {this.state.errorMessage}
            </div>
          )}
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, errorMessage: null })}
            className="border border-[#9C7B4F] bg-[#F8F5EE] hover:bg-[#9C7B4F] hover:text-[#F8F5EE] px-4 py-2 text-xs font-mono uppercase transition-colors"
          >
            Retry 3D
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
