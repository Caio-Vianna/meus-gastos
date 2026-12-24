import { describe, expect, it } from 'vitest';
import type { Gasto } from '../db/db';
import { abreviarMes } from '../lib/dates';
import { passaFiltroCartao } from '../lib/cartoes';
import { marcasDoEixo, montarSerie, resumirSerie, rotuloDoEixo } from '../lib/serie';

const gasto = (data: string, valorCentavos: number, extra: Partial<Gasto> = {}): Gasto => ({
  id: `${data}-${valorCentavos}-${Math.random()}`,
  valorCentavos,
  descricao: 'Fictício',
  categoriaId: 'comida',
  cartaoId: null,
  data,
  origem: 'manual',
  revisar: false,
  criadoEm: '',
  atualizadoEm: '',
  ...extra,
});
const valores = (p: ReturnType<typeof montarSerie>) => Object.fromEntries(p.filter((x) => x.totalCentavos !== null).map((x) => [x.mes, x.totalCentavos]));

describe('linha dos últimos 12 meses', () => {
  it('termina no mês atual, atravessa o ano e ignora o que está fora', () => {
    const p = montarSerie([gasto('2026-01-31', 999), gasto('2026-02-01', 100), gasto('2026-12-31', 200), gasto('2027-01-05', 300), gasto('2027-02-01', 999)], '2027-01');
    expect(p).toHaveLength(12);
    expect([p[0].mes, p[11].mes]).toEqual(['2026-02', '2027-01']);
    expect(p.map((x) => x.atual)).toEqual([...Array(11).fill(false), true]);
    expect(valores(p)).toEqual({ '2026-02': 100, '2026-12': 200, '2027-01': 300 });
  });

  it('mês sem nenhum gasto fica em branco; mês com gastos de outra categoria é zero', () => {
    const p = montarSerie([gasto('2026-10-01', 500), gasto('2026-11-01', 700, { categoriaId: 'lazer' })], '2026-12', (g) => g.categoriaId === 'comida');
    expect(valores(p)).toEqual({ '2026-10': 500, '2026-11': 0 });
    expect(p[11].totalCentavos).toBeNull();
  });

  it('média e mês mais caro não contam o mês em andamento nem os meses em branco', () => {
    const p = montarSerie([gasto('2026-08-01', 1000), gasto('2026-10-01', 2001), gasto('2026-12-01', 99999)], '2026-12');
    expect(resumirSerie(p)).toEqual({ mediaCentavos: 1501, maisCaro: { mes: '2026-10', totalCentavos: 2001 }, mesesFechados: 2 });
  });

  it('só com o mês atual ainda não há média', () => {
    expect(resumirSerie(montarSerie([gasto('2026-12-01', 82376)], '2026-12'))).toEqual({ mediaCentavos: null, maisCaro: null, mesesFechados: 0 });
  });

  it('categoria sem gastos nos meses fechados: média zero e nenhum mês mais caro', () => {
    expect(resumirSerie(montarSerie([gasto('2026-10-01', 500)], '2026-12', () => false))).toEqual({ mediaCentavos: 0, maisCaro: null, mesesFechados: 1 });
  });
});

describe('eixo', () => {
  it.each([0, 1, 999, 1000, 82376, 100000, 162000, 1234567, 99999999])('cobre %i centavos com poucas marcas redondas', (max) => {
    const m = marcasDoEixo(max);
    expect(m[0]).toBe(0);
    expect(m[m.length - 1]).toBeGreaterThanOrEqual(max);
    expect(m[m.length - 1]).toBeGreaterThan(0);
    expect(m.length).toBeLessThanOrEqual(6);
  });
  it('rótulos curtos', () => {
    expect([0, 50000, 150000, 1000000].map(rotuloDoEixo)).toEqual(['R$ 0', 'R$ 500', 'R$ 1,5 mil', 'R$ 10 mil']);
    expect([abreviarMes('2026-02'), abreviarMes('2026-12')]).toEqual(['Fev', 'Dez']);
  });
});

it('filtro de cartão', () => {
  const g = [gasto('2026-12-01', 1, { cartaoId: 'a' }), gasto('2026-12-01', 2, { cartaoAConfirmar: true }), gasto('2026-12-01', 3)];
  const f = (filtro: string) => g.filter((x) => passaFiltroCartao(x, filtro)).map((x) => x.valorCentavos);
  expect([f(''), f('a'), f('confirmar'), f('sem')]).toEqual([[1, 2, 3], [1], [2], [3]]);
});
