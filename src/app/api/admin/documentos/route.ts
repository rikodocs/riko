import { NextResponse } from "next/server";
import { exigirAdmin } from "@/lib/admin-auth";
import { createServerClient } from "@/lib/supabase";
import { classifyDoc } from "@/lib/doc-classify";
import { extractCpfFromQr, isValidCpf } from "@/lib/extract-cpf";

// Estoque de documentos visto pelo admin. "CPF pendente" não é gravado: é todo
// CNH/RG digital já usado (baixado ou com operador) sem cpf_extracted.
// "Excluir" não apaga a linha: tira do estoque e mantém o CPF registrado.

const DIGITAIS = ["cnh_digital", "rg_digital"];
const TIPOS = ["cnh_digital", "rg_digital", "outros", "sem_tipo"];
const SITUACOES = ["disponivel", "operador", "usado", "pendente", "fila"];
const USADO = "status.eq.downloaded,and(status.eq.available,assigned_to.not.is.null)";
const MOTIVO = "Excluído pelo admin: CPF repetido";
const POR_PAGINA = 50;

type Supabase = ReturnType<typeof createServerClient>;

function filtrar(supabase: Supabase, tipo: string, situacao: string, colunas: string, head = false) {
  let q = supabase.from("documents").select(colunas, { count: "exact", head });
  q = q.or("doc_category.is.null,doc_category.neq.dividido");

  if (tipo === "sem_tipo") q = q.is("doc_category", null);
  else if (tipo === "outros") q = q.eq("doc_category", "outro");
  else if (tipo) q = q.eq("doc_category", tipo);

  if (situacao === "fila") q = q.eq("status", "pending_review");
  else if (situacao === "disponivel") q = q.eq("status", "available").is("assigned_to", null);
  else if (situacao === "operador") q = q.eq("status", "available").not("assigned_to", "is", null);
  else if (situacao === "usado") q = q.eq("status", "downloaded");
  else if (situacao === "recusado") q = q.in("status", ["rejected", "rejected_mod"]);
  else if (situacao === "pendente") {
    q = q.is("cpf_extracted", null).or(USADO);
    if (!tipo) q = q.in("doc_category", DIGITAIS);
  }
  return q;
}

/** Disponíveis cujo CPF já foi usado, ou repetidos entre si (fica só o mais antigo). */
async function repetidos(supabase: Supabase) {
  async function todos(usados: boolean) {
    const linhas: { id: string; cpf_extracted: string }[] = [];
    for (let de = 0; ; de += 1000) {
      let q = supabase.from("documents").select("id, cpf_extracted").not("cpf_extracted", "is", null);
      q = usados ? q.or(USADO) : q.eq("status", "available").is("assigned_to", null);
      const { data, error } = await q.order("created_at").order("id").range(de, de + 999);
      if (error) throw new Error(error.message);
      linhas.push(...(data || []));
      if (!data || data.length < 1000) return linhas;
    }
  }
  const [usados, livres] = await Promise.all([todos(true), todos(false)]);
  const vistos = new Set(usados.map((d) => d.cpf_extracted));
  return livres.filter((d) => {
    if (vistos.has(d.cpf_extracted)) return true;
    vistos.add(d.cpf_extracted);
    return false;
  });
}

interface Linha {
  id: string; file_name: string; file_type: string; status: string; doc_category: string | null;
  cpf_extracted: string | null; created_at: string; assigned_at: string | null; downloaded_at: string | null;
  assigned_to: string | null; moderated_by: string | null; reject_reason: string | null; person_id: string | null;
}
const COLUNAS =
  "id, file_name, file_type, status, doc_category, cpf_extracted, created_at, assigned_at, downloaded_at, assigned_to, moderated_by, reject_reason, person_id";

async function comNomes(supabase: Supabase, linhas: Linha[]) {
  const ids = (l: (string | null)[]) => [...new Set(l.filter(Boolean) as string[])];
  const usuarios = ids(linhas.flatMap((l) => [l.assigned_to, l.moderated_by]));
  const pessoas = ids(linhas.map((l) => l.person_id));
  const nomes = new Map<string, string>();
  for (const [tabela, lista] of [["viewer_users", usuarios], ["people", pessoas]] as const) {
    if (!lista.length) continue;
    const { data } = await supabase.from(tabela).select("id, name").in("id", lista);
    data?.forEach((r) => nomes.set(r.id, r.name));
  }
  return linhas.map(({ assigned_to, moderated_by, person_id, ...l }) => ({
    ...l,
    operador: (assigned_to && nomes.get(assigned_to)) || null,
    moderador: (moderated_by && nomes.get(moderated_by)) || null,
    pessoa: (person_id && nomes.get(person_id)) || null,
    excluido: l.reject_reason === MOTIVO,
  }));
}

function falhar(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

export async function POST(request: Request) {
  const negado = exigirAdmin(request);
  if (negado) return negado;

  try {
    const supabase = createServerClient();
    const body = await request.json();
    const action = body.action as string;

    if (action === "resumo") {
      const celulas = await Promise.all(
        TIPOS.flatMap((tipo) =>
          SITUACOES.map(async (situacao) => {
            const { count, error } = await filtrar(supabase, tipo, situacao, "id", true);
            falhar(error);
            return { tipo, situacao, total: count || 0 };
          })
        )
      );
      const recusados = await filtrar(supabase, "", "recusado", "id", true);
      falhar(recusados.error);
      return NextResponse.json({
        celulas,
        recusados: recusados.count || 0,
        repetidos: (await repetidos(supabase)).length,
      });
    }

    if (action === "lista") {
      const tipo = TIPOS.includes(body.tipo) ? (body.tipo as string) : "";
      const situacao = String(body.situacao || "");
      const busca = String(body.busca || "").trim();
      const pagina = Math.max(0, Number(body.pagina) || 0);

      let q = filtrar(supabase, tipo, situacao, COLUNAS);
      if (situacao === "repetido") {
        const ids = (await repetidos(supabase)).map((d) => d.id);
        // Lista paginada em memória pra não estourar o tamanho da URL.
        const fatia = ids.slice(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA);
        if (!fatia.length) return NextResponse.json({ docs: [], total: ids.length });
        const { data, error } = await supabase.from("documents").select(COLUNAS).in("id", fatia);
        falhar(error);
        return NextResponse.json({ docs: await comNomes(supabase, (data || []) as Linha[]), total: ids.length });
      }
      if (busca) {
        // Só dígitos e pontuação de CPF: busca por CPF. Senão, pelo nome do arquivo.
        if (/^[\d.\-\s]{3,}$/.test(busca)) q = q.ilike("cpf_extracted", `%${busca.replace(/\D/g, "")}%`);
        else q = q.ilike("file_name", `%${busca.replace(/[\\%_]/g, "\\$&")}%`);
      }
      const { data, count, error } = await q
        .order("created_at", { ascending: false })
        .order("id")
        .range(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA - 1);
      falhar(error);
      return NextResponse.json({ docs: await comNomes(supabase, (data || []) as unknown as Linha[]), total: count || 0 });
    }

    if (action === "cpf" && body.docId) {
      const cpf = String(body.cpf || "").replace(/\D/g, "");
      if (!isValidCpf(cpf)) return NextResponse.json({ error: "CPF inválido. Confira os 11 dígitos." }, { status: 400 });

      if (!body.mesmoAssim) {
        const formatado = cpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
        const outros = await supabase
          .from("documents")
          .select(COLUNAS)
          .in("cpf_extracted", [cpf, formatado])
          .neq("id", body.docId)
          .or("doc_category.is.null,doc_category.neq.dividido")
          .order("created_at")
          .limit(20);
        falhar(outros.error);
        const cadastro = await supabase.from("people").select("name").in("cpf", [cpf, formatado]).limit(1);
        falhar(cadastro.error);
        if (outros.data?.length || cadastro.data?.length) {
          return NextResponse.json(
            {
              error: "Esse CPF já existe no banco.",
              duplicados: await comNomes(supabase, (outros.data || []) as Linha[]),
              cadastro: cadastro.data?.length ? cadastro.data[0].name || "sem nome" : null,
            },
            { status: 409 }
          );
        }
      }
      const { error } = await supabase.from("documents").update({ cpf_extracted: cpf }).eq("id", body.docId);
      falhar(error);
      return NextResponse.json({ ok: true, cpf });
    }

    if (action === "excluir" && body.docId) {
      // Documento já baixado nunca é excluído: é o registro de que o CPF foi usado.
      const { data, error } = await supabase
        .from("documents")
        .update({ status: "rejected", reject_reason: MOTIVO, assigned_to: null, assigned_at: null })
        .eq("id", body.docId)
        .in("status", ["available", "pending_review"])
        .select("id");
      falhar(error);
      if (!data?.length) return NextResponse.json({ error: "Esse documento não pode ser excluído." }, { status: 409 });
      return NextResponse.json({ ok: true });
    }

    if (action === "restaurar" && body.docId) {
      const { data: doc, error } = await supabase
        .from("documents").select("doc_category")
        .eq("id", body.docId).eq("status", "rejected").eq("reject_reason", MOTIVO).single();
      falhar(error);
      const { error: e } = await supabase
        .from("documents")
        .update({
          status: DIGITAIS.includes(doc?.doc_category) ? "available" : "pending_review",
          reject_reason: null,
        })
        .eq("id", body.docId);
      falhar(e);
      return NextResponse.json({ ok: true });
    }

    if (action === "fila-cpf") {
      // Digitais (ou sem tipo) sem CPF, em estoque ou já usados. Paginado por id.
      let q = supabase
        .from("documents")
        .select("id, file_type")
        .is("cpf_extracted", null)
        .in("status", ["available", "downloaded"])
        .or(`doc_category.is.null,doc_category.in.(${DIGITAIS.join(",")})`)
        .order("id")
        .limit(500);
      if (body.depois) q = q.gt("id", body.depois as string);
      const { data, error } = await q;
      falhar(error);
      return NextResponse.json({ docs: data || [] });
    }

    if (action === "ler" && body.docId) {
      const { data: doc, error } = await supabase
        .from("documents")
        .select("qr_data, doc_category, cpf_extracted")
        .eq("id", body.docId)
        .in("status", ["available", "downloaded"])
        .single();
      falhar(error);
      const text = (body.text as string) || "";
      const lido = classifyDoc(doc!.qr_data, text);
      // Só grava o tipo quando é certamente digital; "outro" por falta de texto não vale.
      const categoria = doc!.doc_category ?? (DIGITAIS.includes(lido) ? lido : null);
      const cpf = categoria && DIGITAIS.includes(categoria) ? extractCpfFromQr(doc!.qr_data, text) : null;

      if (!doc!.doc_category && categoria) {
        const { error: e } = await supabase
          .from("documents").update({ doc_category: categoria })
          .eq("id", body.docId).is("doc_category", null);
        falhar(e);
      }
      if (cpf && !doc!.cpf_extracted) {
        const { error: e } = await supabase
          .from("documents").update({ cpf_extracted: cpf })
          .eq("id", body.docId).is("cpf_extracted", null);
        falhar(e);
      }
      return NextResponse.json({ preenchido: !!cpf });
    }

    return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Erro interno" }, { status: 500 });
  }
}
