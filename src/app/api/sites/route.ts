import { bloqueioModerador } from "@/lib/permissoes";
import { NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase";
import { getViewerRole } from "@/lib/viewer-role";
import { parseSites } from "@/lib/sites";

// O banco devolve no máximo 1000 linhas por consulta (um .limit() maior não
// muda isso), então a lista completa é buscada em páginas.
const PAGINA = 1000;

async function buscarTudo<T>(
  pagina: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[]> {
  const tudo: T[] = [];
  for (let de = 0; ; de += PAGINA) {
    const { data, error } = await pagina(de, de + PAGINA - 1);
    if (error) throw new Error(error.message);
    tudo.push(...(data || []));
    if (!data || data.length < PAGINA) return tudo;
  }
}

// .in() com lista grande estoura o tamanho da URL: consulta em lotes
async function buscarEmLotes<T>(
  valores: string[],
  consulta: (lote: string[]) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[]> {
  const tudo: T[] = [];
  for (let i = 0; i < valores.length; i += 100) {
    const { data, error } = await consulta(valores.slice(i, i + 100));
    if (error) throw new Error(error.message);
    tudo.push(...(data || []));
  }
  return tudo;
}

// Quais destes CNPJs algum operador já pegou. Olha os sites pegos e o
// histórico permanente (cnpjs_usados, migration v25), que sobrevive ao zerar.
async function cnpjsUsados(
  supabase: ReturnType<typeof createServerClient>,
  cnpjs: string[]
): Promise<Set<string>> {
  const [pegos, historico] = await Promise.all([
    buscarEmLotes(cnpjs, (lote) =>
      supabase.from("sites").select("cnpj").not("claimed_by", "is", null).in("cnpj", lote)
    ),
    buscarEmLotes(cnpjs, async (lote) => {
      const { data, error } = await supabase.from("cnpjs_usados").select("cnpj").in("cnpj", lote);
      // Tabela ainda não criada (v25 não rodou): vale só a checagem nos sites
      if (error && (error.code === "PGRST205" || error.code === "42P01")) return { data: [], error: null };
      return { data, error };
    }),
  ]);
  return new Set([...pegos, ...historico].map((r) => r.cnpj as string));
}

// Moderador: vê tudo, adiciona e remove.
// Operador: vê só o que ele pegou e pega o próximo da fila (1 por vez).
export async function POST(request: Request) {
  try {
    const supabase = createServerClient();
    const body = await request.json();
    const { viewerId, action, text, ids, scope } = body as {
      viewerId?: string;
      action?: "list" | "add" | "delete" | "claim" | "clear";
      text?: string;
      ids?: string[];
      scope?: "fila" | "tudo";
    };

    const bloqueio = await bloqueioModerador(supabase, viewerId, "sites");
    if (bloqueio) return bloqueio;
    const role = await getViewerRole(supabase, viewerId);
    if (!role || !viewerId) {
      return NextResponse.json({ error: "Acesso negado." }, { status: 403 });
    }

    async function countAvailable() {
      const { count } = await supabase
        .from("sites")
        .select("id", { count: "exact", head: true })
        .is("claimed_by", null);
      return count || 0;
    }

    if (action === "list") {
      const available = await countAvailable();

      if (role === "operador") {
        const meus = await buscarTudo((de, ate) =>
          supabase
            .from("sites")
            .select("id, cnpj, url, claimed_at")
            .eq("claimed_by", viewerId)
            .order("claimed_at", { ascending: false })
            .order("id")
            .range(de, ate)
        );
        return NextResponse.json({ sites: meus, available });
      }

      // Desempate por id: uma lista colada entra toda com o mesmo created_at
      const data = await buscarTudo((de, ate) =>
        supabase
          .from("sites")
          .select("id, cnpj, url, created_by, created_at, claimed_at, claimer:viewer_users!claimed_by(name)")
          .order("created_at", { ascending: false })
          .order("id")
          .range(de, ate)
      );
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const sites = (data as any[]).map((s) => ({
        ...s,
        claimer: Array.isArray(s.claimer) ? s.claimer[0] ?? null : s.claimer,
      }));
      return NextResponse.json({ sites, available });
    }

    if (action === "claim") {
      if (role !== "operador") {
        return NextResponse.json({ error: "Só operadores pegam sites." }, { status: 403 });
      }
      // Pega o mais antigo da fila cujo CNPJ ninguém usou ainda. Atualização
      // condicional (só se ainda estiver livre): se outro operador pegou no
      // mesmo instante, tenta o próximo — nunca dois ficam com o mesmo site.
      const LOTE = 100;
      let pulados = 0;
      const recusados = new Set<string>(); // o banco recusou: CNPJ já usado
      for (let attempt = 0; attempt < 20; attempt++) {
        const { data: fila, error: filaErro } = await supabase
          .from("sites")
          .select("id, cnpj")
          .is("claimed_by", null)
          .order("created_at", { ascending: true })
          .order("id")
          .range(pulados, pulados + LOTE - 1);
        if (filaErro) return NextResponse.json({ error: filaErro.message }, { status: 500 });
        if (!fila || fila.length === 0) {
          return NextResponse.json(
            {
              error:
                pulados > 0
                  ? "Só sobraram na fila CNPJs que já foram usados. Peça pro moderador cadastrar novos."
                  : "Não há sites disponíveis na fila.",
            },
            { status: 404 }
          );
        }
        const usados = await cnpjsUsados(supabase, fila.map((s) => s.cnpj));
        const proximo = fila.find((s) => !usados.has(s.cnpj) && !recusados.has(s.id));
        if (!proximo) {
          pulados += fila.length;
          continue;
        }
        const { data: claimed, error } = await supabase
          .from("sites")
          .update({ claimed_by: viewerId, claimed_at: new Date().toISOString() })
          .eq("id", proximo.id)
          .is("claimed_by", null)
          .select("id, cnpj, url, claimed_at");
        // 23505: o banco diz que este CNPJ já foi usado; pula ele e segue a fila
        if (error?.code === "23505") {
          recusados.add(proximo.id);
          continue;
        }
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
        if (claimed && claimed.length > 0) {
          return NextResponse.json({ ok: true, site: claimed[0], available: await countAvailable() });
        }
      }
      return NextResponse.json({ error: "Fila movimentada, tente de novo." }, { status: 409 });
    }

    if (role !== "moderador") {
      return NextResponse.json({ error: "Só moderadores podem alterar os sites." }, { status: 403 });
    }

    if (action === "add") {
      const parsed = parseSites(text || "");
      if (parsed.sites.length === 0) {
        return NextResponse.json(
          { error: "Não encontrei nenhum CNPJ + URL no texto.", invalid: parsed.invalid },
          { status: 400 }
        );
      }

      // Nunca repete: pula CNPJ que já está na fila, que já foi usado (mesmo
      // que o site tenha sido zerado depois) e URL já cadastrada.
      const cnpjs = parsed.sites.map((s) => s.cnpj);
      const [usados, naFila, urls] = await Promise.all([
        cnpjsUsados(supabase, cnpjs),
        buscarEmLotes(cnpjs, (lote) =>
          supabase.from("sites").select("cnpj").is("claimed_by", null).in("cnpj", lote)
        ),
        buscarEmLotes(parsed.sites.map((s) => s.url), (lote) =>
          supabase.from("sites").select("url").in("url", lote)
        ),
      ]);
      const naFilaSet = new Set(naFila.map((r) => r.cnpj));
      const urlSet = new Set(urls.map((r) => r.url.toLowerCase()));

      const jaUsados = parsed.sites.filter((s) => usados.has(s.cnpj));
      const jaNaFila = parsed.sites.filter(
        (s) => !usados.has(s.cnpj) && (naFilaSet.has(s.cnpj) || urlSet.has(s.url.toLowerCase()))
      );
      const fresh = parsed.sites.filter(
        (s) => !usados.has(s.cnpj) && !naFilaSet.has(s.cnpj) && !urlSet.has(s.url.toLowerCase())
      );

      if (fresh.length > 0) {
        const { error } = await supabase
          .from("sites")
          .insert(fresh.map((s) => ({ cnpj: s.cnpj, url: s.url, created_by: viewerId })));
        if (error?.code === "23505") {
          return NextResponse.json(
            { error: "Alguém cadastrou um desses CNPJs agora mesmo. Nada foi salvo; clique em Adicionar de novo." },
            { status: 409 }
          );
        }
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      }

      return NextResponse.json({
        ok: true,
        added: fresh.length,
        used: jaUsados.map((s) => s.cnpj),
        queued: jaNaFila.map((s) => s.cnpj),
        repeated: parsed.repeated,
        invalid: parsed.invalid,
      });
    }

    if (action === "delete") {
      if (!Array.isArray(ids) || ids.length === 0) {
        return NextResponse.json({ error: "Nada selecionado." }, { status: 400 });
      }
      const { error } = await supabase.from("sites").delete().in("id", ids);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({ ok: true });
    }

    // Zera o que ESTE moderador cadastrou, pra ele começar uma lista nova.
    // scope "fila": só os que ninguém pegou ainda (os já pegos ficam).
    // scope "tudo" (padrão): na fila e já pegos.
    // Não mexe no que outro login cadastrou.
    if (action === "clear") {
      let query = supabase
        .from("sites")
        .delete({ count: "exact" })
        .eq("created_by", viewerId);
      if (scope === "fila") query = query.is("claimed_by", null);
      const { error, count } = await query;
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({ ok: true, removed: count || 0 });
    }

    return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro interno";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
