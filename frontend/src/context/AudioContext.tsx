import React, { createContext, useContext, useEffect, useState } from "react";
import { audioEngine } from "../lib/audioEngine";

interface AudioContextValue {
  muted: boolean;
  volume: number;
  toggleMute: () => void;
  setVolume: (vol: number) => void;
}

const AudioContext = createContext<AudioContextValue | null>(null);

export function AudioProvider({ children }: { children: React.ReactNode }) {
  const [muted, setMuted] = useState<boolean>(() => audioEngine.isMuted());
  const [volume, setVolumeState] = useState<number>(() => audioEngine.getVolume());

  useEffect(() => {
    const unlockOnce = () => {
      audioEngine.unlock();
      window.removeEventListener("pointerdown", unlockOnce);
      window.removeEventListener("keydown", unlockOnce);
    };
    window.addEventListener("pointerdown", unlockOnce, { passive: true });
    window.addEventListener("keydown", unlockOnce, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", unlockOnce);
      window.removeEventListener("keydown", unlockOnce);
    };
  }, []);

  const toggleMute = () => {
    audioEngine.unlock();
    const next = !muted;
    audioEngine.setMuted(next);
    setMuted(next);
    if (!next) {
      audioEngine.click();
    }
  };

  const setVolume = (vol: number) => {
    audioEngine.unlock();
    const clamped = Math.min(1, Math.max(0, vol));
    audioEngine.setVolume(clamped);
    setVolumeState(clamped);
    if (clamped > 0 && muted) {
      audioEngine.setMuted(false);
      setMuted(false);
    }
  };

  return (
    <AudioContext.Provider value={{ muted, volume, toggleMute, setVolume }}>
      {children}
    </AudioContext.Provider>
  );
}

export function useAudio(): AudioContextValue {
  const ctx = useContext(AudioContext);
  if (!ctx) throw new Error("useAudio must be used inside AudioProvider");
  return ctx;
}
