import { describe, expect, it } from 'vitest';
import type { Categoria } from '../db/db';
import { CORES } from '../db/db';
import { corCss } from '../lib/cores';
import { caminhoFatia, montarFatias, rotuloPorcentagem } from '../lib/fatias';
import type { LinhaResumo } from '../lib/resumo';

const cat = (id: string, ordem: number): Categoria => ({ id, nome: id, cor: CORES[ordem % 8], limiteCentavos: null, ordem });
const linha = (c: Categoria | null, total: number): LinhaResumo => ({ categoria: c, totalCentavos: total, quantidade: 1 });

describe('fatias da pizza', () => {
  it('segue a ordem fixa das categorias, não o valor, e soma uma volta inteira', () => {
    const f = montarFatias([linha(cat('mercado', 3), 5000), linha(null, 1000), linha(cat('comida', 0), 4000)]);
    expect(f.map((x) => x.chave)).toEqual(['comida', 'mercado', 'sem']);
    expect(f[0].inicio).toBe(0);
    expect(f[2].fim).toBe(1);
    expect(f.map((x) => x.fracao)).toEqual([0.4, 0.5, 0.1]);
    expect(f[1].inicio).toBeCloseTo(0.4);
  });

  it('ignora categorias zeradas e devolve vazio sem gastos', () => {
    expect(montarFatias([linha(cat('a', 0), 0)])).toEqual([]);
    expect(montarFatias([linha(cat('a', 0), 0), linha(cat('b', 1), 300)]).map((x) => x.chave)).toEqual(['b']);
  });

  it('com mais de 6 fatias, junta as menores em "Demais"', () => {
    const linhas = [100, 900, 800, 700, 600, 500, 50, 400].map((v, i) => linha(cat(`c${i}`, i), v));
    const f = montarFatias(linhas);
    expect(f).toHaveLength(6);
    const demais = f[f.length - 1];
    expect(demais.chave).toBe('demais');
    expect(demais.agrupa?.sort()).toEqual(['c0', 'c6', 'c7']);
    expect(demais.totalCentavos).toBe(550);
    expect(demais.nome).toBe('Demais (3)');
  });

  it('porcentagem nunca mostra 0% para fatia que existe', () => {
    expect(rotuloPorcentagem(0.004)).toBe('<1%');
    expect(rotuloPorcentagem(0.416)).toBe('42%');
  });

  it('desenha arco grande para fatias acima de meia volta e anel completo com dois arcos', () => {
    expect(caminhoFatia(100, 100, 90, 60, 0, 0.75)).toMatch(/A 90 90 0 1 1/);
    expect(caminhoFatia(100, 100, 90, 60, 0, 0.25)).toMatch(/A 90 90 0 0 1/);
    expect(caminhoFatia(100, 100, 90, 60, 0, 1).match(/M /g)).toHaveLength(2);
  });
});

describe('cores', () => {
  it('cores da paleta viram variáveis de tema; outras passam direto', () => {
    expect(corCss('#257DE0')).toBe('var(--cat-1)');
    expect(corCss(CORES[8])).toBe('var(--cat-cinza)');
    expect(corCss(null)).toBe('var(--sem-cat)');
    expect(corCss('#123456')).toBe('#123456');
  });
});
