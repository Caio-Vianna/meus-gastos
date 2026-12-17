import type { LinhaResumo } from './resumo';

export interface Fatia {
  /** id da categoria, "sem" (sem categoria) ou "demais" (fatias pequenas juntas) */
  chave: string;
  nome: string;
  /** cor guardada da categoria; null para "sem" e "demais" */
  cor: string | null;
  totalCentavos: number;
  /** 0..1 do total do mês */
  fracao: number;
  /** ângulos em voltas (0..1), começando no topo, sentido horário */
  inicio: number;
  fim: number;
  /** chaves das categorias que caíram dentro de "demais" */
  agrupa?: string[];
}

export const MAX_FATIAS = 6;

export function chaveDaLinha(l: LinhaResumo): string {
  return l.categoria?.id ?? 'sem';
}

/**
 * Monta as fatias da pizza. Mais de 6 fatias ficam ilegíveis: as menores se
 * juntam em "Demais". As fatias seguem a ordem fixa das categorias (assim as
 * cores vizinhas são sempre as mesmas), com "Sem categoria" e "Demais" no fim.
 */
export function montarFatias(linhas: LinhaResumo[], max = MAX_FATIAS): Fatia[] {
  const comValor = linhas.filter((l) => l.totalCentavos > 0);
  const total = comValor.reduce((s, l) => s + l.totalCentavos, 0);
  if (total === 0) return [];

  let ficam = comValor;
  let juntas: LinhaResumo[] = [];
  if (comValor.length > max) {
    const porValor = [...comValor].sort((a, b) => b.totalCentavos - a.totalCentavos);
    ficam = porValor.slice(0, max - 1);
    juntas = porValor.slice(max - 1);
  }

  const ordem = (l: LinhaResumo) => (l.categoria ? l.categoria.ordem : Number.MAX_SAFE_INTEGER);
  const base = [...ficam]
    .sort((a, b) => ordem(a) - ordem(b))
    .map((l) => ({
      chave: chaveDaLinha(l),
      nome: l.categoria?.nome ?? 'Sem categoria',
      cor: l.categoria?.cor ?? null,
      totalCentavos: l.totalCentavos,
    }));
  if (juntas.length) {
    base.push({
      chave: 'demais',
      nome: `Demais (${juntas.length})`,
      cor: null,
      totalCentavos: juntas.reduce((s, l) => s + l.totalCentavos, 0),
      agrupa: juntas.map(chaveDaLinha),
    } as (typeof base)[number]);
  }

  let acumulado = 0;
  return base.map((f) => {
    const inicio = acumulado / total;
    acumulado += f.totalCentavos;
    return { ...f, fracao: f.totalCentavos / total, inicio, fim: acumulado / total };
  });
}

/** Porcentagem para exibir: "<1%" para fatias minúsculas, nunca "0%". */
export function rotuloPorcentagem(fracao: number): string {
  if (fracao > 0 && fracao < 0.01) return '<1%';
  return `${Math.round(fracao * 100)}%`;
}

/** Caminho SVG de um anel entre os ângulos (em voltas) de uma fatia. */
export function caminhoFatia(cx: number, cy: number, rExt: number, rInt: number, inicio: number, fim: number): string {
  // volta completa: dois meios-anéis (um arco só não fecha 360°)
  if (fim - inicio >= 0.9999) {
    return (
      caminhoFatia(cx, cy, rExt, rInt, 0, 0.5) + ' ' + caminhoFatia(cx, cy, rExt, rInt, 0.5, 1)
    );
  }
  const ponto = (r: number, voltas: number) => {
    const a = voltas * 2 * Math.PI - Math.PI / 2;
    return `${(cx + r * Math.cos(a)).toFixed(3)} ${(cy + r * Math.sin(a)).toFixed(3)}`;
  };
  const grande = fim - inicio > 0.5 ? 1 : 0;
  return [
    `M ${ponto(rExt, inicio)}`,
    `A ${rExt} ${rExt} 0 ${grande} 1 ${ponto(rExt, fim)}`,
    `L ${ponto(rInt, fim)}`,
    `A ${rInt} ${rInt} 0 ${grande} 0 ${ponto(rInt, inicio)}`,
    'Z',
  ].join(' ');
}
