import React, { useState, useEffect, useRef } from "react";
import {
  Plus,
  Upload,
  Download,
  Trash2,
  Globe,
  Link2,
  Cpu,
  ChevronDown,
  ChevronRight,
  X,
} from "lucide-react";
import { ModelConfig, ThinkingLevel } from "../types";
import { fetchLocalStatuses } from "../services/gemini";

interface ModelHubProps {
  models: ModelConfig[];
  onUpdate: (model: ModelConfig) => void;
  onAdd: (model: Omit<ModelConfig, "id">) => void;
  onDelete: (id: string) => void;
  onExport: () => void;
  onImport: (e: React.ChangeEvent<HTMLInputElement>) => void;
}

const MODEL_PRESETS: Array<{
  label: string;
  display_name: string;
  role_tag: string;
  provider: "google" | "local";
  model_name: string;
  endpoint: string;
  thinking_level: ThinkingLevel;
  use_search: boolean;
  use_url_context: boolean;
  system_prompt: string;
}> = [
  {
    label: "Gemini 4 Hydrogen · Researcher",
    display_name: "Hydrogen Researcher",
    role_tag: "Research",
    provider: "google",
    model_name: "gemini-4-hydrogen",
    endpoint: "",
    thinking_level: "high",
    use_search: true,
    use_url_context: true,
    system_prompt:
      "You are Hydrogen Researcher. Ground answers in live web evidence, cite concrete facts, and synthesize clear conclusions.",
  },
  {
    label: "Gemini 4 Hydrogen · Deep Reasoner",
    display_name: "Hydrogen Strategist",
    role_tag: "Reasoning",
    provider: "google",
    model_name: "gemini-4-hydrogen",
    endpoint: "",
    thinking_level: "xhigh",
    use_search: false,
    use_url_context: false,
    system_prompt:
      "You are Hydrogen Strategist. Decompose complex engineering and product challenges from first principles with rigorous step-by-step reasoning.",
  },
  {
    label: "Gemini 3.5 Flash Lite · Rapid",
    display_name: "Flash Lite Rapid",
    role_tag: "Speed",
    provider: "google",
    model_name: "gemini-3.5-flash-lite",
    endpoint: "",
    thinking_level: "low",
    use_search: false,
    use_url_context: false,
    system_prompt:
      "You are Flash Lite Rapid. Deliver concise, practical answers and rapid prototypes with minimal overhead.",
  },
  {
    label: "Qwen 2.5 7B (Local Ollama)",
    display_name: "Qwen 2.5 Local",
    role_tag: "Local",
    provider: "local",
    model_name: "qwen2.5:7b-instruct-q4_K_M",
    endpoint: "http://localhost:11434/v1",
    thinking_level: "medium",
    use_search: false,
    use_url_context: false,
    system_prompt: "You are a local open-weight model running on CPU and System RAM.",
  },
  {
    label: "DeepSeek R1 1.5B (Local Ollama)",
    display_name: "DeepSeek R1 Local",
    role_tag: "Local",
    provider: "local",
    model_name: "deepseek-r1:1.5b-q4_K_M",
    endpoint: "http://localhost:11434/v1",
    thinking_level: "medium",
    use_search: false,
    use_url_context: false,
    system_prompt: "You are a compact local reasoning model running on CPU and System RAM.",
  },
];

const PERSONA_TEMPLATES = [
  {
    name: "Systems Architect",
    prompt:
      "You are a principal systems architect. Analyze scalability, reliability, failure modes, and clean interfaces.",
  },
  {
    name: "Devil's Advocate",
    prompt:
      "You are an analytical critic. Identify hidden assumptions, edge cases, and risks in other models' proposals.",
  },
  {
    name: "Pragmatic Engineer",
    prompt:
      "You are a pragmatic senior engineer. Focus on clean, maintainable code, concrete examples, and fast shipping.",
  },
];

function allowedThinkingLevels(modelName: string): ThinkingLevel[] {
  if (modelName === "gemini-4-hydrogen" || modelName === "gemini-4-neon") {
    return ["low", "medium", "high", "xhigh"];
  }
  if (modelName.includes("flash-lite") || modelName.startsWith("gemini-3")) {
    return ["minimal", "low", "medium", "high"];
  }
  return ["low", "medium", "high"];
}

export const ModelHub: React.FC<ModelHubProps> = ({
  models,
  onUpdate,
  onAdd,
  onDelete,
  onExport,
  onImport,
}) => {
  const [showAddModal, setShowAddModal] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ModelConfig | null>(null);
  const [statuses, setStatuses] = useState<
    Record<string, "online" | "offline" | "loaded" | "high-load">
  >({});
  const [showRuntime, setShowRuntime] = useState(false);
  const [ramStatus, setRamStatus] = useState<any>(null);
  const [autoPullStatus, setAutoPullStatus] = useState<any>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [newModel, setNewModel] = useState<Omit<ModelConfig, "id">>({
    display_name: "Hydrogen Researcher",
    model_name: "gemini-4-hydrogen",
    role_tag: "Research",
    provider: "google",
    endpoint: "",
    system_prompt:
      "You are Hydrogen Researcher. Ground answers in live web evidence, cite concrete facts, and synthesize clear conclusions.",
    temperature: 0.7,
    max_tokens: 4096,
    thinking_level: "high",
    use_search: true,
    use_url_context: false,
    autonomous_interval_seconds: 40,
    is_autonomous_enabled: false,
    is_enabled: true,
    keep_alive: -1,
  });

  useEffect(() => {
    let active = true;
    const refreshStatuses = async () => {
      try {
        const res = await fetchLocalStatuses(models);
        if (active) setStatuses(res);
      } catch {
        // ignore
      }
    };
    refreshStatuses();
    const timer = setInterval(refreshStatuses, 30000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [models]);

  useEffect(() => {
    if (!showRuntime) return;
    let active = true;
    const fetchAgents = async () => {
      try {
        const [rRes, pRes] = await Promise.all([
          fetch("/api/ram-enforcement"),
          fetch("/api/auto-pull-status"),
        ]);
        if (active && rRes.ok) setRamStatus(await rRes.json());
        if (active && pRes.ok) setAutoPullStatus(await pRes.json());
      } catch {
        // ignore
      }
    };
    fetchAgents();
    const timer = setInterval(fetchAgents, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [showRuntime]);

  const googleModels = models.filter((m) => m.provider === "google");
  const localModels = models.filter((m) => m.provider === "local");

  const renderModelCard = (model: ModelConfig) => {
    const levels = allowedThinkingLevels(model.model_name);
    const status = statuses[model.id] || (model.provider === "google" ? "online" : "offline");

    return (
      <article
        key={model.id}
        className={`rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1016] p-5 space-y-4 transition-opacity ${
          !model.is_enabled ? "opacity-60" : ""
        }`}
      >
        {/* Top Row */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={model.display_name}
                onChange={(e) => onUpdate({ ...model, display_name: e.target.value })}
                className="font-display font-semibold text-base text-slate-900 dark:text-white bg-transparent outline-none focus:underline truncate w-full"
                aria-label="Model display name"
              />
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-500 font-mono">
              <span className="truncate">{model.model_name}</span>
              <span aria-hidden="true">·</span>
              <span>{model.role_tag}</span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  status === "online" || status === "loaded"
                    ? "text-emerald-600 dark:text-emerald-400"
                    : status === "high-load"
                    ? "text-amber-600 dark:text-amber-400"
                    : "text-slate-400"
                }
              >
                {status === "loaded"
                  ? "Loaded"
                  : status === "online"
                  ? "Ready"
                  : status === "high-load"
                  ? "Busy"
                  : "Offline"}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <label className="relative inline-flex items-center cursor-pointer" title="Enable model in chat">
              <input
                type="checkbox"
                checked={model.is_enabled}
                onChange={(e) => onUpdate({ ...model, is_enabled: e.target.checked })}
                className="sr-only peer"
              />
              <div className="w-9 h-5 bg-slate-200 dark:bg-slate-800 rounded-full peer peer-checked:bg-emerald-600 after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:w-4 after:h-4 after:bg-white after:rounded-full after:transition-transform peer-checked:after:translate-x-4" />
            </label>
            <button
              type="button"
              onClick={() => setDeleteTarget(model)}
              className="p-1.5 rounded-md text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
              title="Delete model"
            >
              <Trash2 size={15} />
            </button>
          </div>
        </div>

        {/* Capabilities Row */}
        {model.provider === "google" ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <div className="space-y-1">
              <label className="text-xs text-slate-500">Thinking Depth</label>
              <select
                value={levels.includes(model.thinking_level) ? model.thinking_level : levels[0]}
                onChange={(e) =>
                  onUpdate({ ...model, thinking_level: e.target.value as ThinkingLevel })
                }
                className="w-full bg-slate-50 dark:bg-[#11151D] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 outline-none focus:border-emerald-500"
              >
                {levels.map((lvl) => (
                  <option key={lvl} value={lvl}>
                    {lvl}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => onUpdate({ ...model, use_search: !model.use_search })}
              className={`mt-auto flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                model.use_search
                  ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                  : "border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#11151D] text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
              }`}
            >
              <Globe size={13} /> Search Grounding
            </button>

            <button
              type="button"
              onClick={() => onUpdate({ ...model, use_url_context: !model.use_url_context })}
              className={`mt-auto flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                model.use_url_context
                  ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                  : "border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#11151D] text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
              }`}
            >
              <Link2 size={13} /> URL Context
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div className="space-y-1">
              <label className="text-xs text-slate-500">Endpoint URL</label>
              <input
                type="text"
                value={model.endpoint}
                onChange={(e) => onUpdate({ ...model, endpoint: e.target.value })}
                className="w-full bg-slate-50 dark:bg-[#11151D] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-800 dark:text-slate-200 outline-none focus:border-emerald-500"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-slate-500">Temperature ({model.temperature})</label>
              <input
                type="range"
                min="0"
                max="1"
                step="0.1"
                value={model.temperature}
                onChange={(e) =>
                  onUpdate({ ...model, temperature: parseFloat(e.target.value) })
                }
                className="w-full accent-emerald-600 mt-1.5 cursor-pointer"
              />
            </div>
          </div>
        )}

        {/* System Prompt */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-xs text-slate-500">System Persona</label>
            <div className="flex items-center gap-2 text-[11px]">
              {PERSONA_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.name}
                  type="button"
                  onClick={() => onUpdate({ ...model, system_prompt: tpl.prompt })}
                  className="text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors cursor-pointer"
                >
                  {tpl.name}
                </button>
              ))}
            </div>
          </div>
          <textarea
            value={model.system_prompt}
            onChange={(e) => onUpdate({ ...model, system_prompt: e.target.value })}
            rows={3}
            className="w-full bg-slate-50 dark:bg-[#11151D] border border-slate-200 dark:border-slate-800 rounded-lg p-2.5 text-xs text-slate-800 dark:text-slate-200 outline-none focus:border-emerald-500 resize-none leading-relaxed"
          />
        </div>

        {/* Autonomous Pulse */}
        <div className="flex items-center justify-between pt-2 border-t border-slate-200/70 dark:border-slate-800/70 text-xs">
          <label className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-400 cursor-pointer">
            <input
              type="checkbox"
              checked={model.is_autonomous_enabled}
              onChange={(e) =>
                onUpdate({ ...model, is_autonomous_enabled: e.target.checked })
              }
              className="accent-emerald-600 rounded"
            />
            <span>Autonomous participation</span>
          </label>
          <div className="flex items-center gap-1.5 text-slate-500">
            <span>Every</span>
            <input
              type="number"
              min={10}
              max={600}
              value={model.autonomous_interval_seconds}
              onChange={(e) =>
                onUpdate({
                  ...model,
                  autonomous_interval_seconds: Math.max(10, parseInt(e.target.value, 10) || 30),
                })
              }
              className="w-16 bg-slate-50 dark:bg-[#11151D] border border-slate-200 dark:border-slate-800 rounded px-2 py-0.5 text-xs font-mono tabular-nums text-slate-800 dark:text-slate-200 outline-none text-right"
            />
            <span>sec</span>
          </div>
        </div>
      </article>
    );
  };

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="max-w-6xl mx-auto p-6 lg:p-8 space-y-8">
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
              Model Hub & Node Configuration
            </h2>
            <p className="text-sm text-slate-500 mt-1">
              Configure Gemini personas, reasoning depth, live grounding tools, and local inference nodes.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              onChange={onImport}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
            >
              <Upload size={14} /> Import
            </button>
            <button
              type="button"
              onClick={onExport}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
            >
              <Download size={14} /> Export
            </button>
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus size={14} /> Add Model
            </button>
          </div>
        </header>

        {/* Google Gemini Models */}
        <section className="space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
            <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
              Gemini Cloud Personas
            </h3>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              {googleModels.length} configured
            </span>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {googleModels.map(renderModelCard)}
          </div>
        </section>

        {/* Local Models */}
        {localModels.length > 0 && (
          <section className="space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
                Local OpenAI-Compatible Nodes
              </h3>
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                {localModels.length} configured
              </span>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {localModels.map(renderModelCard)}
            </div>
          </section>
        )}

        {/* Collapsible Local Runtime & CPU/RAM Guard */}
        <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-[#0D1016] overflow-hidden">
          <button
            type="button"
            onClick={() => setShowRuntime(!showRuntime)}
            className="w-full px-5 py-4 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-900/50 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5">
              <Cpu size={16} className="text-slate-500" />
              <div>
                <div className="text-sm font-display font-semibold text-slate-900 dark:text-white">
                  Local Runtime Guard & Auto-Pull Monitor
                </div>
                <div className="text-xs text-slate-500">
                  CPU & System RAM enforcement for local Ollama nodes
                </div>
              </div>
            </div>
            {showRuntime ? (
              <ChevronDown size={16} className="text-slate-400" />
            ) : (
              <ChevronRight size={16} className="text-slate-400" />
            )}
          </button>

          {showRuntime && (
            <div className="px-5 pb-5 pt-2 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
              <div className="space-y-3">
                <div className="font-display font-semibold text-slate-800 dark:text-slate-200">
                  Host System Memory (CPU-Only Mode)
                </div>
                {ramStatus ? (
                  <>
                    <div className="flex justify-between font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      <span>Used RAM</span>
                      <span>
                        {ramStatus.systemMemory.usedGB} GB / {ramStatus.systemMemory.totalGB} GB (
                        {ramStatus.systemMemory.usedPercentage}%)
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-emerald-600 rounded-full transition-all"
                        style={{ width: `${ramStatus.systemMemory.usedPercentage}%` }}
                      />
                    </div>
                    <div className="text-slate-500 font-mono text-[11px] space-y-1 pt-1">
                      {Object.entries(ramStatus.enforcedVars).map(([k, v]: [string, any]) => (
                        <div key={k} className="flex justify-between">
                          <span>{k}</span>
                          <span className="text-slate-700 dark:text-slate-300">{v}</span>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <p className="text-slate-500">Loading host memory metrics...</p>
                )}
              </div>

              <div className="space-y-3">
                <div className="font-display font-semibold text-slate-800 dark:text-slate-200">
                  Local Auto-Pull Agent
                </div>
                {autoPullStatus && Object.keys(autoPullStatus.pullStatuses).length > 0 ? (
                  <div className="space-y-2">
                    {Object.entries(autoPullStatus.pullStatuses).map(
                      ([id, info]: [string, any]) => (
                        <div
                          key={id}
                          className="flex justify-between font-mono text-slate-600 dark:text-slate-400"
                        >
                          <span className="truncate max-w-[180px]">{id}</span>
                          <span>
                            {info.status}
                            {info.progress !== undefined ? ` (${Math.round(info.progress)}%)` : ""}
                          </span>
                        </div>
                      )
                    )}
                  </div>
                ) : (
                  <p className="text-slate-500">
                    No active local models registered. Add a local Ollama preset to monitor sync status.
                  </p>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Add Model Modal */}
      {showAddModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#11151D] border border-slate-200 dark:border-slate-800 rounded-xl p-6 w-full max-w-lg space-y-5 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-display font-semibold text-slate-900 dark:text-white">
                Add Model Persona
              </h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-medium text-slate-500">Quick Presets</label>
              <div className="flex flex-wrap gap-1.5">
                {MODEL_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() =>
                      setNewModel({
                        ...newModel,
                        display_name: p.display_name,
                        role_tag: p.role_tag,
                        provider: p.provider,
                        model_name: p.model_name,
                        endpoint: p.endpoint,
                        thinking_level: p.thinking_level,
                        use_search: p.use_search,
                        use_url_context: p.use_url_context,
                        system_prompt: p.system_prompt,
                      })
                    }
                    className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 hover:border-emerald-500/50 text-xs text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs text-slate-500">Display Name</label>
                <input
                  type="text"
                  value={newModel.display_name}
                  onChange={(e) => setNewModel({ ...newModel, display_name: e.target.value })}
                  className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-slate-500">Provider</label>
                <select
                  value={newModel.provider}
                  onChange={(e) =>
                    setNewModel({ ...newModel, provider: e.target.value as "google" | "local" })
                  }
                  className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none"
                >
                  <option value="google">Google Gemini API</option>
                  <option value="local">Local / Ollama</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs text-slate-500">Model Identifier</label>
                <input
                  type="text"
                  value={newModel.model_name}
                  onChange={(e) => setNewModel({ ...newModel, model_name: e.target.value })}
                  className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-slate-500">Role Label</label>
                <input
                  type="text"
                  value={newModel.role_tag}
                  onChange={(e) => setNewModel({ ...newModel, role_tag: e.target.value })}
                  className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            {newModel.provider === "local" && (
              <div className="space-y-1">
                <label className="text-xs text-slate-500">Endpoint URL</label>
                <input
                  type="text"
                  value={newModel.endpoint}
                  onChange={(e) => setNewModel({ ...newModel, endpoint: e.target.value })}
                  placeholder="http://localhost:11434/v1"
                  className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500"
                />
              </div>
            )}

            <div className="space-y-1">
              <label className="text-xs text-slate-500">System Persona</label>
              <textarea
                value={newModel.system_prompt}
                onChange={(e) => setNewModel({ ...newModel, system_prompt: e.target.value })}
                rows={3}
                className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg p-3 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500 resize-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onAdd(newModel);
                  setShowAddModal(false);
                }}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium cursor-pointer"
              >
                Save Model
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#11151D] border border-slate-200 dark:border-slate-800 rounded-xl p-6 w-full max-w-sm space-y-4 shadow-xl">
            <h3 className="text-base font-display font-semibold text-slate-900 dark:text-white">
              Remove {deleteTarget.display_name}?
            </h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              This removes the model configuration from your workspace. Existing conversation history in the pool is preserved.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onDelete(deleteTarget.id);
                  setDeleteTarget(null);
                }}
                className="px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
