"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type RecognitionResult = {
  results: Array<{
    0: {
      transcript: string;
    };
  }>;
};

type SpeechRecognitionConstructor = new () => RecognitionLike;

interface RecognitionLike {
  start: () => void;
  stop: () => void;
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: RecognitionResult) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: unknown) => void) | null;
}

type Role = "user" | "assistant";

type ChatMessage = {
  id: string;
  role: Role;
  content: string;
  createdAt: number;
  meta?: {
    poweredBy?: string;
    operations?: string;
  };
};

type Task = {
  id: string;
  title: string;
  complete: boolean;
};

type WeatherSnapshot = {
  temperature?: number;
  humidity?: number;
  windSpeed?: number;
  description?: string;
  label?: string;
  timestamp: number;
};

type GeoLocation = {
  latitude: number;
  longitude: number;
  label?: string;
};

const DEFAULT_GREETING =
  "Jarvis online. I am synchronised with your personal operations desk and ready to coordinate.";

const QUICK_ACTIONS = [
  {
    id: "status",
    label: "System Status Report",
    prompt: "Jarvis, run a full system status diagnostic.",
  },
  {
    id: "plan",
    label: "Plan My Day",
    prompt:
      "Jarvis, based on the current conditions, help me craft a focused plan for today.",
  },
  {
    id: "ideas",
    label: "Brainstorm Ideas",
    prompt:
      "Jarvis, brainstorm three high-impact ideas I can pursue this week.",
  },
  {
    id: "health",
    label: "Health Check",
    prompt:
      "Jarvis, suggest a short wellness routine I can complete in the next 30 minutes.",
  },
];

export default function Home() {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "greeting",
      role: "assistant",
      content: DEFAULT_GREETING,
      createdAt: Date.now(),
      meta: {
        poweredBy: "operations-core",
      },
    },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [newTask, setNewTask] = useState("");
  const [weather, setWeather] = useState<WeatherSnapshot | null>(null);
  const [location, setLocation] = useState<GeoLocation | null>(null);
  const [opsLog, setOpsLog] = useState<string | null>(null);
  const [micReady, setMicReady] = useState(false);
  const [listening, setListening] = useState(false);
  const [speechEnabled, setSpeechEnabled] = useState(true);

  const recognitionRef = useRef<RecognitionLike | null>(null);
  const latestAssistantMessageRef = useRef<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const { SpeechRecognition, webkitSpeechRecognition } =
      window as typeof window & {
        SpeechRecognition?: SpeechRecognitionConstructor;
        webkitSpeechRecognition?: SpeechRecognitionConstructor;
      };
    const Constructor = SpeechRecognition ?? webkitSpeechRecognition;
    if (Constructor) {
      const recognition = new Constructor();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = "en-US";
      recognition.onresult = (event: RecognitionResult) => {
        const transcript = Array.from(event.results)
          .map((result) => result[0].transcript)
          .join(" ");
        setInput((previous) =>
          previous.length > 0 ? `${previous} ${transcript}` : transcript,
        );
      };
      recognition.onend = () => {
        setListening(false);
      };
      recognition.onerror = () => {
        setListening(false);
      };
      recognitionRef.current = recognition;
      setMicReady(true);
    }
  }, []);

  const speak = useCallback(
    (text: string) => {
      if (typeof window === "undefined") return;
      if (!speechEnabled) return;
      if (!("speechSynthesis" in window)) return;
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 1.05;
      utterance.pitch = 1.0;
      utterance.volume = 0.9;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(utterance);
    },
    [speechEnabled],
  );

  useEffect(() => {
    const last = messages[messages.length - 1];
    if (!last || last.role !== "assistant") return;
    if (last.id === latestAssistantMessageRef.current) return;
    latestAssistantMessageRef.current = last.id;
    speak(last.content);
  }, [messages, speak]);

  useEffect(() => {
    if (!("geolocation" in navigator)) return;
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const snapshot: GeoLocation = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        };
        setLocation(snapshot);
      },
      () => {
        // Silently ignore geolocation errors; manual entry is available.
      },
      { enableHighAccuracy: false, timeout: 5000 },
    );
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const loadWeather = async () => {
      if (!location) return;
      try {
        const params = new URLSearchParams({
          latitude: location.latitude.toString(),
          longitude: location.longitude.toString(),
          current: "temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m",
          timezone: "auto",
        });
        const response = await fetch(
          `https://api.open-meteo.com/v1/forecast?${params.toString()}`,
          { signal: controller.signal },
        );
        if (!response.ok) {
          throw new Error("Failed to fetch weather");
        }
        const payload = await response.json();
        const code = payload.current?.weather_code;
        setWeather({
          temperature: payload.current?.temperature_2m,
          humidity: payload.current?.relative_humidity_2m,
          windSpeed: payload.current?.wind_speed_10m,
          description: typeof code === "number" ? WEATHER_LOOKUP[code] ?? "" : "",
          label: location.label,
          timestamp: Date.now(),
        });
      } catch (weatherError) {
        if ((weatherError as Error).name === "AbortError") return;
        setWeather(null);
      }
    };
    loadWeather();
    return () => controller.abort();
  }, [location]);

  const safeMessagesForAPI = useMemo(
    () =>
      messages.map((message) => ({
        role: message.role,
        content: message.content,
      })),
    [messages],
  );

  const sendMessage = useCallback(
    async (prompt?: string) => {
      const finalInput = (prompt ?? input).trim();
      if (!finalInput) return;

      const userMessage: ChatMessage = {
        id: crypto.randomUUID(),
        role: "user",
        content: finalInput,
        createdAt: Date.now(),
      };
      setMessages((prev) => [...prev, userMessage]);
      if (!prompt) {
        setInput("");
      }
      setLoading(true);

      try {
        const response = await fetch("/api/chat", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            messages: [...safeMessagesForAPI, { role: "user", content: finalInput }],
            context: location
              ? {
                  location,
                }
              : undefined,
          }),
        });

        if (!response.ok) {
          throw new Error(`Request failed: ${response.status}`);
        }
        const payload = await response.json();

        const assistantMessage: ChatMessage = {
          id: crypto.randomUUID(),
          role: "assistant",
          content: payload.content ?? "Jarvis received the request.",
          createdAt: Date.now(),
          meta: payload.meta ?? undefined,
        };

        setMessages((prev) => [...prev, assistantMessage]);
        setOpsLog(payload.meta?.operations ?? null);
      } catch {
        const assistantMessage: ChatMessage = {
          id: crypto.randomUUID(),
          role: "assistant",
          content:
            "Diagnostics signal a problem reaching the strategic model. Please try again shortly.",
          createdAt: Date.now(),
        };
        setMessages((prev) => [...prev, assistantMessage]);
      } finally {
        setLoading(false);
      }
    },
    [input, location, safeMessagesForAPI],
  );

  const toggleListening = useCallback(() => {
    const recognition = recognitionRef.current;
    if (!recognition) return;
    if (listening) {
      recognition.stop();
      setListening(false);
    } else {
      try {
        recognition.start();
        setListening(true);
      } catch {
        setListening(false);
      }
    }
  }, [listening]);

  const handleAddTask = useCallback(() => {
    const title = newTask.trim();
    if (!title) return;
    const task: Task = {
      id: crypto.randomUUID(),
      title,
      complete: false,
    };
    setTasks((prev) => [task, ...prev]);
    setNewTask("");
  }, [newTask]);

  const toggleTask = useCallback((taskId: string) => {
    setTasks((prev) =>
      prev.map((task) =>
        task.id === taskId ? { ...task, complete: !task.complete } : task,
      ),
    );
  }, []);

  const removeTask = useCallback((taskId: string) => {
    setTasks((prev) => prev.filter((task) => task.id !== taskId));
  }, []);

  const opsFragments = useMemo(() => {
    if (!opsLog) return [];
    return opsLog.split("\n\n").map((fragment) => fragment.trim());
  }, [opsLog]);

  return (
    <div className="min-h-screen bg-gradient-to-br from-zinc-950 via-slate-900 to-zinc-900 text-zinc-50">
      <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col gap-6 px-4 py-10 md:flex-row md:px-10">
        <section className="flex flex-1 flex-col gap-6">
          <header className="rounded-3xl border border-white/10 bg-white/5 p-6 backdrop-blur-md shadow-[0_20px_60px_-20px_rgba(15,15,35,0.75)]">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div>
                <p className="text-sm uppercase tracking-[0.3em] text-slate-300">
                  Personal AI Command
                </p>
                <h1 className="mt-1 text-3xl font-semibold text-white md:text-4xl">
                  Jarvis Operations Console
                </h1>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/10 px-4 py-3 text-right text-xs text-slate-200">
                <p>{new Date().toLocaleDateString(undefined, { dateStyle: "full" })}</p>
                <p className="text-lg font-medium text-white">
                  {new Date().toLocaleTimeString(undefined, {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </p>
              </div>
            </div>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <div className="rounded-2xl border border-white/10 bg-black/20 px-4 py-3 text-sm text-slate-200">
                <p className="text-xs uppercase tracking-[0.2em] text-slate-400">
                  Session Status
                </p>
                <p className="mt-1 text-base text-white">
                  {loading ? "Routing latest directive..." : "Standing by for directives."}
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-black/20 px-4 py-3 text-sm text-slate-200">
                <p className="text-xs uppercase tracking-[0.2em] text-slate-400">
                  Voice Link
                </p>
                <p className="mt-1 text-base text-white">
                  {micReady
                    ? listening
                      ? "Live transcription active."
                      : "Microphone ready."
                    : "Microphone offline."}
                </p>
              </div>
            </div>
          </header>

          <main className="flex flex-1 flex-col gap-4 rounded-3xl border border-white/10 bg-white/5 p-6 backdrop-blur-md shadow-[0_20px_60px_-20px_rgba(15,15,35,0.65)]">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-white">Mission Feed</h2>
              <button
                onClick={() => setSpeechEnabled((prev) => !prev)}
                className="rounded-full border border-white/20 bg-white/10 px-4 py-2 text-xs font-medium uppercase tracking-[0.2em] text-slate-200 transition hover:border-white/40 hover:bg-white/20"
              >
                {speechEnabled ? "Mute Voice" : "Enable Voice"}
              </button>
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto pr-1">
              {messages.map((message) => (
                <article
                  key={message.id}
                  className={`max-w-3xl rounded-3xl border px-5 py-4 text-sm leading-relaxed shadow transition ${
                    message.role === "assistant"
                      ? "ml-0 border-white/15 bg-white/10 text-white"
                      : "ml-auto border-cyan-500/30 bg-cyan-500/20 text-cyan-50"
                  }`}
                >
                  <header className="mb-2 flex items-center justify-between text-xs uppercase tracking-[0.3em] text-slate-300">
                    <span>{message.role === "assistant" ? "Jarvis" : "Operator"}</span>
                    <span>{new Date(message.createdAt).toLocaleTimeString()}</span>
                  </header>
                  <p className="whitespace-pre-line text-sm">{message.content}</p>
                  {message.meta?.poweredBy && (
                    <p className="mt-3 text-[10px] uppercase tracking-[0.3em] text-slate-400">
                      Powered by {message.meta.poweredBy}
                    </p>
                  )}
                </article>
              ))}
            </div>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void sendMessage();
              }}
              className="mt-2 flex flex-col gap-3 rounded-3xl border border-white/10 bg-black/30 p-4"
            >
              <textarea
                value={input}
                onChange={(event) => setInput(event.target.value)}
                rows={3}
                placeholder="Relay your directive to Jarvis..."
                className="w-full resize-none rounded-2xl border border-white/10 bg-black/10 px-4 py-3 text-sm text-white outline-none transition focus:border-cyan-400/70 focus:bg-black/20"
              />
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2 text-xs text-slate-300">
                  <button
                    type="button"
                    onClick={toggleListening}
                    disabled={!micReady}
                    className={`rounded-full border px-3 py-1.5 uppercase tracking-[0.3em] transition ${
                      listening
                        ? "border-rose-400/80 bg-rose-500/20 text-rose-200"
                        : micReady
                        ? "border-white/20 bg-white/10 text-slate-100 hover:border-white/40 hover:bg-white/20"
                        : "cursor-not-allowed border-white/10 bg-white/5 text-slate-500"
                    }`}
                  >
                    {listening ? "Listening…" : "Voice Capture"}
                  </button>
                  <span className="hidden opacity-60 sm:block">
                    {micReady
                      ? "Dictate commands hands-free."
                      : "Enable microphone to issue spoken commands."}
                  </span>
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="flex items-center justify-center gap-2 rounded-full bg-cyan-500 px-8 py-2 text-sm font-semibold uppercase tracking-[0.3em] text-cyan-950 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:bg-cyan-500/60"
                >
                  {loading ? "Routing..." : "Send Directive"}
                </button>
              </div>
            </form>
            <div className="grid gap-3 sm:grid-cols-2">
              {QUICK_ACTIONS.map((action) => (
                <button
                  key={action.id}
                  onClick={() => void sendMessage(action.prompt)}
                  className="rounded-3xl border border-white/15 bg-white/5 px-4 py-3 text-left text-sm text-slate-100 transition hover:border-cyan-400/60 hover:bg-cyan-500/10"
                >
                  <p className="text-xs uppercase tracking-[0.3em] text-slate-300">
                    Quick Directive
                  </p>
                  <p className="mt-1 text-base font-medium text-white">{action.label}</p>
                  <p className="mt-2 text-xs text-slate-300">{action.prompt}</p>
                </button>
              ))}
            </div>
          </main>
        </section>

        <aside className="flex w-full flex-col gap-6 md:w-[320px]">
          <div className="rounded-3xl border border-white/10 bg-white/5 p-5 backdrop-blur-md shadow-[0_20px_60px_-20px_rgba(10,10,25,0.7)]">
            <h2 className="text-lg font-semibold text-white">Action Register</h2>
            <p className="mt-1 text-xs uppercase tracking-[0.3em] text-slate-400">
              Mission tasks
            </p>
            <div className="mt-4 flex gap-2">
              <input
                value={newTask}
                onChange={(event) => setNewTask(event.target.value)}
                placeholder="Add tactical task"
                className="flex-1 rounded-2xl border border-white/10 bg-black/20 px-3 py-2 text-xs text-white outline-none transition focus:border-cyan-400/70 focus:bg-black/40"
              />
              <button
                onClick={handleAddTask}
                className="rounded-2xl bg-cyan-500 px-4 py-2 text-xs font-semibold uppercase tracking-[0.3em] text-cyan-950 transition hover:bg-cyan-400"
              >
                Add
              </button>
            </div>
            <ul className="mt-4 space-y-2">
              {tasks.length === 0 && (
                <li className="rounded-2xl border border-dashed border-white/10 px-3 py-4 text-center text-xs text-slate-400">
                  No active tasks. Deploy a new objective.
                </li>
              )}
              {tasks.map((task) => (
                <li
                  key={task.id}
                  className="flex items-center justify-between rounded-2xl border border-white/10 bg-black/20 px-3 py-3 text-sm"
                >
                  <label className="flex items-center gap-2 text-slate-100">
                    <input
                      type="checkbox"
                      checked={task.complete}
                      onChange={() => toggleTask(task.id)}
                      className="h-4 w-4 rounded border border-white/30 bg-transparent accent-cyan-500"
                    />
                    <span className={task.complete ? "line-through opacity-70" : ""}>
                      {task.title}
                    </span>
                  </label>
                  <button
                    onClick={() => removeTask(task.id)}
                    className="text-xs uppercase tracking-[0.3em] text-slate-400 transition hover:text-rose-300"
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-3xl border border-white/10 bg-white/5 p-5 backdrop-blur-md shadow-[0_20px_60px_-20px_rgba(10,10,25,0.7)]">
            <h2 className="text-lg font-semibold text-white">Environmental Intel</h2>
            <p className="mt-1 text-xs uppercase tracking-[0.3em] text-slate-400">
              Weather conditions
            </p>
            {weather ? (
              <div className="mt-4 space-y-3 text-sm text-slate-100">
                <p className="text-2xl font-semibold text-white">
                  {weather.temperature != null ? `${weather.temperature}°C` : "--"}
                </p>
                <p>{weather.description || "Conditions nominal."}</p>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <p className="uppercase tracking-[0.3em] text-slate-400">Humidity</p>
                    <p className="text-white">
                      {weather.humidity != null ? `${weather.humidity}%` : "--"}
                    </p>
                  </div>
                  <div>
                    <p className="uppercase tracking-[0.3em] text-slate-400">Wind</p>
                    <p className="text-white">
                      {weather.windSpeed != null ? `${weather.windSpeed} km/h` : "--"}
                    </p>
                  </div>
                </div>
                <p className="text-[10px] uppercase tracking-[0.3em] text-slate-400">
                  Updated {new Date(weather.timestamp).toLocaleTimeString()}
                </p>
              </div>
            ) : (
              <p className="mt-4 rounded-2xl border border-dashed border-white/15 px-3 py-6 text-center text-xs text-slate-300">
                Weather intelligence offline. Grant location access or configure manually.
              </p>
            )}
            <div className="mt-4 space-y-2 text-xs text-slate-300">
              <p className="uppercase tracking-[0.3em] text-slate-400">
                Manual Location Override
              </p>
              <div className="flex flex-col gap-2">
                <input
                  type="text"
                  placeholder="Latitude"
                  inputMode="decimal"
                  className="rounded-2xl border border-white/10 bg-black/20 px-3 py-2 text-white outline-none transition focus:border-cyan-400/70"
                  onBlur={(event) => {
                    const value = parseFloat(event.target.value);
                    if (Number.isFinite(value) && location) {
                      setLocation({ ...location, latitude: value });
                    }
                  }}
                />
                <input
                  type="text"
                  placeholder="Longitude"
                  inputMode="decimal"
                  className="rounded-2xl border border-white/10 bg-black/20 px-3 py-2 text-white outline-none transition focus:border-cyan-400/70"
                  onBlur={(event) => {
                    const value = parseFloat(event.target.value);
                    if (Number.isFinite(value) && location) {
                      setLocation({ ...location, longitude: value });
                    }
                  }}
                />
                <input
                  type="text"
                  placeholder="Location label"
                  className="rounded-2xl border border-white/10 bg-black/20 px-3 py-2 text-white outline-none transition focus:border-cyan-400/70"
                  onBlur={(event) => {
                    const value = event.target.value.trim();
                    if (location) {
                      setLocation({ ...location, label: value || undefined });
                    } else if (value) {
                      setLocation({
                        latitude: 0,
                        longitude: 0,
                        label: value,
                      });
                    }
                  }}
                />
              </div>
            </div>
          </div>

          <div className="rounded-3xl border border-white/10 bg-white/5 p-5 backdrop-blur-md shadow-[0_20px_60px_-20px_rgba(10,10,25,0.7)]">
            <h2 className="text-lg font-semibold text-white">Operations Feed</h2>
            <p className="mt-1 text-xs uppercase tracking-[0.3em] text-slate-400">
              Latest diagnostics
            </p>
            {opsFragments.length > 0 ? (
              <ul className="mt-4 space-y-3 text-sm text-slate-100">
                {opsFragments.map((fragment, index) => (
                  <li
                    key={`${fragment}-${index}`}
                    className="rounded-2xl border border-white/10 bg-black/20 px-3 py-3"
                  >
                    <p className="whitespace-pre-line text-sm leading-relaxed">
                      {fragment}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-4 rounded-2xl border border-dashed border-white/15 px-3 py-6 text-center text-xs text-slate-300">
                Awaiting mission data. Engage Jarvis for live diagnostics.
              </p>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

const WEATHER_LOOKUP: Record<number, string> = {
  0: "Clear sky",
  1: "Mainly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Fog",
  48: "Rime fog",
  51: "Light drizzle",
  53: "Moderate drizzle",
  55: "Dense drizzle",
  56: "Light freezing drizzle",
  57: "Dense freezing drizzle",
  61: "Light rain",
  63: "Moderate rain",
  65: "Heavy rain",
  66: "Light freezing rain",
  67: "Heavy freezing rain",
  71: "Light snow",
  73: "Moderate snow",
  75: "Heavy snow",
  77: "Snow grains",
  80: "Light rain showers",
  81: "Moderate rain showers",
  82: "Heavy rain showers",
  85: "Light snow showers",
  86: "Heavy snow showers",
  95: "Thunderstorm",
  96: "Thunderstorm with light hail",
  99: "Thunderstorm with heavy hail",
};
