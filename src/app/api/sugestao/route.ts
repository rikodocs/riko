import { NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase";
import { getViewerRole } from "@/lib/viewer-role";
import { getIaConfig } from "@/lib/ia/config";
import Anthropic from "@anthropic-ai/sdk";

export async function POST(request: Request) {
  try {
    const supabase = createServerClient();
    const body = await request.json();
    const { viewerId, texto } = body as { viewerId?: string; texto?: string };

    if (!viewerId || !texto?.trim()) {
      return NextResponse.json({ error: "Dados incompletos." }, { status: 400 });
    }

    const role = await getViewerRole(supabase, viewerId);
    if (!role) {
      return NextResponse.json({ error: "Acesso negado." }, { status: 403 });
    }

    // Busca nome do usuário
    const { data: viewer } = await supabase
      .from("viewer_users")
      .select("name")
      .eq("id", viewerId)
      .single();

    // Chama a IA para melhorar e formatar a sugestão
    let textoIa: string | null = null;
    const iaConfig = await getIaConfig(supabase);
    if (iaConfig) {
      try {
        const client = new Anthropic({ apiKey: iaConfig.apiKey });
        const msg = await client.messages.create({
          model: iaConfig.modelo,
          max_tokens: 1024,
          messages: [
            {
              role: "user",
              content: `Você é um assistente que ajuda a formatar sugestões de melhoria para um sistema interno.
O usuário "${viewer?.name || "Moderador"}" enviou a seguinte sugestão:

"${texto.trim()}"

Reescreva essa sugestão de forma clara, objetiva e bem estruturada para o administrador ler.
Mantenha o conteúdo original — apenas organize e melhore a clareza do texto.
Responda apenas com o texto reformulado, sem introdução ou explicação.`,
            },
          ],
        });
        const content = msg.content[0];
        if (content.type === "text") textoIa = content.text.trim();
      } catch {
        // IA falhou — salva mesmo assim com texto original
      }
    }

    const { error } = await supabase.from("sugestoes").insert({
      moderador_id: viewerId,
      moderador_name: viewer?.name || null,
      texto_original: texto.trim(),
      texto_ia: textoIa,
    });

    if (error) {
      return NextResponse.json({ error: "Não foi possível salvar a sugestão." }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Erro interno" }, { status: 500 });
  }
}
