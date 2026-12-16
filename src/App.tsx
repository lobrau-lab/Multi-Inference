import React, { useState, useEffect, useRef } from "react";
import { io } from "socket.io-client";
import {
  MessageSquare,
  Terminal,
  Database,
  Settings,
  Plus,
  Search,
  Play,
  Pause,
  Trash2,
  Sun,
  Moon,
  X,
} from "lucide-react";
import {
  Attachment,
  Message,
  ModelConfig,
  OrchestrationMode,
  Thread,
} from "./types";
import {
  requestThreadSynthesis,
  requestThreadTitle,
  streamModelResponse,
} from "./services/gemini";
import { ChatWorkspace, StreamingDraft } from "./components/ChatWorkspace";
import { PipelineStudio } from "./components/PipelineStudio";
import { PoolExplorer } from "./components/PoolExplorer";
import { DatasetEditor } from "./components/DatasetEditor";
import { ModelHub } from "./components/ModelHub";

type ViewId = "chat" | "pipeline" | "pool" | "settings";

interface ToastItem {
  id: string;
  message: string;
  tone: "info" | "success" | "error";
}

export default function App() {
  const [view, setView] = useState<ViewId>("chat");
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    const saved = localStorage.getItem("llm_hub_theme");
    return saved ? saved === "dark" : true;
  });
  const [threads, setThreads] = useState<Thread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [models, setModels] = useState<ModelConfig[]>([]);
  const [mode, setMode] = useState<OrchestrationMode>("broadcast");
  const [isAutonomous, setIsAutonomous] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [streamingDrafts, setStreamingDrafts] = useState<StreamingDraft[]>([]);
  const [selectedMessageForEditor, setSelectedMessageForEditor] = useState<Message | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const abortRef = useRef<AbortController | null>(null);
  const autoLoopRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const messagesRef = useRef<Message[]>([]);
  const isAutonomousRef = useRef(false);
  const socketRef = useRef<any>(null);

  const notify = (message: string, tone: "info" | "success" | "error" = "info") => {
    const id = crypto.randomUUID();
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  };

  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
    localStorage.setItem("llm_hub_theme", darkMode ? "dark" : "light");
  }, [darkMode]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    isAutonomousRef.current = isAutonomous;
  }, [isAutonomous]);

  const fetchThreads = async () => {
    const res = await fetch("/api/threads");
    if (!res.ok) return;
    const data: Thread[] = await res.json();
    setThreads(data);
    if (data.length > 0 && !activeThreadId) {
      setActiveThreadId(data[0].id);
      if (data[0].mode) setMode(data[0].mode);
    }
  };

  const fetchModels = async () => {
    const res = await fetch("/api/models");
    if (res.ok) setModels(await res.json());
  };

  const fetchMessages = async (threadId: string) => {
    const res = await fetch(`/api/threads/${threadId}/messages`);
    if (res.ok) setMessages(await res.json());
  };

  useEffect(() => {
    fetchThreads();
    fetchModels();
  }, []);

  // Real-time Socket.IO synchronization across browser tabs
  useEffect(() => {
    const socket = io();
    socketRef.current = socket;

    socket.on("threads:changed", () => {
      fetchThreads();
    });

    socket.on("thread:message", (incoming: Message) => {
      setMessages((prev) => (prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]));
    });

    socket.on(
      "thread:vote",
      ({
        messageId,
        turnGroupId,
        isWinner,
      }: {
        messageId: string;
        turnGroupId: string | null;
        isWinner: boolean;
      }) => {
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id === messageId) return { ...m, is_winner: isWinner };
            if (turnGroupId && m.turn_group_id === turnGroupId && isWinner) {
              return { ...m, is_winner: false };
            }
            return m;
          })
        );
      }
    );

    socket.on("thread:message-deleted", ({ id }: { id: string }) => {
      setMessages((prev) => prev.filter((m) => m.id !== id));
    });

    return () => {
      socket.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!activeThreadId) return;
    fetchMessages(activeThreadId);
    socketRef.current?.emit("join-thread", activeThreadId);
    const current = threads.find((t) => t.id === activeThreadId);
    if (current?.mode) setMode(current.mode);

    return () => {
      socketRef.current?.emit("leave-thread", activeThreadId);
    };
  }, [activeThreadId]);

  // Autonomous Collaboration Loop
  useEffect(() => {
    if (autoLoopRef.current) {
      clearTimeout(autoLoopRef.current);
      autoLoopRef.current = null;
    }

    if (!isAutonomous || !activeThreadId) return;

    const tick = async () => {
      if (!isAutonomousRef.current || !activeThreadId) return;
      const autoModels = models.filter((m) => m.is_enabled && m.is_autonomous_enabled);
      if (autoModels.length === 0) {
        autoLoopRef.current = setTimeout(tick, 10000);
        return;
      }

      const chosen = autoModels[Math.floor(Math.random() * autoModels.length)];
      try {
        const res = await streamModelResponse(chosen, messagesRef.current, "", {
          isAutonomous: true,
        });
        if (res.content && isAutonomousRef.current) {
          const msg: Message = {
            id: crypto.randomUUID(),
            thread_id: activeThreadId,
            sender_type: "model",
            sender_id: chosen.display_name,
            model_config_id: chosen.id,
            content: res.content,
            thought_summary: res.thoughtSummary || null,
            citations: res.citations,
            latency_ms: res.latencyMs,
            timestamp: new Date().toISOString(),
            is_autonomous: true,
          };
          await saveMessage(msg);
        }
      } catch {
        // Silent retry on next interval
      }

      if (isAutonomousRef.current) {
        autoLoopRef.current = setTimeout(
          tick,
          Math.max(10, chosen.autonomous_interval_seconds) * 1000
        );
      }
    };

    autoLoopRef.current = setTimeout(tick, 6000);
    return () => {
      if (autoLoopRef.current) clearTimeout(autoLoopRef.current);
    };
  }, [isAutonomous, activeThreadId, models]);

  const saveMessage = async (msg: Message) => {
    setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
    await fetch("/api/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(msg),
    });
  };

  const handleNewThread = async () => {
    const id = crypto.randomUUID();
    const title = `New Session ${new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    })}`;
    await fetch("/api/threads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, title, mode }),
    });
    await fetchThreads();
    setActiveThreadId(id);
    setMessages([]);
    setView("chat");
  };

  const handleRenameThread = async (threadId: string, newTitle: string) => {
    await fetch(`/api/threads/${threadId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: newTitle }),
    });
    setThreads((prev) =>
      prev.map((t) => (t.id === threadId ? { ...t, title: newTitle } : t))
    );
  };

  const handleDeleteThread = async (threadId: string) => {
    await fetch(`/api/threads/${threadId}`, { method: "DELETE" });
    const remaining = threads.filter((t) => t.id !== threadId);
    setThreads(remaining);
    if (activeThreadId === threadId) {
      setActiveThreadId(remaining[0]?.id || null);
      if (remaining.length === 0) setMessages([]);
    }
    notify("Thread deleted.", "info");
  };

  const handleChangeMode = async (nextMode: OrchestrationMode) => {
    setMode(nextMode);
    if (activeThreadId) {
      await fetch(`/api/threads/${activeThreadId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: nextMode }),
      });
    }
  };

  const updateDraft = (tempId: string, updater: (d: StreamingDraft) => StreamingDraft) => {
    setStreamingDrafts((prev) => prev.map((d) => (d.tempId === tempId ? updater(d) : d)));
  };

  const removeDraft = (tempId: string) => {
    setStreamingDrafts((prev) => prev.filter((d) => d.tempId !== tempId));
  };

  const handleSend = async (
    prompt: string,
    attachments: Attachment[],
    targetModelId: string | null,
    debateRounds: number
  ) => {
    if (!activeThreadId || isGenerating) return;
    const enabled = models.filter((m) => m.is_enabled);
    const activeSet = targetModelId
      ? enabled.filter((m) => m.id === targetModelId)
      : enabled;

    if (activeSet.length === 0) {
      notify("Enable at least one model in Model Hub first.", "error");
      return;
    }

    const turnGroupId = crypto.randomUUID();
    const isFirstTurn = messages.length === 0;
    const userMsg: Message = {
      id: crypto.randomUUID(),
      thread_id: activeThreadId,
      sender_type: "human",
      sender_id: "user",
      content: prompt || (attachments.length > 0 ? `Attached ${attachments.length} file(s)` : ""),
      attachments,
      turn_group_id: turnGroupId,
      timestamp: new Date().toISOString(),
      is_autonomous: false,
    };

    const baseHistory = [...messages, userMsg];
    await saveMessage(userMsg);

    // Auto-title brand new threads seamlessly
    if (isFirstTurn && prompt.trim()) {
      requestThreadTitle(prompt.trim())
        .then((smartTitle) => handleRenameThread(activeThreadId, smartTitle))
        .catch(() => {});
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setIsGenerating(true);

    try {
      if (mode === "broadcast" || activeSet.length === 1) {
        // Parallel live streaming across all selected models
        const initialDrafts: StreamingDraft[] = activeSet.map((m) => ({
          tempId: crypto.randomUUID(),
          modelConfigId: m.id,
          senderId: m.display_name,
          content: "",
          thoughtSummary: "",
          turnGroupId,
        }));
        setStreamingDrafts(initialDrafts);

        await Promise.all(
          activeSet.map(async (model, idx) => {
            const draft = initialDrafts[idx];
            try {
              const res = await streamModelResponse(model, messages, userMsg.content, {
                attachments,
                signal: controller.signal,
                handlers: {
                  onDelta: (delta) =>
                    updateDraft(draft.tempId, (d) => ({ ...d, content: d.content + delta })),
                  onThought: (delta) =>
                    updateDraft(draft.tempId, (d) => ({
                      ...d,
                      thoughtSummary: d.thoughtSummary + delta,
                    })),
                },
              });

              removeDraft(draft.tempId);
              const modelMsg: Message = {
                id: crypto.randomUUID(),
                thread_id: activeThreadId,
                sender_type: "model",
                sender_id: model.display_name,
                model_config_id: model.id,
                content: res.content,
                thought_summary: res.thoughtSummary || null,
                citations: res.citations,
                latency_ms: res.latencyMs,
                turn_group_id: turnGroupId,
                timestamp: new Date().toISOString(),
                is_autonomous: false,
              };
              await saveMessage(modelMsg);
            } catch (err: any) {
              removeDraft(draft.tempId);
              if (err?.name !== "AbortError") {
                notify(`${model.display_name}: ${err?.message || "Generation failed"}`, "error");
              }
            }
          })
        );
      } else if (mode === "debate") {
        // Multi-round roundtable debate where models sequentially read and critique each other
        let runningHistory = [...baseHistory];

        for (let round = 1; round <= debateRounds; round++) {
          for (const model of activeSet) {
            if (controller.signal.aborted) break;
            const tempId = crypto.randomUUID();
            setStreamingDrafts([
              {
                tempId,
                modelConfigId: model.id,
                senderId: model.display_name,
                content: "",
                thoughtSummary: "",
                turnGroupId,
                stageLabel: `Debate Round ${round}/${debateRounds}`,
              },
            ]);

            const debateInstruction =
              round === 1
                ? `${prompt}\n\n(Round 1 of ${debateRounds}: Present your distinct perspective clearly. If another model already spoke above, build on or challenge their strongest point.)`
                : `Round ${round} of ${debateRounds}: Directly engage with the other models' points above. Refine your position, point out blind spots, and move the group toward a stronger conclusion.`;

            try {
              const res = await streamModelResponse(
                model,
                runningHistory,
                debateInstruction,
                {
                  attachments: round === 1 ? attachments : undefined,
                  signal: controller.signal,
                  handlers: {
                    onDelta: (delta) =>
                      updateDraft(tempId, (d) => ({ ...d, content: d.content + delta })),
                    onThought: (delta) =>
                      updateDraft(tempId, (d) => ({
                        ...d,
                        thoughtSummary: d.thoughtSummary + delta,
                      })),
                  },
                }
              );

              removeDraft(tempId);
              const modelMsg: Message = {
                id: crypto.randomUUID(),
                thread_id: activeThreadId,
                sender_type: "model",
                sender_id: model.display_name,
                model_config_id: model.id,
                content: res.content,
                thought_summary: res.thoughtSummary || null,
                citations: res.citations,
                latency_ms: res.latencyMs,
                turn_group_id: `${turnGroupId}-r${round}`,
                timestamp: new Date().toISOString(),
                is_autonomous: false,
              };
              runningHistory = [...runningHistory, modelMsg];
              await saveMessage(modelMsg);
            } catch (err: any) {
              removeDraft(tempId);
              if (err?.name === "AbortError") break;
              notify(`${model.display_name}: ${err?.message || "Debate turn failed"}`, "error");
            }
          }
        }
      } else if (mode === "chain") {
        // Sequential relay where each model refines the prior model's output
        let runningHistory = [...baseHistory];
        let previousOutput = "";

        for (let step = 0; step < activeSet.length; step++) {
          if (controller.signal.aborted) break;
          const model = activeSet[step];
          const tempId = crypto.randomUUID();
          setStreamingDrafts([
            {
              tempId,
              modelConfigId: model.id,
              senderId: model.display_name,
              content: "",
              thoughtSummary: "",
              turnGroupId,
              stageLabel: `Chain Step ${step + 1}/${activeSet.length}`,
            },
          ]);

          const stepPrompt =
            step === 0
              ? prompt
              : `Original User Request:\n${prompt}\n\nPrevious Model's Draft:\n${previousOutput}\n\nYour role as ${model.display_name} (Step ${step + 1} of ${activeSet.length}): Refine, strengthen, and elevate this response according to your persona.`;

          try {
            const res = await streamModelResponse(model, runningHistory, stepPrompt, {
              attachments: step === 0 ? attachments : undefined,
              signal: controller.signal,
              handlers: {
                onDelta: (delta) =>
                  updateDraft(tempId, (d) => ({ ...d, content: d.content + delta })),
                onThought: (delta) =>
                  updateDraft(tempId, (d) => ({
                    ...d,
                    thoughtSummary: d.thoughtSummary + delta,
                  })),
              },
            });

            removeDraft(tempId);
            previousOutput = res.content;
            const modelMsg: Message = {
              id: crypto.randomUUID(),
              thread_id: activeThreadId,
              sender_type: "model",
              sender_id: model.display_name,
              model_config_id: model.id,
              content: res.content,
              thought_summary: res.thoughtSummary || null,
              citations: res.citations,
              latency_ms: res.latencyMs,
              turn_group_id: turnGroupId,
              timestamp: new Date().toISOString(),
              is_autonomous: false,
            };
            runningHistory = [...runningHistory, modelMsg];
            await saveMessage(modelMsg);
          } catch (err: any) {
            removeDraft(tempId);
            if (err?.name === "AbortError") break;
            notify(`${model.display_name}: ${err?.message || "Chain step failed"}`, "error");
          }
        }
      }
      fetchThreads();
    } finally {
      setStreamingDrafts([]);
      setIsGenerating(false);
      abortRef.current = null;
    }
  };

  const handleRegenerateModel = async (targetMsg: Message) => {
    if (!activeThreadId || isGenerating) return;
    const model =
      models.find((m) => m.id === targetMsg.model_config_id) ||
      models.find((m) => m.display_name === targetMsg.sender_id || m.model_name === targetMsg.sender_id);
    if (!model) {
      notify("Original model configuration not found.", "error");
      return;
    }

    const idx = messages.findIndex((m) => m.id === targetMsg.id);
    const priorMessages = idx > 0 ? messages.slice(0, idx) : [];
    const lastUser = [...priorMessages].reverse().find((m) => m.sender_type === "human");
    const promptToReplay = lastUser?.content || "Please provide an alternative response.";

    const tempId = crypto.randomUUID();
    const controller = new AbortController();
    abortRef.current = controller;
    setIsGenerating(true);
    setStreamingDrafts([
      {
        tempId,
        modelConfigId: model.id,
        senderId: model.display_name,
        content: "",
        thoughtSummary: "",
        turnGroupId: targetMsg.turn_group_id || crypto.randomUUID(),
        stageLabel: "Regenerating response",
      },
    ]);

    try {
      const res = await streamModelResponse(model, priorMessages, promptToReplay, {
        signal: controller.signal,
        handlers: {
          onDelta: (delta) =>
            updateDraft(tempId, (d) => ({ ...d, content: d.content + delta })),
          onThought: (delta) =>
            updateDraft(tempId, (d) => ({ ...d, thoughtSummary: d.thoughtSummary + delta })),
        },
      });

      const regenerated: Message = {
        id: crypto.randomUUID(),
        thread_id: activeThreadId,
        sender_type: "model",
        sender_id: model.display_name,
        model_config_id: model.id,
        content: res.content,
        thought_summary: res.thoughtSummary || null,
        citations: res.citations,
        latency_ms: res.latencyMs,
        turn_group_id: targetMsg.turn_group_id || crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        is_autonomous: false,
      };
      await saveMessage(regenerated);
    } catch (err: any) {
      if (err?.name !== "AbortError") {
        notify(err?.message || "Regeneration failed.", "error");
      }
    } finally {
      removeDraft(tempId);
      setIsGenerating(false);
      abortRef.current = null;
    }
  };

  const handleVoteWinner = async (messageId: string) => {
    const res = await fetch(`/api/messages/${messageId}/vote`, { method: "POST" });
    if (res.ok) {
      const { is_winner } = await res.json();
      const target = messages.find((m) => m.id === messageId);
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id === messageId) return { ...m, is_winner };
          if (target?.turn_group_id && m.turn_group_id === target.turn_group_id && is_winner) {
            return { ...m, is_winner: false };
          }
          return m;
        })
      );
    }
  };

  const handleSynthesize = async () => {
    if (!activeThreadId || isSynthesizing) return;
    setIsSynthesizing(true);
    try {
      const synthesis = await requestThreadSynthesis(activeThreadId);
      const synthMsg: Message = {
        id: crypto.randomUUID(),
        thread_id: activeThreadId,
        sender_type: "model",
        sender_id: "Consensus Moderator",
        content: synthesis,
        timestamp: new Date().toISOString(),
        is_autonomous: false,
      };
      await saveMessage(synthMsg);
      notify("Thread synthesis added.", "success");
    } catch (err: any) {
      notify(err?.message || "Synthesis failed.", "error");
    } finally {
      setIsSynthesizing(false);
    }
  };

  const updateModel = async (updated: ModelConfig) => {
    setModels((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
    await fetch(`/api/models/${updated.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(updated),
    });
  };

  const addModel = async (newModel: Omit<ModelConfig, "id">) => {
    const id = crypto.randomUUID();
    await fetch("/api/models", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, ...newModel }),
    });
    await fetchModels();
    notify(`Added ${newModel.display_name}.`, "success");
  };

  const deleteModel = async (id: string) => {
    await fetch(`/api/models/${id}`, { method: "DELETE" });
    await fetchModels();
    notify("Model removed.", "info");
  };

  const exportModels = () => {
    const blob = new Blob([JSON.stringify(models, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `llm_hub_models_${new Date().toISOString().split("T")[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify("Model configurations exported.", "success");
  };

  const importModels = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const imported = JSON.parse(String(event.target?.result || "[]"));
        if (!Array.isArray(imported)) throw new Error("Expected a JSON array of models.");
        for (const model of imported) {
          await fetch("/api/models", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...model, id: model.id || crypto.randomUUID() }),
          });
        }
        await fetchModels();
        notify(`Imported ${imported.length} model configuration(s).`, "success");
      } catch (err: any) {
        notify(err?.message || "Import failed.", "error");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const filteredThreads = threads.filter((t) =>
    t.title.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const activeThread = threads.find((t) => t.id === activeThreadId) || null;

  return (
    <div className="flex h-screen bg-slate-50 dark:bg-[#090B0F] text-slate-900 dark:text-slate-100 overflow-hidden">
      {/* Left Navigation Sidebar */}
      <aside className="w-64 shrink-0 border-r border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B0E14] flex flex-col">
        {/* Brand & Primary Action */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800/80 space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-display font-bold text-base tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
              LLM Hub
            </span>
            <button
              type="button"
              onClick={() => setDarkMode(!darkMode)}
              className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              title={darkMode ? "Switch to light theme" : "Switch to dark theme"}
            >
              {darkMode ? <Sun size={15} /> : <Moon size={15} />}
            </button>
          </div>

          <button
            type="button"
            onClick={handleNewThread}
            className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium transition-colors cursor-pointer"
          >
            <Plus size={15} /> New Thread
          </button>

          <div className="relative">
            <Search
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
              size={13}
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search threads..."
              className="w-full bg-slate-50 dark:bg-[#11151D] border border-slate-200 dark:border-slate-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-800 dark:text-slate-200 placeholder-slate-400 outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        {/* Workspace Views */}
        <nav className="p-2.5 space-y-0.5 border-b border-slate-200 dark:border-slate-800/80">
          {(
            [
              { id: "chat", label: "Chat Studio", icon: MessageSquare },
              { id: "pipeline", label: "Pipeline Studio", icon: Terminal },
              { id: "pool", label: "Pool & Datasets", icon: Database },
              { id: "settings", label: "Model Hub", icon: Settings },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setView(id);
                if (id !== "pool") setSelectedMessageForEditor(null);
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                view === id
                  ? "bg-slate-100 dark:bg-slate-800/90 text-slate-900 dark:text-white"
                  : "text-slate-600 dark:text-slate-400 hover:bg-slate-100/70 dark:hover:bg-slate-900 hover:text-slate-900 dark:hover:text-slate-200"
              }`}
            >
              <Icon size={15} />
              <span className="whitespace-nowrap">{label}</span>
            </button>
          ))}
        </nav>

        {/* Thread List */}
        <div className="flex-1 overflow-y-auto p-2.5 space-y-0.5">
          <div className="px-2.5 py-1.5 text-[11px] font-medium text-slate-400 dark:text-slate-500">
            Recent Threads
          </div>
          {filteredThreads.length === 0 ? (
            <div className="px-2.5 py-2 text-xs text-slate-500">No threads yet.</div>
          ) : (
            filteredThreads.map((t) => (
              <div
                key={t.id}
                onClick={() => {
                  setActiveThreadId(t.id);
                  setView("chat");
                }}
                className={`group flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs cursor-pointer transition-colors ${
                  activeThreadId === t.id && view === "chat"
                    ? "bg-slate-100 dark:bg-slate-800/90 text-slate-900 dark:text-white font-medium"
                    : "text-slate-600 dark:text-slate-400 hover:bg-slate-100/60 dark:hover:bg-slate-900 hover:text-slate-900 dark:hover:text-slate-200"
                }`}
              >
                <span className="truncate flex-1">{t.title || "Untitled Thread"}</span>
                <div className="flex items-center gap-1 shrink-0">
                  {typeof t.message_count === "number" && t.message_count > 0 && (
                    <span className="text-[11px] font-mono tabular-nums text-slate-400 group-hover:hidden">
                      {t.message_count}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteThread(t.id);
                    }}
                    className="hidden group-hover:inline-flex p-0.5 text-slate-400 hover:text-rose-500 cursor-pointer"
                    title="Delete thread"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Autonomous Footer Control */}
        <div className="p-3 border-t border-slate-200 dark:border-slate-800/80">
          <button
            type="button"
            onClick={() => {
              const next = !isAutonomous;
              setIsAutonomous(next);
              notify(
                next
                  ? "Autonomous participation enabled for opted-in models."
                  : "Autonomous participation paused.",
                "info"
              );
            }}
            className={`w-full flex items-center justify-between px-3 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
              isAutonomous
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                : "border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#11151D] text-slate-600 dark:text-slate-400"
            }`}
          >
            <span>Autonomous Loop</span>
            {isAutonomous ? <Pause size={13} /> : <Play size={13} />}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col overflow-hidden min-w-0">
        {view === "chat" && (
          <ChatWorkspace
            thread={activeThread}
            messages={messages}
            streamingDrafts={streamingDrafts}
            models={models}
            isGenerating={isGenerating}
            isSynthesizing={isSynthesizing}
            mode={mode}
            onChangeMode={handleChangeMode}
            onSend={handleSend}
            onStopGeneration={() => abortRef.current?.abort()}
            onVoteWinner={handleVoteWinner}
            onCurateMessage={(msg) => {
              setSelectedMessageForEditor(msg);
              setView("pool");
            }}
            onRegenerateModel={handleRegenerateModel}
            onSynthesize={handleSynthesize}
            onRenameThread={handleRenameThread}
            onCreateThread={handleNewThread}
          />
        )}

        {view === "pipeline" && <PipelineStudio models={models} onNotify={notify} />}

        {view === "pool" &&
          (selectedMessageForEditor ? (
            <DatasetEditor
              message={selectedMessageForEditor}
              onBack={() => setSelectedMessageForEditor(null)}
              onNotify={notify}
            />
          ) : (
            <PoolExplorer
              models={models}
              onEdit={(msg) => setSelectedMessageForEditor(msg)}
              onNotify={notify}
            />
          ))}

        {view === "settings" && (
          <ModelHub
            models={models}
            onUpdate={updateModel}
            onAdd={addModel}
            onDelete={deleteModel}
            onExport={exportModels}
            onImport={importModels}
          />
        )}
      </main>

      {/* Non-blocking Toast Notifications */}
      {toasts.length > 0 && (
        <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 max-w-sm">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`flex items-center justify-between gap-3 px-4 py-2.5 rounded-lg border text-xs font-medium shadow-lg ${
                t.tone === "error"
                  ? "bg-rose-950 border-rose-800 text-rose-100"
                  : t.tone === "success"
                  ? "bg-emerald-950 border-emerald-800 text-emerald-100"
                  : "bg-slate-900 border-slate-700 text-slate-100"
              }`}
            >
              <span>{t.message}</span>
              <button
                type="button"
                onClick={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
                className="opacity-70 hover:opacity-100 cursor-pointer"
                aria-label="Dismiss"
              >
                <X size={13} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
