"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Voice input through the browser's own speech recognition (Chrome, Edge, Safari). `supported` is
 * false elsewhere (Firefox), and the mic button is then left out.
 *
 * It keeps listening through short pauses, as people do when thinking out a question, and stops
 * on its own after a longer silence, on the mic button, or when the question is sent.
 */

type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

type RecognitionConstructor = new () => Recognition;

function recognitionClass(): RecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Stop after this long without new words, once something was heard. */
const SILENCE_MS = 3500;
/** Stop if nothing at all is heard for this long. */
const NOTHING_MS = 8000;

export type DictationError = "denied" | "no-speech" | "no-mic" | "unavailable" | "failed";

/**
 * `onText(text)` gets the whole dictated text so far (final plus what is still being heard), to be
 * added after whatever was in the box when dictation started.
 */
export function useDictation(onText: (text: string) => void, onError?: (error: DictationError) => void) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<Recognition | null>(null);
  const timerRef = useRef<number | null>(null);
  const onTextRef = useRef(onText);
  const onErrorRef = useRef(onError);
  onTextRef.current = onText;
  onErrorRef.current = onError;

  const clearTimer = () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
  };

  useEffect(() => {
    setSupported(recognitionClass() !== null);
    return () => {
      clearTimer();
      recognitionRef.current?.abort();
    };
  }, []);

  const stop = useCallback(() => {
    clearTimer();
    recognitionRef.current?.stop();
  }, []);

  const start = useCallback(() => {
    const Recognition = recognitionClass();
    if (!Recognition || recognitionRef.current) return;
    const recognition = new Recognition();
    recognition.lang = navigator.language?.startsWith("en") ? navigator.language : "en-GB";
    recognition.interimResults = true;
    recognition.continuous = true;
    let heard = false;
    let reported = false;
    const report = (error: DictationError) => {
      if (reported) return;
      reported = true;
      onErrorRef.current?.(error);
    };
    const arm = (ms: number, silent: boolean) => {
      clearTimer();
      timerRef.current = window.setTimeout(() => {
        if (!silent) report("no-speech");
        recognition.stop();
      }, ms);
    };
    recognition.onresult = (event) => {
      // Rebuilt from every result each time: browsers revise earlier words as they hear more.
      let text = "";
      for (let i = 0; i < event.results.length; i += 1) text += event.results[i][0].transcript;
      text = text.replace(/\s+/g, " ").trimStart();
      if (text.trim()) heard = true;
      onTextRef.current(text);
      arm(SILENCE_MS, true);
    };
    recognition.onerror = (event) => {
      if (event.error === "aborted" || (event.error === "no-speech" && heard)) return;
      report(
        event.error === "not-allowed" || event.error === "service-not-allowed"
          ? "denied"
          : event.error === "no-speech"
            ? "no-speech"
            : event.error === "audio-capture"
              ? "no-mic"
              : event.error === "network" || event.error === "language-not-supported"
                ? "unavailable"
                : "failed",
      );
    };
    recognition.onend = () => {
      clearTimer();
      recognitionRef.current = null;
      setListening(false);
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
      setListening(true);
      arm(NOTHING_MS, false);
    } catch {
      clearTimer();
      recognitionRef.current = null;
      report("failed");
    }
  }, []);

  return { supported, listening, start, stop };
}
