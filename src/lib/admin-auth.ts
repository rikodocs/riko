import { createHash, createHmac, timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";

// Sessão do admin: cookie httpOnly assinado com a senha (trocar a senha derruba as sessões).
export const COOKIE_ADMIN = "riko_admin";
export const DURACAO_SESSAO = 60 * 60 * 12;
export const SENHA_MINIMA = 12;

/** null quando ADMIN_PASSWORD não está configurada ou é curta demais: ninguém entra. */
export function senhaAdmin(): string | null {
  const s = process.env.ADMIN_PASSWORD;
  return s && s.length >= SENHA_MINIMA ? s : null;
}

function igual(a: string, b: string) {
  const h = (x: string) => createHash("sha256").update(x).digest();
  return timingSafeEqual(h(a), h(b));
}

export function senhaConfere(tentativa: string) {
  const s = senhaAdmin();
  return !!s && igual(tentativa, s);
}

function assinar(expira: string, senha: string) {
  return createHmac("sha256", senha).update(expira).digest("hex");
}

export function criarSessao(senha: string) {
  const expira = String(Date.now() + DURACAO_SESSAO * 1000);
  return `${expira}.${assinar(expira, senha)}`;
}

export function ehAdmin(request: Request) {
  const senha = senhaAdmin();
  const cookie = request.headers.get("cookie")?.match(new RegExp(`(?:^|;\\s*)${COOKIE_ADMIN}=([^;]+)`))?.[1];
  if (!senha || !cookie) return false;
  const [expira, assinatura] = cookie.split(".");
  return !!assinatura && Number(expira) > Date.now() && igual(assinatura, assinar(expira, senha));
}

/** Uso: `const negado = exigirAdmin(request); if (negado) return negado;` */
export function exigirAdmin(request: Request) {
  return ehAdmin(request) ? null : NextResponse.json({ error: "Entre no painel do admin de novo." }, { status: 401 });
}
