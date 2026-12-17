"use client";

import { useState } from "react";
import { FiSend, FiMessageSquare } from "react-icons/fi";

interface Props {
  viewerId: string;
}

export default function SugestaoPanel({ viewerId }: Props) {
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [msg, setMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [enviadas, setEnviadas] = useState(0);

  async function handleEnviar() {
    if (!texto.trim() || enviando) return;
    setEnviando(true);
    setMsg(null);
    try {
      const r = await fetch("/api/sugestao", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ viewerId, texto }),
      });
      const b = await r.json();
      if (!r.ok) throw new Error(b.error || "Não foi possível enviar.");
      setTexto("");
      setEnviadas((n) => n + 1);
      setMsg({
        type: "success",
        text: "Sugestão enviada! O admin vai receber uma notificação.",
      });
    } catch (err) {
      setMsg({ type: "error", text: err instanceof Error ? err.message : "Erro ao enviar." });
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="flex flex-col gap-6 max-w-2xl animate-fade-in">
      {/* Cabeçalho */}
      <div className="glass-static p-5 flex flex-col gap-1">
        <div className="flex items-center gap-2 mb-1">
          <FiMessageSquare className="text-primary w-5 h-5" />
          <h2 className="text-[17px] font-bold text-text-primary">Caixa de Sugestões</h2>
        </div>
        <p className="text-[13px] text-text-tertiary leading-relaxed">
          Tem uma ideia de melhoria para o sistema? Escreva aqui. A IA vai formatar sua sugestão
          e o admin vai receber uma notificação para analisar.
        </p>
        {enviadas > 0 && (
          <p className="text-[12px] text-primary mt-1">
            {enviadas} sugestão{enviadas !== 1 ? "ões" : ""} enviada{enviadas !== 1 ? "s" : ""} nesta sessão
          </p>
        )}
      </div>

      {/* Formulário */}
      <div className="glass-static p-5 flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label className="eyebrow !text-[11px]">Sua sugestão</label>
          <textarea
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Ex: seria útil ter um filtro de data na aba de Baixados, pra eu achar os documentos de semanas passadas mais fácil..."
            rows={6}
            disabled={enviando}
            className="w-full bg-surface-0 border border-surface-border rounded-lg px-4 py-3 text-[14px] text-text-primary placeholder:text-text-disabled resize-none focus:outline-none focus:border-primary/50 transition-colors disabled:opacity-60"
          />
          <p className="text-[11px] text-text-disabled text-right">{texto.length} caracteres</p>
        </div>

        {msg && (
          <div
            className={`rounded-md border px-4 py-2.5 text-xs font-medium ${
              msg.type === "success"
                ? "border-success/40 bg-success/10 text-success"
                : "border-danger/40 bg-danger-muted text-danger"
            }`}
          >
            {msg.text}
          </div>
        )}

        <button
          onClick={handleEnviar}
          disabled={!texto.trim() || enviando}
          className="btn-primary self-end !px-6"
        >
          {enviando ? (
            <>
              <div className="w-3.5 h-3.5 border-2 border-on-primary/30 border-t-on-primary rounded-full animate-spin" />
              A IA está formatando...
            </>
          ) : (
            <>
              <FiSend />
              Enviar sugestão
            </>
          )}
        </button>
      </div>

      {/* Dica */}
      <div className="px-1">
        <p className="text-[12px] text-text-disabled leading-relaxed">
          💡 Seja específico: quanto mais detalhe você der, mais fácil fica para o admin entender e implementar.
        </p>
      </div>
    </div>
  );
}
