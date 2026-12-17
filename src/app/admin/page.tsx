"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

export default function AdminLoginPage() {
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const router = useRouter();

  useEffect(() => {
    fetch("/api/auth/admin").then((r) => {
      if (r.ok) router.replace("/admin/dashboard");
    });
  }, [router]);

  async function entrar(e: React.FormEvent) {
    e.preventDefault();
    setEnviando(true);
    setErro("");
    try {
      const r = await fetch("/api/auth/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ senha }),
      });
      if (r.ok) return router.replace("/admin/dashboard");
      setErro((await r.json()).error || "Não foi possível entrar.");
    } catch {
      setErro("Sem conexão com o servidor. Tente de novo.");
    }
    setEnviando(false);
  }

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-8 px-4">
      <h1 className="text-5xl font-bold tracking-tight" style={{ fontFamily: "var(--font-heading)" }}>
        <span className="text-primary">R</span>
        <span className="text-text-primary">IKO</span>
      </h1>

      <form onSubmit={entrar} className="glass-static rounded-lg p-8 w-full max-w-sm flex flex-col gap-4">
        <label className="text-[13px] font-medium text-text-secondary" htmlFor="senha">
          Senha do administrador
        </label>
        <input
          id="senha"
          type="password"
          autoFocus
          autoComplete="current-password"
          value={senha}
          onChange={(e) => setSenha(e.target.value)}
          className="h-11 rounded-md border border-surface-border bg-surface-1 px-3 text-[15px] text-text-primary focus-visible:outline-2 focus-visible:outline-primary"
        />
        {erro && <p role="alert" className="text-[13px] text-danger">{erro}</p>}
        <button type="submit" className="btn-primary" disabled={enviando || !senha}>
          {enviando ? "Entrando..." : "Entrar"}
        </button>
      </form>
    </div>
  );
}
