import { NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase";
import { exigirAdmin } from "@/lib/admin-auth";

// Rota admin: lista sugestões e marca como lida.
// Sem auth própria — protegida pelo middleware do /admin.
export async function POST(request: Request) {
  const negado = exigirAdmin(request);
  if (negado) return negado;
  try {
    const supabase = createServerClient();
    const body = await request.json();
    const { action, id } = body as { action?: "list" | "marcar-lida" | "count"; id?: string };

    if (action === "count") {
      const { count } = await supabase
        .from("sugestoes")
        .select("id", { count: "exact", head: true })
        .eq("lido", false);
      return NextResponse.json({ nao_lidas: count || 0 });
    }

    if (action === "list") {
      const { data, error } = await supabase
        .from("sugestoes")
        .select("id, moderador_name, texto_original, texto_ia, lido, criado_em")
        .order("criado_em", { ascending: false })
        .limit(100);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({ sugestoes: data || [] });
    }

    if (action === "marcar-lida" && id) {
      const { error } = await supabase
        .from("sugestoes")
        .update({ lido: true })
        .eq("id", id);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Erro interno" }, { status: 500 });
  }
}
