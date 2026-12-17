"use client";

import { useEffect, useState, useCallback } from "react";
import { supabase } from "@/lib/supabase";
import DocumentCard from "@/components/DocumentCard";
import AppShell, { type ShellTab } from "@/components/AppShell";
import { FiCheckSquare, FiSend, FiGlobe, FiTool, FiUsers, FiInbox, FiPlus, FiTrash2, FiTag, FiShield, FiMessageSquare } from "react-icons/fi";
import ProxyPanel from "@/components/proxy/ProxyPanel";
import EmptyState from "@/components/EmptyState";
import SitesPanel from "@/components/SitesPanel";
import FerramentasPanel from "@/components/ia/FerramentasPanel";
import EquipePanel from "@/components/equipe/EquipePanel";
import SugestaoPanel from "@/components/moderador/SugestaoPanel";

interface QueueDoc {
  id: string;
  file_type: string | null;
  file_name?: string | null;
}

interface OperatorRow {
  id: string;
  name: string;
  code: string;
  in_hands: number;
  downloaded: number;
}

type Tab = "revisar" | "distribuir" | "sites" | "ferramentas" | "equipe" | "proxies" | "sugestao";

interface WorkspaceProps {
  /** Moderador dono da área (no admin: o moderador escolhido). */
  viewer: { id: string; name: string };
  /** true = dentro do painel do admin (sem a casca própria do moderador). */
  embutido?: boolean;
  onLogout?: () => void;
}

// Toda a área do moderador (Revisar, Distribuir, Sites, Ferramentas, Proxies,
// Equipe). Usada em /moderador e, embutida, na aba Moderador do admin.
export default function ModeradorWorkspace({ viewer, embutido = false, onLogout }: WorkspaceProps) {
  const session = viewer;
  const [tab, setTab] = useState<Tab>("revisar");
  const [acessos, setAcessos] = useState<Record<string, boolean> | null>(null);

  // Revisar
  const [doc, setDoc] = useState<QueueDoc | null>(null);
  const [pending, setPending] = useState(0);
  const [loadingDoc, setLoadingDoc] = useState(true);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: "success" | "danger"; text: string } | null>(null);
  const [doneCount, setDoneCount] = useState({ approved: 0, rejected: 0 });

  // Distribuir
  const [operators, setOperators] = useState<OperatorRow[]>([]);
  const [stock, setStock] = useState(0);
  const [loadingOps, setLoadingOps] = useState(false);
  const [assignTarget, setAssignTarget] = useState<string | null>(null);
  const [assignAmount, setAssignAmount] = useState("");
  const [assigning, setAssigning] = useState(false);
  const [assignMsg, setAssignMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Tipos de CNPJ
  interface CnpjType { id: string; name: string; }
  interface CnpjOperator { id: string; name: string; cnpj_type_id: string | null; }
  const [cnpjTypes, setCnpjTypes] = useState<CnpjType[]>([]);
  const [cnpjOperators, setCnpjOperators] = useState<CnpjOperator[]>([]);
  const [cnpjCounts, setCnpjCounts] = useState<Record<string, number>>({});
  const [newTypeName, setNewTypeName] = useState("");
  const [loadingTypes, setLoadingTypes] = useState(false);
  const [typeMsg, setTypeMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const loadNext = useCallback(async (viewerId: string) => {
    setLoadingDoc(true);
    setQueueError(null);
    try {
      const res = await fetch("/api/moderador/proximo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ viewerId }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Erro ao buscar a fila.");
      setDoc(body.doc);
      setPending(body.pending ?? 0);
    } catch (err) {
      setQueueError(err instanceof Error ? err.message : "Erro ao buscar a fila.");
      setDoc(null);
    } finally {
      setLoadingDoc(false);
    }
  }, []);

  const loadOperators = useCallback(async () => {
    setLoadingOps(true);
    const { data: ops } = await supabase
      .from("viewer_users")
      .select("id, name, code")
      .eq("role", "operador")
      .eq("active", true)
      .order("name", { ascending: true });

    // Contadores de todos os operadores + estoque em 2 consultas paralelas
    // (antes eram 2 por operador, em fila)
    const [{ data: docs }, { count: stockCount }] = await Promise.all([
      supabase
        .from("documents")
        .select("assigned_to, status")
        .not("assigned_to", "is", null)
        .in("status", ["available", "downloaded"]),
      supabase.from("documents").select("id", { count: "exact", head: true }).eq("status", "available").is("assigned_to", null),
    ]);
    const contagem = new Map<string, { in_hands: number; downloaded: number }>();
    for (const d of docs || []) {
      const c = contagem.get(d.assigned_to) ?? { in_hands: 0, downloaded: 0 };
      if (d.status === "available") c.in_hands += 1;
      else c.downloaded += 1;
      contagem.set(d.assigned_to, c);
    }
    setOperators((ops || []).map((op) => ({ ...op, in_hands: contagem.get(op.id)?.in_hands ?? 0, downloaded: contagem.get(op.id)?.downloaded ?? 0 })));
    setStock(stockCount || 0);
    setLoadingOps(false);
  }, []);

  useEffect(() => {
    const s = { id: viewer.id };
    supabase
      .from("viewer_users")
      .select("*")
      .eq("id", s.id)
      .single()
      .then(({ data }) => {
        const pode = (k: string) => data?.[`acesso_${k}`] !== false;
        const a: Record<string, boolean> = {
          revisar: pode("docs"),
          distribuir: pode("docs"),
          sites: pode("sites"),
          ferramentas: pode("ferramentas"),
          equipe: pode("equipe"),
          proxies: pode("proxies"),
          sugestao: true,
        };
        setAcessos(a);
        if (a.revisar) loadNext(s.id);
        else setTab((["sites", "ferramentas", "equipe", "proxies"] as Tab[]).find((t) => a[t]) ?? "proxies");
      });
  }, [viewer.id, loadNext]);

  const loadCnpjTypes = useCallback(async (vid: string) => {
    setLoadingTypes(true);
    try {
      const r = await fetch("/api/cnpj-types", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ viewerId: vid, action: "list" }),
      });
      const b = await r.json();
      if (r.ok) {
        setCnpjTypes(b.types || []);
        setCnpjOperators(b.operators || []);
        setCnpjCounts(b.counts || {});
      }
    } catch { /* */ }
    setLoadingTypes(false);
  }, []);

  useEffect(() => {
    if (tab === "distribuir") {
      loadOperators();
      if (session) loadCnpjTypes(session.id);
    }
  }, [tab, loadOperators, loadCnpjTypes, session]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  function handleDone(outcome: "approved" | "rejected") {
    setDoneCount((c) => ({ ...c, [outcome]: c[outcome] + 1 }));
    setToast(
      outcome === "approved"
        ? { type: "success", text: "Documento aprovado e salvo." }
        : { type: "danger", text: "Documento recusado." }
    );
    if (session) loadNext(session.id);
  }

  async function handleAssign(operatorId: string) {
    const amount = parseInt(assignAmount, 10);
    if (!session || !amount || amount < 1) return;
    setAssigning(true);
    setAssignMsg(null);
    try {
      const res = await fetch("/api/moderador/atribuir", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ viewerId: session.id, operatorId, amount }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Erro ao distribuir.");
      const op = operators.find((o) => o.id === operatorId);
      setAssignMsg({ type: "success", text: `${body.assigned} documento(s) enviado(s) para ${op?.name || "o operador"}.` });
      setAssignTarget(null);
      setAssignAmount("");
      loadOperators();
    } catch (err) {
      setAssignMsg({ type: "error", text: err instanceof Error ? err.message : "Erro ao distribuir." });
    } finally {
      setAssigning(false);
    }
  }

  async function handleCreateType() {
    if (!session || !newTypeName.trim()) return;
    try {
      const r = await fetch("/api/cnpj-types", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ viewerId: session.id, action: "create", name: newTypeName.trim() }),
      });
      const b = await r.json();
      if (!r.ok) throw new Error(b.error);
      setNewTypeName("");
      setTypeMsg({ type: "success", text: `Tipo "${b.type.name}" criado.` });
      loadCnpjTypes(session.id);
    } catch (err) {
      setTypeMsg({ type: "error", text: err instanceof Error ? err.message : "Erro." });
    }
  }

  async function handleDeleteType(typeId: string) {
    if (!session) return;
    try {
      const r = await fetch("/api/cnpj-types", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ viewerId: session.id, action: "delete", typeId }),
      });
      const b = await r.json();
      if (!r.ok) throw new Error(b.error);
      setTypeMsg({ type: "success", text: "Tipo removido." });
      loadCnpjTypes(session.id);
    } catch (err) {
      setTypeMsg({ type: "error", text: err instanceof Error ? err.message : "Erro." });
    }
  }

  async function handleAssignType(operatorId: string, typeId: string | null) {
    if (!session) return;
    try {
      const r = await fetch("/api/cnpj-types", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ viewerId: session.id, action: "assign-operator", operatorId, typeId: typeId || undefined }),
      });
      const b = await r.json();
      if (!r.ok) throw new Error(b.error);
      loadCnpjTypes(session.id);
    } catch (err) {
      setTypeMsg({ type: "error", text: err instanceof Error ? err.message : "Erro." });
    }
  }

  if (acessos === null) {
    return embutido ? <p className="text-text-tertiary text-sm">Carregando...</p> : null;
  }

  const todasAbas: ShellTab<Tab>[] = [
    { value: "revisar", label: "Revisar", icon: <FiCheckSquare />, badge: pending, subtitle: "Digite o CPF, consulte e aprove ou recuse" },
    { value: "distribuir", label: "Distribuir", icon: <FiSend />, subtitle: "Envie os aprovados pros operadores" },
    { value: "sites", label: "Sites", icon: <FiGlobe />, subtitle: "Fila de CNPJ + URL pra operação" },
    { value: "ferramentas", label: "Ferramentas", icon: <FiTool />, subtitle: "Gerador de site e respostas OPC" },
    { value: "proxies", label: "Proxies", icon: <FiShield />, subtitle: "Gere proxies IPv6, com ou sem prazo, e acompanhe o histórico" },
    { value: "equipe", label: "Equipe", icon: <FiUsers />, subtitle: "Operadores, contas recebidas e financeiro" },
    { value: "sugestao", label: "Sugestão", icon: <FiMessageSquare />, subtitle: "Envie uma ideia de melhoria para o admin" },
  ];
  const tabs = todasAbas.filter((t) => acessos[t.value]);

  const conteudo = (
      <div className="w-full flex flex-col items-center gap-4">
        {toast && (
          <div
            className={`mb-4 rounded-md border px-4 py-2 text-xs font-medium animate-fade-in ${
              toast.type === "success"
                ? "border-success/40 bg-success/10 text-success"
                : "border-danger/40 bg-danger-muted text-danger"
            }`}
          >
            {toast.text}
          </div>
        )}

        {!acessos[tab] ? (
          <div className="glass-static rounded-lg p-8 text-center max-w-sm">
            <p className="text-text-primary font-medium mb-1">Nenhuma área liberada</p>
            <p className="text-text-tertiary text-sm">Fale com o administrador para liberar seu acesso.</p>
          </div>
        ) : tab === "sugestao" ? (
          <SugestaoPanel viewerId={session.id} />
        ) : tab === "proxies" ? (
          <ProxyPanel viewerId={session.id} isModerador />
        ) : tab === "equipe" ? (
          <EquipePanel viewerId={session.id} />
        ) : tab === "ferramentas" ? (
          <FerramentasPanel viewerId={session.id} />
        ) : tab === "sites" ? (
          <SitesPanel viewerId={session.id} canEdit />
        ) : tab === "revisar" ? (
          <>
            <div className="w-full max-w-xl flex items-center justify-between text-[11px] text-text-tertiary font-mono mb-3">
              <span>{pending} na fila</span>
              <span>
                Nesta sessão: <span className="text-success">{doneCount.approved} aprovados</span> ·{" "}
                <span className="text-danger">{doneCount.rejected} recusados</span>
              </span>
            </div>

            {loadingDoc ? (
              <p className="text-text-tertiary text-sm mt-10">Carregando...</p>
            ) : queueError ? (
              <div className="glass-static rounded-lg p-8 text-center max-w-sm">
                <p className="text-danger font-medium mb-3">{queueError}</p>
                <button onClick={() => loadNext(session.id)} className="btn-ghost text-xs">
                  Tentar de novo
                </button>
              </div>
            ) : !doc ? (
              <EmptyState
                icon={<FiInbox />}
                title="Fila vazia"
                text="Nenhum documento aguardando moderação. Quando o admin subir novos, eles aparecem aqui."
                action={<button onClick={() => loadNext(session.id)} className="btn-ghost">Atualizar</button>}
              />
            ) : (
              <DocumentCard doc={doc} viewerId={session.id} viewerName={session.name} onDone={handleDone} />
            )}
          </>
        ) : (
          <div className="w-full max-w-3xl flex flex-col gap-4 animate-fade-in">
            <div className="glass-static rounded-lg p-5 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-[15px] font-semibold text-text-primary" style={{ fontFamily: "var(--font-heading)" }}>
                  Estoque aprovado
                </h2>
                <p className="text-text-tertiary text-xs mt-0.5">Documentos revisados, prontos pra enviar aos operadores</p>
              </div>
              <span className="text-3xl font-bold text-primary font-mono">{loadingOps ? "…" : stock}</span>
            </div>

            {assignMsg && (
              <p className={`text-xs font-medium ${assignMsg.type === "success" ? "text-success" : "text-danger"}`}>
                {assignMsg.text}
              </p>
            )}

            <div className="glass-static rounded-lg overflow-hidden">
              {loadingOps && operators.length === 0 ? (
                <p className="text-text-tertiary text-sm p-6">Carregando operadores...</p>
              ) : operators.length === 0 ? (
                <p className="text-text-tertiary text-sm p-6">Nenhum operador ativo. Peça ao admin pra criar em Usuários.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-text-tertiary text-xs uppercase tracking-wider border-b border-surface-border">
                      <th className="p-4">Operador</th>
                      <th className="p-4">Em mãos</th>
                      <th className="p-4">Baixados</th>
                      <th className="p-4"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {operators.map((op) => (
                      <tr key={op.id} className="border-b border-surface-border last:border-0">
                        <td className="p-4 text-text-primary">{op.name}</td>
                        <td className="p-4 text-text-secondary font-mono">{op.in_hands}</td>
                        <td className="p-4 text-text-tertiary font-mono">{op.downloaded}</td>
                        <td className="p-4">
                          {assignTarget === op.id ? (
                            <div className="flex items-center gap-2 justify-end">
                              <input
                                type="number"
                                min={1}
                                max={stock}
                                value={assignAmount}
                                onChange={(e) => setAssignAmount(e.target.value)}
                                className="input-base w-20 mono-input text-center"
                                placeholder="qtd"
                                autoFocus
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") handleAssign(op.id);
                                  if (e.key === "Escape") setAssignTarget(null);
                                }}
                              />
                              <button
                                onClick={() => handleAssign(op.id)}
                                disabled={assigning || !assignAmount || parseInt(assignAmount, 10) < 1}
                                className="btn-primary text-xs px-3 py-1.5"
                              >
                                {assigning ? "Enviando..." : "Enviar"}
                              </button>
                              <button onClick={() => setAssignTarget(null)} className="btn-ghost text-xs px-3 py-1.5">
                                Cancelar
                              </button>
                            </div>
                          ) : (
                            <div className="flex justify-end">
                              <button
                                onClick={() => {
                                  setAssignTarget(op.id);
                                  setAssignMsg(null);
                                }}
                                disabled={stock === 0}
                                className="btn-ghost text-xs px-3 py-1.5 disabled:opacity-40"
                              >
                                Distribuir
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            {/* === Tipos de CNPJ === */}
            <div className="glass-static rounded-lg p-5 flex flex-col gap-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-[15px] font-semibold text-text-primary flex items-center gap-2" style={{ fontFamily: "var(--font-heading)" }}>
                    <FiTag className="text-primary" /> Tipos de CNPJ
                  </h2>
                  <p className="text-text-tertiary text-xs mt-0.5">Crie categorias e defina qual tipo cada operador usa</p>
                </div>
              </div>

              {typeMsg && (
                <p className={`text-xs font-medium ${typeMsg.type === "success" ? "text-success" : "text-danger"}`}>
                  {typeMsg.text}
                </p>
              )}

              {/* Criar novo tipo */}
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={newTypeName}
                  onChange={(e) => setNewTypeName(e.target.value)}
                  placeholder="Nome do tipo (ex: CNPJ de Adv)"
                  className="input-base flex-1"
                  onKeyDown={(e) => { if (e.key === "Enter") handleCreateType(); }}
                />
                <button onClick={handleCreateType} disabled={!newTypeName.trim()} className="btn-primary !px-4">
                  <FiPlus /> Criar
                </button>
              </div>

              {/* Lista de tipos com estoque */}
              {loadingTypes && cnpjTypes.length === 0 ? (
                <p className="text-text-tertiary text-sm">Carregando...</p>
              ) : cnpjTypes.length === 0 ? (
                <p className="text-text-tertiary text-sm">Nenhum tipo criado ainda. Os documentos ficam todos num estoque só.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {cnpjTypes.map((t) => (
                    <div key={t.id} className="flex items-center gap-2 bg-surface-1 border border-surface-border rounded-xl px-3 py-2">
                      <span className="text-sm font-semibold text-text-primary">{t.name}</span>
                      <span className="badge badge-primary">{cnpjCounts[t.id] || 0}</span>
                      <button onClick={() => handleDeleteType(t.id)} className="text-text-tertiary hover:text-danger transition-colors" title="Remover tipo">
                        <FiTrash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                  {(cnpjCounts["__none__"] || 0) > 0 && (
                    <div className="flex items-center gap-2 bg-surface-1 border border-surface-border rounded-xl px-3 py-2">
                      <span className="text-sm text-text-secondary">Sem tipo</span>
                      <span className="badge badge-warning">{cnpjCounts["__none__"]}</span>
                      <select
                        defaultValue=""
                        onChange={async (e) => {
                          if (!e.target.value) return;
                          try {
                            const r = await fetch("/api/cnpj-types/atribuir-docs", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ viewerId: session.id, typeId: e.target.value }),
                            });
                            const b = await r.json();
                            if (!r.ok) throw new Error(b.error);
                            setTypeMsg({ type: "success", text: `${b.updated} doc(s) marcados.` });
                            loadCnpjTypes(session.id);
                          } catch (err) {
                            setTypeMsg({ type: "error", text: err instanceof Error ? err.message : "Erro." });
                          }
                          e.target.value = "";
                        }}
                        className="input-base !py-1.5 !text-xs w-36"
                      >
                        <option value="">Mover para...</option>
                        {cnpjTypes.map((t) => (
                          <option key={t.id} value={t.id}>{t.name}</option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}

              {/* Atribuir tipo por operador */}
              {cnpjTypes.length > 0 && cnpjOperators.length > 0 && (
                <div className="border-t border-surface-border pt-4">
                  <p className="eyebrow mb-3">Tipo por operador</p>
                  <div className="flex flex-col gap-2">
                    {cnpjOperators.map((op) => (
                      <div key={op.id} className="flex items-center justify-between gap-3 bg-surface-1 border border-surface-border rounded-xl px-4 py-3">
                        <span className="text-sm text-text-primary font-medium">{op.name}</span>
                        <select
                          value={op.cnpj_type_id || ""}
                          onChange={(e) => handleAssignType(op.id, e.target.value || null)}
                          className="input-base !py-2 !text-sm w-48"
                        >
                          <option value="">Todos (sem filtro)</option>
                          {cnpjTypes.map((t) => (
                            <option key={t.id} value={t.id}>{t.name}</option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
  );

  if (embutido) {
    const atual = tabs.find((t) => t.value === tab);
    return (
      <div className="w-full flex flex-col gap-5">
        {tabs.length > 0 && (
          <div className="segmented max-w-full overflow-x-auto self-start">
            {tabs.map((t) => (
              <button key={t.value} type="button" data-active={tab === t.value} onClick={() => setTab(t.value)}>
                {t.label}
                {t.badge !== undefined && t.badge !== 0 && <span className="ml-1.5 text-[11px] font-mono opacity-70">{t.badge}</span>}
              </button>
            ))}
          </div>
        )}
        {atual?.subtitle && <p className="text-[13px] text-text-tertiary -mt-2">{atual.subtitle}</p>}
        {conteudo}
      </div>
    );
  }

  return (
    <AppShell role="Moderador" userName={session.name} tabs={tabs} tab={tab} onTab={setTab} onLogout={onLogout ?? (() => {})}>
      {conteudo}
    </AppShell>
  );
}
