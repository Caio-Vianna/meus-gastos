import type { Categoria, Gasto } from '../db/db';

export interface LinhaResumo {
  categoria: Categoria | null;
  totalCentavos: number;
  quantidade: number;
}

export interface ResumoMes {
  totalCentavos: number;
  quantidade: number;
  linhas: LinhaResumo[];
}

/**
 * Soma o mês por categoria. Categorias com limite aparecem mesmo zeradas,
 * para você ver quanto ainda cabe.
 */
export function resumirMes(gastos: Gasto[], categorias: Categoria[]): ResumoMes {
  const porId = new Map<string, LinhaResumo>();
  const semCategoria: LinhaResumo = { categoria: null, totalCentavos: 0, quantidade: 0 };
  for (const c of categorias) porId.set(c.id, { categoria: c, totalCentavos: 0, quantidade: 0 });

  let total = 0;
  for (const g of gastos) {
    total += g.valorCentavos;
    const linha = (g.categoriaId && porId.get(g.categoriaId)) || semCategoria;
    linha.totalCentavos += g.valorCentavos;
    linha.quantidade += 1;
  }

  const linhas = [...porId.values()].filter((l) => l.quantidade > 0 || l.categoria?.limiteCentavos);
  if (semCategoria.quantidade > 0) linhas.push(semCategoria);
  linhas.sort((a, b) => b.totalCentavos - a.totalCentavos || (a.categoria?.ordem ?? 99) - (b.categoria?.ordem ?? 99));

  return { totalCentavos: total, quantidade: gastos.length, linhas };
}

/** Mais recentes primeiro: por data, depois por momento de criação. */
export function ordenarRecentes(gastos: Gasto[]): Gasto[] {
  return [...gastos].sort((a, b) => b.data.localeCompare(a.data) || b.criadoEm.localeCompare(a.criadoEm));
}

/** Busca sem diferenciar maiúsculas nem acentos. */
export function normalizar(texto: string): string {
  return texto.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
}

export function precisaRevisar(g: Gasto): boolean {
  return g.categoriaId === null || g.revisar || !!g.cartaoAConfirmar;
}
