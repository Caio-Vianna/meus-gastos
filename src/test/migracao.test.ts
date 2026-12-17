import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { describe, expect, it } from 'vitest';
import { BancoGastos, CORES } from '../db/db';

describe('migração do banco v1 -> v2', () => {
  it('troca as cores antigas pela paleta validada e mantém cores personalizadas', async () => {
    const nome = 'teste-migracao';
    const v1 = new Dexie(nome);
    v1.version(1).stores({ gastos: 'id, data, categoriaId, criadoEm', categorias: 'id, ordem', regras: 'id, categoriaId', ajustes: 'chave' });
    await v1.table('categorias').bulkAdd([
      { id: 'a', nome: 'Comida', cor: '#E0563B', limiteCentavos: null, ordem: 0 },
      { id: 'b', nome: 'Outros', cor: '#7A8794', limiteCentavos: null, ordem: 6 },
      { id: 'c', nome: 'Minha', cor: '#123456', limiteCentavos: 5000, ordem: 7 },
    ]);
    v1.close();

    const v2 = new BancoGastos(nome);
    const cats = await v2.categorias.orderBy('ordem').toArray();
    expect(cats.map((c) => c.cor)).toEqual([CORES[0], CORES[8], '#123456']);
    expect(cats).toHaveLength(3); // não recria as categorias iniciais
    v2.close();
    await Dexie.delete(nome);
  });
});
