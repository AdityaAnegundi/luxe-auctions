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
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div
        className={`glass-hud-strong rounded-xl w-full ${wide ? "max-w-3xl" : "max-w-xl"} max-h-[88vh] flex flex-col border border-[var(--border-gold)]`}
      >
        <div className="px-6 py-4 border-b border-[var(--border-subtle)] flex items-start justify-between gap-4">
          <div>
            <h2 className="font-serif text-2xl text-[var(--text-primary)] leading-tight">{title}</h2>
            {subtitle && <p className="text-xs text-[var(--text-muted)] mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="px-6 py-5 overflow-y-auto flex-1">{children}</div>
      </div>
    </div>
  );
}
