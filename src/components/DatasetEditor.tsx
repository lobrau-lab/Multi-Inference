import React, { useState, useEffect, useRef } from "react";
import { io } from "socket.io-client";
import {
  ArrowLeft,
  Download,
  CheckCircle2,
  XCircle,
  Clock,
  Sparkles,
  Users,
  Loader2,
  Wand2,
} from "lucide-react";
import { AiEvaluation, Message } from "../types";
import { downloadBlobFromUrl, requestAiEvaluation } from "../services/gemini";

interface DatasetEditorProps {
  message: Message;
  onBack: () => void;
  onNotify: (msg: string, tone?: "info" | "success" | "error") => void;
}

export const DatasetEditor: React.FC<DatasetEditorProps> = ({
  message,
  onBack,
  onNotify,
}) => {
  const [prompt, setPrompt] = useState("");
  const [response, setResponse] = useState(message.content);
  const [quality, setQuality] = useState(4);
  const [tags, setTags] = useState("");
  const [status, setStatus] = useState<"pending" | "approved" | "rejected">("pending");
  const [promptMessageId, setPromptMessageId] = useState<string | null>(null);
  const [aiFeedback, setAiFeedback] = useState<AiEvaluation | null>(null);
  const [loading, setLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [lastSaved, setLastSaved] = useState<Date | null>(null);
  const [collaborators, setCollaborators] = useState<string[]>([]);

  const socketRef = useRef<any>(null);
  const isRemoteChange = useRef(false);
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestStateRef = useRef({
    prompt: "",
    response: message.content,
    quality: 4,
    tags: "",
    status: "pending" as "pending" | "approved" | "rejected",
    promptMessageId: null as string | null,
    aiFeedback: null as AiEvaluation | null,
  });

  useEffect(() => {
    latestStateRef.current = {
      prompt,
      response,
      quality,
      tags,
      status,
      promptMessageId,
      aiFeedback,
    };
  }, [prompt, response, quality, tags, status, promptMessageId, aiFeedback]);

  useEffect(() => {
    socketRef.current = io();
    socketRef.current.emit("join-editor", message.id);

    socketRef.current.on("field-updated", (data: { field: string; value: any }) => {
      isRemoteChange.current = true;
      switch (data.field) {
        case "prompt":
          setPrompt(data.value);
          break;
        case "response":
          setResponse(data.value);
          break;
        case "quality":
          setQuality(data.value);
          break;
        case "tags":
          setTags(data.value);
          break;
        case "status":
          setStatus(data.value);
          break;
      }
      setTimeout(() => {
        isRemoteChange.current = false;
      }, 50);
    });

    socketRef.current.on("collaboration-update", (users: string[]) => {
      setCollaborators(users);
    });

    return () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
      socketRef.current.emit("leave-editor", message.id);
      socketRef.current.disconnect();
    };
  }, [message.id]);

  const performSave = async (override?: Partial<typeof latestStateRef.current>) => {
    if (loading) return;
    setIsSaving(true);
    const snap = { ...latestStateRef.current, ...override };
    const entry = {
      id: message.id,
      message_id: snap.promptMessageId || "unknown",
      response_message_id: message.id,
      edited_prompt: snap.prompt,
      edited_response: snap.response,
      quality_score: snap.quality,
      tags: snap.tags,
      approval_status: snap.status,
      ai_feedback: snap.aiFeedback,
    };

    try {
      await fetch("/api/fine-tuning", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(entry),
      });
      setLastSaved(new Date());
    } catch {
      onNotify("Auto-save failed.", "error");
    } finally {
      setIsSaving(false);
    }
  };

  const triggerAutoSave = () => {
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(() => performSave(), 2000);
  };

  const emitChange = (field: string, value: any) => {
    if (isRemoteChange.current) return;
    socketRef.current?.emit("edit-field", {
      interactionId: message.id,
      field,
      value,
    });
    triggerAutoSave();
  };

  useEffect(() => {
    const fetchContext = async () => {
      setLoading(true);
      try {
        const entryRes = await fetch(`/api/fine-tuning/${message.id}`);
        const existingEntry = await entryRes.json();

        if (existingEntry) {
          setPrompt(existingEntry.edited_prompt || "");
          setResponse(existingEntry.edited_response || message.content);
          setQuality(existingEntry.quality_score || 4);
          setTags(existingEntry.tags || "");
          setStatus(existingEntry.approval_status || "pending");
          setPromptMessageId(existingEntry.message_id || null);
          setAiFeedback(existingEntry.ai_feedback || null);
        } else {
          const res = await fetch(`/api/threads/${message.thread_id}/messages`);
          const threadMessages: Message[] = await res.json();
          const idx = threadMessages.findIndex((m) => m.id === message.id);
          if (idx > 0) {
            const prevUser = [...threadMessages.slice(0, idx)]
              .reverse()
              .find((m) => m.sender_type === "human");
            const source = prevUser || threadMessages[idx - 1];
            setPrompt(source.content);
            setPromptMessageId(source.id);
          } else {
            setPrompt("");
          }
        }
      } catch {
        onNotify("Failed to load interaction context.", "error");
      } finally {
        setLoading(false);
      }
    };
    fetchContext();
  }, [message]);

  const handleAiEvaluate = async () => {
    if (!prompt.trim() || !response.trim()) {
      onNotify("Both prompt and response are needed for AI evaluation.", "error");
      return;
    }
    setIsEvaluating(true);
    try {
      const evaluation = await requestAiEvaluation(prompt, response);
      setAiFeedback(evaluation);
      const nextScore = Math.max(1, Math.min(5, Math.round(evaluation.overall_score)));
      const nextTags = evaluation.suggested_tags.join(", ");
      setQuality(nextScore);
      if (!tags.trim() && nextTags) {
        setTags(nextTags);
      }
      await performSave({
        aiFeedback: evaluation,
        quality: nextScore,
        tags: tags.trim() ? tags : nextTags,
      });
      onNotify("AI rubric evaluation completed.", "success");
    } catch (err: any) {
      onNotify(err?.message || "AI evaluation failed.", "error");
    } finally {
      setIsEvaluating(false);
    }
  };

  const handleApplyImprovement = () => {
    if (!aiFeedback?.improved_response) return;
    setResponse(aiFeedback.improved_response);
    emitChange("response", aiFeedback.improved_response);
    onNotify("Applied AI-improved response.", "success");
  };

  const handleExport = async () => {
    try {
      await downloadBlobFromUrl("/api/fine-tuning/export?format=jsonl", "dataset_gemini.jsonl");
      onNotify("Exported approved dataset.", "success");
    } catch {
      onNotify("Export failed.", "error");
    }
  };

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <div className="flex items-center gap-2 text-sm text-slate-500">
          <Loader2 size={16} className="animate-spin" /> Loading interaction context...
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden">
      {/* Header */}
      <header className="h-14 border-b border-slate-200 dark:border-slate-800/80 px-6 flex items-center justify-between gap-4 bg-white dark:bg-[#090B0F] shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
          >
            <ArrowLeft size={15} /> Back to Pool
          </button>
          <span className="text-slate-300 dark:text-slate-700">/</span>
          <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-white whitespace-nowrap">
            Dataset Editor
          </h2>
          <span className="hidden md:inline text-xs text-slate-500 font-mono tabular-nums">
            · {isSaving ? "Saving..." : lastSaved ? `Saved ${lastSaved.toLocaleTimeString()}` : "Live sync ready"}
          </span>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <span className="hidden sm:inline-flex items-center gap-1.5 text-xs text-slate-500 mr-1">
            <Users size={13} /> {Math.max(1, collaborators.length)} editing
          </span>

          <button
            type="button"
            onClick={handleAiEvaluate}
            disabled={isEvaluating}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isEvaluating ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <Sparkles size={13} className="text-emerald-500" />
            )}
            <span>{isEvaluating ? "Evaluating..." : "AI Evaluate"}</span>
          </button>

          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download size={13} /> Export
          </button>

          <button
            type="button"
            onClick={async () => {
              await performSave();
              onNotify("Dataset entry saved.", "success");
              onBack();
            }}
            className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Save & Close
          </button>
        </div>
      </header>

      {/* Split Workspace */}
      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
        {/* Left: Prompt & Response Editors */}
        <div className="flex-1 overflow-y-auto p-6 lg:p-8 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800/80">
          <div className="max-w-3xl mx-auto space-y-6">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <label className="font-display font-semibold text-slate-800 dark:text-slate-200">
                  Prompt (User Input)
                </label>
                <span className="font-mono text-slate-400">
                  {prompt.length} chars
                </span>
              </div>
              <textarea
                value={prompt}
                onChange={(e) => {
                  setPrompt(e.target.value);
                  emitChange("prompt", e.target.value);
                }}
                onBlur={() => performSave()}
                rows={7}
                className="w-full bg-white dark:bg-[#0D1016] border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500 leading-relaxed resize-y"
                placeholder="Enter or refine the input prompt..."
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <label className="font-display font-semibold text-slate-800 dark:text-slate-200">
                  Target Response ({message.sender_id})
                </label>
                <span className="font-mono text-slate-400">
                  {response.length} chars
                </span>
              </div>
              <textarea
                value={response}
                onChange={(e) => {
                  setResponse(e.target.value);
                  emitChange("response", e.target.value);
                }}
                onBlur={() => performSave()}
                rows={12}
                className="w-full bg-white dark:bg-[#0D1016] border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500 leading-relaxed resize-y"
                placeholder="Refine the model output for fine-tuning..."
              />
            </div>

            {aiFeedback && (
              <section className="rounded-xl border border-emerald-500/30 bg-emerald-50/40 dark:bg-emerald-950/15 p-5 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
                      AI Rubric Evaluation
                    </h3>
                    <div className="mt-1 flex items-center gap-3 text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                      <span>Accuracy {aiFeedback.accuracy}/5</span>
                      <span aria-hidden="true">·</span>
                      <span>Clarity {aiFeedback.clarity}/5</span>
                      <span aria-hidden="true">·</span>
                      <span>Completeness {aiFeedback.completeness}/5</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleApplyImprovement}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Wand2 size={13} /> Apply Improved Response
                  </button>
                </div>

                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  {aiFeedback.critique}
                </p>

                <div className="p-3.5 rounded-lg bg-white dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap max-h-56 overflow-y-auto leading-relaxed">
                  {aiFeedback.improved_response}
                </div>
              </section>
            )}
          </div>
        </div>

        {/* Right: Quality & Approval Inspector */}
        <aside className="w-full lg:w-88 shrink-0 bg-slate-50/70 dark:bg-[#0B0E14] p-6 overflow-y-auto space-y-8">
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-display font-semibold text-slate-700 dark:text-slate-300">
                Quality Score
              </h3>
              <span className="text-lg font-display font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                {quality} / 5
              </span>
            </div>
            <input
              type="range"
              min="1"
              max="5"
              step="1"
              value={quality}
              onChange={(e) => {
                const val = parseInt(e.target.value, 10);
                setQuality(val);
                emitChange("quality", val);
              }}
              className="w-full accent-emerald-600 cursor-pointer"
            />
            <div className="flex justify-between text-[11px] text-slate-500">
              <span>1 · Poor</span>
              <span>3 · Acceptable</span>
              <span>5 · Gold</span>
            </div>
          </section>

          <section className="space-y-2">
            <label className="text-xs font-display font-semibold text-slate-700 dark:text-slate-300">
              Tags
            </label>
            <input
              type="text"
              value={tags}
              onChange={(e) => {
                setTags(e.target.value);
                emitChange("tags", e.target.value);
              }}
              onBlur={() => performSave()}
              placeholder="reasoning, architecture, concise"
              className="w-full bg-white dark:bg-[#0D1016] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500"
            />
            <p className="text-xs text-slate-500">Comma-separated labels for dataset filtering.</p>
          </section>

          <section className="space-y-2.5">
            <h3 className="text-xs font-display font-semibold text-slate-700 dark:text-slate-300">
              Approval Status
            </h3>
            <div className="space-y-2">
              {(
                [
                  {
                    id: "approved",
                    label: "Approved for Fine-Tuning",
                    icon: CheckCircle2,
                    activeClass:
                      "border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
                  },
                  {
                    id: "pending",
                    label: "Pending Review",
                    icon: Clock,
                    activeClass:
                      "border-amber-500 bg-amber-500/10 text-amber-700 dark:text-amber-400",
                  },
                  {
                    id: "rejected",
                    label: "Rejected",
                    icon: XCircle,
                    activeClass:
                      "border-rose-500 bg-rose-500/10 text-rose-700 dark:text-rose-400",
                  },
                ] as const
              ).map(({ id, label, icon: Icon, activeClass }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setStatus(id);
                    emitChange("status", id);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                    status === id
                      ? activeClass
                      : "border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1016] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                  }`}
                >
                  <Icon size={15} />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
};
