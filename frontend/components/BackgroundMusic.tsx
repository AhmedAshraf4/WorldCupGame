"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

const MUSIC_SRC = "/assets/bg.mp3";
const MUSIC_VOLUME = 0.35;
const MUSIC_START_TIME_SECONDS = 2 * 60;

export function BackgroundMusic() {
  const pathname = usePathname();
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const shouldPlay = pathname !== "/login" && pathname !== "/recap";
    if (!shouldPlay) {
      audioRef.current?.pause();
      return;
    }

    if (!audioRef.current) {
      const audio = new Audio(MUSIC_SRC);
      audio.loop = false;
      audio.preload = "auto";
      audio.volume = MUSIC_VOLUME;
      audio.addEventListener(
        "loadedmetadata",
        () => {
          audio.currentTime = Math.min(MUSIC_START_TIME_SECONDS, audio.duration);
        },
        { once: true },
      );
      audioRef.current = audio;
    }

    const audio = audioRef.current;
    let active = true;

    function removeUnlockListeners() {
      document.removeEventListener("pointerdown", unlockAudio, true);
      document.removeEventListener("touchstart", unlockAudio, true);
      document.removeEventListener("click", unlockAudio, true);
      document.removeEventListener("keydown", unlockAudio, true);
    }

    async function tryPlay() {
      if (!active) return;

      try {
        if (
          audio.readyState >= HTMLMediaElement.HAVE_METADATA &&
          audio.currentTime < MUSIC_START_TIME_SECONDS
        ) {
          audio.currentTime = Math.min(MUSIC_START_TIME_SECONDS, audio.duration);
        }
        await audio.play();
        removeUnlockListeners();
      } catch {
        if (!active) return;
        document.addEventListener("pointerdown", unlockAudio, true);
        document.addEventListener("touchstart", unlockAudio, true);
        document.addEventListener("click", unlockAudio, true);
        document.addEventListener("keydown", unlockAudio, true);
      }
    }

    function unlockAudio() {
      void tryPlay();
    }

    void tryPlay();

    return () => {
      active = false;
      removeUnlockListeners();
    };
  }, [pathname]);

  return null;
}
