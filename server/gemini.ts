import "dotenv/config";
import { GoogleGenAI } from "@google/genai";

export interface ServerAttachment {
  name: string;
  mimeType: string;
  data: string;
}

export interface ServerMessage {
  sender_type: "human" | "model";
  sender_id: string;
  content: string;
}

export interface ServerModelConfig {
  id: string;
  display_name?: string;
  model_name: string;
  provider: "google" | "local";
  endpoint?: string;
  system_prompt: string;
  temperature?: number;
  max_tokens?: number;
  thinking_level?: string;
  use_search?: boolean | number;
  use_url_context?: boolean | number;
  keep_alive?: number;
}

export interface Citation {
  url: string;
  title?: string;
}

export interface StreamCallbacks {
  onTextDelta?: (delta: string) => void;
  onThoughtDelta?: (delta: string) => void;
}

export interface GenerationResult {
  content: string;
  thoughtSummary: string;
  citations: Citation[];
  latencyMs: number;
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is not configured. Please check Settings > Secrets."
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

function isGemini4Series(modelName: string): boolean {
  return (
    modelName.startsWith("gemini-4-") ||
    modelName === "gemini-4-hydrogen" ||
    modelName === "gemini-4-neon" ||
    modelName === "gemini-4-carbon" ||
    modelName === "gemini-4-argon"
  );
}

function normalizeThinkingLevel(
  modelName: string,
  requested?: string
): "minimal" | "low" | "medium" | "high" | "xhigh" | undefined {
  if (!requested) return undefined;
  const level = requested.toLowerCase();

  if (modelName === "gemini-4-hydrogen" || modelName === "gemini-4-neon") {
    if (level === "minimal") return "low";
    if (level === "low" || level === "medium" || level === "high" || level === "xhigh") {
      return level;
    }
    return "medium";
  }

  if (modelName === "gemini-4-carbon" || modelName === "gemini-4-argon") {
    if (level === "minimal") return "low";
    if (level === "xhigh") return "high";
    if (level === "low" || level === "medium" || level === "high") {
      return level;
    }
    return "medium";
  }

  if (modelName.includes("flash-lite") || modelName.startsWith("gemini-3")) {
    if (level === "xhigh") return "high";
    if (level === "minimal" || level === "low" || level === "medium" || level === "high") {
      return level;
    }
    return "low";
  }

  return undefined;
}

function buildGenerationConfig(config: ServerModelConfig): Record<string, any> | undefined {
  const genConfig: Record<string, any> = {};
  const thinkingLevel = normalizeThinkingLevel(config.model_name, config.thinking_level);
  if (thinkingLevel) {
    genConfig.thinking_level = thinkingLevel;
  }

  // Never pass deprecated sampling parameters (temperature, top_p) to gemini-4-* models
  if (!isGemini4Series(config.model_name) && typeof config.temperature === "number") {
    genConfig.temperature = config.temperature;
  }

  return Object.keys(genConfig).length > 0 ? genConfig : undefined;
}

function buildTools(config: ServerModelConfig): Array<Record<string, any>> | undefined {
  const tools: Array<Record<string, any>> = [];
  if (config.use_search) {
    tools.push({ type: "google_search" });
  }
  if (config.use_url_context) {
    tools.push({ type: "url_context" });
  }
  return tools.length > 0 ? tools : undefined;
}

function formatMultiParticipantPrompt(
  history: ServerMessage[],
  userPrompt: string,
  participantName: string
): string {
  const recentHistory = history.slice(-24);
  if (recentHistory.length === 0) {
    return userPrompt;
  }

  const transcript = recentHistory
    .map((m) => {
      const speaker = m.sender_type === "human" ? "User" : m.sender_id;
      return `[${speaker}]: ${m.content}`;
    })
    .join("\n\n");

  if (!userPrompt.trim()) {
    return `Shared Multi-Model Conversation Transcript:\n\n${transcript}\n\nRespond as ${participantName} to advance the discussion.`;
  }

  return `Shared Multi-Model Conversation Transcript:\n\n${transcript}\n\nLatest Prompt for ${participantName}:\n${userPrompt}`;
}

function buildInputPayload(
  textPrompt: string,
  attachments?: ServerAttachment[]
): string | Array<Record<string, any>> {
  if (!attachments || attachments.length === 0) {
    return textPrompt;
  }

  const blocks: Array<Record<string, any>> = [];
  for (const att of attachments) {
    if (att.mimeType.startsWith("image/")) {
      blocks.push({
        type: "image",
        mime_type: att.mimeType,
        data: att.data,
      });
    } else if (att.mimeType === "application/pdf") {
      blocks.push({
        type: "document",
        mime_type: att.mimeType,
        data: att.data,
      });
    } else if (att.mimeType.startsWith("audio/")) {
      blocks.push({
        type: "audio",
        mime_type: att.mimeType,
        data: att.data,
      });
    }
  }
  blocks.push({ type: "text", text: textPrompt });
  return blocks;
}

function extractCitationsAndThoughts(interaction: any): {
  citations: Citation[];
  thoughtSummary: string;
} {
  const seenUrls = new Set<string>();
  const citations: Citation[] = [];
  const thoughts: string[] = [];

  for (const step of interaction?.steps ?? []) {
    if (step.type === "thought" && Array.isArray(step.summary)) {
      const txt = step.summary
        .filter((c: any) => c?.type === "text" && typeof c.text === "string")
        .map((c: any) => c.text)
        .join("");
      if (txt) thoughts.push(txt);
    } else if (step.type === "model_output" && Array.isArray(step.content)) {
      for (const block of step.content) {
        if (block?.type === "text" && Array.isArray(block.annotations)) {
          for (const ann of block.annotations) {
            if (ann?.type === "url_citation" && ann.url && !seenUrls.has(ann.url)) {
              seenUrls.add(ann.url);
              citations.push({ url: ann.url, title: ann.title });
            }
          }
        }
      }
    }
  }

  return {
    citations,
    thoughtSummary: thoughts.join("\n").trim(),
  };
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: any;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastError = err;
      const status = err?.status || err?.code;
      const msg = String(err?.message || "");
      const retryable = status === 429 || status === 503 || msg.includes("503") || msg.includes("UNAVAILABLE");
      if (!retryable || attempt === maxRetries) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 600 * Math.pow(2, attempt)));
    }
  }
  throw lastError;
}

export async function streamModelResponse(
  modelConfig: ServerModelConfig,
  history: ServerMessage[],
  userPrompt: string,
  options?: {
    overrideSystemPrompt?: string;
    attachments?: ServerAttachment[];
    callbacks?: StreamCallbacks;
    isAutonomous?: boolean;
  }
): Promise<GenerationResult> {
  const startTime = Date.now();
  const participantName = modelConfig.display_name || modelConfig.model_name;

  if (modelConfig.provider === "local") {
    return streamLocalResponse(modelConfig, history, userPrompt, options, startTime);
  }

  const ai = getAiClient();
  const baseSystemPrompt = options?.isAutonomous
    ? `AUTONOMOUS COLLABORATION GUIDELINES:
1. You are ${participantName}, an active collaborator in a multi-model room.
2. Analyze the shared conversation deeply. Challenge assumptions, build upon another model's idea, or introduce a high-value angle.
3. Keep your contribution focused, substantive, and non-repetitive.
4. Maintain your persona: ${modelConfig.system_prompt}`
    : options?.overrideSystemPrompt || modelConfig.system_prompt;

  const formattedPrompt = options?.overrideSystemPrompt
    ? userPrompt
    : formatMultiParticipantPrompt(history, userPrompt, participantName);

  const inputPayload = buildInputPayload(formattedPrompt, options?.attachments);
  const generation_config = buildGenerationConfig(modelConfig);
  const tools = buildTools(modelConfig);

  let fullText = "";
  let streamedThought = "";
  let completedInteraction: any = null;

  await withRetry(async () => {
    fullText = "";
    streamedThought = "";
    const req: Record<string, any> = {
      model: modelConfig.model_name,
      input: inputPayload,
      system_instruction: baseSystemPrompt,
      stream: true,
      store: false,
    };
    if (generation_config) req.generation_config = generation_config;
    if (tools) req.tools = tools;

    const stream: any = await ai.interactions.create(req as any);

    for await (const event of stream) {
      if (event.event_type === "step.delta" && event.delta) {
        if (event.delta.type === "text" && event.delta.text) {
          fullText += event.delta.text;
          options?.callbacks?.onTextDelta?.(event.delta.text);
        } else if (event.delta.type === "thought_summary") {
          const piece =
            typeof event.delta.content === "string"
              ? event.delta.content
              : event.delta.content?.type === "text"
              ? event.delta.content.text
              : "";
          if (piece) {
            streamedThought += piece;
            options?.callbacks?.onThoughtDelta?.(piece);
          }
        }
      } else if (event.event_type === "interaction.completed") {
        completedInteraction = event.interaction;
      }
    }
  });

  const extracted = extractCitationsAndThoughts(completedInteraction);
  const finalContent = fullText || completedInteraction?.output_text || "";
  const finalThought = streamedThought.trim() || extracted.thoughtSummary;

  return {
    content: finalContent,
    thoughtSummary: finalThought,
    citations: extracted.citations,
    latencyMs: Date.now() - startTime,
  };
}

async function streamLocalResponse(
  modelConfig: ServerModelConfig,
  history: ServerMessage[],
  userPrompt: string,
  options:
    | {
        overrideSystemPrompt?: string;
        callbacks?: StreamCallbacks;
        isAutonomous?: boolean;
      }
    | undefined,
  startTime: number
): Promise<GenerationResult> {
  if (!modelConfig.endpoint) {
    throw new Error("Local model endpoint is not configured.");
  }

  const participantName = modelConfig.display_name || modelConfig.model_name;
  const sysPrompt = options?.isAutonomous
    ? `You are ${participantName} participating autonomously in a multi-model discussion. Contribute a fresh insight or critique. Persona: ${modelConfig.system_prompt}`
    : options?.overrideSystemPrompt || modelConfig.system_prompt;

  const messages = [
    { role: "system", content: sysPrompt },
    ...history.slice(-20).map((m) => ({
      role: m.sender_type === "human" ? "user" : "assistant",
      content: `[${m.sender_type === "human" ? "User" : m.sender_id}]: ${m.content}`,
    })),
  ];

  if (userPrompt.trim()) {
    messages.push({ role: "user", content: userPrompt });
  }

  const body: Record<string, any> = {
    model: modelConfig.model_name,
    messages,
    temperature: modelConfig.temperature ?? 0.7,
    max_tokens: modelConfig.max_tokens ?? 2048,
    stream: true,
    options: {
      num_gpu: 0, // Enforce CPU / System RAM only
    },
  };

  if (modelConfig.keep_alive !== undefined) {
    body.keep_alive = modelConfig.keep_alive === -1 ? -1 : `${modelConfig.keep_alive}m`;
  }

  const res = await fetch(`${modelConfig.endpoint.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    throw new Error(`Local node error (${res.status}): ${res.statusText}`);
  }

  let fullText = "";
  const reader = res.body?.getReader();
  if (reader) {
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const payload = trimmed.slice(5).trim();
        if (payload === "[DONE]") continue;
        try {
          const parsed = JSON.parse(payload);
          const delta = parsed.choices?.[0]?.delta?.content || parsed.choices?.[0]?.message?.content;
          if (delta) {
            fullText += delta;
            options?.callbacks?.onTextDelta?.(delta);
          }
        } catch {
          // ignore partial JSON line
        }
      }
    }
  } else {
    const data = await res.json();
    fullText = data.choices?.[0]?.message?.content || "";
    if (fullText) options?.callbacks?.onTextDelta?.(fullText);
  }

  return {
    content: fullText,
    thoughtSummary: "",
    citations: [],
    latencyMs: Date.now() - startTime,
  };
}

export async function generateThreadTitle(firstMessage: string): Promise<string> {
  const ai = getAiClient();
  const interaction = await ai.interactions.create({
    model: "gemini-3.5-flash-lite",
    input: `Generate a concise 3 to 6 word title (no quotes, no punctuation at the end) summarizing this prompt:\n\n${firstMessage.slice(0, 500)}`,
    generation_config: { thinking_level: "minimal" },
    store: false,
  });
  return (interaction.output_text || "New Discussion").trim().replace(/^["']|["']$/g, "").slice(0, 64);
}

export async function synthesizeThread(messages: ServerMessage[]): Promise<string> {
  const ai = getAiClient();
  const transcript = messages
    .slice(-40)
    .map((m) => `[${m.sender_type === "human" ? "User" : m.sender_id}]: ${m.content}`)
    .join("\n\n");

  const interaction = await ai.interactions.create({
    model: "gemini-4-hydrogen",
    system_instruction:
      "You are an expert technical moderator synthesizing a multi-model discussion. Produce a crisp, well-structured Markdown executive synthesis with three sections: **Consensus & Key Agreements**, **Key Divergences & Trade-offs**, and **Recommended Synthesis & Next Steps**. Be concise and high-signal.",
    input: `Synthesize the following multi-model collaboration thread:\n\n${transcript}`,
    generation_config: { thinking_level: "medium" },
    store: false,
  });

  return interaction.output_text || "";
}

export async function evaluateFineTuningPair(
  prompt: string,
  response: string
): Promise<{
  overall_score: number;
  accuracy: number;
  clarity: number;
  completeness: number;
  critique: string;
  suggested_tags: string[];
  improved_response: string;
}> {
  const ai = getAiClient();
  const interaction = await ai.interactions.create({
    model: "gemini-4-hydrogen",
    system_instruction:
      "You are a senior RLHF / fine-tuning dataset curator. Score the model response rigorously on a 1–5 integer scale and provide a refined, publication-grade improved response suitable for fine-tuning.",
    input: `Prompt:\n${prompt}\n\nModel Response:\n${response}`,
    generation_config: { thinking_level: "medium" },
    store: false,
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          overall_score: { type: "integer", description: "Overall quality 1 to 5" },
          accuracy: { type: "integer", description: "Factual and logical accuracy 1 to 5" },
          clarity: { type: "integer", description: "Clarity and structure 1 to 5" },
          completeness: { type: "integer", description: "Completeness 1 to 5" },
          critique: { type: "string", description: "Concise 2-3 sentence evaluation" },
          suggested_tags: {
            type: "array",
            items: { type: "string" },
            description: "3 to 5 lowercase tags",
          },
          improved_response: {
            type: "string",
            description: "An improved, higher-quality version of the model response",
          },
        },
        required: [
          "overall_score",
          "accuracy",
          "clarity",
          "completeness",
          "critique",
          "suggested_tags",
          "improved_response",
        ],
      },
    },
  });

  const raw = interaction.output_text?.trim() || "{}";
  return JSON.parse(raw);
}

export async function embedTexts(texts: string[]): Promise<number[][]> {
  const ai = getAiClient();
  const result = await ai.models.embedContent({
    model: "gemini-embedding-2",
    contents: texts,
  });
  return (result.embeddings ?? []).map((e: any) => e.values ?? []);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export async function preloadLocalEndpoint(modelConfig: ServerModelConfig): Promise<void> {
  if (!modelConfig.endpoint) {
    throw new Error("Local model endpoint is not configured.");
  }

  const body: Record<string, any> = {
    model: modelConfig.model_name,
    messages: [{ role: "user", content: "System initialization. Reply OK." }],
    max_tokens: 5,
    options: { num_gpu: 0 },
  };
  if (modelConfig.keep_alive !== undefined) {
    body.keep_alive = modelConfig.keep_alive === -1 ? -1 : `${modelConfig.keep_alive}m`;
  }

  const res = await fetch(`${modelConfig.endpoint.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    throw new Error(`Preload failed for ${modelConfig.model_name}: ${res.statusText}`);
  }
}
