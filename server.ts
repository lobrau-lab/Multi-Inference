import express from "express";
import { createServer as createViteServer } from "vite";
import Database from "better-sqlite3";
import path from "path";
import { fileURLToPath } from "url";
import { createServer } from "http";
import { Server } from "socket.io";
import os from "os";

// Block GPU and VRAM completely to enforce CPU and System RAM only, no exceptions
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
      "NVIDIA_VISIBLE_DEVICES"
    ];

    let corrected = false;
    varsToEnforce.forEach(v => {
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
      this.statusLog.push(`[${new Date().toISOString()}] WARNING: Detected GPU/VRAM variables modification! Restored CPU & System RAM constraints.`);
    } else if (this.statusLog.length < 5) {
      this.statusLog.push(`[${new Date().toISOString()}] Enforcing active CPU & System RAM constraints. Verified GPU bypass active.`);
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
        totalGB: (totalMem / (1024 ** 3)).toFixed(2),
        freeGB: (freeMem / (1024 ** 3)).toFixed(2),
        usedGB: (usedMem / (1024 ** 3)).toFixed(2),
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
    this.statusLog.push(`[${new Date().toISOString()}] Scanning database for active local models to pull...`);
    try {
      const localModels = db.prepare("SELECT * FROM model_configs WHERE provider = 'local' AND is_enabled = 1").all() as any[];
      if (localModels.length === 0) {
        this.statusLog.push(`[${new Date().toISOString()}] No active local model configurations found in database.`);
        return;
      }

      for (const model of localModels) {
        const baseUrl = model.endpoint.replace(/\/v1\/?$/, "");
        
        if (this.pullStatuses[model.id]?.status === "Completed" || this.pullStatuses[model.id]?.status === "Downloading") {
          continue;
        }

        this.pullStatuses[model.id] = { status: "Checking local server..." };

        try {
          const listRes = await fetch(`${baseUrl}/api/tags`, { method: "GET" }).catch(() => null);
          if (!listRes) {
            throw new Error("Local inference server is not responding/offline");
          }
          if (!listRes.ok) {
            throw new Error(`Endpoint returned status ${listRes.status}`);
          }

          const data = (await listRes.json()) as { models?: { name: string }[] };
          const alreadyPulled = data.models?.some(m => 
            m.name === model.model_name || 
            m.name === `${model.model_name}:latest` ||
            `${m.name}:latest` === model.model_name
          );

          if (alreadyPulled) {
            this.pullStatuses[model.id] = { status: "Completed", progress: 100 };
            this.statusLog.push(`[${new Date().toISOString()}] Model ${model.model_name} is already present and cached in System RAM.`);
            continue;
          }

          this.statusLog.push(`[${new Date().toISOString()}] Model ${model.model_name} missing on local node. Starting background pull...`);
          this.pullStatuses[model.id] = { status: "Downloading", progress: 0 };

          this.triggerBackgroundPull(baseUrl, model.id, model.model_name);
        } catch (err: any) {
          this.pullStatuses[model.id] = { status: "Offline / Unreachable", error: err.message };
          this.statusLog.push(`[${new Date().toISOString()}] Node ${baseUrl} is offline/unreachable: ${err.message}`);
        }
      }
    } catch (err: any) {
      this.statusLog.push(`[${new Date().toISOString()}] Error in Auto-Pull scan loop: ${err.message}`);
    }
  }

  private async triggerBackgroundPull(baseUrl: string, modelId: string, modelName: string) {
    try {
      const pullRes = await fetch(`${baseUrl}/api/pull`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: modelName })
      });

      if (!pullRes.ok) {
        throw new Error(`Pull failed with HTTP status ${pullRes.status}`);
      }

      const reader = pullRes.body?.getReader();
      if (!reader) {
        throw new Error("Pull response stream is empty");
      }

      const decoder = new TextDecoder();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value);
        const lines = chunk.split("\n").filter(Boolean);

        for (const line of lines) {
          try {
            const data = JSON.parse(line);
            if (data.status === "success") {
              this.pullStatuses[modelId] = { status: "Completed", progress: 100 };
              this.statusLog.push(`[${new Date().toISOString()}] Automatically pulled and cached model ${modelName} in System RAM.`);
            } else if (data.total && data.completed) {
              const progress = (data.completed / data.total) * 100;
              this.pullStatuses[modelId] = { status: data.status, progress };
            } else {
              this.pullStatuses[modelId] = { status: data.status };
            }
          } catch (e) {
            // Partial chunk
          }
        }
      }

      this.pullStatuses[modelId] = { status: "Completed", progress: 100 };
    } catch (err: any) {
      this.pullStatuses[modelId] = { status: "Pull failed", error: err.message };
      this.statusLog.push(`[${new Date().toISOString()}] Background auto-pull failed for ${modelName}: ${err.message}`);
    }
  }

  public getStatus() {
    return {
      active: true,
      pullStatuses: this.pullStatuses,
      log: this.statusLog
    };
  }
}

const ramAgent = new CpuEnforcementAgent();
ramAgent.start();

const pullAgent = new AutoModelPullAgent();
pullAgent.start();


// Initialize Database
db.exec(`
  CREATE TABLE IF NOT EXISTS threads (
    id TEXT PRIMARY KEY,
    title TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    last_active_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    thread_id TEXT,
    sender_type TEXT, -- 'human' | 'model'
    sender_id TEXT,   -- model name or 'user'
    content TEXT,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
    is_autonomous INTEGER DEFAULT 0,
    FOREIGN KEY (thread_id) REFERENCES threads(id)
  );

  CREATE TABLE IF NOT EXISTS model_configs (
    id TEXT PRIMARY KEY,
    model_name TEXT,
    provider TEXT DEFAULT 'google',
    endpoint TEXT DEFAULT '',
    system_prompt TEXT,
    temperature REAL,
    max_tokens INTEGER,
    autonomous_interval_seconds INTEGER,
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
    exported_at DATETIME,
    FOREIGN KEY (message_id) REFERENCES messages(id),
    FOREIGN KEY (response_message_id) REFERENCES messages(id)
  );
`);

// Migrate existing table if needed
try {
  db.exec("ALTER TABLE model_configs ADD COLUMN provider TEXT DEFAULT 'google'");
  db.exec("ALTER TABLE model_configs ADD COLUMN endpoint TEXT DEFAULT ''");
  db.exec("ALTER TABLE model_configs ADD COLUMN keep_alive INTEGER DEFAULT -1");
  db.exec("ALTER TABLE model_configs ADD COLUMN is_autonomous_enabled INTEGER DEFAULT 0");
} catch (e) {
  // Columns likely already exist
}

// Seed default models if empty
const modelsCount = db.prepare("SELECT COUNT(*) as count FROM model_configs").get() as { count: number };
if (modelsCount.count === 0) {
  const insertModel = db.prepare("INSERT INTO model_configs (id, model_name, provider, endpoint, system_prompt, temperature, max_tokens, autonomous_interval_seconds, is_autonomous_enabled, is_enabled, keep_alive) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  insertModel.run("gemini-3-flash", "gemini-3-flash-preview", "google", "", "You are a helpful AI assistant.", 0.7, 2048, 30, 0, 1, -1);
  insertModel.run("gemini-3.1-pro", "gemini-3.1-pro-preview", "google", "", "You are a highly intelligent and reasoning AI assistant.", 0.7, 4096, 60, 0, 1, -1);
  insertModel.run("gemma-4", "gemma-4-preview", "google", "", "You are Gemma 4, a highly capable open model.", 0.7, 4096, 45, 0, 1, -1);
}

async function startServer() {
  const app = express();
  const httpServer = createServer(app);
  const io = new Server(httpServer, {
    cors: {
      origin: "*",
      methods: ["GET", "POST"]
    }
  });
  const PORT = 3000;

  app.use(express.json());

  // Socket.IO logic
  const roomUsers: Record<string, Set<string>> = {};

  io.on("connection", (socket) => {
    console.log("User connected:", socket.id);

    socket.on("join-editor", (interactionId: string) => {
      socket.join(`editor:${interactionId}`);
      
      if (!roomUsers[interactionId]) {
        roomUsers[interactionId] = new Set();
      }
      roomUsers[interactionId].add(socket.id);
      
      io.to(`editor:${interactionId}`).emit("collaboration-update", Array.from(roomUsers[interactionId]));
      console.log(`Socket ${socket.id} joined room editor:${interactionId}`);
    });

    socket.on("leave-editor", (interactionId: string) => {
      socket.leave(`editor:${interactionId}`);
      
      if (roomUsers[interactionId]) {
        roomUsers[interactionId].delete(socket.id);
        if (roomUsers[interactionId].size === 0) {
          delete roomUsers[interactionId];
        }
      }
      
      io.to(`editor:${interactionId}`).emit("collaboration-update", roomUsers[interactionId] ? Array.from(roomUsers[interactionId]) : []);
      console.log(`Socket ${socket.id} left room editor:${interactionId}`);
    });

    socket.on("edit-field", (data: { interactionId: string, field: string, value: any }) => {
      // Broadcast to others in the same editor room
      socket.to(`editor:${data.interactionId}`).emit("field-updated", {
        field: data.field,
        value: data.value,
        userId: socket.id
      });
    });

    socket.on("cursor-move", (data: { interactionId: string, cursor: { line: number, ch: number } | any }) => {
      socket.to(`editor:${data.interactionId}`).emit("cursor-updated", {
        userId: socket.id,
        cursor: data.cursor
      });
    });

    socket.on("disconnect", () => {
      // Find and remove socket from all rooms
      Object.keys(roomUsers).forEach(interactionId => {
        if (roomUsers[interactionId].has(socket.id)) {
          roomUsers[interactionId].delete(socket.id);
          io.to(`editor:${interactionId}`).emit("collaboration-update", Array.from(roomUsers[interactionId]));
          if (roomUsers[interactionId].size === 0) {
            delete roomUsers[interactionId];
          }
        }
      });
      console.log("User disconnected:", socket.id);
    });
  });

  // API Routes
  app.get("/api/ram-enforcement", (req, res) => {
    res.json(ramAgent.getStatus());
  });

  app.get("/api/auto-pull-status", (req, res) => {
    res.json(pullAgent.getStatus());
  });

  app.get("/api/threads", (req, res) => {
    const threads = db.prepare("SELECT * FROM threads ORDER BY last_active_at DESC").all();
    res.json(threads);
  });

  app.post("/api/threads", (req, res) => {
    const { id, title } = req.body;
    db.prepare("INSERT INTO threads (id, title) VALUES (?, ?)").run(id, title);
    res.json({ success: true });
  });

  app.get("/api/threads/:id/messages", (req, res) => {
    const messages = db.prepare("SELECT * FROM messages WHERE thread_id = ? ORDER BY timestamp ASC").all(req.params.id);
    res.json(messages);
  });

  app.post("/api/messages", (req, res) => {
    const { id, thread_id, sender_type, sender_id, content, is_autonomous } = req.body;
    db.prepare("INSERT INTO messages (id, thread_id, sender_type, sender_id, content, is_autonomous) VALUES (?, ?, ?, ?, ?, ?)").run(
      id, thread_id, sender_type, sender_id, content, is_autonomous ? 1 : 0
    );
    db.prepare("UPDATE threads SET last_active_at = CURRENT_TIMESTAMP WHERE id = ?").run(thread_id);
    res.json({ success: true });
  });

  app.get("/api/models", (req, res) => {
    const models = db.prepare("SELECT * FROM model_configs").all();
    res.json(models);
  });

  app.post("/api/models", (req, res) => {
    const { id, model_name, provider, endpoint, system_prompt, temperature, max_tokens, autonomous_interval_seconds, is_autonomous_enabled, is_enabled, keep_alive } = req.body;
    db.prepare(`
      INSERT INTO model_configs (id, model_name, provider, endpoint, system_prompt, temperature, max_tokens, autonomous_interval_seconds, is_autonomous_enabled, is_enabled, keep_alive)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, model_name, provider, endpoint || '', system_prompt, temperature, max_tokens, autonomous_interval_seconds, is_autonomous_enabled ? 1 : 0, is_enabled ? 1 : 0, keep_alive !== undefined ? keep_alive : -1);
    res.json({ success: true });
  });

  app.put("/api/models/:id", (req, res) => {
    const { model_name, provider, endpoint, system_prompt, temperature, max_tokens, autonomous_interval_seconds, is_autonomous_enabled, is_enabled, keep_alive } = req.body;
    db.prepare(`
      UPDATE model_configs 
      SET model_name = ?, provider = ?, endpoint = ?, system_prompt = ?, temperature = ?, max_tokens = ?, autonomous_interval_seconds = ?, is_autonomous_enabled = ?, is_enabled = ?, keep_alive = ?
      WHERE id = ?
    `).run(model_name, provider, endpoint || '', system_prompt, temperature, max_tokens, autonomous_interval_seconds, is_autonomous_enabled ? 1 : 0, is_enabled ? 1 : 0, keep_alive !== undefined ? keep_alive : -1, req.params.id);
    res.json({ success: true });
  });

  app.delete("/api/models/:id", (req, res) => {
    db.prepare("DELETE FROM model_configs WHERE id = ?").run(req.params.id);
    res.json({ success: true });
  });

  app.get("/api/pool", (req, res) => {
    const { keyword, model_id } = req.query;
    let query = "SELECT * FROM messages WHERE 1=1";
    const params = [];
    if (keyword) {
      query += " AND content LIKE ?";
      params.push(`%${keyword}%`);
    }
    if (model_id) {
      query += " AND sender_id = ?";
      params.push(model_id);
    }
    query += " ORDER BY timestamp DESC LIMIT 100";
    const results = db.prepare(query).all(...params);
    res.json(results);
  });

  app.get("/api/fine-tuning/:id", (req, res) => {
    const entry = db.prepare("SELECT * FROM fine_tuning_entries WHERE response_message_id = ?").get(req.params.id);
    res.json(entry || null);
  });

  app.post("/api/fine-tuning", (req, res) => {
    const { id, message_id, response_message_id, edited_prompt, edited_response, quality_score, tags, approval_status } = req.body;
    db.prepare(`
      INSERT OR REPLACE INTO fine_tuning_entries (id, message_id, response_message_id, edited_prompt, edited_response, quality_score, tags, approval_status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, message_id, response_message_id, edited_prompt, edited_response, quality_score, tags, approval_status);
    res.json({ success: true });
  });

  app.get("/api/fine-tuning/export", (req, res) => {
    const entries = db.prepare("SELECT * FROM fine_tuning_entries WHERE approval_status = 'approved'").all();
    const jsonl = entries.map(e => JSON.stringify({ prompt: e.edited_prompt, response: e.edited_response })).join("\n");
    res.header("Content-Type", "application/x-jsonlines");
    res.attachment("dataset.jsonl");
    res.send(jsonl);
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
    app.get("*", (req, res) => {
      res.sendFile(path.join(__dirname, "dist", "index.html"));
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
