import { NextResponse } from "next/server";
import { COOKIE_ADMIN, DURACAO_SESSAO, SENHA_MINIMA, criarSessao, ehAdmin, senhaAdmin, senhaConfere } from "@/lib/admin-auth";

export async function GET(request: Request) {
  return NextResponse.json({ ok: ehAdmin(request) }, { status: ehAdmin(request) ? 200 : 401 });
}

export async function POST(request: Request) {
  const senha = senhaAdmin();
  if (!senha) {
    return NextResponse.json(
      { error: `Configure a variável ADMIN_PASSWORD (mínimo ${SENHA_MINIMA} caracteres) no servidor.` },
      { status: 503 }
    );
  }
  const body = await request.json().catch(() => ({}));
  if (!senhaConfere(String(body.senha || ""))) {
    await new Promise((r) => setTimeout(r, 1000));
    return NextResponse.json({ error: "Senha incorreta." }, { status: 401 });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(COOKIE_ADMIN, criarSessao(senha), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: DURACAO_SESSAO,
  });
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(COOKIE_ADMIN);
  return res;
}
