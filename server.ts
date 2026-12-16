import "dotenv/config";
import express from "express";
import { createServer as createViteServer } from "vite";
import Database from "better-sqlite3";
import path from "path";
import { fileURLToPath } from "url";
import { createServer } from "http";
import { Server } from "socket.io";
import os from "os";
import {
  streamModelResponse,
  generateThreadTitle,
  synthesizeThread,
  evaluateFineTuningPair,
  embedTexts,
  cosineSimilarity,
  preloadLocalEndpoint,
  ServerModelConfig,
} from "./server/gemini";

// Enforce CPU and System RAM execution for local nodes
process.env.CUDA_VISIBLE_DEVICES = "-1";
process.env.OLLAMA_CUDA_VISIBLE_DEVICES = "-1";
process.env.HIP_VISIBLE_DEVICES = "-1";
process.env.ROCM_VISIBLE_DEVICES = "-1";
process.env.NVIDIA_VISIBLE_DEVICES = "-1";
process.env.OLLAMA_GPU_OVERHEAD = "0";
process.env.OLLAMA_NUM_PARALLEL = "1";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const db = new Database("collab_hub.db");
db.pragma("journal_mode = WAL");

class CpuEnforcementAgent {
  private intervalId: NodeJS.Timeout | null = null;
  public statusLog: string[] = [];

  constructor() {
    this.statusLog.push(`[${new Date().toISOString()}] RAM Enforcement Agent Initialized.`);
  }

  public start() {
    this.enforce();
    this.intervalId = setInterval(() => this.enforce(), 5000);
  }

  public stop() {
    if (this.intervalId) clearInterval(this.intervalId);
  }

  private enforce() {
    const varsToEnforce = [
      "CUDA_VISIBLE_DEVICES",
      "OLLAMA_CUDA_VISIBLE_DEVICES",
      "HIP_VISIBLE_DEVICES",
      "ROCM_VISIBLE_DEVICES",
      "NVIDIA_VISIBLE_DEVICES",
    ];

    let corrected = false;
    varsToEnforce.forEach((v) => {
      if (process.env[v] !== "-1") {
        process.env[v] = "-1";
        corrected = true;
      }
    });

    if (process.env.OLLAMA_GPU_OVERHEAD !== "0") {
      process.env.OLLAMA_GPU_OVERHEAD = "0";
      corrected = true;
    }

    if (corrected) {
      this.statusLog.push(
        `[${new Date().toISOString()}] Restored CPU & System RAM environment guards.`
      );
    } else if (this.statusLog.length < 4) {
      this.statusLog.push(
        `[${new Date().toISOString()}] Verified CPU & System RAM enforcement active.`
      );
    }

    if (this.statusLog.length > 20) {
      this.statusLog.shift();
    }
  }

  public getStatus() {
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = totalMem - freeMem;
    const memPercentage = (usedMem / totalMem) * 100;

    return {
      active: true,
      mode: "System RAM & CPU Only",
      isGpuDisabled: true,
      enforcedVars: {
        CUDA_VISIBLE_DEVICES: process.env.CUDA_VISIBLE_DEVICES,
        OLLAMA_CUDA_VISIBLE_DEVICES: process.env.OLLAMA_CUDA_VISIBLE_DEVICES,
        HIP_VISIBLE_DEVICES: process.env.HIP_VISIBLE_DEVICES,
        NVIDIA_VISIBLE_DEVICES: process.env.NVIDIA_VISIBLE_DEVICES,
      },
      systemMemory: {
        totalGB: (totalMem / 1024 ** 3).toFixed(2),
        freeGB: (freeMem / 1024 ** 3).toFixed(2),
        usedGB: (usedMem / 1024 ** 3).toFixed(2),
        usedPercentage: memPercentage.toFixed(1),
      },
      log: this.statusLog,
    };
  }
}

class AutoModelPullAgent {
  private intervalId: NodeJS.Timeout | null = null;
  public pullStatuses: Record<string, { status: string; progress?: number; error?: string }> = {};
  public statusLog: string[] = [];

  constructor() {
    this.statusLog.push(`[${new Date().toISOString()}] Auto Model Pull Agent Initialized.`);
  }

  public start() {
    setTimeout(() => {
      this.scanAndPull();
    }, 5000);
    this.intervalId = setInterval(() => this.scanAndPull(), 60000);
  }

  public stop() {
    if (this.intervalId) clearInterval(this.intervalId);
  }

  private async scanAndPull() {
    try {
      const localModels = db
        .prepare("SELECT * FROM model_configs WHERE provider = 'local' AND is_enabled = 1")
        .all() as any[];

      if (localModels.length === 0) {
        return;
      }

      for (const model of localModels) {
        if (!model.endpoint) continue;
        const baseUrl = model.endpoint.replace(/\/v1\/?$/, "");
        if (
          this.pullStatuses[model.id]?.status === "Completed" ||
          this.pullStatuses[model.id]?.status === "Downloading"
        ) {
          continue;
        }

        this.pullStatuses[model.id] = { status: "Checking local server..." };

        try {
          const listRes = await fetch(`${baseUrl}/api/tags`, { method: "GET" }).catch(() => null);
          if (!listRes || !listRes.ok) {
            throw new Error("Local inference server unreachable");
          }

          const data = (await listRes.json()) as { models?: { name: string }[] };
          const alreadyPulled = data.models?.some(
            (m) =>
              m.name === model.model_name ||
              m.name === `${model.model_name}:latest` ||
              `${m.name}:latest` === model.model_name
          );

          if (alreadyPulled) {
            this.pullStatuses[model.id] = { status: "Completed", progress: 100 };
            continue;
          }

          this.statusLog.push(
            `[${new Date().toISOString()}] Starting background pull for ${model.model_name}...`
          );
          this.pullStatuses[model.id] = { status: "Downloading", progress: 0 };
          this.triggerBackgroundPull(baseUrl, model.id, model.model_name);
        } catch (err: any) {
          this.pullStatuses[model.id] = { status: "Offline", error: err.message };
        }
      }
    } catch (err: any) {
      this.statusLog.push(`[${new Date().toISOString()}] Auto-Pull loop error: ${err.message}`);
    }
  }

  private async triggerBackgroundPull(baseUrl: string, modelId: string, modelName: string) {
    try {
      const pullRes = await fetch(`${baseUrl}/api/pull`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: modelName }),
      });

      if (!pullRes.ok || !pullRes.body) {
        throw new Error(`Pull failed (${pullRes.status})`);
      }

      const reader = pullRes.body.getReader();
      const decoder = new TextDecoder();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const lines = decoder.decode(value).split("\n").filter(Boolean);
        for (const line of lines) {
          try {
            const data = JSON.parse(line);
            if (data.status === "success") {
              this.pullStatuses[modelId] = { status: "Completed", progress: 100 };
            } else if (data.total && data.completed) {
              this.pullStatuses[modelId] = {
                status: data.status,
                progress: (data.completed / data.total) * 100,
              };
            } else {
              this.pullStatuses[modelId] = { status: data.status };
            }
          } catch {
            // partial chunk
          }
        }
      }
      this.pullStatuses[modelId] = { status: "Completed", progress: 100 };
    } catch (err: any) {
      this.pullStatuses[modelId] = { status: "Pull failed", error: err.message };
    }
  }

  public getStatus() {
    return {
      active: true,
      pullStatuses: this.pullStatuses,
      log: this.statusLog.slice(-20),
    };
  }
}

// Initialize Database Schema
db.exec(`
  CREATE TABLE IF NOT EXISTS threads (
    id TEXT PRIMARY KEY,
    title TEXT,
    mode TEXT DEFAULT 'broadcast',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    last_active_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    thread_id TEXT,
    sender_type TEXT,
    sender_id TEXT,
    model_config_id TEXT,
    content TEXT,
    thought_summary TEXT,
    citations TEXT,
    attachments TEXT,
    latency_ms INTEGER,
    turn_group_id TEXT,
    is_winner INTEGER DEFAULT 0,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
    is_autonomous INTEGER DEFAULT 0,
    FOREIGN KEY (thread_id) REFERENCES threads(id)
  );

  CREATE TABLE IF NOT EXISTS model_configs (
    id TEXT PRIMARY KEY,
    display_name TEXT,
    model_name TEXT,
    role_tag TEXT DEFAULT 'General',
    provider TEXT DEFAULT 'google',
    endpoint TEXT DEFAULT '',
    system_prompt TEXT,
    temperature REAL DEFAULT 0.7,
    max_tokens INTEGER DEFAULT 2048,
    thinking_level TEXT DEFAULT 'medium',
    use_search INTEGER DEFAULT 0,
    use_url_context INTEGER DEFAULT 0,
    autonomous_interval_seconds INTEGER DEFAULT 30,
    is_autonomous_enabled INTEGER DEFAULT 0,
    is_enabled INTEGER DEFAULT 1,
    keep_alive INTEGER DEFAULT -1
  );

  CREATE TABLE IF NOT EXISTS fine_tuning_entries (
    id TEXT PRIMARY KEY,
    message_id TEXT,
    response_message_id TEXT,
    edited_prompt TEXT,
    edited_response TEXT,
    quality_score INTEGER,
    tags TEXT,
    approval_status TEXT,
    ai_feedback TEXT,
    exported_at DATETIME,
    FOREIGN KEY (message_id) REFERENCES messages(id),
    FOREIGN KEY (response_message_id) REFERENCES messages(id)
  );

  CREATE TABLE IF NOT EXISTS message_embeddings (
    message_id TEXT PRIMARY KEY,
    embedding TEXT NOT NULL,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS pipeline_runs (
    id TEXT PRIMARY KEY,
    template TEXT NOT NULL,
    prompt TEXT NOT NULL,
    status TEXT NOT NULL,
    stages_json TEXT NOT NULL,
    final_output TEXT,
    duration_ms INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

// Safe incremental column migrations for existing databases
const migrations = [
  "ALTER TABLE threads ADD COLUMN mode TEXT DEFAULT 'broadcast'",
  "ALTER TABLE messages ADD COLUMN model_config_id TEXT",
  "ALTER TABLE messages ADD COLUMN thought_summary TEXT",
  "ALTER TABLE messages ADD COLUMN citations TEXT",
  "ALTER TABLE messages ADD COLUMN attachments TEXT",
  "ALTER TABLE messages ADD COLUMN latency_ms INTEGER",
  "ALTER TABLE messages ADD COLUMN turn_group_id TEXT",
  "ALTER TABLE messages ADD COLUMN is_winner INTEGER DEFAULT 0",
  "ALTER TABLE model_configs ADD COLUMN display_name TEXT",
  "ALTER TABLE model_configs ADD COLUMN role_tag TEXT DEFAULT 'General'",
  "ALTER TABLE model_configs ADD COLUMN thinking_level TEXT DEFAULT 'medium'",
  "ALTER TABLE model_configs ADD COLUMN use_search INTEGER DEFAULT 0",
  "ALTER TABLE model_configs ADD COLUMN use_url_context INTEGER DEFAULT 0",
  "ALTER TABLE model_configs ADD COLUMN provider TEXT DEFAULT 'google'",
  "ALTER TABLE model_configs ADD COLUMN endpoint TEXT DEFAULT ''",
  "ALTER TABLE model_configs ADD COLUMN keep_alive INTEGER DEFAULT -1",
  "ALTER TABLE model_configs ADD COLUMN is_autonomous_enabled INTEGER DEFAULT 0",
  "ALTER TABLE fine_tuning_entries ADD COLUMN ai_feedback TEXT",
];

for (const sql of migrations) {
  try {
    db.exec(sql);
  } catch {
    // Column already exists
  }
}

// Upgrade legacy default Google models to current Gemini 4 / 3.5 models
db.prepare(
  `UPDATE model_configs
   SET model_name = 'gemini-4-hydrogen',
       display_name = COALESCE(NULLIF(display_name, ''), 'Hydrogen Architect'),
       role_tag = 'Architect',
       thinking_level = 'high',
       use_search = 1,
       system_prompt = 'You are Hydrogen Architect, a principal systems strategist. Provide structured, first-principles analysis with clear architectural trade-offs and actionable recommendations.'
   WHERE id = 'gemini-3-flash' AND model_name = 'gemini-3-flash-preview'`
).run();

db.prepare(
  `UPDATE model_configs
   SET model_name = 'gemini-4-hydrogen',
       display_name = COALESCE(NULLIF(display_name, ''), 'Hydrogen Critic'),
       role_tag = 'Critic',
       thinking_level = 'medium',
       use_url_context = 1,
       system_prompt = 'You are Hydrogen Critic, a sharp analytical reviewer. Stress-test assumptions, identify hidden edge cases, and constructively challenge other models in the room with crisp counterpoints.'
   WHERE id = 'gemini-3.1-pro' AND model_name = 'gemini-3.1-pro-preview'`
).run();

db.prepare(
  `UPDATE model_configs
   SET model_name = 'gemini-3.5-flash-lite',
       display_name = COALESCE(NULLIF(display_name, ''), 'Flash Lite Rapid'),
       role_tag = 'Speed',
       thinking_level = 'low',
       use_search = 0,
       system_prompt = 'You are Flash Lite Rapid, a fast, pragmatic ideator. Deliver concise, creative alternatives, quick prototypes, and punchy summaries without fluff.'
   WHERE id = 'gemma-4' AND model_name = 'gemma-4-preview'`
).run();

// Ensure any existing row has display_name populated
db.prepare(
  "UPDATE model_configs SET display_name = model_name WHERE display_name IS NULL OR display_name = ''"
).run();

// Seed default models if empty
const modelsCount = db.prepare("SELECT COUNT(*) as count FROM model_configs").get() as {
  count: number;
};

if (modelsCount.count === 0) {
  const insertModel = db.prepare(`
    INSERT INTO model_configs (
      id, display_name, model_name, role_tag, provider, endpoint, system_prompt,
      temperature, max_tokens, thinking_level, use_search, use_url_context,
      autonomous_interval_seconds, is_autonomous_enabled, is_enabled, keep_alive
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertModel.run(
    "hydrogen-architect",
    "Hydrogen Architect",
    "gemini-4-hydrogen",
    "Architect",
    "google",
    "",
    "You are Hydrogen Architect, a principal systems strategist. Provide structured, first-principles analysis with clear architectural trade-offs and actionable recommendations.",
    0.7,
    4096,
    "high",
    1,
    0,
    40,
    0,
    1,
    -1
  );

  insertModel.run(
    "hydrogen-critic",
    "Hydrogen Critic",
    "gemini-4-hydrogen",
    "Critic",
    "google",
    "",
    "You are Hydrogen Critic, a sharp analytical reviewer. Stress-test assumptions, identify hidden edge cases, and constructively challenge other models in the room with crisp counterpoints.",
    0.7,
    4096,
    "medium",
    0,
    1,
    55,
    0,
    1,
    -1
  );

  insertModel.run(
    "flash-lite-rapid",
    "Flash Lite Rapid",
    "gemini-3.5-flash-lite",
    "Speed",
    "google",
    "",
    "You are Flash Lite Rapid, a fast, pragmatic ideator. Deliver concise, creative alternatives, quick prototypes, and punchy summaries without fluff.",
    0.7,
    2048,
    "low",
    0,
    0,
    30,
    0,
    1,
    -1
  );
}

const ramAgent = new CpuEnforcementAgent();
ramAgent.start();

const pullAgent = new AutoModelPullAgent();
pullAgent.start();

function serializeModelRow(row: any) {
  return {
    ...row,
    display_name: row.display_name || row.model_name,
    role_tag: row.role_tag || "General",
    thinking_level: row.thinking_level || "medium",
    use_search: Boolean(row.use_search),
    use_url_context: Boolean(row.use_url_context),
    is_autonomous_enabled: Boolean(row.is_autonomous_enabled),
    is_enabled: Boolean(row.is_enabled),
  };
}

function serializeMessageRow(row: any) {
  let citations = [];
  let attachments = [];
  try {
    if (row.citations) citations = JSON.parse(row.citations);
  } catch {
    citations = [];
  }
  try {
    if (row.attachments) attachments = JSON.parse(row.attachments);
  } catch {
    attachments = [];
  }
  return {
    ...row,
    citations,
    attachments,
    is_autonomous: Boolean(row.is_autonomous),
    is_winner: Boolean(row.is_winner),
  };
}

async function startServer() {
  const app = express();
  const httpServer = createServer(app);
  const io = new Server(httpServer, {
    cors: {
      origin: "*",
      methods: ["GET", "POST"],
    },
  });
  const PORT = 3000;

  app.use(express.json({ limit: "25mb" }));

  // Socket.IO Real-Time Collaboration
  const roomUsers: Record<string, Set<string>> = {};

  io.on("connection", (socket) => {
    socket.on("join-thread", (threadId: string) => {
      if (!threadId) return;
      socket.join(`thread:${threadId}`);
    });

    socket.on("leave-thread", (threadId: string) => {
      if (!threadId) return;
      socket.leave(`thread:${threadId}`);
    });

    socket.on("join-editor", (interactionId: string) => {
      socket.join(`editor:${interactionId}`);
      if (!roomUsers[interactionId]) {
        roomUsers[interactionId] = new Set();
      }
      roomUsers[interactionId].add(socket.id);
      io.to(`editor:${interactionId}`).emit(
        "collaboration-update",
        Array.from(roomUsers[interactionId])
      );
    });

    socket.on("leave-editor", (interactionId: string) => {
      socket.leave(`editor:${interactionId}`);
      if (roomUsers[interactionId]) {
        roomUsers[interactionId].delete(socket.id);
        if (roomUsers[interactionId].size === 0) {
          delete roomUsers[interactionId];
        }
      }
      io.to(`editor:${interactionId}`).emit(
        "collaboration-update",
        roomUsers[interactionId] ? Array.from(roomUsers[interactionId]) : []
      );
    });

    socket.on("edit-field", (data: { interactionId: string; field: string; value: any }) => {
      socket.to(`editor:${data.interactionId}`).emit("field-updated", {
        field: data.field,
        value: data.value,
        userId: socket.id,
      });
    });

    socket.on("cursor-move", (data: { interactionId: string; cursor: any }) => {
      socket.to(`editor:${data.interactionId}`).emit("cursor-updated", {
        userId: socket.id,
        cursor: data.cursor,
      });
    });

    socket.on("disconnect", () => {
      Object.keys(roomUsers).forEach((interactionId) => {
        if (roomUsers[interactionId].has(socket.id)) {
          roomUsers[interactionId].delete(socket.id);
          io.to(`editor:${interactionId}`).emit(
            "collaboration-update",
            Array.from(roomUsers[interactionId])
          );
          if (roomUsers[interactionId].size === 0) {
            delete roomUsers[interactionId];
          }
        }
      });
    });
  });

  // --- Runtime Agent Routes ---
  app.get("/api/ram-enforcement", (_req, res) => {
    res.json(ramAgent.getStatus());
  });

  app.get("/api/auto-pull-status", (_req, res) => {
    res.json(pullAgent.getStatus());
  });

  // --- Thread Routes ---
  app.get("/api/threads", (_req, res) => {
    const threads = db
      .prepare(
        `SELECT t.*, (SELECT COUNT(*) FROM messages m WHERE m.thread_id = t.id) as message_count
         FROM threads t
         ORDER BY t.last_active_at DESC`
      )
      .all();
    res.json(threads);
  });

  app.post("/api/threads", (req, res) => {
    const { id, title, mode } = req.body;
    if (!id || !title) {
      return res.status(400).json({ error: "id and title are required" });
    }
    db.prepare("INSERT INTO threads (id, title, mode) VALUES (?, ?, ?)").run(
      id,
      title,
      mode || "broadcast"
    );
    res.json({ success: true });
  });

  app.patch("/api/threads/:id", (req, res) => {
    const { title, mode } = req.body;
    if (title !== undefined) {
      db.prepare("UPDATE threads SET title = ? WHERE id = ?").run(title, req.params.id);
    }
    if (mode !== undefined) {
      db.prepare("UPDATE threads SET mode = ? WHERE id = ?").run(mode, req.params.id);
    }
    io.emit("threads:changed");
    res.json({ success: true });
  });

  app.delete("/api/threads/:id", (req, res) => {
    const threadId = req.params.id;
    db.prepare(
      "DELETE FROM message_embeddings WHERE message_id IN (SELECT id FROM messages WHERE thread_id = ?)"
    ).run(threadId);
    db.prepare("DELETE FROM messages WHERE thread_id = ?").run(threadId);
    db.prepare("DELETE FROM threads WHERE id = ?").run(threadId);
    io.emit("threads:changed");
    res.json({ success: true });
  });

  // --- Message Routes ---
  app.get("/api/threads/:id/messages", (req, res) => {
    const rows = db
      .prepare("SELECT * FROM messages WHERE thread_id = ? ORDER BY timestamp ASC")
      .all(req.params.id);
    res.json(rows.map(serializeMessageRow));
  });

  app.post("/api/messages", (req, res) => {
    const {
      id,
      thread_id,
      sender_type,
      sender_id,
      model_config_id,
      content,
      thought_summary,
      citations,
      attachments,
      latency_ms,
      turn_group_id,
      is_autonomous,
      timestamp,
    } = req.body;

    if (!id || !thread_id || !sender_type) {
      return res.status(400).json({ error: "Missing required message fields" });
    }

    const ts = timestamp || new Date().toISOString();

    db.prepare(
      `INSERT OR REPLACE INTO messages (
        id, thread_id, sender_type, sender_id, model_config_id, content,
        thought_summary, citations, attachments, latency_ms, turn_group_id,
        is_autonomous, timestamp
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      thread_id,
      sender_type,
      sender_id,
      model_config_id || null,
      content || "",
      thought_summary || null,
      citations ? JSON.stringify(citations) : null,
      attachments ? JSON.stringify(attachments) : null,
      typeof latency_ms === "number" ? latency_ms : null,
      turn_group_id || null,
      is_autonomous ? 1 : 0,
      ts
    );

    db.prepare("UPDATE threads SET last_active_at = CURRENT_TIMESTAMP WHERE id = ?").run(thread_id);

    const saved = db.prepare("SELECT * FROM messages WHERE id = ?").get(id);
    const serialized = serializeMessageRow(saved);
    io.to(`thread:${thread_id}`).emit("thread:message", serialized);

    res.json({ success: true, message: serialized });
  });

  app.post("/api/messages/:id/vote", (req, res) => {
    const msg = db.prepare("SELECT * FROM messages WHERE id = ?").get(req.params.id) as any;
    if (!msg) return res.status(404).json({ error: "Message not found" });

    const nextWinner = msg.is_winner ? 0 : 1;
    if (msg.turn_group_id && nextWinner === 1) {
      db.prepare("UPDATE messages SET is_winner = 0 WHERE turn_group_id = ?").run(
        msg.turn_group_id
      );
    }
    db.prepare("UPDATE messages SET is_winner = ? WHERE id = ?").run(nextWinner, req.params.id);

    io.to(`thread:${msg.thread_id}`).emit("thread:vote", {
      messageId: req.params.id,
      turnGroupId: msg.turn_group_id,
      isWinner: Boolean(nextWinner),
    });

    res.json({ success: true, is_winner: Boolean(nextWinner) });
  });

  app.delete("/api/messages/:id", (req, res) => {
    const msg = db.prepare("SELECT thread_id FROM messages WHERE id = ?").get(req.params.id) as any;
    db.prepare("DELETE FROM message_embeddings WHERE message_id = ?").run(req.params.id);
    db.prepare("DELETE FROM messages WHERE id = ?").run(req.params.id);
    if (msg?.thread_id) {
      io.to(`thread:${msg.thread_id}`).emit("thread:message-deleted", { id: req.params.id });
    }
    res.json({ success: true });
  });

  // --- Server-Side Gemini Streaming & AI Endpoints ---
  app.post("/api/ai/stream", async (req, res) => {
    const {
      modelConfig,
      history = [],
      prompt = "",
      overrideSystemPrompt,
      attachments,
      isAutonomous = false,
    } = req.body;

    if (!modelConfig || !modelConfig.model_name) {
      return res.status(400).json({ error: "modelConfig with model_name is required" });
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    const sendEvent = (event: string, data: any) => {
      if (!res.writableEnded) {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    };

    try {
      const result = await streamModelResponse(
        modelConfig as ServerModelConfig,
        history,
        prompt,
        {
          overrideSystemPrompt,
          attachments,
          isAutonomous,
          callbacks: {
            onTextDelta: (delta) => sendEvent("delta", { text: delta }),
            onThoughtDelta: (delta) => sendEvent("thought", { text: delta }),
          },
        }
      );

      sendEvent("done", result);
      res.end();
    } catch (err: any) {
      const message =
        err?.message || "Failed to generate model response. Please check Settings > Secrets.";
      sendEvent("error", { message });
      res.end();
    }
  });

  app.post("/api/ai/title", async (req, res) => {
    try {
      const { prompt } = req.body;
      if (!prompt) return res.status(400).json({ error: "prompt is required" });
      const title = await generateThreadTitle(prompt);
      res.json({ title });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Title generation failed" });
    }
  });

  app.post("/api/ai/synthesize", async (req, res) => {
    try {
      const { threadId } = req.body;
      const rows = db
        .prepare("SELECT sender_type, sender_id, content FROM messages WHERE thread_id = ? ORDER BY timestamp ASC")
        .all(threadId) as any[];
      if (rows.length === 0) {
        return res.status(400).json({ error: "Thread has no messages to synthesize" });
      }
      const synthesis = await synthesizeThread(rows);
      res.json({ synthesis });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Synthesis failed" });
    }
  });

  app.post("/api/ai/evaluate", async (req, res) => {
    try {
      const { prompt, response } = req.body;
      if (!prompt || !response) {
        return res.status(400).json({ error: "prompt and response are required" });
      }
      const evaluation = await evaluateFineTuningPair(prompt, response);
      res.json(evaluation);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "AI evaluation failed" });
    }
  });

  // --- Server-Proxied Local Model Utilities ---
  app.post("/api/local/preload", async (req, res) => {
    try {
      await preloadLocalEndpoint(req.body.modelConfig);
      res.json({ success: true });
    } catch (err: any) {
      res.status(502).json({ error: err?.message || "Local preload failed" });
    }
  });

  app.post("/api/local/status", async (req, res) => {
    const models = (req.body.models || []) as any[];
    const statuses: Record<string, "online" | "offline" | "loaded" | "high-load"> = {};

    const localModels = models.filter((m) => m.provider === "local" && m.endpoint);
    models.forEach((m) => {
      if (m.provider === "google") statuses[m.id] = "online";
    });

    const endpoints = Array.from(
      new Set(localModels.map((m) => m.endpoint.replace(/\/v1\/?$/, "")))
    );

    for (const baseUrl of endpoints) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 2500);
        const psRes = await fetch(`${baseUrl}/api/ps`, { signal: controller.signal });
        clearTimeout(timer);

        if (psRes.ok) {
          const data = (await psRes.json()) as { models?: { name: string }[] };
          const loadedNames = data.models?.map((m) => m.name) || [];
          localModels.forEach((m) => {
            if (m.endpoint.replace(/\/v1\/?$/, "") === baseUrl) {
              const isLoaded = loadedNames.some(
                (n) => n === m.model_name || n === `${m.model_name}:latest`
              );
              statuses[m.id] = isLoaded
                ? loadedNames.length > 1
                  ? "high-load"
                  : "loaded"
                : "online";
            }
          });
        } else {
          localModels.forEach((m) => {
            if (m.endpoint.replace(/\/v1\/?$/, "") === baseUrl) statuses[m.id] = "online";
          });
        }
      } catch {
        localModels.forEach((m) => {
          if (m.endpoint.replace(/\/v1\/?$/, "") === baseUrl) statuses[m.id] = "offline";
        });
      }
    }

    res.json({ statuses });
  });

  // --- Model Config Routes ---
  app.get("/api/models", (_req, res) => {
    const rows = db.prepare("SELECT * FROM model_configs").all();
    res.json(rows.map(serializeModelRow));
  });

  app.post("/api/models", (req, res) => {
    const {
      id,
      display_name,
      model_name,
      role_tag,
      provider,
      endpoint,
      system_prompt,
      temperature,
      max_tokens,
      thinking_level,
      use_search,
      use_url_context,
      autonomous_interval_seconds,
      is_autonomous_enabled,
      is_enabled,
      keep_alive,
    } = req.body;

    db.prepare(
      `INSERT OR REPLACE INTO model_configs (
        id, display_name, model_name, role_tag, provider, endpoint, system_prompt,
        temperature, max_tokens, thinking_level, use_search, use_url_context,
        autonomous_interval_seconds, is_autonomous_enabled, is_enabled, keep_alive
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      display_name || model_name,
      model_name,
      role_tag || "General",
      provider || "google",
      endpoint || "",
      system_prompt || "You are a helpful AI assistant.",
      temperature ?? 0.7,
      max_tokens ?? 2048,
      thinking_level || "medium",
      use_search ? 1 : 0,
      use_url_context ? 1 : 0,
      autonomous_interval_seconds ?? 30,
      is_autonomous_enabled ? 1 : 0,
      is_enabled ? 1 : 0,
      keep_alive !== undefined ? keep_alive : -1
    );

    res.json({ success: true });
  });

  app.put("/api/models/:id", (req, res) => {
    const {
      display_name,
      model_name,
      role_tag,
      provider,
      endpoint,
      system_prompt,
      temperature,
      max_tokens,
      thinking_level,
      use_search,
      use_url_context,
      autonomous_interval_seconds,
      is_autonomous_enabled,
      is_enabled,
      keep_alive,
    } = req.body;

    db.prepare(
      `UPDATE model_configs
       SET display_name = ?, model_name = ?, role_tag = ?, provider = ?, endpoint = ?,
           system_prompt = ?, temperature = ?, max_tokens = ?, thinking_level = ?,
           use_search = ?, use_url_context = ?, autonomous_interval_seconds = ?,
           is_autonomous_enabled = ?, is_enabled = ?, keep_alive = ?
       WHERE id = ?`
    ).run(
      display_name || model_name,
      model_name,
      role_tag || "General",
      provider || "google",
      endpoint || "",
      system_prompt || "",
      temperature ?? 0.7,
      max_tokens ?? 2048,
      thinking_level || "medium",
      use_search ? 1 : 0,
      use_url_context ? 1 : 0,
      autonomous_interval_seconds ?? 30,
      is_autonomous_enabled ? 1 : 0,
      is_enabled ? 1 : 0,
      keep_alive !== undefined ? keep_alive : -1,
      req.params.id
    );

    res.json({ success: true });
  });

  app.delete("/api/models/:id", (req, res) => {
    db.prepare("DELETE FROM model_configs WHERE id = ?").run(req.params.id);
    res.json({ success: true });
  });

  // --- Shared Pool & Semantic Search Routes ---
  app.get("/api/pool", (req, res) => {
    const { keyword, model_id, status } = req.query;
    let query = `
      SELECT m.*, f.approval_status, f.quality_score
      FROM messages m
      LEFT JOIN fine_tuning_entries f ON f.response_message_id = m.id
      WHERE 1=1
    `;
    const params: any[] = [];
    if (keyword) {
      query += " AND m.content LIKE ?";
      params.push(`%${keyword}%`);
    }
    if (model_id) {
      query += " AND m.sender_id = ?";
      params.push(model_id);
    }
    if (status && status !== "all") {
      if (status === "uncurated") {
        query += " AND f.approval_status IS NULL";
      } else {
        query += " AND f.approval_status = ?";
        params.push(status);
      }
    }
    query += " ORDER BY m.timestamp DESC LIMIT 150";
    const rows = db.prepare(query).all(...params);
    res.json(rows.map(serializeMessageRow));
  });

  app.get("/api/pool/stats", (_req, res) => {
    const totals = db
      .prepare(
        `SELECT
          COUNT(*) as total_messages,
          SUM(CASE WHEN sender_type = 'model' THEN 1 ELSE 0 END) as model_messages
         FROM messages`
      )
      .get() as any;

    const ft = db
      .prepare(
        `SELECT
          COUNT(*) as curated_entries,
          SUM(CASE WHEN approval_status = 'approved' THEN 1 ELSE 0 END) as approved_entries,
          COALESCE(AVG(quality_score), 0) as avg_quality
         FROM fine_tuning_entries`
      )
      .get() as any;

    const leaderboard = db
      .prepare(
        `SELECT
          sender_id,
          COUNT(*) as responses,
          SUM(CASE WHEN is_winner = 1 THEN 1 ELSE 0 END) as wins,
          COALESCE(AVG(latency_ms), 0) as avg_latency_ms
         FROM messages
         WHERE sender_type = 'model'
         GROUP BY sender_id
         ORDER BY wins DESC, responses DESC
         LIMIT 8`
      )
      .all();

    res.json({
      total_messages: totals?.total_messages || 0,
      model_messages: totals?.model_messages || 0,
      curated_entries: ft?.curated_entries || 0,
      approved_entries: ft?.approved_entries || 0,
      avg_quality: Number((ft?.avg_quality || 0).toFixed(1)),
      leaderboard,
    });
  });

  app.post("/api/pool/semantic-search", async (req, res) => {
    try {
      const { query, model_id } = req.body;
      if (!query || !query.trim()) {
        return res.status(400).json({ error: "query is required" });
      }

      let sql = `
        SELECT m.*, f.approval_status, f.quality_score, e.embedding
        FROM messages m
        LEFT JOIN fine_tuning_entries f ON f.response_message_id = m.id
        LEFT JOIN message_embeddings e ON e.message_id = m.id
        WHERE LENGTH(TRIM(m.content)) > 0
      `;
      const params: any[] = [];
      if (model_id) {
        sql += " AND m.sender_id = ?";
        params.push(model_id);
      }
      sql += " ORDER BY m.timestamp DESC LIMIT 60";

      const rows = db.prepare(sql).all(...params) as any[];
      if (rows.length === 0) return res.json([]);

      // Embed missing rows in batch + query together
      const missing = rows.filter((r) => !r.embedding);
      const textsToEmbed = [query.trim(), ...missing.map((r) => r.content.slice(0, 1500))];
      const vectors = await embedTexts(textsToEmbed);
      const queryVec = vectors[0];

      const upsertEmbedding = db.prepare(
        "INSERT OR REPLACE INTO message_embeddings (message_id, embedding) VALUES (?, ?)"
      );

      missing.forEach((row, idx) => {
        const vec = vectors[idx + 1];
        if (vec && vec.length > 0) {
          row.embedding = JSON.stringify(vec);
          upsertEmbedding.run(row.id, row.embedding);
        }
      });

      const scored = rows
        .map((row) => {
          let vec: number[] = [];
          try {
            if (row.embedding) vec = JSON.parse(row.embedding);
          } catch {
            vec = [];
          }
          const similarity = cosineSimilarity(queryVec, vec);
          const { embedding: _e, ...rest } = row;
          return {
            ...serializeMessageRow(rest),
            similarity: Number(similarity.toFixed(4)),
          };
        })
        .sort((a, b) => b.similarity - a.similarity)
        .slice(0, 30);

      res.json(scored);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Semantic search failed" });
    }
  });

  // --- Fine-Tuning Dataset Routes (export MUST come before :id) ---
  app.get("/api/fine-tuning/export", (req, res) => {
    const format = String(req.query.format || "jsonl");
    const includeAll = req.query.scope === "all";
    const entries = db
      .prepare(
        includeAll
          ? "SELECT * FROM fine_tuning_entries"
          : "SELECT * FROM fine_tuning_entries WHERE approval_status = 'approved'"
      )
      .all() as any[];

    if (format === "openai") {
      const jsonl = entries
        .map((e) =>
          JSON.stringify({
            messages: [
              { role: "user", content: e.edited_prompt },
              { role: "assistant", content: e.edited_response },
            ],
          })
        )
        .join("\n");
      res.header("Content-Type", "application/x-jsonlines");
      res.attachment("dataset_openai_chat.jsonl");
      return res.send(jsonl);
    }

    if (format === "alpaca") {
      const alpaca = entries.map((e) => ({
        instruction: e.edited_prompt,
        input: "",
        output: e.edited_response,
        quality_score: e.quality_score,
        tags: e.tags ? e.tags.split(",").map((t: string) => t.trim()).filter(Boolean) : [],
      }));
      res.header("Content-Type", "application/json");
      res.attachment("dataset_alpaca.json");
      return res.send(JSON.stringify(alpaca, null, 2));
    }

    if (format === "csv") {
      const escapeCsv = (val: any) =>
        `"${String(val ?? "").replace(/"/g, '""')}"`;
      const header = "id,prompt,response,quality_score,tags,approval_status";
      const lines = entries.map((e) =>
        [
          escapeCsv(e.id),
          escapeCsv(e.edited_prompt),
          escapeCsv(e.edited_response),
          e.quality_score ?? "",
          escapeCsv(e.tags),
          escapeCsv(e.approval_status),
        ].join(",")
      );
      res.header("Content-Type", "text/csv");
      res.attachment("dataset.csv");
      return res.send([header, ...lines].join("\n"));
    }

    // Default Gemini JSONL format
    const jsonl = entries
      .map((e) =>
        JSON.stringify({
          contents: [
            { role: "user", parts: [{ text: e.edited_prompt }] },
            { role: "model", parts: [{ text: e.edited_response }] },
          ],
          metadata: {
            quality_score: e.quality_score,
            tags: e.tags,
          },
        })
      )
      .join("\n");
    res.header("Content-Type", "application/x-jsonlines");
    res.attachment("dataset_gemini.jsonl");
    res.send(jsonl);
  });

  app.get("/api/fine-tuning/:id", (req, res) => {
    const entry = db
      .prepare("SELECT * FROM fine_tuning_entries WHERE response_message_id = ?")
      .get(req.params.id) as any;
    if (!entry) return res.json(null);
    let ai_feedback = null;
    try {
      if (entry.ai_feedback) ai_feedback = JSON.parse(entry.ai_feedback);
    } catch {
      ai_feedback = null;
    }
    res.json({ ...entry, ai_feedback });
  });

  app.post("/api/fine-tuning", (req, res) => {
    const {
      id,
      message_id,
      response_message_id,
      edited_prompt,
      edited_response,
      quality_score,
      tags,
      approval_status,
      ai_feedback,
    } = req.body;

    db.prepare(
      `INSERT OR REPLACE INTO fine_tuning_entries (
        id, message_id, response_message_id, edited_prompt, edited_response,
        quality_score, tags, approval_status, ai_feedback
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      message_id,
      response_message_id,
      edited_prompt,
      edited_response,
      quality_score,
      tags,
      approval_status,
      ai_feedback ? JSON.stringify(ai_feedback) : null
    );
    res.json({ success: true });
  });

  // --- Pipeline Studio History Routes ---
  app.get("/api/pipelines", (_req, res) => {
    const rows = db
      .prepare("SELECT * FROM pipeline_runs ORDER BY created_at DESC LIMIT 30")
      .all() as any[];
    res.json(
      rows.map((r) => ({
        ...r,
        stages: JSON.parse(r.stages_json || "[]"),
      }))
    );
  });

  app.post("/api/pipelines", (req, res) => {
    const { id, template, prompt, status, stages, final_output, duration_ms } = req.body;
    db.prepare(
      `INSERT OR REPLACE INTO pipeline_runs (id, template, prompt, status, stages_json, final_output, duration_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      template,
      prompt,
      status,
      JSON.stringify(stages || []),
      final_output || "",
      duration_ms || 0
    );
    res.json({ success: true });
  });

  app.delete("/api/pipelines/:id", (req, res) => {
    db.prepare("DELETE FROM pipeline_runs WHERE id = ?").run(req.params.id);
    res.json({ success: true });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, "dist")));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(__dirname, "dist", "index.html"));
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
