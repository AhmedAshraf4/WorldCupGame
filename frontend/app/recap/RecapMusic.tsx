"use client";

import { useEffect, useRef, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";

const MUSIC_SRC = "/assets/recap.mp3";
const MUSIC_START_TIME = 32;
const MUSIC_VOLUME = 0.65;

export function RecapMusic({ replayCount }: { replayCount: number }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const enabledRef = useRef(true);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    audio.volume = MUSIC_VOLUME;
    audio.currentTime = MUSIC_START_TIME;

    const tryPlay = () => {
      if (enabledRef.current && !document.hidden && !audio.ended) {
        // Browsers may require a user gesture before playing audible media.
        void audio.play().catch(() => {});
      }
    };

    const unlockAudio = (event: Event) => {
      if (
        event.target instanceof Element &&
        event.target.closest("[data-recap-music-toggle]")
      ) {
        return;
      }
      if (audio.paused) tryPlay();
    };

    const handleVisibility = () => {
      if (document.hidden) audio.pause();
      else tryPlay();
    };

    document.addEventListener("click", unlockAudio);
    document.addEventListener("pointerup", unlockAudio);
    document.addEventListener("keydown", unlockAudio);
    document.addEventListener("visibilitychange", handleVisibility);
    tryPlay();

    return () => {
      document.removeEventListener("click", unlockAudio);
      document.removeEventListener("pointerup", unlockAudio);
      document.removeEventListener("keydown", unlockAudio);
      document.removeEventListener("visibilitychange", handleVisibility);
      audio.pause();
    };
  }, [replayCount]);

  function toggleMusic() {
    const audio = audioRef.current;
    if (!audio) return;

    if (audio.paused) {
      enabledRef.current = true;
      if (audio.ended) audio.currentTime = MUSIC_START_TIME;
      void audio.play().catch(() => {});
    } else {
      enabledRef.current = false;
      audio.pause();
    }
  }

  return (
    <>
      <audio
        ref={audioRef}
        hidden
        src={MUSIC_SRC}
        preload="auto"
        onPlaying={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
      />
      <button
        type="button"
        data-recap-music-toggle
        aria-label={playing ? "Pause recap music" : "Play recap music"}
        title={playing ? "Pause recap music" : "Play recap music"}
        onClick={toggleMusic}
      >
        {playing ? <Volume2 size={19} /> : <VolumeX size={19} />}
      </button>
    </>
  );
}
