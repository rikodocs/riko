// Extrai o CPF do texto do PDF (ou do QR) de CNH/RG digital.
// Na dúvida devolve null: CPF errado é pior que CPF pendente.
export function extractCpfFromQr(qrData: string | null, text: string = ""): string | null {
  const source = `${text} ${qrData || ""}`;

  // Sem dígito antes ou depois, pra não recortar um pedaço de número maior.
  const pattern = /(?<!\d)\d{3}(\s?\.\s?)?\d{3}(\s?\.\s?)?\d{3}(\s?[-/]\s?)?\d{2}(?!\d)/g;

  const formatados = new Set<string>();
  const rotulados = new Set<string>();

  for (const m of source.matchAll(pattern)) {
    const cpf = m[0].replace(/\D/g, "");
    if (!isValidCpf(cpf)) continue;
    if (m[1] && m[2] && m[3]) formatados.add(cpf);
    // Número sem pontuação só vale logo depois de "CPF" (o nº de registro da CNH também tem 11 dígitos).
    else if (/cpf\W{0,20}$/i.test(source.slice(0, m.index))) rotulados.add(cpf);
  }

  const candidatos = formatados.size > 0 ? formatados : rotulados;
  return candidatos.size === 1 ? [...candidatos][0] : null;
}

// Valida CPF (verifica dígitos verificadores)
export function isValidCpf(cpf: string): boolean {
  const clean = (cpf || "").replace(/\D/g, "");
  if (clean.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(clean)) return false;

  const digito = (n: number) => {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += Number(clean[i]) * (n + 1 - i);
    return ((sum * 10) % 11) % 10;
  };
  return digito(9) === Number(clean[9]) && digito(10) === Number(clean[10]);
}
