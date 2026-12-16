import React, { useState, useRef, useEffect, useMemo } from "react";
import {
  Send,
  Paperclip,
  X,
  Square,
  Copy,
  Check,
  Award,
  Edit3,
  RefreshCw,
  ChevronDown,
  ChevronRight,
  Globe,
  Columns,
  List,
  Download,
  FileText,
  Scale,
  ArrowRightLeft,
  Radio,
  Link2,
  Pencil,
} from "lucide-react";
import {
  Attachment,
  Message,
  ModelConfig,
  OrchestrationMode,
  Thread,
} from "../types";
import { MarkdownRenderer } from "./MarkdownRenderer";

export interface StreamingDraft {
  tempId: string;
  modelConfigId: string;
  senderId: string;
  content: string;
  thoughtSummary: string;
  turnGroupId: string;
  stageLabel?: string;
}

interface ChatWorkspaceProps {
  thread: Thread | null;
  messages: Message[];
  streamingDrafts: StreamingDraft[];
  models: ModelConfig[];
  isGenerating: boolean;
  isSynthesizing: boolean;
  mode: OrchestrationMode;
  onChangeMode: (mode: OrchestrationMode) => void;
  onSend: (
    prompt: string,
    attachments: Attachment[],
    targetModelId: string | null,
    debateRounds: number
  ) => void;
  onStopGeneration: () => void;
  onVoteWinner: (messageId: string) => void;
  onCurateMessage: (message: Message) => void;
  onRegenerateModel: (message: Message) => void;
  onSynthesize: () => void;
  onRenameThread: (threadId: string, newTitle: string) => void;
  onCreateThread: () => void;
}

const STARTER_PROMPTS = [
  {
    title: "Architecture trade-offs",
    prompt:
      "Compare event sourcing vs. traditional CRUD for a multi-tenant billing platform. Highlight failure modes, migration strategy, and when each approach wins.",
  },
  {
    title: "Debate a product strategy",
    prompt:
      "Should an early-stage developer tool launch with open-source self-hosting or managed cloud only? Debate the strongest arguments for each side.",
  },
  {
    title: "Code review & hardening",
    prompt:
      "Design a rate-limiting middleware in TypeScript for distributed Node.js APIs with Redis fallback, explaining edge cases around burst traffic.",
  },
];

const MessageCard: React.FC<{
  message: Message;
  onVote: (id: string) => void;
  onCurate: (msg: Message) => void;
  onRegenerate: (msg: Message) => void;
  compact?: boolean;
}> = ({ message, onVote, onCurate, onRegenerate, compact = false }) => {
  const [copied, setCopied] = useState(false);
  const [showThoughts, setShowThoughts] = useState(false);
  const isUser = message.sender_type === "human";

  const handleCopy = () => {
    navigator.clipboard.writeText(message.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <article
      className={`group rounded-xl border transition-colors ${
        isUser
          ? "bg-white dark:bg-[#11151D] border-slate-200 dark:border-slate-800/90"
          : message.is_winner
          ? "bg-emerald-50/40 dark:bg-emerald-950/15 border-emerald-500/40"
          : "bg-white/70 dark:bg-[#0D1016] border-slate-200/80 dark:border-slate-800/70"
      } ${compact ? "p-4 flex flex-col h-full" : "p-5"}`}
    >
      {/* Clean unboxed metadata header */}
      <div className="flex items-center justify-between gap-3 mb-3">
        <div className="flex items-center gap-2 min-w-0 text-xs">
          <span
            className={`font-display font-semibold truncate ${
              isUser
                ? "text-slate-900 dark:text-white"
                : "text-emerald-700 dark:text-emerald-400"
            }`}
          >
            {isUser ? "You" : message.sender_id}
          </span>
          <span className="text-slate-400 dark:text-slate-600" aria-hidden="true">
            ·
          </span>
          <span className="text-slate-500 dark:text-slate-500 font-mono tabular-nums whitespace-nowrap">
            {new Date(message.timestamp).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </span>
          {message.latency_ms ? (
            <>
              <span className="text-slate-400 dark:text-slate-600" aria-hidden="true">
                ·
              </span>
              <span className="text-slate-500 font-mono tabular-nums whitespace-nowrap">
                {(message.latency_ms / 1000).toFixed(1)}s
              </span>
            </>
          ) : null}
          {message.is_autonomous && (
            <>
              <span className="text-slate-400 dark:text-slate-600" aria-hidden="true">
                ·
              </span>
              <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
                Autonomous
              </span>
            </>
          )}
          {message.is_winner && (
            <>
              <span className="text-slate-400 dark:text-slate-600" aria-hidden="true">
                ·
              </span>
              <span className="text-emerald-600 dark:text-emerald-400 font-medium whitespace-nowrap">
                Selected best
              </span>
            </>
          )}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
          <button
            type="button"
            onClick={handleCopy}
            className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            title="Copy message"
          >
            {copied ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
          </button>
          {!isUser && (
            <>
              <button
                type="button"
                onClick={() => onVote(message.id)}
                className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                  message.is_winner
                    ? "text-emerald-600 dark:text-emerald-400 bg-emerald-500/10"
                    : "text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
                title={message.is_winner ? "Unmark winner" : "Select as best response"}
              >
                <Award size={14} />
              </button>
              <button
                type="button"
                onClick={() => onRegenerate(message)}
                className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                title="Regenerate response from this model"
              >
                <RefreshCw size={14} />
              </button>
              <button
                type="button"
                onClick={() => onCurate(message)}
                className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                title="Open in Dataset Editor"
              >
                <Edit3 size={14} />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Collapsible Reasoning Trace */}
      {!isUser && message.thought_summary && (
        <div className="mb-3">
          <button
            type="button"
            onClick={() => setShowThoughts(!showThoughts)}
            className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 transition-colors cursor-pointer"
          >
            {showThoughts ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            <span>Reasoning trace</span>
          </button>
          {showThoughts && (
            <div className="mt-2 p-3 rounded-lg bg-slate-100/70 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 whitespace-pre-wrap leading-relaxed font-mono">
              {message.thought_summary}
            </div>
          )}
        </div>
      )}

      {/* Attachments */}
      {message.attachments && message.attachments.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-3">
          {message.attachments.map((att) =>
            att.mimeType.startsWith("image/") && att.previewUrl ? (
              <img
                key={att.id}
                src={att.previewUrl}
                alt={att.name}
                referrerPolicy="no-referrer"
                className="h-24 w-auto rounded-lg border border-slate-200 dark:border-slate-800 object-cover"
              />
            ) : (
              <div
                key={att.id}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-xs text-slate-600 dark:text-slate-300"
              >
                <FileText size={14} />
                <span className="truncate max-w-[180px]">{att.name}</span>
              </div>
            )
          )}
        </div>
      )}

      {/* Body */}
      <div className="flex-1">
        <MarkdownRenderer content={message.content} />
      </div>

      {/* Grounded Citations */}
      {message.citations && message.citations.length > 0 && (
        <div className="mt-4 pt-3 border-t border-slate-200/70 dark:border-slate-800/70">
          <div className="flex items-center gap-1.5 text-xs text-slate-500 mb-1.5">
            <Globe size={12} />
            <span>Sources</span>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
            {message.citations.map((c, idx) => (
              <a
                key={`${c.url}-${idx}`}
                href={c.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-slate-600 dark:text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 underline underline-offset-2 truncate max-w-[260px]"
              >
                {c.title || new URL(c.url).hostname}
              </a>
            ))}
          </div>
        </div>
      )}
    </article>
  );
};

const StreamingCard: React.FC<{ draft: StreamingDraft }> = ({ draft }) => (
  <article className="rounded-xl border border-emerald-500/30 bg-white dark:bg-[#0D1016] p-5">
    <div className="flex items-center gap-2 text-xs mb-3">
      <span className="font-display font-semibold text-emerald-700 dark:text-emerald-400">
        {draft.senderId}
      </span>
      <span className="text-slate-400 dark:text-slate-600" aria-hidden="true">
        ·
      </span>
      <span className="text-slate-500">
        {draft.stageLabel || "Streaming response"}
      </span>
    </div>

    {draft.thoughtSummary && (
      <div className="mb-3 p-2.5 rounded-lg bg-slate-100/70 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 font-mono whitespace-pre-wrap line-clamp-4">
        {draft.thoughtSummary}
      </div>
    )}

    {draft.content ? (
      <MarkdownRenderer content={draft.content} />
    ) : (
      <div className="space-y-2 py-1">
        <div className="h-3 bg-slate-200 dark:bg-slate-800 rounded w-3/4 animate-pulse" />
        <div className="h-3 bg-slate-200 dark:bg-slate-800 rounded w-1/2 animate-pulse" />
      </div>
    )}
  </article>
);

export const ChatWorkspace: React.FC<ChatWorkspaceProps> = ({
  thread,
  messages,
  streamingDrafts,
  models,
  isGenerating,
  isSynthesizing,
  mode,
  onChangeMode,
  onSend,
  onStopGeneration,
  onVoteWinner,
  onCurateMessage,
  onRegenerateModel,
  onSynthesize,
  onRenameThread,
  onCreateThread,
}) => {
  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [targetModelId, setTargetModelId] = useState<string | null>(null);
  const [debateRounds, setDebateRounds] = useState(2);
  const [layoutMode, setLayoutMode] = useState<"feed" | "compare">("feed");
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const enabledModels = useMemo(() => models.filter((m) => m.is_enabled), [models]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages.length, streamingDrafts]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    files.forEach((file) => {
      if (file.size > 12 * 1024 * 1024) return;
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || "");
        const commaIdx = result.indexOf(",");
        const base64 = commaIdx >= 0 ? result.slice(commaIdx + 1) : result;
        setAttachments((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            name: file.name,
            mimeType: file.type || "application/octet-stream",
            data: base64,
            previewUrl: file.type.startsWith("image/") ? result : undefined,
          },
        ]);
      };
      reader.readAsDataURL(file);
    });
    e.target.value = "";
  };

  const handleSubmit = () => {
    if ((!input.trim() && attachments.length === 0) || isGenerating) return;
    onSend(input.trim(), attachments, targetModelId, debateRounds);
    setInput("");
    setAttachments([]);
  };

  const handleExportThread = () => {
    if (!thread) return;
    const md = [
      `# ${thread.title}`,
      `Exported ${new Date().toLocaleString()}`,
      "",
      ...messages.map((m) => {
        const header = `## ${m.sender_type === "human" ? "User" : m.sender_id} (${new Date(m.timestamp).toLocaleTimeString()})`;
        return `${header}\n\n${m.content}\n`;
      }),
    ].join("\n");
    const blob = new Blob([md], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${thread.title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "thread"}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Group consecutive model responses sharing a turn_group_id for Compare mode
  const groupedBlocks = useMemo(() => {
    const blocks: Array<
      | { kind: "single"; message: Message }
      | { kind: "group"; turnGroupId: string; messages: Message[] }
    > = [];

    for (const msg of messages) {
      if (layoutMode === "compare" && msg.sender_type === "model" && msg.turn_group_id) {
        const last = blocks[blocks.length - 1];
        if (last && last.kind === "group" && last.turnGroupId === msg.turn_group_id) {
          last.messages.push(msg);
          continue;
        }
        blocks.push({ kind: "group", turnGroupId: msg.turn_group_id, messages: [msg] });
      } else {
        blocks.push({ kind: "single", message: msg });
      }
    }
    return blocks;
  }, [messages, layoutMode]);

  if (!thread) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
        <h2 className="text-xl font-display font-semibold text-slate-900 dark:text-white mb-2">
          No active thread selected
        </h2>
        <p className="text-sm text-slate-500 max-w-md mb-6">
          Start a new multi-model collaboration thread to broadcast prompts, run structured debates, or chain model refinements.
        </p>
        <button
          type="button"
          onClick={onCreateThread}
          className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium transition-colors cursor-pointer"
        >
          Create First Thread
        </button>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden">
      {/* Top Contextual Bar */}
      <header className="h-14 border-b border-slate-200 dark:border-slate-800/80 px-6 flex items-center justify-between gap-4 bg-white/80 dark:bg-[#090B0F]/90 backdrop-blur-sm shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          {isEditingTitle ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (titleDraft.trim()) onRenameThread(thread.id, titleDraft.trim());
                setIsEditingTitle(false);
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={() => {
                  if (titleDraft.trim()) onRenameThread(thread.id, titleDraft.trim());
                  setIsEditingTitle(false);
                }}
                autoFocus
                className="bg-slate-100 dark:bg-slate-900 border border-emerald-500 rounded-md px-2.5 py-1 text-sm font-display font-semibold text-slate-900 dark:text-white outline-none w-64"
              />
            </form>
          ) : (
            <button
              type="button"
              onClick={() => {
                setTitleDraft(thread.title);
                setIsEditingTitle(true);
              }}
              className="group flex items-center gap-2 text-left min-w-0 cursor-pointer"
              title="Rename thread"
            >
              <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white truncate max-w-sm">
                {thread.title}
              </h2>
              <Pencil
                size={13}
                className="text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
              />
            </button>
          )}
          <span className="hidden xl:inline text-xs text-slate-500 whitespace-nowrap">
            · {enabledModels.length} active {enabledModels.length === 1 ? "model" : "models"}
          </span>
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-2.5 shrink-0">
          {/* View Toggle */}
          <div className="flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setLayoutMode("feed")}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                layoutMode === "feed"
                  ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs"
                  : "text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
              }`}
            >
              <List size={13} /> Feed
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode("compare")}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                layoutMode === "compare"
                  ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs"
                  : "text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
              }`}
            >
              <Columns size={13} /> Compare
            </button>
          </div>

          <button
            type="button"
            onClick={onSynthesize}
            disabled={messages.length < 2 || isSynthesizing || isGenerating}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Scale size={13} />
            <span>{isSynthesizing ? "Synthesizing..." : "Synthesize"}</span>
          </button>

          <button
            type="button"
            onClick={handleExportThread}
            disabled={messages.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Export thread as Markdown"
          >
            <Download size={13} />
            <span className="hidden sm:inline">Export</span>
          </button>
        </div>
      </header>

      {/* Orchestration Mode Toolbar */}
      <div className="border-b border-slate-200 dark:border-slate-800/70 px-6 py-2.5 bg-slate-50/70 dark:bg-[#0B0E14] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs text-slate-500 mr-1">Mode</span>
          <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-200/60 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            {(
              [
                { id: "broadcast", label: "Broadcast", icon: Radio },
                { id: "debate", label: "Debate", icon: ArrowRightLeft },
                { id: "chain", label: "Chain Relay", icon: Link2 },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => onChangeMode(id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  mode === id
                    ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                }`}
              >
                <Icon size={12} /> {label}
              </button>
            ))}
          </div>

          {mode === "debate" && (
            <div className="flex items-center gap-1.5 ml-2 text-xs text-slate-500">
              <span>Rounds:</span>
              <select
                value={debateRounds}
                onChange={(e) => setDebateRounds(Number(e.target.value))}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md px-2 py-1 text-xs text-slate-800 dark:text-slate-200 outline-none"
              >
                <option value={1}>1 round</option>
                <option value={2}>2 rounds</option>
                <option value={3}>3 rounds</option>
              </select>
            </div>
          )}
        </div>

        {/* Target Specific Model Selector */}
        <div className="flex items-center gap-1.5 overflow-x-auto max-w-full">
          <span className="text-xs text-slate-500 shrink-0 mr-1">Target</span>
          <button
            type="button"
            onClick={() => setTargetModelId(null)}
            className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              targetModelId === null
                ? "bg-emerald-600 text-white"
                : "bg-slate-200/60 dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
            }`}
          >
            All active ({enabledModels.length})
          </button>
          {enabledModels.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setTargetModelId(targetModelId === m.id ? null : m.id)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                targetModelId === m.id
                  ? "bg-emerald-600 text-white"
                  : "bg-slate-200/60 dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
              }`}
            >
              {m.display_name}
            </button>
          ))}
        </div>
      </div>

      {/* Messages Canvas */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-6 py-6">
        <div className={layoutMode === "compare" ? "max-w-6xl mx-auto space-y-5" : "max-w-4xl mx-auto space-y-4"}>
          {messages.length === 0 && streamingDrafts.length === 0 ? (
            <div className="py-12 max-w-2xl mx-auto">
              <h3 className="text-xl font-display font-semibold text-slate-900 dark:text-white mb-2">
                Collaborate across {enabledModels.length} active models
              </h3>
              <p className="text-sm text-slate-500 dark:text-slate-400 mb-6 leading-relaxed">
                Send a prompt to broadcast across all enabled personas in parallel, run a multi-round debate where models critique each other, or relay output sequentially through a chain.
              </p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {STARTER_PROMPTS.map((item) => (
                  <button
                    key={item.title}
                    type="button"
                    onClick={() => setInput(item.prompt)}
                    className="text-left p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1016] hover:border-emerald-500/50 transition-colors cursor-pointer"
                  >
                    <div className="text-xs font-display font-semibold text-slate-900 dark:text-white mb-1.5">
                      {item.title}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-3 leading-relaxed">
                      {item.prompt}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              {groupedBlocks.map((block) =>
                block.kind === "single" ? (
                  <MessageCard
                    key={block.message.id}
                    message={block.message}
                    onVote={onVoteWinner}
                    onCurate={onCurateMessage}
                    onRegenerate={onRegenerateModel}
                  />
                ) : (
                  <div
                    key={block.turnGroupId}
                    className={`grid gap-4 items-stretch ${
                      block.messages.length === 1
                        ? "grid-cols-1"
                        : block.messages.length === 2
                        ? "grid-cols-1 lg:grid-cols-2"
                        : "grid-cols-1 lg:grid-cols-3"
                    }`}
                  >
                    {block.messages.map((msg) => (
                      <MessageCard
                        key={msg.id}
                        message={msg}
                        onVote={onVoteWinner}
                        onCurate={onCurateMessage}
                        onRegenerate={onRegenerateModel}
                        compact
                      />
                    ))}
                  </div>
                )
              )}

              {streamingDrafts.length > 0 && (
                <div
                  className={
                    layoutMode === "compare" && streamingDrafts.length > 1
                      ? `grid gap-4 ${
                          streamingDrafts.length === 2
                            ? "grid-cols-1 lg:grid-cols-2"
                            : "grid-cols-1 lg:grid-cols-3"
                        }`
                      : "space-y-4"
                  }
                >
                  {streamingDrafts.map((draft) => (
                    <StreamingCard key={draft.tempId} draft={draft} />
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Composer */}
      <div className="border-t border-slate-200 dark:border-slate-800/80 px-6 py-4 bg-white dark:bg-[#090B0F] shrink-0">
        <div className="max-w-4xl mx-auto space-y-2.5">
          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {attachments.map((att) => (
                <div
                  key={att.id}
                  className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-300"
                >
                  {att.previewUrl ? (
                    <img
                      src={att.previewUrl}
                      alt={att.name}
                      referrerPolicy="no-referrer"
                      className="w-5 h-5 rounded object-cover"
                    />
                  ) : (
                    <FileText size={14} className="text-slate-400" />
                  )}
                  <span className="truncate max-w-[160px]">{att.name}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setAttachments((prev) => prev.filter((a) => a.id !== att.id))
                    }
                    className="text-slate-400 hover:text-rose-500 cursor-pointer"
                    aria-label="Remove attachment"
                  >
                    <X size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-end gap-2 bg-slate-50 dark:bg-[#11151D] border border-slate-200 dark:border-slate-800 rounded-xl p-2 focus-within:border-emerald-500 transition-colors">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,application/pdf"
              multiple
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="p-2.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
              title="Attach image or PDF"
            >
              <Paperclip size={18} />
            </button>

            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit();
                }
              }}
              placeholder={
                targetModelId
                  ? `Message ${
                      enabledModels.find((m) => m.id === targetModelId)?.display_name || "model"
                    }...`
                  : mode === "debate"
                  ? `Start a ${debateRounds}-round debate across ${enabledModels.length} models...`
                  : mode === "chain"
                  ? `Relay prompt sequentially across ${enabledModels.length} models...`
                  : `Broadcast prompt to ${enabledModels.length} active models...`
              }
              rows={1}
              className="flex-1 bg-transparent py-2 px-1 text-sm text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 outline-none resize-none max-h-40"
            />

            {isGenerating ? (
              <button
                type="button"
                onClick={onStopGeneration}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium transition-colors shrink-0 cursor-pointer"
              >
                <Square size={13} /> Stop
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSubmit}
                disabled={(!input.trim() && attachments.length === 0) || enabledModels.length === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-medium transition-colors shrink-0 cursor-pointer"
              >
                <Send size={14} /> Send
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
