import { useCallback, useEffect, useState } from "react";
import {
  Database,
  Download,
  RefreshCw,
  RotateCcw,
  Search,
  Table2,
} from "lucide-react";
import { apiRequest, ApiError, getAccessToken } from "../../lib/api";
import { useToast } from "../../context/ToastContext";
import { audioEngine } from "../../lib/audioEngine";

interface ColumnMeta {
  name: string;
  type: string;
  primary_key: boolean;
  nullable: boolean;
  redacted: boolean;
}

interface TableSummary {
  name: string;
  row_count: number;
  columns: ColumnMeta[];
}

interface TablesResponse {
  tables: TableSummary[];
  total_tables: number;
  total_rows: number;
  server_now: string;
}

interface TableRowsResponse {
  table: string;
  columns: ColumnMeta[];
  rows: Record<string, unknown>[];
  total: number;
  limit: number;
  offset: number;
  server_now: string;
}

export function DatabaseExplorer({ onDataReset }: { onDataReset?: () => void }) {
  const { pushToast } = useToast();
  const [tables, setTables] = useState<TableSummary[]>([]);
  const [totalRows, setTotalRows] = useState(0);
  const [activeTable, setActiveTable] = useState<string>("lots");
  const [tableData, setTableData] = useState<TableRowsResponse | null>(null);
  const [search, setSearch] = useState("");
  const [showSchema, setShowSchema] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resetting, setResetting] = useState(false);

  const loadTables = useCallback(async () => {
    try {
      const res = await apiRequest<TablesResponse>("/api/admin/db/tables");
      setTables(res.tables);
      setTotalRows(res.total_rows);
      if (res.tables.length > 0 && !res.tables.some((t) => t.name === activeTable)) {
        setActiveTable(res.tables[0].name);
      }
    } catch (err) {
      pushToast({
        tone: "danger",
        title: "Database explorer error",
        message: err instanceof ApiError ? err.message : undefined,
      });
    }
  }, [activeTable, pushToast]);

  const loadRows = useCallback(async () => {
    if (!activeTable) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({ limit: "50", offset: "0" });
      if (search.trim()) qs.set("search", search.trim());
      const res = await apiRequest<TableRowsResponse>(
        `/api/admin/db/tables/${encodeURIComponent(activeTable)}?${qs.toString()}`,
      );
      setTableData(res);
    } catch {
      pushToast({ tone: "danger", title: `Could not query table '${activeTable}'` });
    } finally {
      setLoading(false);
    }
  }, [activeTable, search, pushToast]);

  useEffect(() => {
    loadTables();
  }, [loadTables]);

  useEffect(() => {
    loadRows();
  }, [loadRows]);

  const handleExport = async (format: "csv" | "json") => {
    audioEngine.click();
    try {
      const token = getAccessToken();
      const resp = await fetch(
        `/api/admin/db/export/${encodeURIComponent(activeTable)}?format=${format}`,
        {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          credentials: "include",
        },
      );
      if (!resp.ok) throw new Error("Export failed");
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `luxeauctions_${activeTable}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
      pushToast({ tone: "gold", title: `Exported ${activeTable}.${format}` });
    } catch {
      pushToast({ tone: "danger", title: "Export failed" });
    }
  };

  const handleResetSeed = async () => {
    audioEngine.click();
    if (!window.confirm("Reset database and regenerate all 12 demo luxury lots with fresh timers?")) {
      return;
    }
    setResetting(true);
    try {
      await apiRequest("/api/admin/db/reset-seed", { method: "POST" });
      audioEngine.bidChime(true);
      pushToast({ tone: "gold", title: "Demo Database Reset", message: "Fresh timers and seed rows generated." });
      await loadTables();
      await loadRows();
      if (onDataReset) onDataReset();
    } catch (err) {
      pushToast({ tone: "danger", title: "Reset failed", message: err instanceof ApiError ? err.message : undefined });
    } finally {
      setResetting(false);
    }
  };

  const formatCell = (val: unknown): string => {
    if (val === null || val === undefined) return "NULL";
    if (typeof val === "object") return JSON.stringify(val);
    const s = String(val);
    return s.length > 72 ? s.slice(0, 71) + "…" : s;
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Sidebar: All Database Tables */}
      <div className="lg:col-span-3 space-y-2">
        <div className="flex items-center justify-between px-2 pb-2 border-b border-[var(--border-subtle)]">
          <span className="editorial-label text-[var(--accent-gold-ink)] inline-flex items-center gap-1.5">
            <Database className="w-3.5 h-3.5" /> Tables ({tables.length})
          </span>
          <span className="font-mono text-[10px] text-[var(--text-muted)]">{totalRows} rows</span>
        </div>

        <div className="space-y-1 max-h-[52vh] overflow-y-auto pr-1">
          {tables.map((t) => {
            const active = t.name === activeTable;
            return (
              <button
                key={t.name}
                type="button"
                onClick={() => {
                  audioEngine.click();
                  setActiveTable(t.name);
                  setSearch("");
                }}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-sm text-xs transition-colors border ${
                  active
                    ? "bg-[var(--accent-bordeaux)] border-[var(--accent-gold)]/60 text-[#F6F2EB]"
                    : "border-transparent hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)]"
                }`}
              >
                <span className="font-mono truncate inline-flex items-center gap-2">
                  <Table2 className={`w-3.5 h-3.5 shrink-0 ${active ? "text-[#DFC89B]" : "text-[var(--accent-gold)]"}`} />
                  {t.name}
                </span>
                <span className={`font-mono text-[10.5px] px-1.5 py-0.5 rounded ${active ? "bg-black/25 text-[#DFC89B]" : "bg-[var(--bg-subtle)] text-[var(--accent-gold-ink)]"}`}>
                  {t.row_count}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          disabled={resetting}
          onClick={handleResetSeed}
          className="w-full mt-3 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-sm border border-[var(--border-gold)] text-[var(--accent-gold-ink)] hover:bg-[var(--bg-subtle)] text-[10.5px] uppercase tracking-[0.14em] disabled:opacity-50"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          {resetting ? "Resetting…" : "Reset Demo Data"}
        </button>
      </div>

      {/* Main Viewer */}
      <div className="lg:col-span-9 space-y-3.5 min-w-0">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search rows in ${activeTable}…`}
              className="w-full pl-9 pr-3 py-2 rounded-full editorial-input text-xs font-mono"
            />
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => {
                audioEngine.click();
                setShowSchema((v) => !v);
              }}
              className={`px-3 py-1.5 rounded-full text-[10.5px] uppercase tracking-wider border ${
                showSchema
                  ? "bg-[var(--accent-bordeaux)] border-[var(--accent-gold)]/60 text-[#F6F2EB]"
                  : "border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-gold)]"
              }`}
            >
              Schema
            </button>
            <button
              type="button"
              onClick={() => {
                audioEngine.click();
                loadTables();
                loadRows();
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[var(--border-subtle)] hover:border-[var(--border-gold)] text-[10.5px] uppercase tracking-wider"
            >
              <RefreshCw className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => handleExport("csv")}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[var(--border-gold)] text-[var(--accent-gold-ink)] hover:bg-[var(--bg-subtle)] text-[10.5px] uppercase tracking-wider"
            >
              <Download className="w-3 h-3" /> CSV
            </button>
            <button
              type="button"
              onClick={() => handleExport("json")}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[var(--border-gold)] text-[var(--accent-gold-ink)] hover:bg-[var(--bg-subtle)] text-[10.5px] uppercase tracking-wider"
            >
              <Download className="w-3 h-3" /> JSON
            </button>
          </div>
        </div>

        {/* Schema Drawer */}
        {showSchema && tableData && (
          <div className="rounded-sm border border-[var(--border-gold)] bg-[var(--bg-elevated)] overflow-x-auto">
            <table className="w-full text-left text-[11px] font-mono">
              <thead className="border-b border-[var(--border-subtle)] text-[var(--accent-gold-ink)]">
                <tr>
                  <th className="py-2 px-3">Column</th>
                  <th className="py-2 px-3">Type</th>
                  <th className="py-2 px-3">Key</th>
                  <th className="py-2 px-3">Nullable</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {tableData.columns.map((c) => (
                  <tr key={c.name}>
                    <td className="py-1.5 px-3 text-[var(--text-primary)]">
                      {c.name}
                      {c.redacted && (
                        <span className="ml-2 text-[9px] px-1.5 py-0.5 rounded bg-[var(--accent-bordeaux)] text-[#DFC89B]">
                          MASKED
                        </span>
                      )}
                    </td>
                    <td className="py-1.5 px-3 text-[var(--text-secondary)]">{c.type}</td>
                    <td className="py-1.5 px-3 text-[var(--accent-gold-ink)]">{c.primary_key ? "PK" : ""}</td>
                    <td className="py-1.5 px-3 text-[var(--text-muted)]">{c.nullable ? "YES" : "NO"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Live Data Table */}
        <div className="rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-elevated)] overflow-x-auto max-h-[54vh]">
          <table className="w-full text-left text-[11px] font-mono whitespace-nowrap">
            <thead className="sticky top-0 bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-[var(--accent-gold-ink)] z-10">
              <tr>
                {tableData?.columns.map((c) => (
                  <th key={c.name} className="py-2.5 px-3 uppercase tracking-wider text-[10px]">
                    {c.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {!tableData || tableData.rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={tableData?.columns.length || 1}
                    className="py-10 text-center text-[var(--text-muted)] font-sans text-xs"
                  >
                    {loading ? "Querying database…" : "No matching rows in this table."}
                  </td>
                </tr>
              ) : (
                tableData.rows.map((row, idx) => (
                  <tr key={String(row.id || idx)} className="hover:bg-[var(--bg-subtle)]">
                    {tableData.columns.map((c) => (
                      <td
                        key={c.name}
                        title={row[c.name] == null ? "NULL" : String(row[c.name])}
                        className={`py-2 px-3 max-w-[260px] truncate ${
                          row[c.name] == null
                            ? "text-[var(--text-muted)] italic"
                            : c.redacted
                              ? "text-[var(--accent-gold-ink)]"
                              : "text-[var(--text-secondary)]"
                        }`}
                      >
                        {formatCell(row[c.name])}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between text-[10.5px] font-mono text-[var(--text-muted)] px-1">
          <span>
            Showing {tableData?.rows.length ?? 0} of {tableData?.total ?? 0} rows in{" "}
            <strong className="text-[var(--accent-gold-ink)]">{activeTable}</strong>
          </span>
          <span>Sensitive hashes automatically masked</span>
        </div>
      </div>
    </div>
  );
}
