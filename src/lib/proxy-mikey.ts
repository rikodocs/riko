import type { createServerClient } from "@/lib/supabase";

const MIKEY_URL = "https://www.mikeyads.io/api/equipe/proxy";

// Cada fornecedor usa a própria chave (só em variável de ambiente).
export const KEY_ENV: Record<string, string> = {
  riko: "MIKEYADS_API_KEY",
  hustleads: "MIKEYADS_API_KEY_HUSTLEADS",
};

export async function mikey(provider: string, method: "POST" | "DELETE", query = "", body?: unknown) {
  const envName = KEY_ENV[provider] || KEY_ENV.riko;
  const key = process.env[envName];
  if (!key) return { status: 500, data: { ok: false, error: `Chave de proxy não configurada no servidor (${envName}).` }, semJson: false, retryAfter: null };
  try {
    const r = await fetch(`${MIKEY_URL}${query}`, {
      method,
      headers: { "x-api-key": key, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      // Repondo estoque, a Mikey Ads pode levar ~50s pra responder.
      signal: AbortSignal.timeout(55000),
      cache: "no-store",
    });
    let semJson = false;
    const data = await r.json().catch(() => {
      semJson = true;
      return { ok: false };
    });
    return { status: r.status, data, semJson, retryAfter: r.headers.get("retry-after") };
  } catch {
    return { status: 0, data: { ok: false }, semJson: true, retryAfter: null };
  }
}

export const SEM_CONEXAO = "Sem conexão com a Mikey Ads. Ela não respondeu; tente de novo em instantes.";

// A Mikey pode mandar a mensagem em campos diferentes.
export function mikeyMsg(data: Record<string, unknown> | null | undefined): string | undefined {
  const m = data?.erro ?? data?.error ?? data?.mensagem ?? data?.message;
  return typeof m === "string" && m.trim() ? m.trim() : undefined;
}

// Traduz uma recusa da Mikey Ads ao gerar na resposta que o painel recebe.
// `mikey` é o status original (0 = sem resposta utilizável).
export function falhaGerar(r: { status: number; data: Record<string, unknown>; semJson: boolean; retryAfter: string | null }) {
  if (r.status === 0 || r.semJson) return { http: 502, body: { error: SEM_CONEXAO, mikey: 0 } };
  const error = mikeyMsg(r.data) || `Não foi possível gerar o proxy (Mikey Ads respondeu ${r.status}).`;
  const http = [400, 401, 429, 503].includes(r.status) ? r.status : 502;
  if (r.status !== 429) return { http, body: { error, mikey: r.status } };
  const seg = Number(r.data?.tente_em_segundos ?? r.retryAfter);
  return { http, body: { error, mikey: 429, tente_em_segundos: Number.isFinite(seg) && seg > 0 ? Math.ceil(seg) : null } };
}

export const PRAZOS_DIAS = [1, 3, 7, 15, 30, 60, 90];

// Desativa na Mikey Ads os proxies vencidos e marca como "expirado".
export async function expirarVencidos(supabase: ReturnType<typeof createServerClient>, limite = 25) {
  const { data: vencidos } = await supabase
    .from("proxies").select("id, provider").eq("status", "ativo")
    .not("expira_em", "is", null).lte("expira_em", new Date().toISOString()).limit(limite);
  let feitos = 0;
  for (const px of vencidos || []) {
    const { status, data } = await mikey(px.provider || "riko", "DELETE", `?id=${encodeURIComponent(px.id)}`);
    if ((status === 200 && data?.ok) || status === 404) {
      await supabase.from("proxies").update({ status: "expirado", liberado_em: new Date().toISOString() }).eq("id", px.id);
      feitos++;
    }
  }
  return feitos;
}
