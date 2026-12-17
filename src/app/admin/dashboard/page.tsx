"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { fetchDocBlob, readQrFromBlob, type DocScan } from "@/lib/qr-reader";
import { splitPdfPages } from "@/lib/pdf-split";
import EstoqueDocumentos from "@/components/admin/EstoqueDocumentos";

async function splitIfMultiPage(doc: { id: string; file_name: string }, blob: Blob): Promise<number> {
  const pages = await splitPdfPages(new File([blob], doc.file_name, { type: "application/pdf" }));
  if (pages.length <= 1) return 0;

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const safe = page.name.replace(/\.pdf$/i, "").normalize("NFD").replace(/[̀-ͯ]/g, "")
      .replace(/[^a-zA-Z0-9]/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "") || "doc";
    const path = `${Date.now()}_${i}_${safe}.pdf`;
    const { error: upErr } = await supabase.storage.from("documents").upload(path, page);
    if (upErr) throw new Error(upErr.message);
    const { data: urlData } = supabase.storage.from("documents").getPublicUrl(path);
    const { error: insErr } = await supabase.from("documents").insert({
      file_name: page.name,
      file_path: path,
      file_url: urlData.publicUrl,
      file_type: "application/pdf",
      status: "pending_review",
    });
    if (insErr) throw new Error(insErr.message);
  }
  // Original fica guardado (não apagado), só sai da fila.
  await supabase.from("documents").update({ status: "rejected", doc_category: "dividido" }).eq("id", doc.id);
  return pages.length;
}

const CONCURRENCY = 6;

interface ScanStats {
  cnh_digital: number;
  rg_digital: number;
  outro: number;
  pending_scan: number;
}

export default function DashboardPage() {
  const [versao, setVersao] = useState(0);
  const [scan, setScan] = useState<ScanStats>({ cnh_digital: 0, rg_digital: 0, outro: 0, pending_scan: 0 });
  const [scanning, setScanning] = useState(false);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const abortRef = useRef(false);
  const [progress, setProgress] = useState<{ current: number; total: number; lastFile: string; lastCategory: string } | null>(null);
  useEffect(() => {
    loadScanStats();
  }, []);

  async function loadScanStats() {
    try {
      const r = await fetch("/api/scanner/qr-cnh", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "stats" }),
      });
      if (r.ok) setScan(await r.json());
    } catch { /* */ }
  }

  async function handleScanAll() {
    setScanning(true);
    setPaused(false);
    pausedRef.current = false;
    abortRef.current = false;

    let total = scan.pending_scan;
    let scanned = 0;
    const tried = new Set<string>();

    setProgress({ current: 0, total, lastFile: "", lastCategory: "" });

    const report = (file: string, label: string) =>
      setProgress({ current: scanned, total, lastFile: file, lastCategory: label });

    async function processOne(doc: { id: string; file_name: string; file_type: string }) {
      try {
        const blob = await fetchDocBlob(doc.id);
        if (doc.file_type === "application/pdf") {
          const parts = await splitIfMultiPage(doc, blob);
          if (parts > 0) {
            scanned++;
            total += parts;
            setScan((prev) => ({ ...prev, pending_scan: prev.pending_scan - 1 + parts }));
            report(doc.file_name, `Dividido em ${parts}`);
            return;
          }
        }
        const res: DocScan = await readQrFromBlob(blob, doc.file_type);
        const b = await api({ action: "save", docId: doc.id, qr: res.qr, text: res.text });
        const cat = b.category as keyof ScanStats;
        scanned++;
        setScan((prev) => ({ ...prev, [cat]: prev[cat] + 1, pending_scan: Math.max(0, prev.pending_scan - 1) }));
        report(doc.file_name, cat === "cnh_digital" ? "CNH Digital" : cat === "rg_digital" ? "RG Digital" : "Outro");
      } catch {
        scanned++;
        report(doc.file_name, "erro");
      }
    }

    try {
      // Rodadas: cada rodada pega a fila atual; partes de PDFs divididos entram na rodada seguinte.
      while (!abortRef.current) {
        const { docs } = await api({ action: "pending" });
        const queue = (docs as { id: string; file_name: string; file_type: string }[]).filter((d) => !tried.has(d.id));
        if (queue.length === 0) break;
        queue.forEach((d) => tried.add(d.id));

        let i = 0;
        const worker = async () => {
          while (i < queue.length && !abortRef.current) {
            while (pausedRef.current && !abortRef.current) await new Promise((r) => setTimeout(r, 300));
            if (abortRef.current) return;
            await processOne(queue[i++]);
          }
        };
        await Promise.all(Array.from({ length: CONCURRENCY }, worker));
      }
    } catch (err) {
      setProgress((prev) => prev ? { ...prev, lastFile: `Erro: ${err instanceof Error ? err.message : "falha"}`, lastCategory: "erro" } : null);
    }

    setScanning(false);
    setPaused(false);
    loadScanStats();
    setVersao((v) => v + 1);
  }

  async function api(payload: Record<string, unknown>) {
    const r = await fetch("/api/scanner/qr-cnh", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const b = await r.json();
    if (!r.ok) throw new Error(b.error || "falha");
    return b;
  }

  async function handleResetOutros() {
    if (!confirm(`Re-escanear os ${scan.outro} docs marcados como Outros?`)) return;
    await api({ action: "reset" });
    setProgress(null);
    await loadScanStats();
    setVersao((v) => v + 1);
  }

  function handlePause() {
    pausedRef.current = !pausedRef.current;
    setPaused(pausedRef.current);
  }

  function handleStop() {
    abortRef.current = true;
    pausedRef.current = false;
    setPaused(false);
  }

  const pct = progress ? Math.min(100, Math.round((progress.current / Math.max(progress.total, 1)) * 100)) : 0;

  return (
    <div className="space-y-6 animate-fade-in">
      <EstoqueDocumentos versao={versao} />

      {/* Scanner */}
      <div className="glass-static rounded-lg p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-[17px] font-bold text-text-primary flex items-center gap-2" style={{ fontFamily: "var(--font-heading)" }}>
              <svg className="w-5 h-5 text-primary" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={1.8}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h4.01M16 20h4M4 12h4m12 0h.01M5 8h2a1 1 0 001-1V5a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1zm12 0h2a1 1 0 001-1V5a1 1 0 00-1-1h-2a1 1 0 00-1 1v2a1 1 0 001 1zM5 20h2a1 1 0 001-1v-2a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1z" />
              </svg>
              Scanner de Documentos
            </h2>
            <p className="text-text-tertiary text-xs mt-1 leading-relaxed max-w-xl">
              Escaneia o QR code dos PDFs pra separar automaticamente: <strong className="text-success">CNH Digital</strong>, <strong className="text-primary">RG Digital</strong> e <strong className="text-text-secondary">Outros</strong>. O moderador não precisa mais separar manualmente.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {scanning && (
              <>
                <button onClick={handlePause} className="px-3 py-2 rounded-lg text-xs font-medium border border-surface-border bg-surface-1 text-text-secondary hover:bg-surface-2 transition-colors">
                  {paused ? "Continuar" : "Pausar"}
                </button>
                <button onClick={handleStop} className="px-3 py-2 rounded-lg text-xs font-medium border border-danger/30 bg-danger-muted text-danger hover:bg-danger/20 transition-colors">
                  Parar
                </button>
              </>
            )}
            {!scanning && (
              <button onClick={handleScanAll} disabled={scan.pending_scan === 0} className="btn-primary">
                {scan.pending_scan > 0 ? `Escanear ${scan.pending_scan} docs` : "Tudo escaneado"}
              </button>
            )}
          </div>
        </div>

        {/* Progress bar */}
        {scanning && progress && (
          <div className="mt-4 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-text-secondary font-medium">
                {paused ? "Pausado" : "Escaneando"} — {progress.current} de {progress.total}
              </span>
              <span className="text-text-disabled font-mono">{pct}%</span>
            </div>
            <div className="w-full h-2 bg-surface-0 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${paused ? "bg-warning" : "bg-primary"}`}
                style={{ width: `${pct}%` }}
              />
            </div>
            {progress.lastFile && (
              <div className="flex items-center gap-2 text-[11px]">
                <span className={`inline-block w-2 h-2 rounded-full ${
                  progress.lastCategory === "CNH Digital" ? "bg-success" :
                  progress.lastCategory === "RG Digital" ? "bg-primary" :
                  progress.lastCategory === "erro" ? "bg-danger" : "bg-text-disabled"
                }`} />
                <span className="text-text-tertiary truncate">{progress.lastFile}</span>
                <span className="text-text-disabled">→</span>
                <span className={`font-medium ${
                  progress.lastCategory === "CNH Digital" ? "text-success" :
                  progress.lastCategory === "RG Digital" ? "text-primary" :
                  progress.lastCategory === "erro" ? "text-danger" : "text-text-secondary"
                }`}>{progress.lastCategory}</span>
              </div>
            )}
          </div>
        )}

        {/* Finished message */}
        {!scanning && progress && progress.current > 0 && (
          <p className="mt-3 text-xs font-medium text-success">
            Pronto! {progress.current} docs escaneados.
          </p>
        )}

        {!scanning && scan.outro > 0 && (
          <button onClick={handleResetOutros} className="mt-4 text-xs text-text-tertiary hover:text-primary underline underline-offset-2">
            Re-escanear os {scan.outro} docs em Outros
          </button>
        )}
      </div>
    </div>
  );
}
