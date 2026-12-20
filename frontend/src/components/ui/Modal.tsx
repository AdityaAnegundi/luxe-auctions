import React from "react";
import { X } from "lucide-react";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  wide?: boolean;
  children: React.ReactNode;
}

export function Modal({ open, onClose, title, subtitle, wide = false, children }: ModalProps) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-[#161513]/45 backdrop-blur-sm">
      <div
        className={`bg-[#F8F5EE] w-full ${wide ? "max-w-3xl" : "max-w-xl"} max-h-[88vh] flex flex-col border border-[#D8D0C3]`}
      >
        <div className="px-6 py-4 border-b border-[#D8D0C3] flex items-start justify-between gap-4">
          <div>
            <h2 className="font-serif uppercase text-2xl text-[#161513] leading-tight">{title}</h2>
            {subtitle && <p className="text-xs font-mono text-[#6B655C] mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center border border-transparent hover:border-[#D8D0C3] text-[#6B655C] hover:text-[#161513]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="px-6 py-5 overflow-y-auto flex-1">{children}</div>
      </div>
    </div>
  );
}
