"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { PERMISSOES } from "@/lib/permissoes";
import ModeradorWorkspace from "@/components/moderador/ModeradorWorkspace";

interface Moderador {
  id: string;
  name: string;
  areas: number; // quantas áreas ele tem liberadas
}

const ESCOLHA_KEY = "riko_admin_moderador";

// Aba do admin com tudo que o moderador tem (Revisar, Distribuir, Sites,
// Ferramentas, Proxies, Equipe). O admin não é um usuário da tabela, então
// ele trabalha "como" um moderador escolhido: vê e faz exatamente o que
// aquele moderador vê e faz, com as áreas que ele tem liberadas.
export default function AdminModeradorPage() {
  const [moderadores, setModeradores] = useState<Moderador[] | null>(null);
  const [escolhido, setEscolhido] = useState<string>("");
  const [erro, setErro] = useState(false);

  useEffect(() => {
    supabase
      .from("viewer_users")
      .select("*")
      .eq("role", "moderador")
      .eq("active", true)
      .order("created_at", { ascending: true })
      .then(({ data, error }) => {
        if (error) {
          setErro(true);
          return;
        }
        const lista: Moderador[] = (data || []).map((u) => ({
          id: u.id,
          name: u.name,
          areas: PERMISSOES.filter((p) => u[`acesso_${p.chave}`] !== false).length,
        }));
        setModeradores(lista);
        const salvo = sessionStorage.getItem(ESCOLHA_KEY);
        // Padrão: o moderador com mais áreas liberadas (o mais antigo no empate)
        const padrao = [...lista].sort((a, b) => b.areas - a.areas)[0];
        setEscolhido(lista.find((m) => m.id === salvo)?.id ?? padrao?.id ?? "");
      });
  }, []);

  function escolher(id: string) {
    setEscolhido(id);
    sessionStorage.setItem(ESCOLHA_KEY, id);
  }

  if (erro) {
    return (
      <div className="glass-static rounded-lg p-8 text-center max-w-md">
        <p className="text-danger font-medium mb-3">Não consegui carregar os moderadores.</p>
        <button onClick={() => window.location.reload()} className="btn-ghost text-xs">
          Tentar de novo
        </button>
      </div>
    );
  }

  if (moderadores === null) return <p className="text-text-tertiary text-sm">Carregando...</p>;

  if (moderadores.length === 0) {
    return (
      <div className="glass-static rounded-lg p-8 text-center max-w-md">
        <p className="text-text-primary font-medium mb-1">Nenhum moderador ativo</p>
        <p className="text-text-tertiary text-sm mb-4">
          Essa aba usa a conta de um moderador. Crie um em Usuários para liberar as ferramentas aqui.
        </p>
        <Link href="/admin/dashboard/usuarios" className="btn-primary inline-flex">
          Ir para Usuários
        </Link>
      </div>
    );
  }

  const atual = moderadores.find((m) => m.id === escolhido);

  return (
    <div className="w-full max-w-4xl flex flex-col gap-5">
      <div className="glass-static rounded-lg p-4 flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-[13px] font-semibold text-text-primary">Trabalhando como</p>
          <p className="text-xs text-text-tertiary mt-0.5">
            Você vê e faz o mesmo que esse moderador, e o que fizer aqui fica no nome dele. Na aba Revisar vocês
            dividem o mesmo documento: para revisar ao mesmo tempo que ele, escolha outra conta.
          </p>
        </div>
        <select value={escolhido} onChange={(e) => escolher(e.target.value)} className="input-base sm:w-64" aria-label="Moderador">
          {moderadores.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name} · {m.areas === PERMISSOES.length ? "todas as áreas" : `${m.areas} área(s)`}
            </option>
          ))}
        </select>
      </div>

      {atual && <ModeradorWorkspace key={atual.id} viewer={atual} embutido />}
    </div>
  );
}
