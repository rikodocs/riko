import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { createServerClient } from "@/lib/supabase";
import { hashPassword } from "@/lib/password";
import { gerarCodigo6Digitos } from "@/lib/codigo-acesso";
import { PERMISSOES } from "@/lib/permissoes";
import { exigirAdmin } from "@/lib/admin-auth";

// Conta própria do admin dentro de viewer_users: um moderador com todas as
// áreas liberadas, usado só pela aba "Moderador" do painel do admin. Assim o
// admin tem os mesmos poderes de um moderador sem usar a conta de ninguém.
// Não dá pra entrar nela pela tela de login (a senha é aleatória e descartada).
const ADMIN_EMAIL = "admin@riko.interno";
const ADMIN_NAME = "Admin";

export async function POST(request: Request) {
  const negado = exigirAdmin(request);
  if (negado) return negado;
  try {
    const supabase = createServerClient();
    const tudoLiberado = Object.fromEntries(PERMISSOES.map((p) => [`acesso_${p.chave}`, true]));

    const { data: existing } = await supabase
      .from("viewer_users")
      .select("id, name")
      .eq("email", ADMIN_EMAIL)
      .maybeSingle();

    if (existing) {
      // Garante que continua ativa, moderador e com tudo liberado
      const { error } = await supabase
        .from("viewer_users")
        .update({ role: "moderador", active: true, ...tudoLiberado })
        .eq("id", existing.id);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({ id: existing.id, name: existing.name });
    }

    let lastError = "";
    for (let attempt = 0; attempt < 5; attempt++) {
      const { data, error } = await supabase
        .from("viewer_users")
        .insert({
          name: ADMIN_NAME,
          email: ADMIN_EMAIL,
          password_hash: hashPassword(randomBytes(24).toString("hex")),
          role: "moderador",
          code: gerarCodigo6Digitos(),
          ...tudoLiberado,
        })
        .select("id, name")
        .single();
      if (!error && data) return NextResponse.json({ id: data.id, name: data.name });
      lastError = error?.message || "";
      if (!/code/i.test(lastError)) break;
    }
    return NextResponse.json({ error: lastError || "Não foi possível criar a conta do admin." }, { status: 500 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro interno";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
