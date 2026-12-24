import type { Gasto } from '../db/db';
import { mesDe, somarMeses } from './dates';

export const MESES_DA_LINHA = 12;

export interface PontoMes {
  mes: string;
  /** null = mês sem nenhum gasto no app (sem dados), que é diferente de R$ 0,00 */
  totalCentavos: number | null;
  /** mês em andamento: o total ainda vai subir */
  atual: boolean;
}

/**
 * Total por mês dos últimos 12 meses, terminando no mês atual. `passa` escolhe o que entra
 * na soma (categoria, cartão). Se o mês tem gastos, mas nenhum passa, o valor é zero de
 * verdade; se não tem gasto nenhum, fica em branco.
 */
export function montarSerie(gastos: Gasto[], mesAtual: string, passa: (g: Gasto) => boolean = () => true): PontoMes[] {
  const somas = new Map<string, number>();
  for (const g of gastos) {
    const m = mesDe(g.data);
    somas.set(m, (somas.get(m) ?? 0) + (passa(g) ? g.valorCentavos : 0));
  }
  return Array.from({ length: MESES_DA_LINHA }, (_, i) => {
    const mes = somarMeses(mesAtual, i - (MESES_DA_LINHA - 1));
    return { mes, totalCentavos: somas.get(mes) ?? null, atual: mes === mesAtual };
  });
}

export interface ResumoSerie {
  /** só meses fechados com dados; null se ainda não houver nenhum */
  mediaCentavos: number | null;
  maisCaro: { mes: string; totalCentavos: number } | null;
  mesesFechados: number;
}

export function resumirSerie(pontos: PontoMes[]): ResumoSerie {
  const fechados = pontos.flatMap((p) => (p.atual || p.totalCentavos === null ? [] : [{ mes: p.mes, totalCentavos: p.totalCentavos }]));
  if (!fechados.length) return { mediaCentavos: null, maisCaro: null, mesesFechados: 0 };
  const soma = fechados.reduce((s, p) => s + p.totalCentavos, 0);
  const maisCaro = fechados.reduce((a, b) => (b.totalCentavos > a.totalCentavos ? b : a));
  return {
    mediaCentavos: Math.round(soma / fechados.length),
    maisCaro: maisCaro.totalCentavos > 0 ? maisCaro : null,
    mesesFechados: fechados.length,
  };
}

/** Marcas redondas do eixo, começando em zero: 82.376 centavos -> [0, 50000, 100000]. */
export function marcasDoEixo(maximoCentavos: number): number[] {
  const alvo = Math.max(maximoCentavos, 1000) / 4;
  const base = 10 ** Math.floor(Math.log10(alvo));
  const passo = [1, 2, 2.5, 5, 10].map((k) => k * base).find((p) => p >= alvo)!;
  const marcas = [0];
  while (marcas[marcas.length - 1] < maximoCentavos || marcas.length < 2) marcas.push(marcas.length * passo);
  return marcas;
}

/** "R$ 0", "R$ 500", "R$ 1,5 mil": curto para caber no eixo. */
export function rotuloDoEixo(centavos: number): string {
  const reais = centavos / 100;
  if (reais < 1000) return `R$ ${reais.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}`;
  return `R$ ${(reais / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} mil`;
}
