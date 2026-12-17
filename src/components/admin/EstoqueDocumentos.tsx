"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { fetchDocBlob, readQrFromBlob } from "@/lib/qr-reader";

type Tipo = "cnh_digital" | "rg_digital" | "sem_tipo" | "outros";
type Situacao = "fila" | "disponivel" | "operador" | "usado" | "pendente" | "repetido";
interface Resumo {
  celulas: { tipo: Tipo; situacao: Situacao; total: number }[];
  recusados: number;
  repetidos: number;
}
const LINHAS: { tipo: Tipo; nome: string; ajuda: string }[] = [
  { tipo: "cnh_digital", nome: "CNH digital", ajuda: "Vai direto pro estoque" },
  { tipo: "rg_digital", nome: "RG digital", ajuda: "Vai direto pro estoque" },
  { tipo: "outros", nome: "Outros", ajuda: "Documento físico e lixo" },
  { tipo: "sem_tipo", nome: "Sem tipo", ajuda: "Ainda não foram lidos" },
];

const COLUNAS: { situacao: Situacao; nome: string }[] = [
  { situacao: "disponivel", nome: "Disponível" },
  { situacao: "operador", nome: "Com operador" },
  { situacao: "usado", nome: "Já baixado" },
  { situacao: "pendente", nome: "CPF pendente" },
  { situacao: "fila", nome: "Na moderação" },
];

async function api(body: Record<string, unknown>) {
  const r = await fetch("/api/admin/documentos", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const b = await r.json();
  if (!r.ok) throw new Error(b.error || "Não foi possível falar com o servidor.");
  return b;
}

export default function EstoqueDocumentos({ versao }: { versao: number }) {
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [erro, setErro] = useState("");
  const [preenchendo, setPreenchendo] = useState<{ lidos: number; achados: number; falhas: number } | null>(null);
  const [fim, setFim] = useState("");
  const parar = useRef(false);

  const carregar = useCallback(async () => {
    try {
      setResumo(await api({ action: "resumo" }));
      setErro("");
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao carregar.");
    }
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar, versao]);

  useEffect(() => () => { parar.current = true; }, []);

  async function preencherTodos() {
    parar.current = false;
    setFim("");
    const n = { lidos: 0, achados: 0, falhas: 0 };
    setPreenchendo({ ...n });
    let depois = "";
    try {
      while (!parar.current) {
        const { docs: lote } = (await api({ action: "fila-cpf", depois })) as { docs: { id: string; file_type: string }[] };
        if (lote.length === 0) break;
        depois = lote[lote.length - 1].id;

        let i = 0;
        await Promise.all(
          Array.from({ length: 6 }, async () => {
            while (i < lote.length && !parar.current) {
              const doc = lote[i++];
              try {
                const blob = await fetchDocBlob(doc.id);
                const { text } = await readQrFromBlob(blob, doc.file_type, true);
                const r = await api({ action: "ler", docId: doc.id, text });
                if (r.preenchido) n.achados++;
              } catch {
                n.falhas++;
              }
              n.lidos++;
              setPreenchendo({ ...n });
            }
          })
        );
      }
      setFim(
        `${n.lidos} documentos lidos, ${n.achados} CPFs preenchidos` +
          (n.falhas ? `, ${n.falhas} com erro de leitura.` : ".") +
          " Os que sobrarem precisam ser digitados."
      );
    } catch (e) {
      setErro(e instanceof Error ? e.message : "A leitura parou.");
    }
    setPreenchendo(null);
    carregar();
  }

  const total = (tipo: Tipo, situacao: Situacao) =>
    resumo?.celulas.find((c) => c.tipo === tipo && c.situacao === situacao)?.total ?? 0;
  const soma = (situacao: Situacao) => LINHAS.reduce((s, l) => s + total(l.tipo, situacao), 0);
  const pendentes = total("cnh_digital", "pendente") + total("rg_digital", "pendente");

  return (
    <section className="glass-static rounded-lg p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-[17px] font-bold text-text-primary">Estoque de documentos</h2>
          <p className="text-[13px] text-text-secondary mt-1">Clique num número para ver os documentos.</p>
        </div>
        {preenchendo ? (
          <button className="btn-ghost" onClick={() => { parar.current = true; }}>Parar leitura</button>
        ) : (
          <button className="btn-primary" onClick={preencherTodos} disabled={!resumo}>Preencher CPFs</button>
        )}
      </div>

      <div aria-live="polite" className="text-[13px] space-y-2">
        {erro && <p className="text-danger">{erro}</p>}
        {preenchendo && (
          <p className="text-text-secondary tabular-nums">
            Lendo: {preenchendo.lidos} documentos, {preenchendo.achados} CPFs encontrados. Deixe esta página aberta.
          </p>
        )}
        {fim && <p className="text-success">{fim}</p>}
        {!preenchendo && pendentes > 0 && (
          <p className="text-warning">
            {pendentes} {pendentes === 1 ? "documento digital já usado está" : "documentos digitais já usados estão"} sem CPF.
            Enquanto faltar, não dá para saber se um documento novo é repetido.
          </p>
        )}
        {!!resumo?.repetidos && (
          <Link className="text-danger underline underline-offset-2" href="/admin/dashboard/documentos?situacao=repetido">
            {resumo.repetidos} no estoque com CPF repetido
          </Link>
        )}
      </div>

      {!resumo ? (
        !erro && <p className="text-[13px] text-text-tertiary">Carregando...</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left tabular-nums">
            <thead>
              <tr className="border-b border-surface-border text-[12px] text-text-secondary">
                <th scope="col" className="py-2 font-medium">Tipo</th>
                {COLUNAS.map((c) => (
                  <th key={c.situacao} scope="col" className="py-2 px-2 font-medium text-right">{c.nome}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {LINHAS.map((l) => (
                <tr key={l.tipo} className="border-b border-surface-border">
                  <th scope="row" className="py-3 pr-2">
                    <span className="block text-[14px] font-semibold text-text-primary">{l.nome}</span>
                    <span className="block text-[12px] font-normal text-text-tertiary">{l.ajuda}</span>
                  </th>
                  {COLUNAS.map((c) => {
                    const n = total(l.tipo, c.situacao);
                    // CPF só importa para documento digital.
                    const naoSeAplica = c.situacao === "pendente" && l.tipo === "outros";
                    return (
                      <td key={c.situacao} className="py-2 px-1 text-right">
                        {naoSeAplica || n === 0 ? (
                          <span className="px-3 text-[14px] text-text-disabled">{naoSeAplica ? "não usa" : 0}</span>
                        ) : (
                          <Link
                            href={`/admin/dashboard/documentos?tipo=${l.tipo}&situacao=${c.situacao}`}
                            className={`inline-flex min-w-11 h-11 px-3 items-center justify-center rounded-md text-[20px] font-bold hover:bg-glass-hover focus-visible:outline-2 focus-visible:outline-primary ${
                              c.situacao === "pendente" ? "text-warning" : c.situacao === "disponivel" ? "text-success" : "text-text-primary"
                            }`}
                          >
                            {n}
                          </Link>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
              <tr className="text-[14px] font-semibold text-text-secondary">
                <th scope="row" className="py-3 text-left">Total</th>
                {COLUNAS.map((c) => (
                  <td key={c.situacao} className="py-3 px-4 text-right">{soma(c.situacao)}</td>
                ))}
              </tr>
            </tbody>
          </table>
          <p className="text-[12px] text-text-tertiary mt-2">
            CPF pendente já está contado em Com operador e Já baixado. Recusados: {resumo.recusados}.
          </p>
        </div>
      )}

    </section>
  );
}
