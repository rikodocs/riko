"use client";

import { useEffect, useState } from "react";
import { FiMessageSquare, FiCheck, FiUser, FiClock } from "react-icons/fi";

interface Sugestao {
  id: string;
  moderador_name: string | null;
  texto_original: string;
  texto_ia: string | null;
  lido: boolean;
  criado_em: string;
}

async function api(body: object) {
  const r = await fetch("/api/admin/sugestoes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return r.json();
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export default function SugestoesPage() {
  const [sugestoes, setSugestoes] = useState<Sugestao[]>([]);
  const [loading, setLoading] = useState(true);
  const [marcando, setMarcando] = useState<string | null>(null);
  const [expandidas, setExpandidas] = useState<Set<string>>(new Set());

  async function load() {
    setLoading(true);
    const b = await api({ action: "list" });
    setSugestoes(b.sugestoes || []);
    setLoading(false);
  }

  useEffect(() => { load(); }, []);

  async function marcarLida(id: string) {
    setMarcando(id);
    await api({ action: "marcar-lida", id });
    setSugestoes((prev) => prev.map((s) => s.id === id ? { ...s, lido: true } : s));
    setMarcando(null);
  }

  function toggleExpand(id: string) {
    setExpandidas((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  const naoLidas = sugestoes.filter((s) => !s.lido);
  const lidas = sugestoes.filter((s) => s.lido);

  return (
    <div className="flex flex-col gap-6 max-w-3xl">
      {/* Cabeçalho */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-[20px] font-bold text-text-primary flex items-center gap-2">
            <FiMessageSquare className="text-primary" />
            Sugestões dos Moderadores
          </h2>
          <p className="text-[13px] text-text-tertiary mt-1">
            {naoLidas.length > 0
              ? `${naoLidas.length} ${naoLidas.length === 1 ? "sugestão nova" : "sugestões novas"} aguardando sua leitura`
              : "Tudo em dia — nenhuma sugestão nova."}
          </p>
        </div>
        <button onClick={load} className="btn-ghost text-xs">Atualizar</button>
      </div>

      {loading ? (
        <p className="text-text-tertiary text-sm text-center mt-10">Carregando...</p>
      ) : sugestoes.length === 0 ? (
        <div className="glass-static rounded-lg p-10 text-center">
          <FiMessageSquare className="w-8 h-8 text-text-disabled mx-auto mb-3" />
          <p className="text-text-primary font-medium">Nenhuma sugestão ainda</p>
          <p className="text-text-tertiary text-sm mt-1">Quando um moderador enviar uma sugestão, ela aparece aqui.</p>
        </div>
      ) : (
        <>
          {/* Não lidas */}
          {naoLidas.length > 0 && (
            <div className="flex flex-col gap-3">
              <p className="eyebrow !text-[11px] px-1">Novas</p>
              {naoLidas.map((s) => (
                <SugestaoCard
                  key={s.id}
                  s={s}
                  expandida={expandidas.has(s.id)}
                  onToggle={() => toggleExpand(s.id)}
                  onMarcar={() => marcarLida(s.id)}
                  marcando={marcando === s.id}
                />
              ))}
            </div>
          )}

          {/* Lidas */}
          {lidas.length > 0 && (
            <div className="flex flex-col gap-3">
              <p className="eyebrow !text-[11px] px-1 mt-2">Lidas</p>
              {lidas.map((s) => (
                <SugestaoCard
                  key={s.id}
                  s={s}
                  expandida={expandidas.has(s.id)}
                  onToggle={() => toggleExpand(s.id)}
                  onMarcar={undefined}
                  marcando={false}
                />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function SugestaoCard({
  s,
  expandida,
  onToggle,
  onMarcar,
  marcando,
}: {
  s: Sugestao;
  expandida: boolean;
  onToggle: () => void;
  onMarcar?: () => void;
  marcando: boolean;
}) {
  return (
    <div className={`glass-static overflow-hidden animate-fade-in border-l-2 ${s.lido ? "border-l-surface-border" : "border-l-primary"}`}>
      {/* Header */}
      <div
        className="flex items-start gap-3 p-4 cursor-pointer hover:bg-glass-hover transition-colors"
        onClick={onToggle}
      >
        <span className="w-8 h-8 rounded-xl shrink-0 flex items-center justify-center bg-primary-muted text-primary text-[12px] font-bold mt-0.5">
          <FiUser />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[14px] font-semibold text-text-primary">{s.moderador_name || "Moderador"}</span>
            {!s.lido && <span className="badge badge-primary text-[10px]">Nova</span>}
          </div>
          <p className="text-[12px] text-text-tertiary flex items-center gap-1 mt-0.5">
            <FiClock className="w-3 h-3" />
            {formatDate(s.criado_em)}
          </p>
          {!expandida && (
            <p className="text-[13px] text-text-secondary mt-1.5 line-clamp-2">
              {s.texto_ia || s.texto_original}
            </p>
          )}
        </div>
      </div>

      {/* Conteúdo expandido */}
      {expandida && (
        <div className="border-t border-surface-border">
          {s.texto_ia && (
            <div className="p-4 bg-primary-muted/30">
              <p className="eyebrow !text-[10px] mb-2 text-primary">Versão melhorada pela IA</p>
              <p className="text-[14px] text-text-primary leading-relaxed whitespace-pre-wrap">{s.texto_ia}</p>
            </div>
          )}
          <div className="p-4 border-t border-surface-border">
            <p className="eyebrow !text-[10px] mb-2">Texto original</p>
            <p className="text-[13px] text-text-secondary leading-relaxed whitespace-pre-wrap">{s.texto_original}</p>
          </div>
          {onMarcar && (
            <div className="px-4 pb-4 flex justify-end">
              <button
                onClick={onMarcar}
                disabled={marcando}
                className="btn-primary !py-2 !px-4 !text-[13px]"
              >
                {marcando ? (
                  <div className="w-3.5 h-3.5 border-2 border-on-primary/30 border-t-on-primary rounded-full animate-spin" />
                ) : (
                  <><FiCheck /> Marcar como lida</>
                )}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
