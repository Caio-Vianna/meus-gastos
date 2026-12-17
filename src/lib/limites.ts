import type { Categoria, Gasto } from '../db/db';

export type Nivel = 'ok' | 'perto' | 'estourou';

/** perto = chegou a 80% do limite; estourou = chegou a 100%. */
export function nivelDoLimite(gastoCentavos: number, limiteCentavos: number | null): Nivel {
  if (!limiteCentavos || limiteCentavos <= 0) return 'ok';
  if (gastoCentavos >= limiteCentavos) return 'estourou';
  if (gastoCentavos * 5 >= limiteCentavos * 4) return 'perto';
  return 'ok';
}

export interface Alerta {
  /** "geral" ou o id da categoria */
  chave: string;
  nome: string;
  nivel: Exclude<Nivel, 'ok'>;
  gastoCentavos: number;
  limiteCentavos: number;
}

export function alertasDoMes(
  gastosDoMes: Gasto[],
  categorias: Categoria[],
  limiteGeralCentavos: number | null,
): Alerta[] {
  const alertas: Alerta[] = [];
  const total = gastosDoMes.reduce((s, g) => s + g.valorCentavos, 0);
  const nivelGeral = nivelDoLimite(total, limiteGeralCentavos);
  if (nivelGeral !== 'ok' && limiteGeralCentavos) {
    alertas.push({ chave: 'geral', nome: 'Mês todo', nivel: nivelGeral, gastoCentavos: total, limiteCentavos: limiteGeralCentavos });
  }
  for (const c of categorias) {
    if (!c.limiteCentavos) continue;
    const gasto = gastosDoMes.filter((g) => g.categoriaId === c.id).reduce((s, g) => s + g.valorCentavos, 0);
    const n = nivelDoLimite(gasto, c.limiteCentavos);
    if (n !== 'ok') {
      alertas.push({ chave: c.id, nome: c.nome, nivel: n, gastoCentavos: gasto, limiteCentavos: c.limiteCentavos });
    }
  }
  return alertas;
}

const PESO: Record<Nivel, number> = { ok: 0, perto: 1, estourou: 2 };

/** Alertas que subiram de nível entre "antes" e "depois" (ex.: ok -> perto). */
export function alertasNovos(antes: Alerta[], depois: Alerta[]): Alerta[] {
  return depois.filter((d) => {
    const a = antes.find((x) => x.chave === d.chave);
    return PESO[d.nivel] > (a ? PESO[a.nivel] : 0);
  });
}

export function textoDoAlerta(a: Alerta): string {
  const alvo = a.chave === 'geral' ? 'limite do mês' : `limite de ${a.nome}`;
  return a.nivel === 'estourou' ? `Você atingiu 100% do ${alvo}.` : `Você chegou a 80% do ${alvo}.`;
}
