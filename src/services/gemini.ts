import {
  AiEvaluation,
  Attachment,
  Citation,
  Message,
  ModelConfig,
} from "../types";

export interface StreamHandlers {
  onDelta?: (text: string) => void;
  onThought?: (text: string) => void;
}

export interface StreamResult {
  content: string;
  thoughtSummary: string;
  citations: Citation[];
  latencyMs: number;
}

export async function streamModelResponse(
  modelConfig: ModelConfig,
  history: Message[],
  prompt: string,
  options?: {
    overrideSystemPrompt?: string;
    attachments?: Attachment[];
    isAutonomous?: boolean;
    handlers?: StreamHandlers;
    signal?: AbortSignal;
  }
): Promise<StreamResult> {
  const res = await fetch("/api/ai/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: options?.signal,
    body: JSON.stringify({
      modelConfig,
      history: history.map((m) => ({
        sender_type: m.sender_type,
        sender_id: m.sender_id,
        content: m.content,
      })),
      prompt,
      overrideSystemPrompt: options?.overrideSystemPrompt,
      attachments: options?.attachments?.map((a) => ({
        name: a.name,
        mimeType: a.mimeType,
        data: a.data,
      })),
      isAutonomous: options?.isAutonomous ?? false,
    }),
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.error || `Request failed (${res.status})`);
  }

  const reader = res.body?.getReader();
  if (!reader) {
    throw new Error("Streaming response body unavailable.");
  }

  const decoder = new TextDecoder();
  let buffer = "";
  let currentEvent = "";
  let accumulatedText = "";
  let accumulatedThought = "";
  let finalResult: StreamResult | null = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split("\n");
    buffer = lines.pop() || "";

    for (const rawLine of lines) {
      const line = rawLine.trimEnd();
      if (line.startsWith("event:")) {
        currentEvent = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        const jsonStr = line.slice(5).trim();
        if (!jsonStr) continue;
        let payload: any;
        try {
          payload = JSON.parse(jsonStr);
        } catch {
          continue;
        }

        if (currentEvent === "delta" && payload.text) {
          accumulatedText += payload.text;
          options?.handlers?.onDelta?.(payload.text);
        } else if (currentEvent === "thought" && payload.text) {
          accumulatedThought += payload.text;
          options?.handlers?.onThought?.(payload.text);
        } else if (currentEvent === "done") {
          finalResult = {
            content: payload.content ?? accumulatedText,
            thoughtSummary: payload.thoughtSummary ?? accumulatedThought,
            citations: payload.citations ?? [],
            latencyMs: payload.latencyMs ?? 0,
          };
        } else if (currentEvent === "error") {
          throw new Error(payload.message || "Model generation failed.");
        }
      }
    }
  }

  return (
    finalResult || {
      content: accumulatedText,
      thoughtSummary: accumulatedThought,
      citations: [],
      latencyMs: 0,
    }
  );
}

export async function requestThreadTitle(prompt: string): Promise<string> {
  const res = await fetch("/api/ai/title", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt }),
  });
  if (!res.ok) return prompt.slice(0, 42);
  const data = await res.json();
  return data.title || prompt.slice(0, 42);
}

export async function requestThreadSynthesis(threadId: string): Promise<string> {
  const res = await fetch("/api/ai/synthesize", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ threadId }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Synthesis failed");
  return data.synthesis;
}

export async function requestAiEvaluation(
  prompt: string,
  response: string
): Promise<AiEvaluation> {
  const res = await fetch("/api/ai/evaluate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, response }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "AI evaluation failed");
  return data;
}

export async function preloadLocalModel(modelConfig: ModelConfig): Promise<void> {
  const res = await fetch("/api/local/preload", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ modelConfig }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Preload failed (${res.status})`);
  }
}

export async function fetchLocalStatuses(
  models: ModelConfig[]
): Promise<Record<string, "online" | "offline" | "loaded" | "high-load">> {
  const res = await fetch("/api/local/status", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ models }),
  });
  if (!res.ok) return {};
  const data = await res.json();
  return data.statuses || {};
}

export async function downloadBlobFromUrl(url: string, fallbackFilename: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) throw new Error("Export failed");
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = objectUrl;
  a.download = fallbackFilename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objectUrl);
}
