import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { io } from 'socket.io-client';
import { 
  MessageSquare, 
  Settings, 
  Database, 
  Play, 
  Pause, 
  Send, 
  Plus, 
  Search, 
  Download, 
  Upload,
  CheckCircle2, 
  XCircle,
  Cpu,
  User,
  History,
  Edit3,
  Terminal
} from 'lucide-react';
import { Thread, Message, ModelConfig, FineTuningEntry } from './types';
import { generateModelResponse, generateAutonomousResponse, preloadLocalModel } from './services/gemini';

// --- Components ---

const Sidebar = ({ 
  threads, 
  activeThreadId, 
  onSelectThread, 
  onNewThread,
  view,
  setView,
  isAutonomous,
  onToggleAutonomous,
  searchQuery,
  onSearchChange
}: { 
  threads: Thread[], 
  activeThreadId: string | null, 
  onSelectThread: (id: string) => void,
  onNewThread: () => void,
  view: string,
  setView: (v: string) => void,
  isAutonomous: boolean,
  onToggleAutonomous: () => void,
  searchQuery: string,
  onSearchChange: (q: string) => void
}) => {
  const filteredThreads = threads.filter(t => 
    t.title.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="w-64 bg-zinc-950 border-r border-zinc-800 flex flex-col h-full">
      <div className="p-4 border-b border-zinc-800 space-y-4">
        <h1 className="text-xl font-display font-bold text-white">LLM Hub</h1>
        
        <div className="space-y-2">
          <button 
            onClick={onNewThread}
            className="w-full flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white py-2 rounded-lg transition-colors text-sm font-medium"
          >
            <Plus size={16} /> New Thread
          </button>

          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" size={14} />
            <input 
              type="text"
              placeholder="Search threads..."
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              className="w-full bg-zinc-900 border border-zinc-800 rounded-lg pl-9 pr-3 py-2 text-xs text-zinc-300 outline-none focus:border-emerald-500 transition-colors"
            />
          </div>
        </div>
      </div>
      
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        <div className="px-2 py-1 text-xs font-semibold text-zinc-500 uppercase tracking-wider">Navigation</div>
        <button 
          onClick={() => setView('chat')}
          className={`w-full flex items-center gap-3 px-3 py-2 rounded-md text-sm transition-colors ${view === 'chat' ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'}`}
        >
          <MessageSquare size={18} /> Chat
        </button>
        <button 
          onClick={() => setView('pipeline')}
          className={`w-full flex items-center gap-3 px-3 py-2 rounded-md text-sm transition-colors ${view === 'pipeline' ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'}`}
        >
          <Terminal size={18} /> CLI Pipeline
        </button>
        <button 
          onClick={() => setView('pool')}
          className={`w-full flex items-center gap-3 px-3 py-2 rounded-md text-sm transition-colors ${view === 'pool' ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'}`}
        >
          <Database size={18} /> Pool Explorer
        </button>
        <button 
          onClick={() => setView('settings')}
          className={`w-full flex items-center gap-3 px-3 py-2 rounded-md text-sm transition-colors ${view === 'settings' ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'}`}
        >
          <Settings size={18} /> Model Config
        </button>

        <div className="pt-4 px-2 py-1 text-xs font-semibold text-zinc-500 uppercase tracking-wider">Threads</div>
        {filteredThreads.length > 0 ? (
          filteredThreads.map(thread => (
            <button
              key={thread.id}
              onClick={() => {
                onSelectThread(thread.id);
                setView('chat');
              }}
              className={`w-full text-left px-3 py-2 rounded-md text-sm truncate transition-colors ${activeThreadId === thread.id ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'}`}
            >
              {thread.title || 'Untitled Thread'}
            </button>
          ))
        ) : (
          <div className="px-3 py-2 text-xs text-zinc-600 italic">No threads found</div>
        )}
      </div>

      <div className="p-4 border-t border-zinc-800">
        <button 
          onClick={onToggleAutonomous}
          className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium transition-colors ${isAutonomous ? 'bg-emerald-600/10 text-emerald-500 border border-emerald-500/20' : 'bg-zinc-900 text-zinc-500 border border-zinc-800'}`}
        >
          <div className="flex items-center gap-2">
            <div className={`w-1.5 h-1.5 rounded-full ${isAutonomous ? 'bg-emerald-500 animate-pulse' : 'bg-zinc-600'}`} />
            Autonomous
          </div>
          {isAutonomous ? <Pause size={12} /> : <Play size={12} />}
        </button>
      </div>
    </div>
  );
};

const ChatBubble = ({ message }: { message: Message; key?: string }) => {
  const isUser = message.sender_type === 'human';
  return (
    <motion.div 
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className={`flex gap-4 p-4 ${isUser ? 'bg-zinc-900/50' : 'bg-transparent border-b border-zinc-800/50'}`}
    >
      <div className={`w-8 h-8 rounded flex items-center justify-center shrink-0 ${isUser ? 'bg-indigo-600' : 'bg-zinc-700'}`}>
        {isUser ? <User size={16} className="text-white" /> : <Cpu size={16} className="text-zinc-300" />}
      </div>
      <div className="flex-1 space-y-1">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-zinc-400 uppercase tracking-tight">
            {isUser ? 'You' : message.sender_id}
          </span>
          {message.is_autonomous && (
            <span className="text-[10px] px-1.5 py-0.5 bg-zinc-800 text-zinc-500 rounded border border-zinc-700">AUTO</span>
          )}
          <span className="text-[10px] text-zinc-600">
            {new Date(message.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </span>
        </div>
        <div className="text-zinc-200 text-sm leading-relaxed whitespace-pre-wrap font-sans">
          {message.content}
        </div>
      </div>
    </motion.div>
  );
};

const ModelConfigPanel = ({ 
  models, 
  onUpdate, 
  onAdd, 
  onDelete,
  onExport,
  onImport
}: { 
  models: ModelConfig[], 
  onUpdate: (m: ModelConfig) => void, 
  onAdd: (m: Omit<ModelConfig, 'id'>) => void, 
  onDelete: (id: string) => void,
  onExport: () => void,
  onImport: (e: React.ChangeEvent<HTMLInputElement>) => void
}) => {
  const [showAddModal, setShowAddModal] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<Record<string, { status: string, progress?: number }>>({});
  const [modelStatuses, setModelStatuses] = useState<Record<string, 'online' | 'offline' | 'loaded' | 'high-load'>>({});
  const [lastChecked, setLastChecked] = useState<Date>(new Date());
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [ramStatus, setRamStatus] = useState<any>(null);
  const [autoPullStatus, setAutoPullStatus] = useState<any>(null);
  const [showAgentDetails, setShowAgentDetails] = useState(false);

  const fetchAgentStatuses = async () => {
    try {
      const rRes = await fetch('/api/ram-enforcement');
      if (rRes.ok) setRamStatus(await rRes.json());
      const pRes = await fetch('/api/auto-pull-status');
      if (pRes.ok) setAutoPullStatus(await pRes.json());
    } catch (e) {
      console.error("Failed to fetch agent statuses in UI", e);
    }
  };

  useEffect(() => {
    fetchAgentStatuses();
    const agentInterval = setInterval(fetchAgentStatuses, 4000); // Check agents every 4s
    return () => clearInterval(agentInterval);
  }, []);

  const [newModel, setNewModel] = useState<Omit<ModelConfig, 'id'>>({
    model_name: 'qwen2.5:7b-instruct-q4_K_M',
    provider: 'local',
    endpoint: 'http://localhost:11434/v1',
    system_prompt: 'You are a helpful AI assistant.',
    temperature: 0.7,
    max_tokens: 2048,
    autonomous_interval_seconds: 30,
    is_autonomous_enabled: false,
    is_enabled: true,
    keep_alive: -1
  });

  const presets = [
    { name: 'Gemma 4 (Google API)', provider: 'google', model_name: 'gemma-4-preview', endpoint: '' },
    { name: 'Qwen 2.5 7B (4-bit Local)', provider: 'local', model_name: 'qwen2.5:7b-instruct-q4_K_M', endpoint: 'http://localhost:11434/v1' },
    { name: 'DeepSeek R1 1.5B (4-bit Local)', provider: 'local', model_name: 'deepseek-r1:1.5b-q4_K_M', endpoint: 'http://localhost:11434/v1' },
    { name: 'Phi-4 (4-bit Local)', provider: 'local', model_name: 'phi4:14b-q4_K_M', endpoint: 'http://localhost:11434/v1' },
    { name: 'Llama 3 8B (4-bit Local)', provider: 'local', model_name: 'llama3:8b-instruct-q4_K_M', endpoint: 'http://localhost:11434/v1' },
  ];

  const handlePresetSelect = (preset: any) => {
    setNewModel({
      ...newModel,
      provider: preset.provider,
      model_name: preset.model_name,
      endpoint: preset.endpoint
    });
  };

  const checkStatus = async () => {
    const localModels = models.filter(m => m.provider === 'local');
    const endpoints = Array.from(new Set(localModels.map(m => m.endpoint.replace(/\/v1\/?$/, ''))));
    
    const newStatuses: Record<string, 'online' | 'offline' | 'loaded' | 'high-load'> = {};
    
    // Google status
    models.forEach(m => {
      if (m.provider === 'google') newStatuses[m.id] = 'online';
    });

    for (const baseUrl of endpoints) {
      try {
        const res = await fetch(`${baseUrl}/api/ps`);
        if (res.ok) {
          const data = await res.json();
          const loadedNames = data.models?.map((m: any) => m.name) || [];
          const totalLoaded = loadedNames.length;
          
          localModels.forEach(m => {
            if (m.endpoint.replace(/\/v1\/?$/, '') === baseUrl) {
              const isLoaded = loadedNames.some((name: string) => 
                name === m.model_name || 
                name === `${m.model_name}:latest` ||
                `${name}:latest` === m.model_name
              );
              
              if (isLoaded) {
                newStatuses[m.id] = totalLoaded > 1 ? 'high-load' : 'loaded';
              } else {
                newStatuses[m.id] = totalLoaded > 2 ? 'high-load' : 'online';
              }
            }
          });
        } else {
          // Endpoint reached but not responding correctly
          localModels.forEach(m => {
            if (m.endpoint.replace(/\/v1\/?$/, '') === baseUrl) {
              newStatuses[m.id] = 'online';
            }
          });
        }
      } catch (e) {
        localModels.forEach(m => {
          if (m.endpoint.replace(/\/v1\/?$/, '') === baseUrl) {
            newStatuses[m.id] = 'offline';
          }
        });
      }
    }
    setModelStatuses(newStatuses);
    setLastChecked(new Date());
  };

  useEffect(() => {
    checkStatus();
    const interval = setInterval(checkStatus, 30000); // Check every 30s
    return () => clearInterval(interval);
  }, [models]);

  const handleDownload = async (model: ModelConfig) => {
    if (model.provider !== 'local') return;
    
    const baseUrl = model.endpoint.replace(/\/v1\/?$/, '');
    setDownloadProgress(prev => ({ ...prev, [model.id]: { status: 'Starting...' } }));
    
    try {
      const res = await fetch(`${baseUrl}/api/pull`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: model.model_name })
      });

      if (!res.ok) throw new Error('Failed to start download');
      if (!res.body) throw new Error('No response body');

      const reader = res.body.getReader();
      const decoder = new TextDecoder();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        
        const chunk = decoder.decode(value);
        const lines = chunk.split('\n').filter(Boolean);
        
        for (const line of lines) {
          try {
            const data = JSON.parse(line);
            if (data.total && data.completed) {
              const progress = (data.completed / data.total) * 100;
              setDownloadProgress(prev => ({ ...prev, [model.id]: { status: data.status, progress } }));
            } else {
              setDownloadProgress(prev => ({ ...prev, [model.id]: { status: data.status } }));
            }
          } catch (e) {
            // Incomplete chunks
          }
        }
      }
      
      setDownloadProgress(prev => ({ ...prev, [model.id]: { status: 'Completed', progress: 100 } }));
      setTimeout(() => {
        setDownloadProgress(prev => {
          const next = { ...prev };
          delete next[model.id];
          return next;
        });
        checkStatus();
      }, 3000);

    } catch (err: any) {
      setDownloadProgress(prev => ({ ...prev, [model.id]: { status: `Error: ${err.message}` } }));
    }
  };

  return (
    <div className="p-8 max-w-5xl mx-auto space-y-8">
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h2 className="text-3xl font-display font-bold text-white">Model Configuration</h2>
          <div className="flex items-center gap-2 mt-1">
            <p className="text-zinc-500">Manage behavior and inference settings for each node.</p>
            <div className="flex items-center gap-1.5 px-2 py-0.5 bg-zinc-900 border border-zinc-800 rounded-full">
              <div className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-pulse" />
              <span className="text-[10px] text-zinc-500 font-mono">Last Checked: {lastChecked.toLocaleTimeString()}</span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <input 
            type="file" 
            ref={fileInputRef} 
            onChange={onImport} 
            className="hidden" 
            accept=".json"
          />
          <button 
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-2 bg-zinc-900 hover:bg-zinc-800 text-zinc-400 px-4 py-2 rounded-lg transition-colors text-sm font-medium border border-zinc-800"
            title="Import configurations from JSON"
          >
            <Upload size={16} /> Import
          </button>
          <button 
            onClick={onExport}
            className="flex items-center gap-2 bg-zinc-900 hover:bg-zinc-800 text-zinc-400 px-4 py-2 rounded-lg transition-colors text-sm font-medium border border-zinc-800"
            title="Export all configurations to JSON"
          >
            <Download size={16} /> Export
          </button>
          <button 
            onClick={() => setShowAddModal(true)}
            className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white px-6 py-2 rounded-lg transition-all text-sm font-bold shadow-lg shadow-emerald-900/10"
          >
            <Plus size={16} /> Add Model
          </button>
        </div>
      </header>

      {/* Real-time Agent Operations Dashboard */}
      <div className="bg-zinc-950/50 border border-zinc-805 border-zinc-800 rounded-2xl p-6 space-y-6 shadow-xl">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-zinc-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400">
              <Terminal size={20} />
            </div>
            <div>
              <h3 className="font-bold text-white flex items-center gap-2">
                Engine Enforcers & Automated Setup
                <span className="text-[10px] bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 px-2 py-0.5 rounded-full font-mono font-bold uppercase animate-pulse">
                  System Guard Active
                </span>
              </h3>
              <p className="text-xs text-zinc-500">Dual background agents protecting execution constraints and auto-provisioning assets.</p>
            </div>
          </div>
          <button
            onClick={() => setShowAgentDetails(!showAgentDetails)}
            className="text-xs bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-zinc-300 px-4 py-2 rounded-lg transition-colors font-bold"
          >
            {showAgentDetails ? "Hide Agent Logs & Variables" : "Show Agent Logs & Variables"}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* CPU & RAM ENFORCER */}
          <div className="bg-zinc-900/40 border border-zinc-800 p-5 rounded-xl space-y-4 relative overflow-hidden group">
            <div className="absolute top-0 left-0 w-1 h-full bg-emerald-500" />
            <div className="flex justify-between items-start">
              <div>
                <span className="text-[10px] text-emerald-400 font-mono font-black uppercase tracking-wider">Agent #1: RAM Guard</span>
                <h4 className="font-bold text-white mt-0.5">CPU & System RAM Enforcer</h4>
              </div>
              <div className="flex items-center gap-1.5 px-2.5 py-1 bg-emerald-950 border border-emerald-800/50 rounded-lg text-emerald-400 text-xs font-bold">
                <Cpu size={12} className="animate-spin" style={{ animationDuration: '3s' }} /> Locked (CPU-Only)
              </div>
            </div>

            <p className="text-xs text-zinc-400">
              Guarantees the application runs exclusively on system RAM and CPU cores. No GPU/VRAM exceptions permitted.
            </p>

            {ramStatus ? (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs text-zinc-500">
                    <span>Host System RAM Allocation</span>
                    <span className="font-mono text-zinc-300 font-bold">
                      {ramStatus.systemMemory.usedGB} GB / {ramStatus.systemMemory.totalGB} GB ({ramStatus.systemMemory.usedPercentage}%)
                    </span>
                  </div>
                  <div className="w-full bg-zinc-950 rounded-full h-2 overflow-hidden border border-zinc-800">
                    <div 
                      className="bg-emerald-500 h-full rounded-full transition-all duration-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]" 
                      style={{ width: `${ramStatus.systemMemory.usedPercentage}%` }}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 text-[10px] font-mono text-zinc-500">
                  <span className="bg-zinc-950 px-2 py-0.5 rounded border border-zinc-800">No CUDA</span>
                  <span className="bg-zinc-950 px-2 py-0.5 rounded border border-zinc-800">No VRAM</span>
                  <span className="bg-zinc-950 px-2 py-0.5 rounded border border-zinc-800">No AMD HIP</span>
                  <span className="bg-zinc-950 px-2 py-0.5 rounded border border-zinc-800">No Apple GPU</span>
                </div>
              </div>
            ) : (
              <div className="text-xs text-zinc-600 animate-pulse">Initializing RAM Guard status...</div>
            )}
          </div>

          {/* AUTO-PULL AGENT */}
          <div className="bg-zinc-900/40 border border-zinc-800 p-5 rounded-xl space-y-4 relative overflow-hidden group">
            <div className="absolute top-0 left-0 w-1 h-full bg-indigo-500" />
            <div className="flex justify-between items-start">
              <div>
                <span className="text-[10px] text-indigo-400 font-mono font-black uppercase tracking-wider">Agent #2: Asset Agent</span>
                <h4 className="font-bold text-white mt-0.5">Auto Model Puller</h4>
              </div>
              <div className="flex items-center gap-1.5 px-2.5 py-1 bg-indigo-950 border border-indigo-800/50 rounded-lg text-indigo-400 text-xs font-bold animate-pulse">
                <Terminal size={12} /> Active Syncing
              </div>
            </div>

            <p className="text-xs text-zinc-400">
              Detects newly registered local node parameters on first launch and automatically provisions their underlying files.
            </p>

            {autoPullStatus ? (
              <div className="space-y-3">
                <div className="text-xs text-zinc-400 space-y-1 bg-zinc-950/60 p-2.5 border border-zinc-800/60 rounded-lg">
                  <div className="font-semibold text-zinc-300">Monitored local instances:</div>
                  {Object.keys(autoPullStatus.pullStatuses).length === 0 ? (
                    <div className="text-zinc-500 italic">No active local models found. Add a local preset to initiate.</div>
                  ) : (
                    <div className="space-y-2 max-h-[100px] overflow-y-auto">
                      {Object.entries(autoPullStatus.pullStatuses).map(([modelId, statusObj]: [string, any]) => {
                        const mInfo = models.find(m => m.id === modelId);
                        return (
                          <div key={modelId} className="flex flex-col gap-1 text-[11px]">
                            <div className="flex justify-between">
                              <span className="font-mono text-zinc-300 truncate max-w-[150px]">{mInfo?.model_name || modelId}</span>
                              <span className={`font-mono ${statusObj.status === 'Completed' ? 'text-emerald-400' : 'text-amber-400 animate-pulse'}`}>
                                {statusObj.status} {statusObj.progress !== undefined ? ` (${statusObj.progress.toFixed(0)}%)` : ''}
                              </span>
                            </div>
                            {statusObj.progress !== undefined && statusObj.progress < 100 && (
                              <div className="w-full bg-zinc-900 h-1 rounded-full overflow-hidden">
                                <div className="bg-indigo-500 h-full rounded-full" style={{ width: `${statusObj.progress}%` }} />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="text-xs text-zinc-600 animate-pulse">Initializing Asset Agent status...</div>
            )}
          </div>
        </div>

        {/* Expandable logs and enforced parameters */}
        {showAgentDetails && (
          <div className="border-t border-zinc-800 pt-4 space-y-4 font-mono text-xs">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* RAM Enforcer Internal logs */}
              <div className="space-y-1.5 bg-zinc-950 p-4 rounded-xl border border-zinc-800">
                <div className="text-[10px] text-emerald-400 font-bold uppercase tracking-wider mb-1 flex items-center justify-between">
                  <span>[RAM Guard Logs]</span>
                  <span>Interval: 5s</span>
                </div>
                <div className="max-h-[150px] overflow-y-auto space-y-1 scrollbar-thin text-[10px] text-zinc-500">
                  {ramStatus?.log.map((line: string, i: number) => (
                    <div key={i} className="leading-relaxed hover:text-zinc-300 select-all">{line}</div>
                  ))}
                </div>
              </div>

              {/* Asset Agent Internal logs */}
              <div className="space-y-1.5 bg-zinc-950 p-4 rounded-xl border border-zinc-800">
                <div className="text-[10px] text-indigo-400 font-bold uppercase tracking-wider mb-1 flex items-center justify-between">
                  <span>[Auto Pull logs]</span>
                  <span>Interval: 60s</span>
                </div>
                <div className="max-h-[150px] overflow-y-auto space-y-1 scrollbar-thin text-[10px] text-zinc-500">
                  {autoPullStatus?.log.map((line: string, i: number) => (
                    <div key={i} className="leading-relaxed hover:text-zinc-300 select-all">{line}</div>
                  ))}
                </div>
              </div>
            </div>

            {/* Enforced Environment Variables Panel */}
            <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800/80">
              <div className="text-[10px] text-amber-500 font-bold uppercase tracking-wider mb-2">Locked Environmental Parameters:</div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[10px]">
                {ramStatus && Object.entries(ramStatus.enforcedVars).map(([key, value]: [string, any]) => (
                  <div key={key} className="bg-zinc-900/50 p-2 border border-zinc-800/50 rounded flex flex-col">
                    <span className="text-zinc-600 font-bold">{key}</span>
                    <span className="text-emerald-400 font-mono font-bold mt-1">{value}</span>
                  </div>
                ))}
                <div className="bg-zinc-900/50 p-2 border border-zinc-800/50 rounded flex flex-col">
                  <span className="text-zinc-600 font-bold">OLLAMA_GPU_OVERHEAD</span>
                  <span className="text-emerald-400 font-mono font-bold mt-1">0</span>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {showAddModal && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 w-full max-w-lg space-y-6 shadow-2xl"
          >
            <div className="flex justify-between items-center">
              <h3 className="text-xl font-bold text-white">Add New Model</h3>
              <button onClick={() => setShowAddModal(false)} className="text-zinc-500 hover:text-white"><XCircle size={20} /></button>
            </div>
            
            <div className="space-y-4">
              <div className="space-y-2">
                <label className="text-xs font-semibold text-zinc-400 uppercase">Presets</label>
                <div className="flex flex-wrap gap-2">
                  {presets.map(p => (
                    <button 
                      key={p.name}
                      onClick={() => handlePresetSelect(p)}
                      className="px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-300 rounded-md transition-colors"
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-zinc-400 uppercase">Provider</label>
                  <select 
                    value={newModel.provider}
                    onChange={(e) => setNewModel({ ...newModel, provider: e.target.value as 'google' | 'local' })}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg p-2 text-sm text-zinc-300 outline-none"
                  >
                    <option value="google">Google AI Studio</option>
                    <option value="local">Local / OpenAI-Compatible</option>
                  </select>
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-zinc-400 uppercase">Model Name</label>
                  <input 
                    type="text"
                    value={newModel.model_name}
                    onChange={(e) => setNewModel({ ...newModel, model_name: e.target.value })}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg p-2 text-sm text-zinc-300 outline-none"
                  />
                </div>
              </div>

              {newModel.provider === 'local' && (
                <>
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-zinc-400 uppercase">Endpoint URL</label>
                    <input 
                      type="text"
                      value={newModel.endpoint}
                      onChange={(e) => setNewModel({ ...newModel, endpoint: e.target.value })}
                      placeholder="http://localhost:11434/v1"
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg p-2 text-sm text-zinc-300 outline-none"
                    />
                  </div>
                  <div className="space-y-2">
                    <div className="flex justify-between">
                      <label className="text-xs font-semibold text-zinc-400 uppercase">Keep Alive (mins)</label>
                      <span className="text-xs text-emerald-500 font-mono">{newModel.keep_alive === -1 ? 'Indefinite' : `${newModel.keep_alive}m`}</span>
                    </div>
                    <input 
                      type="number"
                      value={newModel.keep_alive}
                      onChange={(e) => setNewModel({ ...newModel, keep_alive: parseInt(e.target.value) })}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg p-2 text-sm text-zinc-300 outline-none"
                    />
                  </div>
                </>
              )}

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <div className="flex justify-between items-center">
                    <label className="text-xs font-semibold text-zinc-400 uppercase">Auto-Interval</label>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-zinc-500 uppercase">Auto</span>
                      <input 
                        type="checkbox"
                        checked={newModel.is_autonomous_enabled}
                        onChange={(e) => setNewModel({ ...newModel, is_autonomous_enabled: e.target.checked })}
                        className="w-3 h-3 accent-emerald-500"
                      />
                    </div>
                  </div>
                  <input 
                    type="number"
                    value={newModel.autonomous_interval_seconds}
                    onChange={(e) => setNewModel({ ...newModel, autonomous_interval_seconds: parseInt(e.target.value) })}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg p-2 text-sm text-zinc-300 outline-none"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-zinc-400 uppercase">Temperature</label>
                  <input 
                    type="number"
                    step="0.1"
                    min="0"
                    max="1"
                    value={newModel.temperature}
                    onChange={(e) => setNewModel({ ...newModel, temperature: parseFloat(e.target.value) })}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg p-2 text-sm text-zinc-300 outline-none"
                  />
                </div>
              </div>

              <button 
                onClick={() => {
                  onAdd(newModel);
                  setShowAddModal(false);
                }}
                className="w-full bg-emerald-600 hover:bg-emerald-500 text-white py-3 rounded-xl font-bold transition-all shadow-lg shadow-emerald-900/20"
              >
                Save Configuration
              </button>
            </div>
          </motion.div>
        </div>
      )}

      <div className="space-y-12">
        {Object.entries(
          models.reduce((acc, m) => {
            if (!acc[m.provider]) acc[m.provider] = [];
            acc[m.provider].push(m);
            return acc;
          }, {} as Record<string, ModelConfig[]>)
        ).map(([provider, providerModels]) => (
          <div key={provider} className="space-y-6">
            <div className="flex items-center gap-3 px-2">
              <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${provider === 'local' ? 'bg-indigo-500/10 text-indigo-500 shadow-[0_0_12px_rgba(99,102,241,0.2)]' : 'bg-emerald-500/10 text-emerald-500 shadow-[0_0_12px_rgba(16,185,129,0.2)]'}`}>
                {provider === 'local' ? <Terminal size={16} /> : <Cpu size={16} />}
              </div>
              <h3 className="text-sm font-black text-zinc-300 uppercase tracking-[0.2em]">
                {provider === 'local' ? 'Local Compute Nodes' : 'Global API Nodes'}
              </h3>
              <div className="flex-1 h-px bg-gradient-to-r from-zinc-800 to-transparent" />
              <span className="text-[10px] text-zinc-600 font-mono bg-zinc-900/50 px-2 py-1 rounded border border-zinc-800/50 truncate">
                {providerModels.length} active configurations
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {providerModels.map(model => (
                <div 
                  key={model.id} 
                  className={`bg-zinc-900/40 border border-zinc-800 rounded-2xl p-6 space-y-4 relative group hover:bg-zinc-800/30 transition-all hover:border-zinc-700 hover:shadow-2xl hover:shadow-black/50 ${!model.is_enabled ? 'opacity-60 grayscale-[0.5]' : ''}`}
                >
                  <button 
                    onClick={() => onDelete(model.id)}
                    className="absolute top-4 right-4 text-zinc-600 hover:text-rose-500 opacity-0 group-hover:opacity-100 transition-all p-1.5 hover:bg-rose-500/10 rounded-lg"
                    title="Delete model node"
                  >
                    <XCircle size={18} />
                  </button>

                  <div className="flex items-start justify-between pr-8">
                    <div className="flex items-center gap-4">
                      <div className={`w-12 h-12 bg-zinc-900 rounded-xl flex items-center justify-center border border-zinc-800 group-hover:border-zinc-600 transition-colors ${model.is_enabled ? 'shadow-[0_0_15px_rgba(0,0,0,0.3)]' : ''}`}>
                        <Cpu size={24} className={model.provider === 'local' ? "text-indigo-500" : "text-emerald-500"} />
                      </div>
                      <div>
                        <h3 className="text-white font-bold leading-tight flex items-center gap-2">
                          {model.model_name}
                          {model.provider === 'local' && modelStatuses[model.id] === 'loaded' && (
                             <div className="w-1.5 h-1.5 bg-emerald-500 rounded-full shadow-[0_0_8px_rgba(16,185,129,0.8)]" title="Loaded in VRAM" />
                          )}
                          {model.provider === 'local' && modelStatuses[model.id] === 'high-load' && (
                             <div className="w-1.5 h-1.5 bg-amber-500 rounded-full shadow-[0_0_8px_rgba(245,158,11,0.8)] animate-pulse" title="High Load / Multi-Model Active" />
                          )}
                        </h3>
                        <div className="flex items-center gap-3 mt-1">
                          <span className="text-[9px] px-1.5 py-0.5 bg-zinc-800 text-zinc-500 rounded-md font-mono border border-zinc-700/50 uppercase tracking-tighter">
                            {model.id.slice(0, 8)}
                          </span>
                          {model.provider === 'local' && (
                            <button 
                              onClick={() => handleDownload(model)}
                              className="flex items-center gap-1 text-[10px] text-indigo-400 hover:text-indigo-300 transition-colors font-medium"
                            >
                              <Download size={10} /> Sync
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input 
                        type="checkbox" 
                        checked={model.is_enabled} 
                        onChange={(e) => onUpdate({ ...model, is_enabled: e.target.checked })}
                        className="sr-only peer" 
                      />
                      <div className="w-10 h-5 bg-zinc-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-emerald-600 border border-zinc-700 transition-colors shadow-inner"></div>
                    </label>
                  </div>

                  {downloadProgress[model.id] && (
                    <div className="space-y-1.5 bg-zinc-950 p-3 rounded-xl border border-zinc-800 shadow-inner">
                      <div className="flex justify-between text-[10px] font-bold text-zinc-500 uppercase tracking-widest">
                        <span>{downloadProgress[model.id].status}</span>
                        {downloadProgress[model.id].progress !== undefined && (
                          <span className="text-indigo-400 font-mono">{downloadProgress[model.id].progress?.toFixed(1)}%</span>
                        )}
                      </div>
                      {downloadProgress[model.id].progress !== undefined && (
                        <div className="w-full bg-zinc-900 rounded-full h-1 overflow-hidden">
                          <motion.div 
                            initial={{ width: 0 }}
                            animate={{ width: `${downloadProgress[model.id].progress}%` }}
                            className="bg-indigo-500 h-full shadow-[0_0_10px_rgba(99,102,241,0.5)]"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest">Temperature</label>
                        <div className="flex items-center gap-3">
                          <input 
                            type="range" min="0" max="1" step="0.1"
                            value={model.temperature}
                            onChange={(e) => onUpdate({ ...model, temperature: parseFloat(e.target.value) })}
                            className="flex-1 accent-emerald-500 h-1 bg-zinc-950 rounded-full appearance-none cursor-pointer"
                          />
                          <span className="text-[10px] font-mono text-emerald-500 w-6">{model.temperature}</span>
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest">Max Tokens</label>
                        <input 
                          type="number"
                          value={model.max_tokens}
                          onChange={(e) => onUpdate({ ...model, max_tokens: parseInt(e.target.value) })}
                          className="w-full bg-zinc-950/50 border border-zinc-800 rounded-lg px-2 py-1 text-xs text-zinc-300 outline-none focus:border-zinc-600 transition-colors"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest">System Prompt</label>
                      <textarea 
                        value={model.system_prompt}
                        onChange={(e) => onUpdate({ ...model, system_prompt: e.target.value })}
                        className="w-full h-24 bg-zinc-950/50 border border-zinc-800 rounded-xl p-3 text-xs text-zinc-400 focus:text-zinc-200 focus:border-zinc-600 outline-none resize-none transition-all overscroll-contain"
                        placeholder="Persona instructions..."
                      />
                    </div>

                    <div className="flex items-center justify-between pt-2">
                       <div className="flex items-center gap-4">
                         <div className="flex flex-col gap-0.5">
                           <span className="text-[9px] font-bold text-zinc-600 uppercase tracking-tighter">Auto-Pulse</span>
                           <div className="flex items-center gap-2">
                             <input 
                               type="checkbox"
                               checked={model.is_autonomous_enabled}
                               onChange={(e) => onUpdate({ ...model, is_autonomous_enabled: e.target.checked })}
                               className="w-3.5 h-3.5 accent-emerald-500 bg-zinc-900 border border-zinc-800 rounded cursor-pointer"
                             />
                             <span className="text-[10px] font-mono text-zinc-400">{model.autonomous_interval_seconds}s</span>
                           </div>
                         </div>
                         {model.provider === 'local' && (
                           <div className="flex flex-col gap-0.5">
                             <span className="text-[9px] font-bold text-zinc-600 uppercase tracking-tighter">TTL (min)</span>
                             <span className="text-[10px] font-mono text-zinc-400">{model.keep_alive === -1 ? '∞' : model.keep_alive}</span>
                           </div>
                         )}
                       </div>
                       
                       <div className="flex items-center gap-2 px-2.5 py-1 bg-zinc-950 border border-zinc-800 rounded-lg">
                          <div className={`w-1 h-1 rounded-full ${
                            modelStatuses[model.id] === 'loaded' ? 'bg-emerald-500' : 
                            modelStatuses[model.id] === 'high-load' ? 'bg-amber-500' :
                            modelStatuses[model.id] === 'online' ? 'bg-indigo-500' : 'bg-zinc-700'
                          }`} />
                          <span className="text-[9px] font-bold text-zinc-500 uppercase tracking-widest">
                            {modelStatuses[model.id] === 'loaded' ? 'Ready' : 
                             modelStatuses[model.id] === 'high-load' ? 'Busy' :
                             modelStatuses[model.id] === 'online' ? 'Online' : 'Offline'}
                          </span>
                       </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

const PoolExplorer = ({ models, onEdit }: { models: ModelConfig[], onEdit: (msg: Message) => void }) => {
  const [results, setResults] = useState<Message[]>([]);
  const [keyword, setKeyword] = useState('');
  const [selectedModel, setSelectedModel] = useState('');

  const fetchPool = async () => {
    const res = await fetch(`/api/pool?keyword=${keyword}&model_id=${selectedModel}`);
    const data = await res.json();
    setResults(data);
  };

  useEffect(() => { fetchPool(); }, []);

  const handleExport = () => {
    window.open('/api/fine-tuning/export', '_blank');
  };

  return (
    <div className="p-8 max-w-6xl mx-auto space-y-6">
      <header className="flex justify-between items-end">
        <div>
          <h2 className="text-3xl font-display font-bold text-white">Pool Explorer</h2>
          <p className="text-zinc-500">Query and manage the shared conversation pool.</p>
        </div>
        <button 
          onClick={handleExport}
          className="flex items-center gap-2 bg-zinc-800 hover:bg-zinc-700 text-white px-4 py-2 rounded-lg transition-colors text-sm font-medium"
        >
          <Download size={16} /> Export Approved Dataset
        </button>
      </header>

      <div className="flex gap-4 bg-zinc-900 p-4 rounded-xl border border-zinc-800">
        <div className="flex-1 relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" size={18} />
          <input 
            type="text"
            placeholder="Search keywords..."
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            className="w-full bg-zinc-950 border border-zinc-800 rounded-lg pl-10 pr-4 py-2 text-sm text-zinc-300 outline-none focus:border-emerald-500"
          />
        </div>
        <select 
          value={selectedModel}
          onChange={(e) => setSelectedModel(e.target.value)}
          className="bg-zinc-950 border border-zinc-800 rounded-lg px-4 py-2 text-sm text-zinc-300 outline-none"
        >
          <option value="">All Models</option>
          {models.map(m => <option key={m.id} value={m.model_name}>{m.model_name}</option>)}
        </select>
        <button 
          onClick={fetchPool}
          className="bg-emerald-600 hover:bg-emerald-500 text-white px-6 py-2 rounded-lg transition-colors text-sm font-medium"
        >
          Search
        </button>
      </div>

      <div className="bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-zinc-950 text-zinc-400 uppercase text-[10px] font-bold tracking-widest border-b border-zinc-800">
            <tr>
              <th className="px-6 py-4">Sender</th>
              <th className="px-6 py-4">Content</th>
              <th className="px-6 py-4 text-right">Timestamp</th>
              <th className="px-6 py-4 text-center">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800">
            {results.map(msg => (
              <tr key={msg.id} className="hover:bg-zinc-800/30 transition-colors">
                <td className="px-6 py-4">
                  <div className="flex items-center gap-2">
                    <span className={`w-2 h-2 rounded-full ${msg.sender_type === 'human' ? 'bg-indigo-500' : 'bg-emerald-500'}`} />
                    <span className="text-zinc-200 font-medium">{msg.sender_id}</span>
                  </div>
                </td>
                <td className="px-6 py-4 max-w-md truncate text-zinc-400">{msg.content}</td>
                <td className="px-6 py-4 text-right text-zinc-500 font-mono text-xs">
                  {new Date(msg.timestamp).toLocaleString()}
                </td>
                <td className="px-6 py-4 text-center">
                  <button 
                    onClick={() => onEdit(msg)}
                    className="text-zinc-500 hover:text-emerald-500 transition-colors"
                  >
                    <Edit3 size={16} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

const DatasetEditor = ({ message, onBack }: { message: Message, onBack: () => void }) => {
  const [prompt, setPrompt] = useState('');
  const [response, setResponse] = useState(message.content);
  const [quality, setQuality] = useState(5);
  const [tags, setTags] = useState('');
  const [status, setStatus] = useState<'pending' | 'approved' | 'rejected'>('pending');
  const [promptMessageId, setPromptMessageId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [lastSaved, setLastSaved] = useState<Date | null>(null);
  const [collaborators, setCollaborators] = useState<string[]>([]);
  
  const socketRef = useRef<any>(null);
  const isRemoteChange = useRef(false);
  const autoSaveTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    socketRef.current = io();

    socketRef.current.emit('join-editor', message.id);

    socketRef.current.on('field-updated', (data: { field: string, value: any, userId: string }) => {
      isRemoteChange.current = true;
      switch (data.field) {
        case 'prompt': setPrompt(data.value); break;
        case 'response': setResponse(data.value); break;
        case 'quality': setQuality(data.value); break;
        case 'tags': setTags(data.value); break;
        case 'status': setStatus(data.value); break;
      }
      setTimeout(() => { isRemoteChange.current = false; }, 50);
    });

    socketRef.current.on('collaboration-update', (users: string[]) => {
      setCollaborators(users);
    });

    return () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
      socketRef.current.emit('leave-editor', message.id);
      socketRef.current.disconnect();
    };
  }, [message.id]);

  const emitChange = (field: string, value: any) => {
    if (isRemoteChange.current) return;
    socketRef.current.emit('edit-field', {
      interactionId: message.id,
      field,
      value
    });
    triggerAutoSave();
  };

  const triggerAutoSave = () => {
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(performSave, 3000); // 3s debounce
  };

  const performSave = async () => {
    if (loading) return;
    setIsSaving(true);
    const entry = {
      id: message.id, // Use message ID as stable ID
      message_id: promptMessageId || 'unknown',
      response_message_id: message.id,
      edited_prompt: prompt,
      edited_response: response,
      quality_score: quality,
      tags,
      approval_status: status
    };

    try {
      await fetch('/api/fine-tuning', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(entry)
      });
      setLastSaved(new Date());
    } catch (err) {
      console.error("Auto-save failed", err);
    } finally {
      setIsSaving(false);
    }
  };

  useEffect(() => {
    const fetchContext = async () => {
      setLoading(true);
      try {
        // Fetch existing entry first
        const entryRes = await fetch(`/api/fine-tuning/${message.id}`);
        const existingEntry = await entryRes.json();
        
        if (existingEntry) {
          setPrompt(existingEntry.edited_prompt);
          setResponse(existingEntry.edited_response);
          setQuality(existingEntry.quality_score);
          setTags(existingEntry.tags);
          setStatus(existingEntry.approval_status);
          setPromptMessageId(existingEntry.message_id);
        } else {
          // Fallback to thread context if no existing entry
          const res = await fetch(`/api/threads/${message.thread_id}/messages`);
          const threadMessages: Message[] = await res.json();
          const index = threadMessages.findIndex(m => m.id === message.id);
          if (index > 0) {
            const prevMsg = threadMessages[index - 1];
            setPrompt(prevMsg.content);
            setPromptMessageId(prevMsg.id);
          } else {
            setPrompt('No preceding message found.');
          }
        }
      } catch (err) {
        console.error("Failed to fetch context", err);
      } finally {
        setLoading(false);
      }
    };
    fetchContext();
  }, [message]);

  const handleSave = async () => {
    await performSave();
    onBack();
  };

  const handleExport = () => {
    window.open('/api/fine-tuning/export', '_blank');
  };

  if (loading) return (
    <div className="flex-1 flex items-center justify-center bg-black">
      <div className="flex flex-col items-center gap-4">
        <div className="w-12 h-12 border-4 border-emerald-500/20 border-t-emerald-500 rounded-full animate-spin" />
        <p className="text-zinc-500 font-medium animate-pulse">Loading interaction context...</p>
      </div>
    </div>
  );

  return (
    <div className="flex flex-col h-full bg-black overflow-hidden">
      {/* Editor Header */}
      <header className="h-16 border-b border-zinc-800 flex items-center justify-between px-6 shrink-0 bg-zinc-950/50 backdrop-blur-md">
        <div className="flex items-center gap-4">
          <button 
            onClick={onBack} 
            className="p-2 hover:bg-zinc-800 rounded-lg text-zinc-400 transition-colors"
            title="Back to Pool"
          >
            <History size={20} />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-display font-bold text-white">Dataset Editor</h2>
              <div className="flex items-center -space-x-1 ml-2">
                <div className={`w-2 h-2 rounded-full ${isSaving ? 'bg-amber-500 animate-spin mr-2' : 'bg-emerald-500 animate-pulse mr-2'}`} />
                <span className="text-[10px] text-zinc-500 font-mono uppercase tracking-tighter">
                  {isSaving ? 'Synchronizing...' : (lastSaved ? `Draft Saved: ${lastSaved.toLocaleTimeString()}` : 'Live Session')}
                </span>
              </div>
            </div>
            <p className="text-[10px] text-zinc-500 uppercase tracking-widest">Refining interaction: {message.id.slice(0, 8)}</p>
          </div>
        </div>
        
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 px-3 py-1 bg-zinc-900 border border-zinc-800 rounded-full mr-2">
            <span className="text-[10px] text-zinc-500 font-bold uppercase">Collaborators</span>
            <div className="flex -space-x-1">
              <div className="w-5 h-5 rounded-full bg-emerald-500 border border-black flex items-center justify-center text-[8px] font-bold text-black uppercase" title="You">ME</div>
              {collaborators.filter(id => id !== socketRef.current?.id).map((id, index) => (
                <div 
                  key={id} 
                  className="w-5 h-5 rounded-full bg-indigo-500 border border-black flex items-center justify-center text-[8px] font-bold text-white uppercase shadow-lg shadow-indigo-500/20"
                  title={`Collaborator ${id.slice(0, 4)}`}
                >
                  U{index + 1}
                </div>
              ))}
            </div>
          </div>
          <button 
            onClick={handleExport}
            className="flex items-center gap-2 bg-zinc-800 hover:bg-zinc-700 text-white px-4 py-2 rounded-lg transition-colors text-sm font-medium"
          >
            <Download size={16} /> Export Approved
          </button>
          <div className="w-px h-6 bg-zinc-800 mx-2" />
          <button 
            onClick={handleSave}
            className="bg-emerald-600 hover:bg-emerald-500 text-white px-6 py-2 rounded-lg transition-colors text-sm font-bold shadow-lg shadow-emerald-900/20"
          >
            Save Entry
          </button>
        </div>
      </header>

      {/* Split Panel Layout */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Panel: Content Editing */}
        <div className="flex-1 overflow-y-auto p-8 border-r border-zinc-800 bg-zinc-950/20">
          <div className="max-w-3xl mx-auto space-y-8">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-widest flex items-center gap-2">
                  <User size={14} className="text-indigo-500" /> Prompt (User Input)
                </label>
                <span className="text-[10px] text-zinc-600 font-mono">ID: {promptMessageId?.slice(0, 8) || 'N/A'}</span>
              </div>
              <textarea 
                value={prompt}
                onChange={(e) => {
                  setPrompt(e.target.value);
                  emitChange('prompt', e.target.value);
                }}
                onBlur={() => performSave()}
                className="w-full h-64 bg-zinc-900/50 border border-zinc-800 rounded-2xl p-6 text-sm text-zinc-200 focus:border-indigo-500 outline-none resize-none transition-all font-sans leading-relaxed"
                placeholder="The user's original prompt..."
              />
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-zinc-500 uppercase tracking-widest flex items-center gap-2">
                  <Cpu size={14} className="text-emerald-500" /> Response (Model Output)
                </label>
                <span className="text-[10px] text-zinc-600 font-mono">ID: {message.id.slice(0, 8)}</span>
              </div>
              <textarea 
                value={response}
                onChange={(e) => {
                  setResponse(e.target.value);
                  emitChange('response', e.target.value);
                }}
                onBlur={() => performSave()}
                className="w-full h-64 bg-zinc-900/50 border border-zinc-800 rounded-2xl p-6 text-sm text-zinc-200 focus:border-emerald-500 outline-none resize-none transition-all font-sans leading-relaxed"
                placeholder="The model's generated response..."
              />
            </div>
          </div>
        </div>

        {/* Right Panel: Annotations */}
        <div className="w-96 shrink-0 bg-zinc-950 p-8 overflow-y-auto">
          <div className="space-y-10">
            <section className="space-y-4">
              <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-widest border-b border-zinc-800 pb-2">Quality Assessment</h3>
              <div className="space-y-6">
                <div className="space-y-3">
                  <div className="flex justify-between items-center">
                    <label className="text-sm text-zinc-300">Quality Score</label>
                    <span className="text-xl font-display font-bold text-emerald-500">{quality}</span>
                  </div>
                  <input 
                    type="range" min="1" max="5" step="1"
                    value={quality}
                    onChange={(e) => {
                      const val = parseInt(e.target.value);
                      setQuality(val);
                      emitChange('quality', val);
                    }}
                    className="w-full h-2 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-emerald-500"
                  />
                  <div className="flex justify-between text-[10px] text-zinc-600 font-bold uppercase">
                    <span>Poor</span>
                    <span>Excellent</span>
                  </div>
                </div>
              </div>
            </section>

            <section className="space-y-4">
              <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-widest border-b border-zinc-800 pb-2">Categorization</h3>
              <div className="space-y-4">
                <div className="space-y-2">
                  <label className="text-sm text-zinc-300">Tags</label>
                  <input 
                    type="text"
                    value={tags}
                    onChange={(e) => {
                      setTags(e.target.value);
                      emitChange('tags', e.target.value);
                    }}
                    onBlur={() => performSave()}
                    placeholder="e.g. creative, reasoning, concise"
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-4 py-3 text-sm text-zinc-200 outline-none focus:border-emerald-500 transition-all"
                  />
                  <p className="text-[10px] text-zinc-600 italic">Separate tags with commas</p>
                </div>
              </div>
            </section>

            <section className="space-y-4">
              <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-widest border-b border-zinc-800 pb-2">Approval Status</h3>
              <div className="grid grid-cols-1 gap-3">
                <button 
                  onClick={() => {
                    setStatus('approved');
                    emitChange('status', 'approved');
                  }}
                  className={`flex items-center justify-between px-4 py-4 rounded-xl border transition-all ${status === 'approved' ? 'bg-emerald-600/10 border-emerald-500 text-emerald-400' : 'bg-zinc-900 border-zinc-800 text-zinc-500 hover:border-zinc-700'}`}
                >
                  <div className="flex items-center gap-3">
                    <CheckCircle2 size={18} />
                    <span className="text-sm font-bold">Approved</span>
                  </div>
                  {status === 'approved' && <div className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.6)]" />}
                </button>
                
                <button 
                  onClick={() => {
                    setStatus('rejected');
                    emitChange('status', 'rejected');
                  }}
                  className={`flex items-center justify-between px-4 py-4 rounded-xl border transition-all ${status === 'rejected' ? 'bg-rose-600/10 border-rose-500 text-rose-400' : 'bg-zinc-900 border-zinc-800 text-zinc-500 hover:border-zinc-700'}`}
                >
                  <div className="flex items-center gap-3">
                    <XCircle size={18} />
                    <span className="text-sm font-bold">Rejected</span>
                  </div>
                  {status === 'rejected' && <div className="w-2 h-2 rounded-full bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.6)]" />}
                </button>

                <button 
                  onClick={() => {
                    setStatus('pending');
                    emitChange('status', 'pending');
                  }}
                  className={`flex items-center justify-between px-4 py-4 rounded-xl border transition-all ${status === 'pending' ? 'bg-zinc-800 border-zinc-700 text-zinc-300' : 'bg-zinc-900 border-zinc-800 text-zinc-500 hover:border-zinc-700'}`}
                >
                  <div className="flex items-center gap-3">
                    <History size={18} />
                    <span className="text-sm font-bold">Pending</span>
                  </div>
                </button>
              </div>
            </section>

            <div className="pt-6 border-t border-zinc-800">
              <div className="bg-zinc-900/50 rounded-xl p-4 border border-zinc-800/50">
                <h4 className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest mb-2">Export Summary</h4>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Approved entries are automatically included in the next JSONL export for fine-tuning.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

// --- Main App ---

const PLANNER_SYSTEM_PROMPT = `
IDENTITY: You are a local inference model acting as the first node in an automated CLI orchestration pipeline.
TASK: Analyze the user prompt and break the objective down into a logical execution plan.
CONSTRAINTS:
1. You must not generate conversational text, greetings, or explanations.
2. You must not write the actual implementation code.
3. Your output must be exclusively raw, parsable JSON.
EXPECTED OUTPUT SCHEMA:
{
  "files_to_create_or_edit": ["list of filenames"],
  "architecture_overview": "Brief string detailing the technical approach",
  "step_by_step_logic": ["Strict array of executable steps for the coder model"]
}
`;

const CODER_SYSTEM_PROMPT = `
IDENTITY: You are a local code-generation model. You are the second node in an automated pipeline.
TASK: Read the provided JSON execution plan and generate the exact code required to fulfill it.
CONSTRAINTS:
1. Do not acknowledge this prompt. 
2. Do not explain the code you are writing.
3. Do not use markdown formatting or markdown code blocks (e.g., no \`\`\`python).
4. Output ONLY the raw, executable code text so it can be piped directly into a file.
EXPECTED OUTPUT:
[Raw, unformatted code text]
`;

const AUDITOR_SYSTEM_PROMPT = `
IDENTITY: You are a local static-analysis model. You are the final validation node in an automated pipeline.
TASK: Evaluate the provided code string against a strict set of technical criteria.
EVALUATION CRITERIA:
- Syntax validity (Will this run without compilation/interpreter errors?)
- Security (Are there obvious vulnerabilities like command injection or hardcoded credentials?)
- Completeness (Does it seem to execute a complete logical thought without placeholder functions?)
CONSTRAINTS:
1. Do not use conversational filler.
2. If the code meets the criteria, your output must be exactly the word: PASS
3. If the code fails, output a strict JSON object detailing the failure.
EXPECTED OUTPUT (ON SUCCESS):
PASS
EXPECTED OUTPUT (ON FAILURE):
{
  "status": "FAIL",
  "line_number": [approximate line],
  "issue": "concise description of the flaw",
  "required_fix": "concise description of what the coder model needs to change"
}
`;

interface LogEntry {
  id: string;
  type: 'status' | 'panel' | 'success' | 'error';
  title?: string;
  content: string;
}

const PipelineConsole = ({ models }: { models: ModelConfig[] }) => {
  const [plannerId, setPlannerId] = useState(models[0]?.id || '');
  const [coderId, setCoderId] = useState(models[0]?.id || '');
  const [auditorId, setAuditorId] = useState(models[0]?.id || '');
  const [input, setInput] = useState('');
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [isPreloading, setIsPreloading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (models.length > 0) {
      if (!plannerId) setPlannerId(models[0].id);
      if (!coderId) setCoderId(models[0].id);
      if (!auditorId) setAuditorId(models[0].id);
    }
  }, [models]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [logs]);

  const addLog = (log: Omit<LogEntry, 'id'>) => {
    setLogs(prev => [...prev, { ...log, id: crypto.randomUUID() }]);
  };

  const handlePreload = async () => {
    const planner = models.find(m => m.id === plannerId);
    const coder = models.find(m => m.id === coderId);
    const auditor = models.find(m => m.id === auditorId);

    if (!planner || !coder || !auditor) return;

    setIsPreloading(true);
    setLogs([]);
    addLog({ type: 'status', content: 'Initializing System RAM allocation and preloading models...' });

    try {
      const modelsToLoad = [planner, coder, auditor].filter(m => m.provider === 'local');
      // Deduplicate models by ID to avoid preloading the same model multiple times
      const uniqueModels = Array.from(new Set(modelsToLoad.map(m => m.id)))
        .map(id => modelsToLoad.find(m => m.id === id)!);

      if (uniqueModels.length === 0) {
        addLog({ type: 'status', content: 'No local models selected for preloading.' });
        return;
      }

      await Promise.all(uniqueModels.map(async (m) => {
        addLog({ type: 'status', content: `Loading [${m.model_name}] into System RAM...` });
        await preloadLocalModel(m);
        addLog({ type: 'success', content: `[${m.model_name}] is ready in System RAM.` });
      }));

      addLog({ type: 'success', content: 'All local models successfully preloaded and quantized into System RAM.' });
    } catch (err: any) {
      addLog({ type: 'error', content: `Preload Error: ${err.message}` });
    } finally {
      setIsPreloading(false);
    }
  };

  const runPipeline = async () => {
    if (!input.trim() || isRunning) return;
    const planner = models.find(m => m.id === plannerId);
    const coder = models.find(m => m.id === coderId);
    const auditor = models.find(m => m.id === auditorId);

    if (!planner || !coder || !auditor) {
      addLog({ type: 'error', content: 'Please select all three models.' });
      return;
    }

    setIsRunning(true);
    setLogs([]);
    addLog({ type: 'status', content: `[User Prompt] ${input}` });

    try {
      // 1. Planner
      addLog({ type: 'status', content: `[${planner.model_name}] is planning architecture...` });
      const planStr = await generateModelResponse(planner, [], input, PLANNER_SYSTEM_PROMPT);
      addLog({ type: 'panel', title: `Planner Output (${planner.model_name})`, content: planStr });

      // 2. Coder Loop
      let codeStr = "";
      let attempts = 0;
      let auditPassed = false;
      let currentPlanOrFix = planStr;

      while (attempts < 3 && !auditPassed) {
        addLog({ type: 'status', content: `[${coder.model_name}] is writing code (Attempt ${attempts + 1})...` });
        codeStr = await generateModelResponse(coder, [], currentPlanOrFix, CODER_SYSTEM_PROMPT);
        addLog({ type: 'panel', title: `Coder Output (${coder.model_name})`, content: codeStr });

        addLog({ type: 'status', content: `[${auditor.model_name}] is auditing execution...` });
        const auditStr = await generateModelResponse(auditor, [], codeStr, AUDITOR_SYSTEM_PROMPT);
        addLog({ type: 'panel', title: `Auditor Output (${auditor.model_name})`, content: auditStr });

        if (auditStr.trim() === 'PASS') {
          auditPassed = true;
          addLog({ type: 'success', content: 'Audit Passed. Ready for commit.' });
        } else {
          addLog({ type: 'error', content: 'Audit Failed. Routing back to Coder for correction.' });
          currentPlanOrFix = `Original Plan:\n${planStr}\n\nPrevious Code:\n${codeStr}\n\nAudit Failure:\n${auditStr}\n\nPlease fix the code based on the audit failure. Output ONLY raw executable code.`;
          attempts++;
        }
      }

      if (!auditPassed) {
        addLog({ type: 'error', content: 'Pipeline terminated: Max retries reached without passing audit.' });
      }

    } catch (err: any) {
      addLog({ type: 'error', content: `Pipeline Error: ${err.message}` });
    } finally {
      setIsRunning(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-zinc-950 font-mono text-sm max-w-5xl mx-auto w-full border-x border-zinc-900">
      {/* Header & Config */}
      <div className="p-4 border-b border-zinc-800 bg-black flex gap-4 items-end">
        <div className="flex-1 space-y-1">
          <label className="text-xs text-emerald-500 uppercase font-bold">Planner Model</label>
          <select value={plannerId} onChange={e => setPlannerId(e.target.value)} className="w-full bg-zinc-900 border border-zinc-800 rounded p-2 text-zinc-300 outline-none">
            {models.map(m => <option key={m.id} value={m.id}>{m.model_name} ({m.provider})</option>)}
          </select>
        </div>
        <div className="flex-1 space-y-1">
          <label className="text-xs text-indigo-500 uppercase font-bold">Coder Model</label>
          <select value={coderId} onChange={e => setCoderId(e.target.value)} className="w-full bg-zinc-900 border border-zinc-800 rounded p-2 text-zinc-300 outline-none">
            {models.map(m => <option key={m.id} value={m.id}>{m.model_name} ({m.provider})</option>)}
          </select>
        </div>
        <div className="flex-1 space-y-1">
          <label className="text-xs text-rose-500 uppercase font-bold">Auditor Model</label>
          <select value={auditorId} onChange={e => setAuditorId(e.target.value)} className="w-full bg-zinc-900 border border-zinc-800 rounded p-2 text-zinc-300 outline-none">
            {models.map(m => <option key={m.id} value={m.id}>{m.model_name} ({m.provider})</option>)}
          </select>
        </div>
        <button 
          onClick={handlePreload}
          disabled={isPreloading || isRunning}
          className="bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 rounded font-bold disabled:opacity-50 transition-colors h-[38px] flex items-center gap-2"
          title="Preload models into System RAM to prevent unloading between steps"
        >
          <Cpu size={16} /> Preload RAM
        </button>
      </div>

      {/* Terminal Output */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-4">
        {logs.length === 0 && (
          <div className="text-zinc-600 italic">Pipeline ready. Awaiting prompt...</div>
        )}
        {logs.map(log => (
          <div key={log.id} className="animate-in fade-in slide-in-from-bottom-2">
            {log.type === 'status' && <div className="text-blue-400">➜ {log.content}</div>}
            {log.type === 'success' && <div className="text-emerald-500 font-bold">✔ {log.content}</div>}
            {log.type === 'error' && <div className="text-rose-500 font-bold">✖ {log.content}</div>}
            {log.type === 'panel' && (
              <div className="mt-2 mb-4 border border-zinc-800 rounded bg-black overflow-hidden">
                <div className="bg-zinc-900 px-3 py-1 text-xs text-zinc-400 border-b border-zinc-800">{log.title}</div>
                <div className="p-3 text-zinc-300 whitespace-pre-wrap overflow-x-auto">{log.content}</div>
              </div>
            )}
          </div>
        ))}
        {isRunning && (
          <div className="flex gap-2 items-center text-zinc-500">
            <div className="w-2 h-4 bg-zinc-500 animate-pulse" /> Processing...
          </div>
        )}
      </div>

      {/* Input */}
      <div className="p-4 border-t border-zinc-800 bg-black">
        <div className="flex gap-2">
          <input 
            type="text"
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && runPipeline()}
            placeholder="e.g. Write a robust Python script to monitor system logs..."
            className="flex-1 bg-zinc-900 border border-zinc-800 rounded p-3 text-zinc-200 outline-none focus:border-zinc-600"
            disabled={isRunning}
          />
          <button 
            onClick={runPipeline}
            disabled={isRunning || !input.trim()}
            className="bg-zinc-200 text-black px-6 py-3 rounded font-bold hover:bg-white disabled:opacity-50 transition-colors"
          >
            Run
          </button>
        </div>
      </div>
    </div>
  );
};

export default function App() {
  const [view, setView] = useState('chat');
  const [threads, setThreads] = useState<Thread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [models, setModels] = useState<ModelConfig[]>([]);
  const [input, setInput] = useState('');
  const [isAutonomous, setIsAutonomous] = useState(true);
  const [isGenerating, setIsGenerating] = useState(false);
  const [selectedMessageForEditor, setSelectedMessageForEditor] = useState<Message | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  
  const scrollRef = useRef<HTMLDivElement>(null);
  const autoLoopRef = useRef<NodeJS.Timeout | null>(null);
  const messagesRef = useRef<Message[]>([]);
  const isAutonomousRef = useRef(true);

  // Sync refs
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    isAutonomousRef.current = isAutonomous;
  }, [isAutonomous]);

  useEffect(() => {
    fetchThreads();
    fetchModels();
  }, []);

  useEffect(() => {
    if (activeThreadId) {
      fetchMessages(activeThreadId);
    }
  }, [activeThreadId]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  // Autonomous Loop
  useEffect(() => {
    if (isAutonomous && activeThreadId) {
      startAutoLoop();
    } else {
      stopAutoLoop();
    }
    return () => stopAutoLoop();
  }, [isAutonomous, activeThreadId, models]);

  const startAutoLoop = () => {
    if (autoLoopRef.current) return;
    
    const tick = async () => {
      if (!isAutonomousRef.current || !activeThreadId) return;

      const enabledModels = models.filter(m => m.is_enabled && m.is_autonomous_enabled);
      if (enabledModels.length === 0) {
        // If no models are auto-enabled, check again in 10s
        autoLoopRef.current = setTimeout(tick, 10000);
        return;
      }

      // Pick a random model from auto-enabled ones
      const model = enabledModels[Math.floor(Math.random() * enabledModels.length)];
      
      try {
        const responseText = await generateAutonomousResponse(model, messagesRef.current);
        if (responseText && isAutonomousRef.current) {
          const newMessage: Message = {
            id: crypto.randomUUID(),
            thread_id: activeThreadId,
            sender_type: 'model',
            sender_id: model.model_name,
            content: responseText,
            timestamp: new Date().toISOString(),
            is_autonomous: true
          };
          await saveMessage(newMessage);
          setMessages(prev => [...prev, newMessage]);
        }
      } catch (err) {
        console.error("Auto loop error:", err);
      }

      // Schedule next tick based on model's interval
      if (isAutonomousRef.current) {
        autoLoopRef.current = setTimeout(tick, model.autonomous_interval_seconds * 1000);
      }
    };

    autoLoopRef.current = setTimeout(tick, 5000); // Start first one in 5s
  };

  const stopAutoLoop = () => {
    if (autoLoopRef.current) {
      clearTimeout(autoLoopRef.current);
      autoLoopRef.current = null;
    }
  };

  const fetchThreads = async () => {
    const res = await fetch('/api/threads');
    const data = await res.json();
    setThreads(data);
    if (data.length > 0 && !activeThreadId) {
      setActiveThreadId(data[0].id);
    }
  };

  const fetchModels = async () => {
    const res = await fetch('/api/models');
    const data = await res.json();
    setModels(data);
  };

  const fetchMessages = async (threadId: string) => {
    const res = await fetch(`/api/threads/${threadId}/messages`);
    const data = await res.json();
    setMessages(data);
  };

  const handleNewThread = async () => {
    const id = crypto.randomUUID();
    const title = `New Session ${new Date().toLocaleTimeString()}`;
    await fetch('/api/threads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, title })
    });
    fetchThreads();
    setActiveThreadId(id);
    setMessages([]);
  };

  const saveMessage = async (msg: Message) => {
    await fetch('/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(msg)
    });
  };

  const handleSend = async () => {
    if (!input.trim() || !activeThreadId || isGenerating) return;

    const userMsg: Message = {
      id: crypto.randomUUID(),
      thread_id: activeThreadId,
      sender_type: 'human',
      sender_id: 'user',
      content: input,
      timestamp: new Date().toISOString(),
      is_autonomous: false
    };

    setMessages(prev => [...prev, userMsg]);
    setInput('');
    await saveMessage(userMsg);

    // Trigger all enabled models
    setIsGenerating(true);
    const enabledModels = models.filter(m => m.is_enabled);
    
    try {
      await Promise.all(enabledModels.map(async (model) => {
        const responseText = await generateModelResponse(model, messages.concat(userMsg), userMsg.content);
        const modelMsg: Message = {
          id: crypto.randomUUID(),
          thread_id: activeThreadId,
          sender_type: 'model',
          sender_id: model.model_name,
          content: responseText,
          timestamp: new Date().toISOString(),
          is_autonomous: false
        };
        await saveMessage(modelMsg);
        setMessages(prev => [...prev, modelMsg]);
      }));
    } catch (err) {
      console.error("Generation error:", err);
    } finally {
      setIsGenerating(false);
    }
  };

  const updateModel = async (updated: ModelConfig) => {
    await fetch(`/api/models/${updated.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updated)
    });
    fetchModels();
  };

  const addModel = async (newModel: Omit<ModelConfig, 'id'>) => {
    const id = crypto.randomUUID();
    await fetch('/api/models', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, ...newModel })
    });
    fetchModels();
  };

  const deleteModel = async (id: string) => {
    if (!window.confirm("Are you sure you want to delete this model configuration? This action cannot be undone.")) {
      return;
    }
    await fetch(`/api/models/${id}`, { method: 'DELETE' });
    fetchModels();
  };

  const exportModels = () => {
    const data = JSON.stringify(models, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `llm_hub_models_${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const importModels = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const imported = JSON.parse(event.target?.result as string);
        if (!Array.isArray(imported)) throw new Error("Invalid format: Expected an array of models.");
        
        for (const model of imported) {
          // Robustness: ensure ID or generate a new one
          const id = model.id || crypto.randomUUID();
          await fetch('/api/models', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...model, id })
          });
        }
        fetchModels();
        alert("Models imported successfully!");
      } catch (err: any) {
        alert(`Failed to import: ${err.message}`);
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="flex h-screen bg-black text-zinc-200 font-sans overflow-hidden">
      <Sidebar 
        threads={threads} 
        activeThreadId={activeThreadId} 
        onSelectThread={setActiveThreadId}
        onNewThread={handleNewThread}
        view={view}
        setView={setView}
        isAutonomous={isAutonomous}
        onToggleAutonomous={() => setIsAutonomous(!isAutonomous)}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
      />

      <main className="flex-1 flex flex-col relative overflow-hidden">
        {view === 'chat' && (
          <>
            {/* Header */}
            <header className="h-16 border-b border-zinc-800 flex items-center justify-between px-6 shrink-0 bg-black/50 backdrop-blur-md z-10">
              <div className="flex items-center gap-4">
                <h2 className="font-display font-bold text-lg text-white">
                  {threads.find(t => t.id === activeThreadId)?.title || 'Select Thread'}
                </h2>
                <div className="flex -space-x-2">
                  {models.filter(m => m.is_enabled).map(m => (
                    <div key={m.id} className="w-6 h-6 rounded-full bg-zinc-800 border-2 border-black flex items-center justify-center" title={m.model_name}>
                      <Cpu size={12} className="text-emerald-500" />
                    </div>
                  ))}
                </div>
              </div>
            </header>

            {/* Messages */}
            <div ref={scrollRef} className="flex-1 overflow-y-auto scroll-smooth">
              <div className="max-w-4xl mx-auto py-8">
                {messages.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-64 text-zinc-600 space-y-4">
                    <History size={48} strokeWidth={1} />
                    <p className="text-sm">No messages yet. Start the conversation.</p>
                  </div>
                ) : (
                  messages.map(msg => <ChatBubble key={msg.id} message={msg} />)
                )}
                {isGenerating && (
                  <div className="p-4 flex gap-4 animate-pulse">
                    <div className="w-8 h-8 bg-zinc-800 rounded shrink-0" />
                    <div className="space-y-2 flex-1">
                      <div className="h-2 bg-zinc-800 rounded w-24" />
                      <div className="h-3 bg-zinc-800 rounded w-full" />
                      <div className="h-3 bg-zinc-800 rounded w-3/4" />
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Input */}
            <div className="p-6 border-t border-zinc-800 bg-black/50 backdrop-blur-md">
              <div className="max-w-4xl mx-auto relative">
                <textarea
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSend();
                    }
                  }}
                  placeholder="Message all active models..."
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-2xl pl-4 pr-14 py-4 text-zinc-200 placeholder-zinc-600 focus:border-emerald-500 outline-none resize-none min-h-[60px] max-h-[200px]"
                  rows={1}
                />
                <button 
                  onClick={handleSend}
                  disabled={!input.trim() || isGenerating}
                  className="absolute right-3 bottom-3 p-2 rounded-xl bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-50 disabled:hover:bg-emerald-600 transition-all"
                >
                  <Send size={20} />
                </button>
              </div>
              <p className="text-[10px] text-center text-zinc-600 mt-3 uppercase tracking-widest">
                Broadcasting to {models.filter(m => m.is_enabled).length} models
              </p>
            </div>
          </>
        )}

        {view === 'settings' && (
          <ModelConfigPanel 
            models={models} 
            onUpdate={updateModel} 
            onAdd={addModel} 
            onDelete={deleteModel} 
            onExport={exportModels}
            onImport={importModels}
          />
        )}
        {view === 'pipeline' && <PipelineConsole models={models} />}
        {view === 'pool' && (
          selectedMessageForEditor ? (
            <DatasetEditor 
              message={selectedMessageForEditor} 
              onBack={() => setSelectedMessageForEditor(null)} 
            />
          ) : (
            <PoolExplorer 
              models={models} 
              onEdit={(msg) => setSelectedMessageForEditor(msg)} 
            />
          )
        )}
      </main>
    </div>
  );
}
