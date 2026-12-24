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

/** Palavras da operação, não da loja: "Compra no débito - PADARIA X" é a PADARIA X. */
const DA_OPERACAO = new Set(
  'compra compras no na de do da em para pelo pela por via com cartao credito debito pix qr code enviado enviada transf transferencia ted doc pagamento pagto pgto aprovada aprovado realizada realizado efetuada efetuado'.split(
    ' ',
  ),
);

/**
 * Sugestão de texto de regra a partir do nome da loja: "IFOOD *IFOOD" -> "ifood".
 * O texto é sempre um trecho seguido do nome, senão a regra não casaria com a própria loja.
 */
export function sugerirTextoRegra(loja: string): string {
  const trecho = (s: string) => {
    const p = normalizarTexto(s).split(' ').filter(Boolean);
    // começo: palavras da operação e números de documento
    while (p.length > 1 && (DA_OPERACAO.has(p[0]) || /^\d{3,}$/.test(p[0]))) p.shift();
    const curto = p.slice(0, 3);
    // fim: número da filial e letras soltas
    while (curto.length > 1 && (/^\d+$/.test(curto[curto.length - 1]) || curto[curto.length - 1].length < 2)) curto.pop();
    return curto.join(' ');
  };
  const partes = loja.split('*');
  const antes = trecho(partes[0]);
  // "PAG*FARMACIA X": a parte antes do * é só o intermediador de pagamento
  if (antes.length < 4 && partes[1]?.trim()) return trecho(partes[1]);
  return antes || trecho(loja);
}
