import type { Regra } from '../db/db';

/** "Padaria São João - 2" -> "padaria sao joao 2" (sem acentos, sem pontuação). */
export function normalizarTexto(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** A regra casa se o texto dela aparece como palavras inteiras na loja. */
export function regraCasa(textoRegra: string, loja: string): boolean {
  const t = normalizarTexto(textoRegra);
  if (!t) return false;
  return ` ${normalizarTexto(loja)} `.includes(` ${t} `);
}

/**
 * Regra que vale para esta loja. Se várias casam, vence a mais específica
 * (texto mais longo): "uber eats" ganha de "uber".
 */
export function regraParaLoja<T extends Pick<Regra, 'texto'>>(loja: string, regras: T[]): T | undefined {
  let melhor: T | undefined;
  let tamanho = 0;
  for (const r of regras) {
    const t = normalizarTexto(r.texto);
    if (t.length > tamanho && regraCasa(t, loja)) {
      melhor = r;
      tamanho = t.length;
    }
  }
  return melhor;
}

/** Sugestão de texto de regra a partir do nome da loja: "IFOOD *IFOOD" -> "ifood". */
export function sugerirTextoRegra(loja: string): string {
  const palavras = (s: string) =>
    normalizarTexto(s)
      .split(' ')
      .filter((p) => p.length > 1 && !/^\d+$/.test(p));
  const partes = loja.split('*');
  let escolha = palavras(partes[0]);
  // "PAG*FARMACIA X": a parte antes do * é só o intermediador de pagamento
  if (escolha.join(' ').length < 4 && partes[1]) escolha = palavras(partes[1]);
  if (!escolha.length) escolha = palavras(loja);
  return escolha.slice(0, 3).join(' ');
}
