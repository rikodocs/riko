"use client";

import { useCallback, useEffect, useState } from "react";
import ModeradorWorkspace from "@/components/moderador/ModeradorWorkspace";

// Aba do admin com os mesmos poderes de um moderador com tudo liberado
// (Revisar, Distribuir, Sites, Ferramentas, Proxies, Equipe). O admin usa uma
// conta própria, criada sozinha no primeiro acesso — não a de um moderador.
export default function AdminModeradorPage() {
  const [conta, setConta] = useState<{ id: string; name: string } | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    setErro(null);
    try {
      const res = await fetch("/api/admin/conta-admin", { method: "POST" });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Erro ao abrir a área.");
      setConta({ id: body.id, name: body.name });
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Erro ao abrir a área.");
    }
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  if (erro) {
    return (
      <div className="glass-static rounded-lg p-8 text-center max-w-md">
        <p className="text-danger font-medium mb-3">{erro}</p>
        <button onClick={carregar} className="btn-ghost text-xs">
          Tentar de novo
        </button>
      </div>
    );
  }

  if (!conta) return <p className="text-text-tertiary text-sm">Carregando...</p>;

  return (
    <div className="w-full max-w-4xl">
      <ModeradorWorkspace viewer={conta} embutido />
    </div>
  );
}
