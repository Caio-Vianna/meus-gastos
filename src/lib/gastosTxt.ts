// Leitura do gastos.txt gerado pelo Atalhos do iPhone:
//
//   ###
//   2026-01-15T12:30:45-03:00 | Banco Exemplo
//   Compra aprovada
//   Compra de R$ 32,90 em IFOOD
//
// Tudo aqui é puro (sem banco de dados), para ser testado com textos fictícios.

import { dataSP } from './dates';
import { sha256Hex } from './hash';
import { lerReais } from './money';
import { normalizarTexto } from './regras';

export interface Registro {
  /** Registro completo normalizado (cabeçalho + corpo): é dele que sai a impressão digital. */
  bruto: string;
  dataHora: Date | null;
  banco: string;
  corpo: string;
}

export type MotivoIgnorado = 'codigo' | 'recusada' | 'pix-recebido' | 'propaganda' | 'fatura-cartao';

export const TEXTO_IGNORADO: Record<MotivoIgnorado, string> = {
  codigo: 'Códigos de segurança',
  recusada: 'Compras recusadas',
  'pix-recebido': 'Pix e transferências recebidos',
  propaganda: 'Propaganda e avisos sem compra',
  'fatura-cartao': 'Pagamentos de fatura (compras do cartão já importadas)',
};

export type Classe =
  | { tipo: 'compra'; valorCentavos: number; loja: string | null; duvida?: string }
  | { tipo: 'estorno'; valorCentavos: number | null; loja: string | null }
  | { tipo: 'ignorado'; motivo: MotivoIgnorado }
  | { tipo: 'fatura'; valorCentavos: number | null; loja: string | null }
  | { tipo: 'incerto'; motivo: string; valorCentavos: number | null; loja: string | null };

// ---------- Separar os registros ----------

export function lerRegistros(texto: string): Registro[] {
  const linhas = texto.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');
  const blocos: string[][] = [];
  const antesDoPrimeiro: string[] = [];
  let atual: string[] | null = null;
  for (const linha of linhas) {
    if (linha.trim() === '###') {
      atual = [];
      blocos.push(atual);
    } else if (atual) atual.push(linha);
    else antesDoPrimeiro.push(linha);
  }
  // texto solto antes do primeiro ### também é registro (vai para "A revisar")
  if (antesDoPrimeiro.some((l) => l.trim())) blocos.unshift(antesDoPrimeiro);
  return blocos.map(montarRegistro).filter((r): r is Registro => r !== null);
}

function montarRegistro(bloco: string[]): Registro | null {
  const linhas = bloco.map((l) => l.replace(/\s+$/, ''));
  while (linhas.length && !linhas[0].trim()) linhas.shift();
  while (linhas.length && !linhas[linhas.length - 1].trim()) linhas.pop();
  if (!linhas.length) return null;

  const bruto = linhas.map((l) => l.trim()).join('\n');
  const cab = linhas[0].match(/^\s*(\S+)\s*\|\s*(.*?)\s*$/);
  const dataHora = cab ? lerDataHora(cab[1]) : null;
  if (!cab || !dataHora) {
    return { bruto, dataHora: null, banco: cab?.[2] ?? '', corpo: (cab ? linhas.slice(1) : linhas).join('\n').trim() };
  }
  return { bruto, dataHora, banco: cab[2], corpo: linhas.slice(1).join('\n').trim() };
}

/** Aceita "2026-01-15T12:30:45-03:00"; sem fuso, assume horário de Brasília. */
export function lerDataHora(s: string): Date | null {
  const m = s.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:?\d{2})?$/);
  if (!m) return null;
  let fuso = m[3] ?? '-03:00';
  if (/^[+-]\d{4}$/.test(fuso)) fuso = `${fuso.slice(0, 3)}:${fuso.slice(3)}`;
  const d = new Date(`${m[1]}T${m[2]}${fuso}`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function dataDoRegistro(r: Registro): string | null {
  return r.dataHora ? dataSP(r.dataHora) : null;
}

/** Impressão digital SHA-256 do registro completo (inclui data e hora). */
export function impressaoDigital(r: Registro): Promise<string> {
  return sha256Hex(r.bruto);
}

// ---------- Entender cada aviso ----------

const RE = {
  codigo: /\b(codigo|token|otp|senha|verificacao|nao compartilhe)\b/,
  estorno: /\b(estorno|estornad[ao]|reembolso|reembolsad[ao]|devolucao|devolvid[ao]|compra cancelada)\b/,
  recusada:
    /\b(recusad[ao]|negad[ao]|nao (foi )?(aprovad[ao]|autorizad[ao]|realizad[ao]|concluid[ao])|bloquead[ao]|saldo insuficiente|limite insuficiente)\b/,
  pixRecebido:
    /\b(pix recebido|recebeu (um )?pix|recebeu uma transferencia|recebeu um ted|transferencia recebida|ted recebid[ao]|doc recebido|deposito recebido|voce recebeu)\b/,
  fatura: /\b(pagamento (da |de )?fatura|fatura paga)\b/,
  compra:
    /\b(compra|pagamento|pago|pagou|debito|debitad[ao]|pix enviado|enviou (um )?pix|pix realizado|pix efetuado|transferencia (enviada|realizada|efetuada)|saque|boleto)\b/,
  propaganda:
    /\b(oferta|promo|promocao|aproveite|pre ?aprovado|emprestimo|cupom|conheca|baixe|invista|investimento|cdb|ganhe|participe|sorteio|black friday|cashback|desconto|liberad[ao] para voce|convite|novidade)\b/,
};

export function classificar(r: Registro): Classe {
  const t = normalizarTexto(r.corpo);
  if (!t) return { tipo: 'incerto', motivo: 'Aviso sem texto.', valorCentavos: null, loja: null };
  if (RE.codigo.test(t)) return { tipo: 'ignorado', motivo: 'codigo' };

  const valor = extrairValor(r.corpo);
  const loja = extrairLoja(r.corpo);

  if (RE.estorno.test(t)) return { tipo: 'estorno', valorCentavos: valor.centavos, loja };
  if (RE.recusada.test(t)) return { tipo: 'ignorado', motivo: 'recusada' };
  if (RE.pixRecebido.test(t)) return { tipo: 'ignorado', motivo: 'pix-recebido' };
  // quem decide se o pagamento de fatura conta é a importação, que conhece os cartões
  if (RE.fatura.test(t)) return { tipo: 'fatura', valorCentavos: valor.centavos, loja };
  if (RE.compra.test(t)) {
    if (valor.centavos === null) {
      // "Ganhe cashback na sua próxima compra!" fala de compra, mas é propaganda
      if (RE.propaganda.test(t)) return { tipo: 'ignorado', motivo: 'propaganda' };
      return { tipo: 'incerto', motivo: 'Parece uma compra, mas o valor não foi encontrado.', valorCentavos: null, loja };
    }
    return { tipo: 'compra', valorCentavos: valor.centavos, loja, ...(valor.duvida ? { duvida: valor.duvida } : {}) };
  }
  if (RE.propaganda.test(t)) return { tipo: 'ignorado', motivo: 'propaganda' };
  return { tipo: 'incerto', motivo: 'O app não reconheceu este aviso.', valorCentavos: valor.centavos, loja };
}

// ---------- Valor ----------

const RE_DINHEIRO = /R\$\s*(-?\s?\d[\d.,]*\d|\d)/gi;

/**
 * Procura o valor da compra. Ignora "limite disponível" e "saldo".
 * Com mais de um valor possível, usa o que vem depois de "compra de", "valor" etc.
 */
export function extrairValor(corpo: string): { centavos: number | null; duvida?: string } {
  const candidatos: Array<{ centavos: number; antes: string }> = [];
  for (const m of corpo.matchAll(RE_DINHEIRO)) {
    const antes = normalizarTexto(corpo.slice(Math.max(0, (m.index ?? 0) - 30), m.index));
    if (/(limite|saldo|disponivel|disp)( [a-z]+)?$/.test(antes) || /\b(limite|saldo) (disponivel|atual)\b/.test(antes)) continue;
    const centavos = lerReais(m[1].replace(/\s/g, ''));
    if (centavos !== null && centavos !== 0) candidatos.push({ centavos: Math.abs(centavos), antes });
  }
  if (candidatos.length === 0) return { centavos: null };
  const distintos = [...new Set(candidatos.map((c) => c.centavos))];
  if (distintos.length === 1) return { centavos: distintos[0] };
  const preferidos = candidatos.filter((c) =>
    /(compra( aprovada)?( de)?|valor( de)?|no valor de|pagamento( de)?|pix( de)?|enviado|estorno( de)?|total( de)?)$/.test(c.antes),
  );
  const pref = [...new Set(preferidos.map((c) => c.centavos))];
  if (pref.length === 1) return { centavos: pref[0] };
  return { centavos: candidatos[0].centavos, duvida: 'O aviso tem mais de um valor; confira se pegou o certo.' };
}

// ---------- Loja ----------

const PADROES_LOJA: RegExp[] = [
  // "Compra de R$ 32,90 em IFOOD"
  // (pula "em 3x", "em 3x de R$ 10,00 sem juros": não é o nome da loja)
  /R\$\s*[\d.,]+\s+(?:em\s+\d{1,2}\s*x\s+(?:de\s+R\$\s*[\d.,]+\s+)?(?:sem juros\s+)?)?(?:em|no|na|com)\s+([^\n]+)/i,
  // "Compra aprovada em PADARIA X no valor de R$ 10,00"
  /(?:compra|pagamento|estorno)(?:\s+(?:aprovad[ao]|realizad[ao]|efetuad[ao]|da compra))?\s+(?:em|no|na)\s+([^\n]+?)\s+(?:no valor de|valor|de)\s+R\$/i,
  // "Pix enviado de R$ 50,00 para Fulano"
  /\b(?:para|a favor de|favorecido:?)\s+([^\n]+)/i,
  // "Estabelecimento: X"
  /\b(?:estabelecimento|loja|local|com[eé]rcio)\s*:\s*([^\n]+)/i,
];

export function extrairLoja(corpo: string): string | null {
  for (const re of PADROES_LOJA) {
    const m = corpo.match(re);
    if (m) {
      const loja = limparLoja(m[1]);
      if (loja) return loja;
    }
  }
  return null;
}

function limparLoja(bruto: string): string | null {
  let s = bruto.split(
    /\s+(?:em \d{1,2}\/|dia \d|[àa]s \d|às\b|no cart[aã]o|cart[aã]o\b|final\s*:?\s*\d|valor\b|limite\b|saldo\b)|\s-\s|,\s|\.\s|\s\(/i,
  )[0];
  s = s.replace(/[.,;:!\-–]+$/, '').replace(/\s+/g, ' ').trim();
  if (!s || /^\d+$/.test(s) || /^R\$/.test(s)) return null;
  return s.slice(0, 60);
}

// ---------- Texto seguro para guardar em "A revisar" ----------

/** Esconde sequências de 4+ dígitos (cartão, conta, códigos) e limita o tamanho. */
export function mascarar(texto: string): string {
  return texto
    .replace(/(?<![\d/:.,-])\d{4,}(?![.,]\d{2}\b)(?![\d/])/g, '••••')
    .slice(0, 400);
}
