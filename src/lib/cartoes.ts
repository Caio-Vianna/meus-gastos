// Cartões e contas: identificar de qual cartão é um aviso, fatura atual, pagamento de fatura.
// Puro, para testar com cartões fictícios.

import type { Cartao, Gasto, TipoCartao } from '../db/db';
import { normalizarTexto } from './regras';

export const NOME_TIPO: Record<TipoCartao, string> = {
  credito: 'Crédito',
  debito: 'Débito',
  conta: 'Conta',
};

/** "Banco Exemplo" casa com "BANCO EXEMPLO S.A." e com "exemplo"? Só por palavras inteiras. */
export function bancoCasa(a: string, b: string): boolean {
  const x = normalizarTexto(a);
  const y = normalizarTexto(b);
  if (!x || !y) return false;
  return x === y || ` ${x} `.includes(` ${y} `) || ` ${y} `.includes(` ${x} `);
}

/** Os 4 últimos dígitos citados no aviso: "final 1234", "terminado em 1234", "****1234". */
export function extrairFinal(texto: string): string | null {
  const m = texto.match(/(?:\bfinal\b|terminad[oa] em|termina[cç][aã]o|\*{2,}|\bx{4})\s*:?\s*(?<!\d)(\d{4})(?!\d)/i);
  return m ? m[1] : null;
}

/** Pista de tipo no texto: "no crédito", "no débito", Pix/transferência (conta). */
function dicaDeTipo(texto: string): TipoCartao[] | null {
  const t = normalizarTexto(texto);
  if (/\bcredito\b/.test(t)) return ['credito'];
  if (/\bdebito\b/.test(t)) return ['debito', 'conta'];
  if (/\b(pix|transferencia|ted|doc|boleto|saque)\b/.test(t)) return ['conta', 'debito'];
  return null;
}

export interface CartaoIdentificado {
  cartaoId: string | null;
  aConfirmar: boolean;
  possiveis: string[];
}

/**
 * Decide o cartão de um aviso pelo banco do cabeçalho e pelo final citado no texto.
 * Um só possível: é ele. Mais de um: "a confirmar" (o gasto conta no total do mesmo jeito).
 * Nenhum cadastrado daquele banco: sem cartão.
 */
export function identificarCartao(banco: string, texto: string, cartoes: Cartao[]): CartaoIdentificado {
  const doBanco = cartoes.filter((c) => bancoCasa(c.banco, banco));
  const final = extrairFinal(texto);
  let possiveis: Cartao[];
  if (final) {
    const exatos = (doBanco.length ? doBanco : cartoes).filter((c) => c.final === final);
    // final que não bate com nenhum cadastrado: só serve um cartão do banco cadastrado sem final
    possiveis = exatos.length ? exatos : doBanco.filter((c) => !c.final);
  } else possiveis = doBanco;

  if (possiveis.length > 1) {
    const dica = dicaDeTipo(texto);
    const filtrados = dica ? possiveis.filter((c) => dica.includes(c.tipo)) : [];
    if (filtrados.length) possiveis = filtrados;
  }
  if (possiveis.length === 0) return { cartaoId: null, aConfirmar: false, possiveis: [] };
  if (possiveis.length === 1) return { cartaoId: possiveis[0].id, aConfirmar: false, possiveis: [] };
  return { cartaoId: null, aConfirmar: true, possiveis: possiveis.map((c) => c.id) };
}

/** Campos do gasto a partir da identificação. */
export function camposDeCartao(id: CartaoIdentificado): Pick<Gasto, 'cartaoId' | 'cartaoAConfirmar' | 'cartoesPossiveis'> {
  return id.aConfirmar
    ? { cartaoId: null, cartaoAConfirmar: true, cartoesPossiveis: id.possiveis }
    : { cartaoId: id.cartaoId };
}

export type RelacaoCartao = 'mesmo' | 'a-confirmar' | 'sem-cartao' | 'outro';

/**
 * Relação entre o cartão de um gasto e um cartão-alvo (o do extrato ou do estorno).
 * Só "mesmo" e "a-confirmar" podem ser a mesma compra; "outro" nunca é duplicata.
 * Alvo desconhecido (null): tudo vale como "mesmo".
 */
export function relacaoCartao(g: Pick<Gasto, 'cartaoId' | 'cartaoAConfirmar' | 'cartoesPossiveis'>, alvo: string | null): RelacaoCartao {
  if (alvo === null) return 'mesmo';
  if (g.cartaoId === alvo) return 'mesmo';
  if (g.cartaoAConfirmar) return !g.cartoesPossiveis?.length || g.cartoesPossiveis.includes(alvo) ? 'a-confirmar' : 'outro';
  if (g.cartaoId === null || g.cartaoId === undefined) return 'sem-cartao';
  return 'outro';
}

// ---------- Pagamento de fatura ----------

/**
 * Cartões de crédito cadastrados a que um pagamento de fatura pode se referir:
 * pelo final citado; senão pelo banco/apelido citado; senão pelo banco do aviso; senão qualquer crédito.
 */
export function cartoesDaFatura(texto: string, bancoDoAviso: string | null, cartoes: Cartao[], exceto?: string | null): Cartao[] {
  const credito = cartoes.filter((c) => c.tipo === 'credito' && c.id !== exceto);
  const final = extrairFinal(texto);
  if (final) {
    const f = credito.filter((c) => c.final === final);
    if (f.length) return f;
  }
  const t = ` ${normalizarTexto(texto)} `;
  const citados = credito.filter(
    (c) => t.includes(` ${normalizarTexto(c.banco)} `) || (normalizarTexto(c.apelido).length > 2 && t.includes(` ${normalizarTexto(c.apelido)} `)),
  );
  if (citados.length) return citados;
  if (bancoDoAviso) {
    const doBanco = credito.filter((c) => bancoCasa(c.banco, bancoDoAviso));
    if (doBanco.length) return doBanco;
  }
  return credito;
}

/**
 * O pagamento da fatura não é gasto quando é de cartão cadastrado cujas compras já foram
 * importadas (senão as compras contariam duas vezes). Na dúvida entre cartões, só ignora
 * se todos os possíveis têm compras importadas.
 */
export function faturaJaContada(possiveis: Cartao[], comComprasImportadas: Set<string>): boolean {
  return possiveis.length > 0 && possiveis.every((c) => comComprasImportadas.has(c.id));
}

export function cartoesComComprasImportadas(gastos: Pick<Gasto, 'cartaoId' | 'origem'>[]): Set<string> {
  return new Set(gastos.filter((g) => g.cartaoId && g.origem !== 'manual').map((g) => g.cartaoId!));
}

// ---------- Fatura atual ----------

function diaNoMes(ano: number, mes: number, dia: number): string {
  // mes 1..12, aceita 0 e 13 (vira o ano); dia além do fim do mês vira o último dia
  const total = ano * 12 + (mes - 1);
  const a = Math.floor(total / 12);
  const m = (total % 12) + 1;
  const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return `${a}-${String(m).padStart(2, '0')}-${String(Math.min(dia, ultimo)).padStart(2, '0')}`;
}

function diaSeguinte(data: string): string {
  const d = new Date(`${data}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export interface PeriodoFatura {
  /** primeira data de compra que entra nesta fatura */
  inicio: string;
  /** data de fechamento (última compra que entra) */
  fim: string;
  vencimento: string;
}

/**
 * Fatura aberta hoje: vai do dia seguinte ao último fechamento até o próximo fechamento
 * (inclusive). Dia 31 em mês curto vira o último dia do mês.
 */
export function faturaAtual(cartao: Pick<Cartao, 'tipo' | 'fechamentoDia' | 'vencimentoDia'>, hoje: string): PeriodoFatura | null {
  if (cartao.tipo !== 'credito' || !cartao.fechamentoDia || !cartao.vencimentoDia) return null;
  const [a, m] = hoje.split('-').map(Number);
  const f = cartao.fechamentoDia;
  let mesFim = m;
  if (hoje > diaNoMes(a, m, f)) mesFim = m + 1;
  const fim = diaNoMes(a, mesFim, f);
  const inicio = diaSeguinte(diaNoMes(a, mesFim - 1, f));
  const [af, mf] = fim.split('-').map(Number);
  const vencimento = diaNoMes(af, cartao.vencimentoDia > f ? mf : mf + 1, cartao.vencimentoDia);
  return { inicio, fim, vencimento };
}

export function nomeCartao(c: Pick<Cartao, 'apelido' | 'final'>): string {
  return c.final ? `${c.apelido} ••${c.final}` : c.apelido;
}

/** Filtro de cartão das telas: '' = todos, 'confirmar', 'sem' ou o id de um cartão. */
export function passaFiltroCartao(g: Pick<Gasto, 'cartaoId' | 'cartaoAConfirmar'>, filtro: string): boolean {
  if (!filtro) return true;
  if (filtro === 'confirmar') return !!g.cartaoAConfirmar;
  if (filtro === 'sem') return !g.cartaoId && !g.cartaoAConfirmar;
  return g.cartaoId === filtro;
}
