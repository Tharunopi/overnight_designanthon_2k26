import React, { useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Globe2, Mic, Send, Square, Upload, Volume2, VolumeX } from "lucide-react";
import { apiRequest, VoiceQueryResponse } from "../api/client";
import { SpotlightCard } from "./SpotlightCard";

interface VoiceAssistantWidgetProps {
  claimId: string;
  claimNumber?: string;
  defaultLanguage?: string;
}

const LANGUAGES = [
  { code: "en", label: "English", locale: "en-IN", placeholder: "Ask: What is covered? Any missing docs?" },
  { code: "hi", label: "हिन्दी (Hindi)", locale: "hi-IN", placeholder: "पूछें: मेरे दावे की स्थिति क्या है?" },
  { code: "ta", label: "தமிழ் (Tamil)", locale: "ta-IN", placeholder: "கேளுங்கள்: கோரிக்கை நிலை என்ன?" },
  { code: "te", label: "తెలుగు (Telugu)", locale: "te-IN", placeholder: "అడగండి: క్లెయిమ్ స్థితి ఏమిటి?" },
  { code: "es", label: "Español (Spanish)", locale: "es-ES", placeholder: "Pregunta: ¿Cuál es el estado del reclamo?" },
];

const QUICK_PROMPTS: Record<string, string[]> = {
  en: ["What is my claim status?", "What is covered by policy?", "Any missing documents?", "What is my estimated cost?"],
  hi: ["मेरे दावे की स्थिति क्या है?", "पॉलिसी में क्या कवर है?", "कौन से दस्तावेज़ लंबित हैं?", "अनुमानित खर्च कितना है?"],
  ta: ["என் கோரிக்கை நிலை என்ன?", "பாலிசி விதிகள் என்ன?", "தேவையான ஆவணங்கள் என்ன?"],
  te: ["నా క్లెయిమ్ స్థితి ఏమిటి?", "పాలసీలో ఏమి కవర్ అవుతుంది?", "అవసరమైన పత్రాలు ఏమిటి?"],
  es: ["¿Cuál es el estado del reclamo?", "¿Qué cubre la póliza?", "¿Faltan documentos?"],
};

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export const VoiceAssistantWidget: React.FC<VoiceAssistantWidgetProps> = ({
  claimId,
  claimNumber,
  defaultLanguage = "en",
}) => {
  const [language, setLanguage] = useState(defaultLanguage);
  const [queryText, setQueryText] = useState("");
  const [listeningMode, setListeningMode] = useState<"idle" | "speech" | "recording">("idle");
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [speaking, setSpeaking] = useState(false);
  const [speechNote, setSpeechNote] = useState<string | null>(null);
  const [response, setResponse] = useState<VoiceQueryResponse | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  const activeLang = LANGUAGES.find((l) => l.code === language) || LANGUAGES[0];

  const stopMediaResources = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.stop();
      }
      stopMediaResources();
    };
  }, []);

  const speakText = (text: string, locale: string) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = locale;
    const voices = window.speechSynthesis.getVoices?.() || [];
    const matched =
      voices.find((v) => v.lang.toLowerCase() === locale.toLowerCase()) ||
      voices.find((v) => v.lang.toLowerCase().startsWith(locale.split("-")[0].toLowerCase()));
    if (matched) utter.voice = matched;
    utter.onstart = () => setSpeaking(true);
    utter.onend = () => setSpeaking(false);
    utter.onerror = () => setSpeaking(false);
    window.speechSynthesis.speak(utter);
  };

  const stopSpeaking = () => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setSpeaking(false);
  };

  const voiceMut = useMutation({
    mutationFn: (text: string) =>
      apiRequest<VoiceQueryResponse>(`/claims/${claimId}/voice-query`, {
        method: "POST",
        body: JSON.stringify({ query_text: text, language }),
      }),
    onSuccess: (data) => {
      setResponse(data);
      speakText(data.answer_text, data.tts_locale);
    },
  });

  const audioMut = useMutation({
    mutationFn: ({ blob, filename }: { blob: Blob; filename: string }) => {
      const fd = new FormData();
      fd.append("language", language);
      fd.append("query_text", queryText.trim() || "__AUDIO_RECORDING__");
      fd.append("audio", blob, filename);
      return apiRequest<VoiceQueryResponse>(`/claims/${claimId}/voice-audio`, {
        method: "POST",
        body: fd,
      });
    },
    onSuccess: (data) => {
      setResponse(data);
      speakText(data.answer_text, data.tts_locale);
    },
  });

  const handleSend = (textOverride?: string) => {
    const q = (textOverride ?? queryText).trim();
    if (!q || !claimId) return;
    if (textOverride) setQueryText(textOverride);
    setSpeechNote(null);
    voiceMut.mutate(q);
  };

  const startMediaRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setSpeechNote(
        "Microphone capture is unavailable in this browser context. Type your question, click a prompt chip, or upload an audio clip."
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      chunksRef.current = [];
      const preferredMime =
        typeof MediaRecorder.isTypeSupported === "function" && MediaRecorder.isTypeSupported("audio/webm")
          ? "audio/webm"
          : "";
      const recorder = preferredMime ? new MediaRecorder(stream, { mimeType: preferredMime }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stopMediaResources();
        setListeningMode("idle");
        setRecordSeconds(0);
        const mimeType = recorder.mimeType || "audio/webm";
        const recordedBlob = new Blob(chunksRef.current, { type: mimeType });
        if (recordedBlob.size > 0) {
          setSpeechNote(null);
          audioMut.mutate({ blob: recordedBlob, filename: "voice-query.webm" });
        } else {
          setSpeechNote("No audio frames captured — please check your microphone input device.");
        }
      };

      setRecordSeconds(0);
      setListeningMode("recording");
      setSpeechNote(`Recording audio in ${activeLang.label} — click Stop & Send when finished.`);
      recorder.start();
      timerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch (err) {
      stopMediaResources();
      setListeningMode("idle");
      const name = err instanceof Error ? err.name : "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        setSpeechNote(
          "Microphone permission was denied by the browser or OS. Allow mic access or use text / audio upload below."
        );
      } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        setSpeechNote("No microphone hardware detected on this machine. Use text input or upload an audio file.");
      } else {
        setSpeechNote(
          `Microphone error (${err instanceof Error ? err.message : "unavailable"}). Use text input or upload an audio clip.`
        );
      }
    }
  };

  const handleMicToggle = () => {
    // Stop active session if already listening/recording
    if (listeningMode === "speech") {
      recognitionRef.current?.stop();
      setListeningMode("idle");
      return;
    }
    if (listeningMode === "recording") {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.stop();
      }
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const Rec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!Rec) {
      void startMediaRecording();
      return;
    }

    try {
      const recognition = new Rec();
      recognitionRef.current = recognition;
      recognition.lang = activeLang.locale;
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      setListeningMode("speech");
      setSpeechNote(`Listening in ${activeLang.label}...`);

      let handledFallback = false;
      recognition.onresult = (ev) => {
        const spoken = ev.results?.[0]?.[0]?.transcript || "";
        setListeningMode("idle");
        setSpeechNote(null);
        if (spoken) {
          handleSend(spoken);
        }
      };
      recognition.onerror = (ev) => {
        const code = ev?.error || "unknown";
        setListeningMode("idle");
        if (code === "network" || code === "service-not-allowed" || code === "language-not-supported") {
          handledFallback = true;
          void startMediaRecording();
        } else if (code === "not-allowed") {
          setSpeechNote("Microphone permission denied — allow microphone access in your browser settings.");
        } else if (code === "no-speech") {
          setSpeechNote("No speech detected — try speaking again or use text input.");
        } else {
          handledFallback = true;
          void startMediaRecording();
        }
      };
      recognition.onend = () => {
        if (!handledFallback) {
          setListeningMode((prev) => (prev === "speech" ? "idle" : prev));
        }
      };
      recognition.start();
    } catch {
      void startMediaRecording();
    }
  };

  const handleAudioFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSpeechNote(null);
    audioMut.mutate({ blob: file, filename: file.name });
    e.target.value = "";
  };

  const isBusy = voiceMut.isPending || audioMut.isPending;

  return (
    <SpotlightCard interactive={false} className="p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Volume2 className="h-4 w-4 text-teal-700" />
            Multilingual Voice Status Agent {claimNumber ? `(${claimNumber})` : ""}
          </h2>
          <p className="text-xs text-slate-500">
            Ask claim status, policy coverage, or missing document questions in 5 languages.
          </p>
        </div>
        <div className="relative flex items-center">
          <Globe2 className="h-3.5 w-3.5 text-teal-700 absolute left-2.5 pointer-events-none" />
          <select
            aria-label="Voice assistant language"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            className="glass-input pl-8 pr-3 py-1.5 text-xs font-semibold"
          >
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>{l.label}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Quick-Ask Prompt Chips */}
      <div className="flex flex-wrap gap-1.5">
        {(QUICK_PROMPTS[language] || QUICK_PROMPTS.en).map((prompt) => (
          <button
            key={prompt}
            type="button"
            onClick={() => handleSend(prompt)}
            className="rounded-full bg-teal-500/10 hover:bg-teal-500/20 border border-teal-500/20 px-3 py-1 text-[11px] font-semibold text-teal-900 transition"
          >
            {prompt}
          </button>
        ))}
      </div>

      {/* Input + Mic + Audio File Bar */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={handleMicToggle}
          aria-label={listeningMode !== "idle" ? "Stop voice microphone" : "Start voice microphone"}
          className={`px-3 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition ${
            listeningMode !== "idle"
              ? "bg-rose-600 text-white border-rose-600 animate-pulse"
              : "btn-glass"
          }`}
        >
          {listeningMode !== "idle" ? <Square className="h-3.5 w-3.5" /> : <Mic className="h-4 w-4 text-teal-700" />}
          <span>
            {listeningMode === "recording"
              ? `Stop & Send (${recordSeconds}s)`
              : listeningMode === "speech"
              ? "Stop Listening"
              : "Speak"}
          </span>
        </button>

        <label className="btn-glass px-3 py-2 text-xs inline-flex items-center gap-1.5 cursor-pointer" title="Upload recorded audio query">
          <Upload className="h-3.5 w-3.5 text-teal-700" />
          <span>Audio</span>
          <input
            type="file"
            aria-label="Upload audio clip"
            accept="audio/*,.wav,.mp3,.webm,.ogg"
            onChange={handleAudioFileUpload}
            className="hidden"
          />
        </label>

        <input
          aria-label="Voice query text"
          value={queryText}
          onChange={(e) => setQueryText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleSend();
            }
          }}
          placeholder={activeLang.placeholder}
          className="flex-1 min-w-[160px] glass-input px-3 py-2 text-xs"
        />

        <button
          type="button"
          onClick={() => handleSend()}
          disabled={!queryText.trim() || isBusy}
          className="btn-luminous px-4 py-2 text-xs inline-flex items-center gap-1.5 disabled:opacity-40"
        >
          <Send className="h-3.5 w-3.5" />
          {isBusy ? "Asking..." : "Ask"}
        </button>
      </div>

      {speechNote && <p className="text-xs text-amber-800">{speechNote}</p>}
      {(voiceMut.error || audioMut.error) && (
        <p role="alert" className="text-xs text-rose-600">
          {(voiceMut.error instanceof Error ? voiceMut.error.message : null) ||
            (audioMut.error instanceof Error ? audioMut.error.message : "Voice query failed")}
        </p>
      )}

      {response && (
        <div className="rounded-2xl bg-white/80 border border-white p-4 space-y-2.5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-teal-500/15 text-teal-900 px-2.5 py-0.5 font-mono font-bold">
                {response.intent}
              </span>
              <span className="font-mono text-slate-500">
                {response.provider_name} • {response.tts_locale}
              </span>
            </div>
            <button
              type="button"
              onClick={() => (speaking ? stopSpeaking() : speakText(response.answer_text, response.tts_locale))}
              className="inline-flex items-center gap-1 text-teal-800 font-bold hover:underline"
            >
              {speaking ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
              {speaking ? "Stop Audio" : "Play Audio"}
            </button>
          </div>
          <p className="text-sm text-slate-900 leading-relaxed font-medium">{response.answer_text}</p>
          {response.cited_clauses.length > 0 && (
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              <span className="text-slate-500 font-semibold">Cited Clauses:</span>
              {response.cited_clauses.map((cid) => (
                <span key={cid} className="font-mono rounded bg-slate-900/5 border border-slate-300/60 px-2 py-0.5 text-teal-900">
                  {cid}
                </span>
              ))}
            </div>
          )}
          <p className="text-[11px] text-slate-500 italic">{response.disclaimer}</p>
        </div>
      )}
    </SpotlightCard>
  );
};
