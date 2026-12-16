// Extrai CPF do QR Code de CNH/RG digital ou de texto
export function extractCpfFromQr(qrData: string | null, text: string = ""): string | null {
  if (!qrData && !text) return null;

  // QR Code de CNH/RG digital traz dados estruturados; tenta vários padrões
  const dataToSearch = `${qrData || ""} ${text}`.toLowerCase();

  // Padrão comum em QR de documentos: CPF em sequência de 11 dígitos
  const cpfMatch = dataToSearch.match(/(?:cpf|cpf:|\|cpf\|)?(\d{3})(\d{3})(\d{3})(\d{2})/);
  if (cpfMatch) {
    return `${cpfMatch[1]}${cpfMatch[2]}${cpfMatch[3]}${cpfMatch[4]}`;
  }

  // Busca apenas 11 dígitos consecutivos (pode ser CPF)
  const digits = qrData?.match(/\d{11}/);
  if (digits) {
    return digits[0];
  }

  return null;
}

// Valida CPF (verifica dígitos verificadores)
export function isValidCpf(cpf: string): boolean {
  const clean = (cpf || "").replace(/\D/g, "");
  if (clean.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(clean)) return false; // Todos iguais

  // Validação de dígitos verificadores
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    sum += parseInt(clean[i]) * (10 - i);
  }
  let remainder = (sum * 10) % 11;
  if (remainder === 10 || remainder === 11) remainder = 0;
  if (remainder !== parseInt(clean[9])) return false;

  sum = 0;
  for (let i = 0; i < 10; i++) {
    sum += parseInt(clean[i]) * (11 - i);
  }
  remainder = (sum * 10) % 11;
  if (remainder === 10 || remainder === 11) remainder = 0;
  if (remainder !== parseInt(clean[10])) return false;

  return true;
}
