import React, { useState, useEffect } from "react";
import {
  Search,
  Download,
  Edit3,
  CheckCircle2,
  XCircle,
  Clock,
  Sparkles,
  Award,
  Loader2,
} from "lucide-react";
import { ModelConfig, PoolMessage, PoolStats } from "../types";
import { downloadBlobFromUrl } from "../services/gemini";

interface PoolExplorerProps {
  models: ModelConfig[];
  onEdit: (msg: PoolMessage) => void;
  onNotify: (msg: string, tone?: "info" | "success" | "error") => void;
}

export const PoolExplorer: React.FC<PoolExplorerProps> = ({
  models,
  onEdit,
  onNotify,
}) => {
  const [results, setResults] = useState<PoolMessage[]>([]);
  const [stats, setStats] = useState<PoolStats | null>(null);
  const [keyword, setKeyword] = useState("");
  const [searchMode, setSearchMode] = useState<"keyword" | "semantic">("keyword");
  const [selectedModel, setSelectedModel] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [exportFormat, setExportFormat] = useState<"jsonl" | "openai" | "alpaca" | "csv">("jsonl");
  const [loading, setLoading] = useState(false);

  const fetchStats = async () => {
    try {
      const res = await fetch("/api/pool/stats");
      if (res.ok) setStats(await res.json());
    } catch {
      // ignore
    }
  };

  const runSearch = async () => {
    setLoading(true);
    try {
      if (searchMode === "semantic" && keyword.trim()) {
        const res = await fetch("/api/pool/semantic-search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            query: keyword.trim(),
            model_id: selectedModel || undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Semantic search failed");
        setResults(data);
      } else {
        const params = new URLSearchParams();
        if (keyword.trim()) params.set("keyword", keyword.trim());
        if (selectedModel) params.set("model_id", selectedModel);
        if (statusFilter !== "all") params.set("status", statusFilter);
        const res = await fetch(`/api/pool?${params.toString()}`);
        const data = await res.json();
        setResults(data);
      }
    } catch (err: any) {
      onNotify(err?.message || "Pool query failed.", "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStats();
    runSearch();
  }, [statusFilter, selectedModel]);

  const handleExport = async () => {
    const extMap = {
      jsonl: "dataset_gemini.jsonl",
      openai: "dataset_openai_chat.jsonl",
      alpaca: "dataset_alpaca.json",
      csv: "dataset.csv",
    };
    try {
      await downloadBlobFromUrl(
        `/api/fine-tuning/export?format=${exportFormat}`,
        extMap[exportFormat]
      );
      onNotify(`Exported approved dataset (${extMap[exportFormat]}).`, "success");
    } catch (err: any) {
      onNotify(err?.message || "Export failed.", "error");
    }
  };

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="max-w-6xl mx-auto p-6 lg:p-8 space-y-6">
        {/* Header */}
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
              Pool Explorer & Dataset Studio
            </h2>
            <p className="text-sm text-slate-500 mt-1">
              Search conversations by keyword or vector similarity, inspect model win rates, and curate fine-tuning datasets.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <select
              value={exportFormat}
              onChange={(e) => setExportFormat(e.target.value as any)}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-700 dark:text-slate-200 outline-none"
            >
              <option value="jsonl">Gemini JSONL</option>
              <option value="openai">OpenAI Chat JSONL</option>
              <option value="alpaca">Alpaca JSON</option>
              <option value="csv">CSV</option>
            </select>
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download size={14} /> Export Approved
            </button>
          </div>
        </header>

        {/* Flat Metric Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-[#0D1016] divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
          <div className="p-4">
            <div className="text-xs text-slate-500">Total Pool Messages</div>
            <div className="mt-1 text-2xl font-display font-bold text-slate-900 dark:text-white tabular-nums">
              {stats?.total_messages ?? 0}
            </div>
          </div>
          <div className="p-4">
            <div className="text-xs text-slate-500">Curated Dataset Pairs</div>
            <div className="mt-1 text-2xl font-display font-bold text-slate-900 dark:text-white tabular-nums">
              {stats?.curated_entries ?? 0}
            </div>
          </div>
          <div className="p-4">
            <div className="text-xs text-slate-500">Approved for Export</div>
            <div className="mt-1 text-2xl font-display font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
              {stats?.approved_entries ?? 0}
            </div>
          </div>
          <div className="p-4">
            <div className="text-xs text-slate-500">Avg Quality Score</div>
            <div className="mt-1 text-2xl font-display font-bold text-slate-900 dark:text-white tabular-nums">
              {stats?.avg_quality ? `${stats.avg_quality} / 5` : "—"}
            </div>
          </div>
        </div>

        {/* Model Leaderboard Strip (only shown when models have responses) */}
        {stats && stats.leaderboard.length > 0 && (
          <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-[#0D1016] p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-display font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <Award size={14} className="text-emerald-500" />
                Model Performance & Selection Leaderboard
              </h3>
              <span className="text-xs text-slate-500">Based on user votes & measured latency</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {stats.leaderboard.slice(0, 4).map((entry) => (
                <div
                  key={entry.sender_id}
                  className="px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-[#11151D] border border-slate-200/70 dark:border-slate-800/70"
                >
                  <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                    {entry.sender_id}
                  </div>
                  <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums flex items-center gap-2">
                    <span className="text-emerald-600 dark:text-emerald-400">
                      {entry.wins} wins
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{entry.responses} msgs</span>
                    {entry.avg_latency_ms > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{(entry.avg_latency_ms / 1000).toFixed(1)}s</span>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Search & Filters */}
        <div className="flex flex-col lg:flex-row gap-3">
          <div className="flex items-center p-0.5 rounded-lg bg-slate-200/60 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shrink-0">
            <button
              type="button"
              onClick={() => setSearchMode("keyword")}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                searchMode === "keyword"
                  ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs"
                  : "text-slate-600 dark:text-slate-400"
              }`}
            >
              Keyword
            </button>
            <button
              type="button"
              onClick={() => setSearchMode("semantic")}
              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                searchMode === "semantic"
                  ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs"
                  : "text-slate-600 dark:text-slate-400"
              }`}
            >
              <Sparkles size={12} /> Semantic Vector
            </button>
          </div>

          <div className="flex-1 relative">
            <Search
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              size={15}
            />
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && runSearch()}
              placeholder={
                searchMode === "semantic"
                  ? "Search by meaning or concept (powered by Gemini embeddings)..."
                  : "Filter pool messages by keyword..."
              }
              className="w-full bg-white dark:bg-[#0D1016] border border-slate-200 dark:border-slate-800 rounded-lg pl-9 pr-4 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder-slate-400 outline-none focus:border-emerald-500"
            />
          </div>

          <select
            value={selectedModel}
            onChange={(e) => setSelectedModel(e.target.value)}
            className="bg-white dark:bg-[#0D1016] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-700 dark:text-slate-200 outline-none"
          >
            <option value="">All Participants</option>
            <option value="user">User</option>
            {models.map((m) => (
              <option key={m.id} value={m.display_name}>
                {m.display_name}
              </option>
            ))}
          </select>

          {searchMode === "keyword" && (
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="bg-white dark:bg-[#0D1016] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-700 dark:text-slate-200 outline-none"
            >
              <option value="all">All Statuses</option>
              <option value="approved">Approved</option>
              <option value="pending">Pending</option>
              <option value="rejected">Rejected</option>
              <option value="uncurated">Uncurated</option>
            </select>
          )}

          <button
            type="button"
            onClick={runSearch}
            disabled={loading}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 disabled:opacity-50 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
          >
            {loading && <Loader2 size={13} className="animate-spin" />}
            Search
          </button>
        </div>

        {/* High-Density Data Table */}
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-[#0D1016] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead className="bg-slate-50 dark:bg-[#11151D] text-slate-500 text-xs font-medium border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-3">Participant</th>
                  <th className="px-4 py-3">Message Content</th>
                  <th className="px-4 py-3">Curation</th>
                  {searchMode === "semantic" && (
                    <th className="px-4 py-3 text-right">Match</th>
                  )}
                  <th className="px-4 py-3 text-right">Timestamp</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
                {results.length === 0 ? (
                  <tr>
                    <td
                      colSpan={searchMode === "semantic" ? 6 : 5}
                      className="px-4 py-12 text-center text-sm text-slate-500"
                    >
                      {loading
                        ? "Searching conversation pool..."
                        : "No matching messages found. Start a chat thread to populate the shared pool."}
                    </td>
                  </tr>
                ) : (
                  results.map((msg) => (
                    <tr
                      key={msg.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30 transition-colors"
                    >
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`text-xs font-medium ${
                            msg.sender_type === "human"
                              ? "text-slate-600 dark:text-slate-400"
                              : "text-slate-900 dark:text-white"
                          }`}
                        >
                          {msg.sender_type === "human" ? "You" : msg.sender_id}
                        </span>
                      </td>
                      <td className="px-4 py-3 max-w-md">
                        <p className="text-xs text-slate-600 dark:text-slate-300 truncate">
                          {msg.content}
                        </p>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-xs">
                        {msg.approval_status === "approved" ? (
                          <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                            <CheckCircle2 size={13} /> Approved
                            {msg.quality_score ? ` · ${msg.quality_score}/5` : ""}
                          </span>
                        ) : msg.approval_status === "rejected" ? (
                          <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400">
                            <XCircle size={13} /> Rejected
                          </span>
                        ) : msg.approval_status === "pending" ? (
                          <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                            <Clock size={13} /> Pending
                          </span>
                        ) : (
                          <span className="text-slate-400 dark:text-slate-600">Uncurated</span>
                        )}
                      </td>
                      {searchMode === "semantic" && (
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                          {msg.similarity !== undefined
                            ? `${Math.round(msg.similarity * 100)}%`
                            : "—"}
                        </td>
                      )}
                      <td className="px-4 py-3 text-right text-slate-500 font-mono text-xs tabular-nums whitespace-nowrap">
                        {new Date(msg.timestamp).toLocaleString([], {
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onEdit(msg)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          <Edit3 size={13} /> Curate
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
