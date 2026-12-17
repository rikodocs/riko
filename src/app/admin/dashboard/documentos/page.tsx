"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface Doc {
  id: string; file_name: string; file_type: string; status: string; doc_category: string | null;
  cpf_extracted: string | null; created_at: string; assigned_at: string | null; downloaded_at: string | null;
  operador: string | null; moderador: string | null; pessoa: string | null;
  reject_reason: string | null; excluido: boolean;
}
interface Duplicado { docs: Doc[]; cadastro: string | null }

const TIPOS = [["", "Todos os tipos"], ["cnh_digital", "CNH digital"], ["rg_digital", "RG digital"], ["outros", "Outros"], ["sem_tipo", "Sem tipo"]];
const SITUACOES = [
  ["", "Todas as situações"], ["disponivel", "Disponível"], ["operador", "Com operador"], ["usado", "Já baixado"],
  ["pendente", "CPF pendente"], ["repetido", "CPF repetido no estoque"], ["fila", "Na moderação"], ["recusado", "Recusado ou excluído"],
];

const mascara = (v: string) =>
  v.replace(/\D/g, "").slice(0, 11)
    .replace(/(\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d{1,2})$/, "$1-$2");

const data = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }) : null;

const tipoDe = (d: Doc) => TIPOS.find((t) => t[0] === (d.doc_category === "outro" ? "outros" : d.doc_category || "sem_tipo"))?.[1] || "Outros";

function situacaoDe(d: Doc): { nome: string; cor: string } {
  if (d.status === "downloaded") return { nome: "Já baixado", cor: "text-text-secondary" };
  if (d.status === "pending_review") return { nome: "Na moderação", cor: "text-warning" };
  if (d.status === "available") return d.operador ? { nome: "Com operador", cor: "text-primary" } : { nome: "Disponível", cor: "text-success" };
  return { nome: d.excluido ? "Excluído" : "Recusado", cor: "text-danger" };
}

const campo = "h-10 rounded-md border border-surface-border bg-surface-1 px-3 text-[13px] text-text-primary focus-visible:outline-2 focus-visible:outline-primary";

async function api(body: Record<string, unknown>) {
  const r = await fetch("/api/admin/documentos", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (r.status === 401) window.location.href = "/admin";
  return { status: r.status, ok: r.ok, b: await r.json() };
}

export default function DocumentosPage() {
  const [filtro, setFiltro] = useState<{ tipo: string; situacao: string; busca: string; pagina: number } | null>(null);
  const [texto, setTexto] = useState("");
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [total, setTotal] = useState(0);
  const [erro, setErro] = useState("");
  const [aberto, setAberto] = useState<Doc | null>(null);
  const [cpf, setCpf] = useState("");
  const [aviso, setAviso] = useState<{ tom: "ok" | "erro"; msg: string } | null>(null);
  const [duplicado, setDuplicado] = useState<Duplicado | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const campoCpf = useRef<HTMLInputElement>(null);
  const pedido = useRef(0);
  const painel = useRef<HTMLElement>(null);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    setFiltro({ tipo: p.get("tipo") || "", situacao: p.get("situacao") || "", busca: "", pagina: 0 });
  }, []);

  useEffect(() => {
    if (!filtro) return;
    const t = setTimeout(() => {
      if (texto !== filtro.busca) setFiltro({ ...filtro, busca: texto, pagina: 0 });
    }, 350);
    return () => clearTimeout(t);
  }, [texto, filtro]);

  const carregar = useCallback(async () => {
    if (!filtro) return;
    const meu = ++pedido.current;
    try {
      const { ok, b } = await api({ action: "lista", ...filtro });
      if (meu !== pedido.current) return;
      if (!ok) throw new Error(b.error);
      setDocs(b.docs);
      setTotal(b.total);
      setErro("");
    } catch (e) {
      if (meu !== pedido.current) return;
      setDocs([]);
      setErro(e instanceof Error ? e.message : "Falha ao carregar.");
    }
  }, [filtro]);

  useEffect(() => { carregar(); }, [carregar]);

  function abrir(d: Doc) {
    setAberto(d);
    setCpf(mascara(d.cpf_extracted || ""));
    setAviso(null);
    setDuplicado(null);
    setConfirmando(false);
    setTimeout(() => {
      // Abaixo de xl o painel fica sob a lista.
      if (window.innerWidth < 1280) painel.current?.scrollIntoView({ block: "start" });
      if (!d.cpf_extracted) campoCpf.current?.focus({ preventScroll: true });
    }, 0);
  }

  async function salvar(mesmoAssim = false) {
    if (!aberto) return;
    setOcupado(true);
    setAviso(null);
    try {
      const { status, ok, b } = await api({ action: "cpf", docId: aberto.id, cpf, mesmoAssim });
      if (status === 409 && b.duplicados) {
        setDuplicado({ docs: b.duplicados, cadastro: b.cadastro });
      } else if (!ok) {
        setAviso({ tom: "erro", msg: b.error });
      } else {
        setDuplicado(null);
        setAberto({ ...aberto, cpf_extracted: b.cpf });
        setDocs((l) => l && l.map((d) => (d.id === aberto.id ? { ...d, cpf_extracted: b.cpf } : d)));
        setAviso({ tom: "ok", msg: "CPF salvo." });
      }
    } catch {
      setAviso({ tom: "erro", msg: "Não salvou. Confira a conexão e tente de novo." });
    }
    setOcupado(false);
  }

  async function mudarEstoque(action: "excluir" | "restaurar") {
    if (!aberto) return;
    setOcupado(true);
    try {
      const { ok, b } = await api({ action, docId: aberto.id });
      if (!ok) setAviso({ tom: "erro", msg: b.error });
      else {
        setAberto(null);
        await carregar();
      }
    } catch {
      setAviso({ tom: "erro", msg: "Não deu certo. Tente de novo." });
    }
    setOcupado(false);
    setConfirmando(false);
  }

  const paginas = Math.max(1, Math.ceil(total / 50));
  const podeExcluir = !!aberto && (aberto.status === "available" || aberto.status === "pending_review");
  const mudar = (m: Partial<NonNullable<typeof filtro>>) => filtro && setFiltro({ ...filtro, pagina: 0, ...m });

  const excluir = podeExcluir && (
    confirmando ? (
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <span className="text-text-secondary">Tirar do estoque? O CPF continua registrado.</span>
        <button type="button" className="btn-ghost text-danger" disabled={ocupado} onClick={() => mudarEstoque("excluir")}>Sim, excluir</button>
        <button type="button" className="btn-ghost" onClick={() => setConfirmando(false)}>Cancelar</button>
      </div>
    ) : (
      <button type="button" className="btn-ghost text-danger" onClick={() => setConfirmando(true)}>Excluir documento</button>
    )
  );

  return (
    <div className="space-y-4 animate-fade-in">
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="CPF ou nome do arquivo"
          aria-label="Buscar por CPF ou nome do arquivo"
          className={`${campo} flex-1 min-w-[220px]`}
        />
        <select aria-label="Tipo" className={campo} value={filtro?.tipo ?? ""} onChange={(e) => mudar({ tipo: e.target.value })}>
          {TIPOS.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
        </select>
        <select aria-label="Situação" className={campo} value={filtro?.situacao ?? ""} onChange={(e) => mudar({ situacao: e.target.value })}>
          {SITUACOES.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
        </select>
      </div>
      {erro && <p role="alert" className="text-[13px] text-danger">{erro}</p>}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] items-start">
        <section className="glass-static rounded-lg overflow-hidden">
          <ul className="max-h-[60vh] xl:max-h-[calc(100vh-250px)] overflow-y-auto">
            {docs === null && <li className="p-5 text-[13px] text-text-tertiary">Carregando...</li>}
            {docs?.length === 0 && !erro && <li className="p-5 text-[13px] text-text-tertiary">Nenhum documento com esses filtros.</li>}
            {docs?.map((d) => {
              const s = situacaoDe(d);
              return (
                <li key={d.id} className="border-b border-surface-border">
                  <button
                    onClick={() => abrir(d)}
                    aria-current={aberto?.id === d.id}
                    className={`w-full text-left px-4 py-3 flex items-center justify-between gap-3 hover:bg-glass-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary ${aberto?.id === d.id ? "bg-primary-muted" : ""}`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-medium text-text-primary">{d.pessoa || d.file_name}</span>
                      <span className="block text-[12px] text-text-tertiary">{tipoDe(d)}, {data(d.created_at)}</span>
                    </span>
                    <span className="shrink-0 text-right text-[12px] tabular-nums">
                      <span className={`block ${d.cpf_extracted ? "text-text-primary" : "text-warning"}`}>
                        {d.cpf_extracted ? mascara(d.cpf_extracted) : "sem CPF"}
                      </span>
                      <span className={`block ${s.cor}`}>{s.nome}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-[12px] text-text-secondary tabular-nums">
            <span>{total} {total === 1 ? "documento" : "documentos"}</span>
            <span className="flex items-center gap-2 whitespace-nowrap">
              <button className="btn-ghost" disabled={!filtro || filtro.pagina === 0} onClick={() => mudar({ pagina: filtro!.pagina - 1 })}>Anterior</button>
              {(filtro?.pagina ?? 0) + 1} de {paginas}
              <button className="btn-ghost" disabled={!filtro || filtro.pagina + 1 >= paginas} onClick={() => mudar({ pagina: filtro!.pagina + 1 })}>Próxima</button>
            </span>
          </div>
        </section>

        <section ref={painel} className="glass-static rounded-lg p-5 space-y-4 scroll-mt-4" aria-live="polite">
          {!aberto ? (
            <p className="text-[13px] text-text-tertiary py-16 text-center">Clique num documento para abrir e conferir.</p>
          ) : (
            <>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-[15px] font-semibold text-text-primary break-words">{aberto.file_name}</h2>
                  <p className={`text-[13px] ${situacaoDe(aberto).cor}`}>{situacaoDe(aberto).nome}</p>
                </div>
                <a className="btn-ghost shrink-0" target="_blank" rel="noreferrer" href={`/api/documento/${aberto.id}?viewerId=admin&admin=true`}>
                  Abrir em nova aba
                </a>
              </div>

              <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2 text-[13px]">
                {([
                  ["Tipo", tipoDe(aberto)], ["Nome", aberto.pessoa], ["Enviado em", data(aberto.created_at)],
                  ["Operador", aberto.operador], ["Pego em", data(aberto.assigned_at)], ["Baixado em", data(aberto.downloaded_at)],
                  ["Moderador", aberto.moderador], ["Motivo", aberto.reject_reason],
                ] as [string, string | null][]).filter(([, v]) => v).map(([k, v]) => (
                  <div key={k} className="min-w-0">
                    <dt className="text-[12px] text-text-tertiary">{k}</dt>
                    <dd className="text-text-primary break-words">{v}</dd>
                  </div>
                ))}
              </dl>

              <form onSubmit={(e) => { e.preventDefault(); salvar(); }} className="flex flex-wrap items-end gap-2">
                <label className="text-[12px] text-text-secondary">
                  CPF
                  <input
                    ref={campoCpf}
                    value={cpf}
                    onChange={(e) => { setCpf(mascara(e.target.value)); setDuplicado(null); setAviso(null); }}
                    inputMode="numeric"
                    placeholder="000.000.000-00"
                    className={`${campo} block mt-1 w-48 tabular-nums text-[15px]`}
                  />
                </label>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={ocupado || cpf.replace(/\D/g, "").length !== 11 || cpf.replace(/\D/g, "") === (aberto.cpf_extracted || "").replace(/\D/g, "")}
                >
                  {ocupado ? "Salvando..." : "Salvar CPF"}
                </button>
                {!duplicado && excluir}
                {aberto.excluido && (
                  <button type="button" className="btn-ghost" disabled={ocupado} onClick={() => mudarEstoque("restaurar")}>Restaurar</button>
                )}
              </form>
              {aviso && <p role="status" className={`text-[13px] ${aviso.tom === "ok" ? "text-success" : "text-danger"}`}>{aviso.msg}</p>}

              {duplicado && (
                <div className="rounded-md border border-danger bg-danger-muted p-4 space-y-3">
                  <p className="text-[14px] font-semibold text-danger">Esse CPF já existe no banco. Nada foi salvo ainda.</p>
                  <ul className="text-[13px] text-text-primary space-y-1">
                    {duplicado.docs.map((d) => (
                      <li key={d.id}>
                        <a className="underline underline-offset-2" target="_blank" rel="noreferrer" href={`/api/documento/${d.id}?viewerId=admin&admin=true`}>{d.file_name}</a>
                        {`: ${situacaoDe(d).nome.toLowerCase()}, enviado ${data(d.created_at)}`}
                      </li>
                    ))}
                    {duplicado.cadastro && <li>Cadastro de pessoa: {duplicado.cadastro}</li>}
                  </ul>
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" className="btn-ghost" disabled={ocupado} onClick={() => salvar(true)}>Salvar o CPF mesmo assim</button>
                    {excluir}
                  </div>
                  {aberto.status === "downloaded" && (
                    <p className="text-[12px] text-text-secondary">Este já foi baixado, por isso não pode ser excluído. Salve o CPF para ficar registrado.</p>
                  )}
                </div>
              )}

              <iframe
                key={aberto.id}
                title={aberto.file_name}
                src={`/api/documento/${aberto.id}?viewerId=admin&admin=true`}
                className="w-full h-[70vh] min-h-[420px] rounded-md border border-surface-border bg-surface-0"
              />
            </>
          )}
        </section>
      </div>
    </div>
  );
}
