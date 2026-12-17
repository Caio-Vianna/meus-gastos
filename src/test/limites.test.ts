import { describe, expect, it } from 'vitest';
import type { Categoria, Gasto } from '../db/db';
import { alertasDoMes, alertasNovos, nivelDoLimite, textoDoAlerta } from '../lib/limites';
import { resumirMes } from '../lib/resumo';

const cat = (id: string, limite: number | null, ordem = 0): Categoria => ({
  id,
  nome: id[0].toUpperCase() + id.slice(1),
  cor: '#000',
  limiteCentavos: limite,
  ordem,
});
const gasto = (valor: number, categoriaId: string | null, id = Math.random().toString()): Gasto => ({
  cartaoId: null,
  id,
  valorCentavos: valor,
  descricao: 'Teste',
  categoriaId,
  data: '2026-12-10',
  origem: 'manual',
  revisar: false,
  criadoEm: '2026-12-10T12:00:00.000Z',
  atualizadoEm: '2026-12-10T12:00:00.000Z',
});

describe('nível do limite', () => {
  it('avisa exatamente em 80% e 100%', () => {
    expect(nivelDoLimite(7999, 10000)).toBe('ok');
    expect(nivelDoLimite(8000, 10000)).toBe('perto');
    expect(nivelDoLimite(9999, 10000)).toBe('perto');
    expect(nivelDoLimite(10000, 10000)).toBe('estourou');
    expect(nivelDoLimite(50000, null)).toBe('ok');
  });
});

describe('alertas do mês', () => {
  const categorias = [cat('comida', 10000), cat('lazer', null, 1)];

  it('gera alertas por categoria e para o total', () => {
    const a = alertasDoMes([gasto(8500, 'comida'), gasto(20000, 'lazer')], categorias, 25000);
    expect(a.map((x) => [x.chave, x.nivel])).toEqual([
      ['geral', 'estourou'],
      ['comida', 'perto'],
    ]);
    expect(textoDoAlerta(a[0])).toBe('Você atingiu 100% do limite do mês.');
    expect(textoDoAlerta(a[1])).toBe('Você chegou a 80% do limite de Comida.');
  });

  it('só avisa de novo quando o nível sobe', () => {
    const antes = alertasDoMes([gasto(8000, 'comida')], categorias, null);
    const mesmo = alertasDoMes([gasto(8000, 'comida'), gasto(100, 'comida')], categorias, null);
    const depois = alertasDoMes([gasto(8000, 'comida'), gasto(2000, 'comida')], categorias, null);
    expect(alertasNovos(antes, mesmo)).toEqual([]);
    expect(alertasNovos(antes, depois).map((a) => a.nivel)).toEqual(['estourou']);
    expect(alertasNovos([], antes).map((a) => a.nivel)).toEqual(['perto']);
  });
});

describe('resumo do mês', () => {
  it('soma por categoria, inclui sem categoria e categorias com limite zeradas', () => {
    const categorias = [cat('comida', null), cat('mercado', 50000, 1), cat('lazer', null, 2)];
    const r = resumirMes([gasto(1000, 'comida'), gasto(2500, 'comida'), gasto(700, null)], categorias);
    expect(r.totalCentavos).toBe(4200);
    expect(r.quantidade).toBe(3);
    expect(r.linhas.map((l) => [l.categoria?.id ?? null, l.totalCentavos])).toEqual([
      ['comida', 3500],
      [null, 700],
      ['mercado', 0],
    ]);
  });
});
