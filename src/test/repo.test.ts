import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db/db';
import {
  adicionarGasto,
  atualizarGasto,
  categoriasOrdenadas,
  contarGastosDaCategoria,
  criarCategoria,
  editarCategoria,
  excluirCategoria,
  gastosDoMes,
  gravarAjuste,
  resolverRevisao,
} from '../db/repo';
import { precisaRevisar } from '../lib/resumo';

beforeEach(async () => {
  await db.delete();
  await db.open();
});

async function idDe(nome: string) {
  const c = (await db.categorias.toArray()).find((x) => x.nome === nome);
  if (!c) throw new Error(`categoria ${nome} não existe`);
  return c.id;
}

describe('banco novo', () => {
  it('começa com as 7 categorias iniciais, na ordem', async () => {
    const cats = await categoriasOrdenadas();
    expect(cats.map((c) => c.nome)).toEqual(['Comida', 'Bebida', 'Transporte', 'Mercado', 'Lazer', 'Contas', 'Outros']);
    expect(await db.ajustes.get('primeiroUsoEm')).toBeDefined();
  });
});

describe('gastos', () => {
  it('guarda valor em centavos inteiros e filtra por mês', async () => {
    const comida = await idDe('Comida');
    await adicionarGasto({ valorCentavos: 3290, descricao: ' Almoço teste ', categoriaId: comida, data: '2026-12-01' });
    await adicionarGasto({ valorCentavos: 1000, descricao: 'Outro mês', categoriaId: comida, data: '2026-11-30' });
    const dez = await gastosDoMes('2026-12');
    expect(dez).toHaveLength(1);
    expect(dez[0].valorCentavos).toBe(3290);
    expect(dez[0].descricao).toBe('Almoço teste');
    expect(dez[0].origem).toBe('manual');
  });

  it('recusa valor zero, negativo ou quebrado', async () => {
    for (const v of [0, -100, 10.5]) {
      await expect(adicionarGasto({ valorCentavos: v, descricao: 'x', categoriaId: null, data: '2026-12-01' })).rejects.toThrow();
    }
  });

  it('gasto sem categoria vai para "A revisar" e sai quando recebe categoria', async () => {
    const { gasto } = await adicionarGasto({ valorCentavos: 500, descricao: 'Café', categoriaId: null, data: '2026-12-02' });
    expect(precisaRevisar(gasto)).toBe(true);
    await resolverRevisao(gasto.id, await idDe('Bebida'));
    expect(precisaRevisar((await db.gastos.get(gasto.id))!)).toBe(false);
  });

  it('avisa ao cruzar 80% e 100% do limite da categoria', async () => {
    const comida = await idDe('Comida');
    await editarCategoria(comida, { limiteCentavos: 10000 });
    const base = { descricao: 'Teste', categoriaId: comida, data: '2026-12-05' };
    expect((await adicionarGasto({ ...base, valorCentavos: 7000 })).alertas).toEqual([]);
    const a80 = (await adicionarGasto({ ...base, valorCentavos: 1000 })).alertas;
    expect(a80.map((a) => a.nivel)).toEqual(['perto']);
    expect((await adicionarGasto({ ...base, valorCentavos: 500 })).alertas).toEqual([]);
    const a100 = (await adicionarGasto({ ...base, valorCentavos: 1500 })).alertas;
    expect(a100.map((a) => a.nivel)).toEqual(['estourou']);
  });

  it('avisa também pelo limite total do mês', async () => {
    await gravarAjuste('limiteGeralCentavos', 20000);
    const r = await adicionarGasto({ valorCentavos: 16000, descricao: 'x', categoriaId: await idDe('Lazer'), data: '2026-12-05' });
    expect(r.alertas.map((a) => [a.chave, a.nivel])).toEqual([['geral', 'perto']]);
  });

  it('editar o valor também pode disparar alerta', async () => {
    const comida = await idDe('Comida');
    await editarCategoria(comida, { limiteCentavos: 10000 });
    const { gasto } = await adicionarGasto({ valorCentavos: 1000, descricao: 'x', categoriaId: comida, data: '2026-12-05' });
    const alertas = await atualizarGasto(gasto.id, { valorCentavos: 12000 });
    expect(alertas.map((a) => a.nivel)).toEqual(['estourou']);
  });
});

describe('categorias', () => {
  it('cria no fim da lista e não aceita nome repetido', async () => {
    const c = await criarCategoria({ nome: 'Farmácia', cor: '#123456', limiteCentavos: null });
    expect(c.ordem).toBe(7);
    await expect(criarCategoria({ nome: 'farmácia', cor: '#000', limiteCentavos: null })).rejects.toThrow(/Já existe/);
    await expect(editarCategoria(c.id, { nome: 'Comida' })).rejects.toThrow(/Já existe/);
    await expect(criarCategoria({ nome: '  ', cor: '#000', limiteCentavos: null })).rejects.toThrow();
  });

  it('ao excluir, move os gastos e as regras para a categoria escolhida', async () => {
    const bebida = await idDe('Bebida');
    const comida = await idDe('Comida');
    await adicionarGasto({ valorCentavos: 800, descricao: 'Suco', categoriaId: bebida, data: '2026-12-03' });
    await adicionarGasto({ valorCentavos: 900, descricao: 'Chá', categoriaId: bebida, data: '2026-12-04' });
    await db.regras.add({ id: 'r1', texto: 'cafeteria exemplo', categoriaId: bebida, criadoEm: '2026-12-01T00:00:00Z' });

    expect(await contarGastosDaCategoria(bebida)).toBe(2);
    expect(await excluirCategoria(bebida, comida)).toBe(2);
    expect(await db.categorias.get(bebida)).toBeUndefined();
    expect(await contarGastosDaCategoria(comida)).toBe(2);
    expect((await db.regras.get('r1'))!.categoriaId).toBe(comida);
  });

  it('ao excluir sem destino, os gastos ficam sem categoria (A revisar) e as regras somem', async () => {
    const lazer = await idDe('Lazer');
    await adicionarGasto({ valorCentavos: 4000, descricao: 'Cinema', categoriaId: lazer, data: '2026-12-03' });
    await db.regras.add({ id: 'r1', texto: 'cinema exemplo', categoriaId: lazer, criadoEm: '2026-12-01T00:00:00Z' });
    await excluirCategoria(lazer, null);
    const [g] = await db.gastos.toArray();
    expect(g.categoriaId).toBeNull();
    expect(precisaRevisar(g)).toBe(true);
    expect(await db.regras.get('r1')).toBeUndefined();
    expect(await db.regras.where('categoriaId').equals(lazer).count()).toBe(0);
  });

  it('não move para a própria categoria nem para uma que não existe', async () => {
    const lazer = await idDe('Lazer');
    await expect(excluirCategoria(lazer, lazer)).rejects.toThrow();
    await expect(excluirCategoria(lazer, 'nao-existe')).rejects.toThrow();
    expect(await db.categorias.get(lazer)).toBeDefined();
  });
});
