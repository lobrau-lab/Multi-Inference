import React, { useState, useEffect, useRef } from "react";
import {
  Play,
  Square,
  Cpu,
  Copy,
  Check,
  Download,
  Trash2,
  Clock,
  CheckCircle2,
  XCircle,
  Loader2,
  Globe,
} from "lucide-react";
import {
  ModelConfig,
  PipelineRun,
  PipelineStageResult,
  PipelineTemplateId,
} from "../types";
import { preloadLocalModel, streamModelResponse } from "../services/gemini";
import { MarkdownRenderer } from "./MarkdownRenderer";

interface PipelineStudioProps {
  models: ModelConfig[];
  onNotify: (msg: string, tone?: "info" | "success" | "error") => void;
}

interface TemplateSpec {
  id: PipelineTemplateId;
  label: string;
  description: string;
  placeholder: string;
  stages: [
    { name: string; systemPrompt: string },
    { name: string; systemPrompt: string },
    { name: string; systemPrompt: string }
  ];
  selfHealing: boolean;
}

const TEMPLATES: TemplateSpec[] = [
  {
    id: "plan-code-audit",
    label: "Plan → Code → Audit",
    description:
      "Breaks the prompt into a JSON plan, generates executable code, and loops through static auditing until it passes.",
    placeholder: "e.g. Write a TypeScript token-bucket rate limiter with unit-testable clock injection...",
    selfHealing: true,
    stages: [
      {
        name: "Planner",
        systemPrompt: `You are the Planner node in an automated engineering pipeline.
Analyze the user prompt and output a concise, valid JSON execution plan with keys:
{
  "files_to_create_or_edit": ["..."],
  "architecture_overview": "...",
  "step_by_step_logic": ["..."]
}
Output strictly raw JSON with no conversational filler.`,
      },
      {
        name: "Coder",
        systemPrompt: `You are the Coder node in an automated engineering pipeline.
Read the JSON execution plan (and any audit feedback) and generate complete, production-ready executable code.
Do not add greetings or explanations outside code comments. Output clean code directly.`,
      },
      {
        name: "Auditor",
        systemPrompt: `You are the Static Analysis Auditor node.
Evaluate the provided code for syntax validity, security issues, edge cases, and completeness.
If the code meets all criteria, output ONLY the exact word: PASS
Otherwise output a strict JSON object:
{
  "status": "FAIL",
  "issue": "concise description",
  "required_fix": "exact fix needed"
}`,
      },
    ],
  },
  {
    id: "research-draft-verify",
    label: "Research → Draft → Fact-Check",
    description:
      "Gathers key findings (with Search Grounding if enabled), drafts a polished brief, and runs a strict verification pass.",
    placeholder: "e.g. Analyze the current state of WebGPU adoption across major browsers and frameworks...",
    selfHealing: false,
    stages: [
      {
        name: "Researcher",
        systemPrompt:
          "You are the Research node. Produce a structured research dossier with verified facts, key metrics, primary trade-offs, and open questions in Markdown bullet points.",
      },
      {
        name: "Writer",
        systemPrompt:
          "You are the Editorial Draft node. Transform the provided research dossier into a clear, executive-ready Markdown article with strong structure and concrete takeaways.",
      },
      {
        name: "Fact-Checker",
        systemPrompt:
          "You are the Fact-Check & Quality Verification node. Review the drafted article against the research dossier, flag any unsupported claims or gaps, and output a final verified summary with confidence notes.",
      },
    ],
  },
  {
    id: "spec-build-test",
    label: "Spec → Implement → Test Suite",
    description:
      "Drafts a technical specification, writes the implementation, and produces a comprehensive test suite covering edge cases.",
    placeholder: "e.g. Build an idempotent webhook retry queue with exponential backoff and dead-letter handling...",
    selfHealing: false,
    stages: [
      {
        name: "Specifier",
        systemPrompt:
          "You are the Technical Spec node. Write a crisp API & behavioral specification including inputs, outputs, invariants, and error states.",
      },
      {
        name: "Implementer",
        systemPrompt:
          "You are the Implementation node. Implement the specification cleanly with strong types, defensive validation, and clear structure.",
      },
      {
        name: "Test Engineer",
        systemPrompt:
          "You are the Test Suite node. Write comprehensive automated unit & edge-case tests covering every invariant and failure mode from the spec and implementation.",
      },
    ],
  },
];

export const PipelineStudio: React.FC<PipelineStudioProps> = ({ models, onNotify }) => {
  const [templateId, setTemplateId] = useState<PipelineTemplateId>("plan-code-audit");
  const [stageModels, setStageModels] = useState<[string, string, string]>(["", "", ""]);
  const [prompt, setPrompt] = useState("");
  const [isRunning, setIsRunning] = useState(false);
  const [isPreloading, setIsPreloading] = useState(false);
  const [activeStages, setActiveStages] = useState<PipelineStageResult[]>([]);
  const [runs, setRuns] = useState<PipelineRun[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const template = TEMPLATES.find((t) => t.id === templateId) || TEMPLATES[0];

  useEffect(() => {
    if (models.length > 0 && !stageModels[0]) {
      setStageModels([
        models[0]?.id || "",
        models[1]?.id || models[0]?.id || "",
        models[2]?.id || models[0]?.id || "",
      ]);
    }
  }, [models]);

  const fetchRuns = async () => {
    try {
      const res = await fetch("/api/pipelines");
      if (res.ok) {
        const data = await res.json();
        setRuns(data);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    fetchRuns();
  }, []);

  const handlePreload = async () => {
    const selected = stageModels
      .map((id) => models.find((m) => m.id === id))
      .filter((m): m is ModelConfig => Boolean(m && m.provider === "local"));

    const unique = Array.from(new Map(selected.map((m) => [m.id, m])).values());
    if (unique.length === 0) {
      onNotify("No local models are assigned to pipeline stages.", "info");
      return;
    }

    setIsPreloading(true);
    try {
      await Promise.all(unique.map((m) => preloadLocalModel(m)));
      onNotify(`Preloaded ${unique.length} local model(s) into System RAM.`, "success");
    } catch (err: any) {
      onNotify(err.message || "Local preload failed.", "error");
    } finally {
      setIsPreloading(false);
    }
  };

  const runPipeline = async () => {
    if (!prompt.trim() || isRunning) return;
    const m0 = models.find((m) => m.id === stageModels[0]);
    const m1 = models.find((m) => m.id === stageModels[1]);
    const m2 = models.find((m) => m.id === stageModels[2]);

    if (!m0 || !m1 || !m2) {
      onNotify("Please assign a model to each pipeline stage.", "error");
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setSelectedRunId(null);
    setIsRunning(true);
    setActiveStages([]);
    const runStart = Date.now();
    const collectedStages: PipelineStageResult[] = [];

    const pushOrUpdateStage = (stage: PipelineStageResult, index: number) => {
      collectedStages[index] = stage;
      setActiveStages([...collectedStages]);
    };

    try {
      // Stage 1
      const s0Spec = template.stages[0];
      pushOrUpdateStage(
        {
          stageName: s0Spec.name,
          modelName: m0.display_name,
          status: "running",
          output: "",
          thoughtSummary: "",
        },
        0
      );

      let s0Out = "";
      let s0Thought = "";
      const s0Res = await streamModelResponse(m0, [], prompt, {
        overrideSystemPrompt: s0Spec.systemPrompt,
        signal: controller.signal,
        handlers: {
          onDelta: (d) => {
            s0Out += d;
            pushOrUpdateStage(
              {
                stageName: s0Spec.name,
                modelName: m0.display_name,
                status: "running",
                output: s0Out,
                thoughtSummary: s0Thought,
              },
              0
            );
          },
          onThought: (d) => {
            s0Thought += d;
            pushOrUpdateStage(
              {
                stageName: s0Spec.name,
                modelName: m0.display_name,
                status: "running",
                output: s0Out,
                thoughtSummary: s0Thought,
              },
              0
            );
          },
        },
      });

      pushOrUpdateStage(
        {
          stageName: s0Spec.name,
          modelName: m0.display_name,
          status: "completed",
          output: s0Res.content,
          thoughtSummary: s0Res.thoughtSummary,
          citations: s0Res.citations,
          latencyMs: s0Res.latencyMs,
        },
        0
      );

      let finalOutput = s0Res.content;
      let runStatus: "passed" | "failed" = "passed";

      if (template.selfHealing) {
        let attempts = 0;
        let auditPassed = false;
        let coderInput = `User Request:\n${prompt}\n\nExecution Plan:\n${s0Res.content}`;

        while (attempts < 3 && !auditPassed) {
          const coderIdx = collectedStages.length;
          let codeOut = "";
          pushOrUpdateStage(
            {
              stageName: `${template.stages[1].name} (Attempt ${attempts + 1})`,
              modelName: m1.display_name,
              status: "running",
              output: "",
              attempt: attempts + 1,
            },
            coderIdx
          );

          const codeRes = await streamModelResponse(m1, [], coderInput, {
            overrideSystemPrompt: template.stages[1].systemPrompt,
            signal: controller.signal,
            handlers: {
              onDelta: (d) => {
                codeOut += d;
                pushOrUpdateStage(
                  {
                    stageName: `${template.stages[1].name} (Attempt ${attempts + 1})`,
                    modelName: m1.display_name,
                    status: "running",
                    output: codeOut,
                    attempt: attempts + 1,
                  },
                  coderIdx
                );
              },
            },
          });

          pushOrUpdateStage(
            {
              stageName: `${template.stages[1].name} (Attempt ${attempts + 1})`,
              modelName: m1.display_name,
              status: "completed",
              output: codeRes.content,
              thoughtSummary: codeRes.thoughtSummary,
              latencyMs: codeRes.latencyMs,
              attempt: attempts + 1,
            },
            coderIdx
          );
          finalOutput = codeRes.content;

          const auditIdx = collectedStages.length;
          let auditOut = "";
          pushOrUpdateStage(
            {
              stageName: `${template.stages[2].name} (Attempt ${attempts + 1})`,
              modelName: m2.display_name,
              status: "running",
              output: "",
              attempt: attempts + 1,
            },
            auditIdx
          );

          const auditRes = await streamModelResponse(m2, [], codeRes.content, {
            overrideSystemPrompt: template.stages[2].systemPrompt,
            signal: controller.signal,
            handlers: {
              onDelta: (d) => {
                auditOut += d;
                pushOrUpdateStage(
                  {
                    stageName: `${template.stages[2].name} (Attempt ${attempts + 1})`,
                    modelName: m2.display_name,
                    status: "running",
                    output: auditOut,
                    attempt: attempts + 1,
                  },
                  auditIdx
                );
              },
            },
          });

          const passed = auditRes.content.trim().toUpperCase().startsWith("PASS");
          pushOrUpdateStage(
            {
              stageName: `${template.stages[2].name} (Attempt ${attempts + 1})`,
              modelName: m2.display_name,
              status: passed ? "passed" : "failed",
              output: auditRes.content,
              thoughtSummary: auditRes.thoughtSummary,
              latencyMs: auditRes.latencyMs,
              attempt: attempts + 1,
            },
            auditIdx
          );

          if (passed) {
            auditPassed = true;
          } else {
            coderInput = `Original Plan:\n${s0Res.content}\n\nPrevious Code:\n${codeRes.content}\n\nAudit Failure:\n${auditRes.content}\n\nFix the reported flaw and output complete executable code.`;
            attempts++;
          }
        }
        runStatus = auditPassed ? "passed" : "failed";
      } else {
        // Sequential Stage 2 & Stage 3
        let prevOutput = s0Res.content;
        const nextConfigs = [
          { spec: template.stages[1], model: m1 },
          { spec: template.stages[2], model: m2 },
        ];

        for (let i = 0; i < nextConfigs.length; i++) {
          const idx = collectedStages.length;
          const { spec, model } = nextConfigs[i];
          let stageOut = "";
          pushOrUpdateStage(
            {
              stageName: spec.name,
              modelName: model.display_name,
              status: "running",
              output: "",
            },
            idx
          );

          const res = await streamModelResponse(
            model,
            [],
            `Original Request:\n${prompt}\n\nPrevious Stage Output:\n${prevOutput}`,
            {
              overrideSystemPrompt: spec.systemPrompt,
              signal: controller.signal,
              handlers: {
                onDelta: (d) => {
                  stageOut += d;
                  pushOrUpdateStage(
                    {
                      stageName: spec.name,
                      modelName: model.display_name,
                      status: "running",
                      output: stageOut,
                    },
                    idx
                  );
                },
              },
            }
          );

          pushOrUpdateStage(
            {
              stageName: spec.name,
              modelName: model.display_name,
              status: i === nextConfigs.length - 1 ? "passed" : "completed",
              output: res.content,
              thoughtSummary: res.thoughtSummary,
              citations: res.citations,
              latencyMs: res.latencyMs,
            },
            idx
          );

          prevOutput = res.content;
          finalOutput = res.content;
        }
      }

      const runRecord: PipelineRun = {
        id: crypto.randomUUID(),
        template: template.id,
        prompt: prompt.trim(),
        status: runStatus,
        stages: collectedStages,
        final_output: finalOutput,
        duration_ms: Date.now() - runStart,
        created_at: new Date().toISOString(),
      };

      await fetch("/api/pipelines", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(runRecord),
      });
      await fetchRuns();
      setSelectedRunId(runRecord.id);
      onNotify(
        runStatus === "passed"
          ? "Pipeline completed and saved to history."
          : "Pipeline finished without passing final audit.",
        runStatus === "passed" ? "success" : "info"
      );
    } catch (err: any) {
      if (err?.name === "AbortError") {
        onNotify("Pipeline execution stopped.", "info");
      } else {
        onNotify(err?.message || "Pipeline failed.", "error");
      }
    } finally {
      setIsRunning(false);
      abortRef.current = null;
    }
  };

  const handleDeleteRun = async (id: string) => {
    await fetch(`/api/pipelines/${id}`, { method: "DELETE" });
    if (selectedRunId === id) {
      setSelectedRunId(null);
      setActiveStages([]);
    }
    fetchRuns();
  };

  const displayedRun = runs.find((r) => r.id === selectedRunId) || null;
  const displayedStages = displayedRun ? displayedRun.stages : activeStages;

  const handleDownloadOutput = (content: string, label: string) => {
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex-1 flex h-full overflow-hidden">
      {/* Main Pipeline Workspace */}
      <div className="flex-1 flex flex-col overflow-hidden">
        <header className="h-14 border-b border-slate-200 dark:border-slate-800/80 px-6 flex items-center justify-between gap-4 bg-white dark:bg-[#090B0F] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white whitespace-nowrap">
              Pipeline Studio
            </h2>
            <span className="text-xs text-slate-500 hidden md:inline truncate">
              · Multi-stage model orchestration with live streaming & run history
            </span>
          </div>

          <button
            type="button"
            onClick={handlePreload}
            disabled={isPreloading || isRunning}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Cpu size={13} />
            <span>{isPreloading ? "Preloading..." : "Preload Local RAM"}</span>
          </button>
        </header>

        {/* Template & Stage Model Selectors */}
        <div className="border-b border-slate-200 dark:border-slate-800/70 px-6 py-4 bg-slate-50/70 dark:bg-[#0B0E14] space-y-4 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-200/60 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              {TEMPLATES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTemplateId(t.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    templateId === t.id
                      ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <p className="text-xs text-slate-500">{template.description}</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {template.stages.map((stage, idx) => (
              <div key={stage.name} className="space-y-1">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  0{idx + 1}. {stage.name}
                </label>
                <select
                  value={stageModels[idx]}
                  onChange={(e) => {
                    const next: [string, string, string] = [...stageModels] as [
                      string,
                      string,
                      string
                    ];
                    next[idx] = e.target.value;
                    setStageModels(next);
                  }}
                  className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-800 dark:text-slate-200 outline-none focus:border-emerald-500"
                >
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.display_name} ({m.model_name})
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </div>

        {/* Stage Output Stream */}
        <div className="flex-1 overflow-y-auto px-6 py-6">
          <div className="max-w-4xl mx-auto space-y-4">
            {displayedRun && (
              <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
                <div className="min-w-0">
                  <div className="text-xs text-slate-500">
                    Saved run · {new Date(displayedRun.created_at).toLocaleString()} ·{" "}
                    <span className="font-mono tabular-nums">
                      {(displayedRun.duration_ms / 1000).toFixed(1)}s
                    </span>
                  </div>
                  <p className="text-sm font-medium text-slate-900 dark:text-white mt-0.5">
                    {displayedRun.prompt}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedRunId(null);
                    setActiveStages([]);
                  }}
                  className="text-xs text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  New Run
                </button>
              </div>
            )}

            {displayedStages.length === 0 ? (
              <div className="py-16 text-center max-w-md mx-auto">
                <h3 className="text-base font-display font-semibold text-slate-900 dark:text-white mb-1.5">
                  Ready to execute {template.label}
                </h3>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Enter an engineering or research task below. Each stage streams output live, passes context automatically to the next model, and persists the run to your workspace history.
                </p>
              </div>
            ) : (
              displayedStages.map((stage, idx) => (
                <section
                  key={`${stage.stageName}-${idx}`}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1016] overflow-hidden"
                >
                  <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/60 dark:bg-[#11151D]">
                    <div className="flex items-center gap-2 text-xs min-w-0">
                      {stage.status === "running" && (
                        <Loader2 size={14} className="text-emerald-500 animate-spin shrink-0" />
                      )}
                      {(stage.status === "passed" || stage.status === "completed") && (
                        <CheckCircle2 size={14} className="text-emerald-500 shrink-0" />
                      )}
                      {stage.status === "failed" && (
                        <XCircle size={14} className="text-rose-500 shrink-0" />
                      )}
                      <span className="font-display font-semibold text-slate-900 dark:text-white">
                        {stage.stageName}
                      </span>
                      <span className="text-slate-400" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-slate-500 truncate">{stage.modelName}</span>
                      {stage.latencyMs ? (
                        <>
                          <span className="text-slate-400" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-slate-500 font-mono tabular-nums">
                            {(stage.latencyMs / 1000).toFixed(1)}s
                          </span>
                        </>
                      ) : null}
                    </div>

                    {stage.output && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(stage.output);
                            setCopiedIdx(idx);
                            setTimeout(() => setCopiedIdx(null), 1500);
                          }}
                          className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer"
                          title="Copy stage output"
                        >
                          {copiedIdx === idx ? (
                            <Check size={13} className="text-emerald-500" />
                          ) : (
                            <Copy size={13} />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadOutput(stage.output, stage.stageName)}
                          className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer"
                          title="Download output"
                        >
                          <Download size={13} />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="p-4">
                    {stage.output ? (
                      <MarkdownRenderer content={stage.output} />
                    ) : (
                      <div className="space-y-2">
                        <div className="h-3 bg-slate-200 dark:bg-slate-800 rounded w-2/3 animate-pulse" />
                        <div className="h-3 bg-slate-200 dark:bg-slate-800 rounded w-1/2 animate-pulse" />
                      </div>
                    )}

                    {stage.citations && stage.citations.length > 0 && (
                      <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                        <Globe size={12} />
                        {stage.citations.map((c, i) => (
                          <a
                            key={i}
                            href={c.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="hover:text-emerald-500 underline underline-offset-2 truncate max-w-[220px]"
                          >
                            {c.title || c.url}
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                </section>
              ))
            )}
          </div>
        </div>

        {/* Input Bar */}
        <div className="border-t border-slate-200 dark:border-slate-800/80 px-6 py-4 bg-white dark:bg-[#090B0F] shrink-0">
          <div className="max-w-4xl mx-auto flex gap-2">
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && runPipeline()}
              placeholder={template.placeholder}
              disabled={isRunning}
              className="flex-1 bg-slate-50 dark:bg-[#11151D] border border-slate-200 dark:border-slate-800 rounded-lg px-4 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder-slate-400 outline-none focus:border-emerald-500"
            />
            {isRunning ? (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Square size={13} /> Stop
              </button>
            ) : (
              <button
                type="button"
                onClick={runPipeline}
                disabled={!prompt.trim()}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play size={13} /> Run Pipeline
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Right Run History Rail */}
      <aside className="hidden xl:flex w-72 border-l border-slate-200 dark:border-slate-800/80 bg-slate-50/70 dark:bg-[#0B0E14] flex-col shrink-0">
        <div className="h-14 px-4 border-b border-slate-200 dark:border-slate-800/80 flex items-center justify-between">
          <span className="text-xs font-display font-semibold text-slate-700 dark:text-slate-300">
            Run History
          </span>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {runs.length}
          </span>
        </div>
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {runs.length === 0 ? (
            <div className="text-xs text-slate-500 p-3 text-center">
              Completed pipeline runs will appear here.
            </div>
          ) : (
            runs.map((run) => (
              <div
                key={run.id}
                onClick={() => setSelectedRunId(run.id)}
                className={`group p-3 rounded-lg border cursor-pointer transition-colors ${
                  selectedRunId === run.id
                    ? "bg-white dark:bg-slate-900 border-emerald-500/50"
                    : "bg-white/60 dark:bg-[#0D1016] border-slate-200/80 dark:border-slate-800/70 hover:border-slate-300 dark:hover:border-slate-700"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-medium text-slate-800 dark:text-slate-200 line-clamp-2">
                    {run.prompt}
                  </p>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteRun(run.id);
                    }}
                    className="text-slate-400 hover:text-rose-500 opacity-0 group-hover:opacity-100 transition-opacity shrink-0 cursor-pointer"
                    title="Delete run"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
                <div className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-500 font-mono tabular-nums">
                  <span
                    className={
                      run.status === "passed" ? "text-emerald-600 dark:text-emerald-400" : "text-rose-500"
                    }
                  >
                    {run.status === "passed" ? "Passed" : "Failed"}
                  </span>
                  <span aria-hidden="true">·</span>
                  <Clock size={10} />
                  <span>{(run.duration_ms / 1000).toFixed(1)}s</span>
                </div>
              </div>
            ))
          )}
        </div>
      </aside>
    </div>
  );
};
