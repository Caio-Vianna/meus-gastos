// Todos os avisos aqui são fictícios.
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db/db';
import { aplicarImportacao, prepararImportacao, resumirPlano } from '../db/importacao';
import {
  abaterEstorno,
  adicionarGasto,
  aplicarRegraAosSemCategoria,
  descartarPendencia,
  lancarPendencia,
  salvarRegra,
} from '../db/repo';
import { precisaRevisar } from '../lib/resumo';

beforeEach(async () => {
  await db.delete();
  await db.open();
});

const aviso = (quando: string, ...linhas: string[]) => `###\n${quando} | Banco Exemplo\n${linhas.join('\n')}\n`;
const catId = async (nome: string) => (await db.categorias.toArray()).find((c) => c.nome === nome)!.id;

async function importar(txt: string) {
  const plano = await prepararImportacao(txt);
  const resumo = resumirPlano(plano);
  await aplicarImportacao(plano);
  return resumo;
}

describe('importação do gastos.txt', () => {
  const arquivo = [
    aviso('2026-01-15T12:30:45-03:00', 'Compra aprovada', 'Compra de R$ 32,90 em IFOOD'),
    aviso('2026-01-15T19:10:00-03:00', 'Compra de R$ 32,90 em IFOOD'), // igual, mas em outro horário
    aviso('2026-01-16T08:00:00-03:00', 'Compra de R$ 18,40 em UBER *TRIP'),
    aviso('2026-01-16T12:00:00-03:00', 'Compra de R$ 41,00 em UBER EATS'),
    aviso('2026-01-16T13:00:00-03:00', 'Compra de R$ 1.234,56 em LOJA FICTICIA'),
    aviso('2026-01-16T14:00:00-03:00', 'Seu código de segurança é 482913. Não compartilhe.'),
    aviso('2026-01-16T15:00:00-03:00', 'Aproveite! Empréstimo pré-aprovado.'),
    aviso('2026-01-16T16:00:00-03:00', 'Compra de R$ 99,00 em LOJA X recusada'),
    aviso('2026-01-16T17:00:00-03:00', 'Pix recebido de R$ 100,00'),
    aviso('2026-01-16T18:00:00-03:00', 'Mensagem que ninguém entende'),
  ].join('');

  it('mostra o resumo antes e grava o que foi resumido', async () => {
    const plano = await prepararImportacao(arquivo);
    expect(await db.gastos.count()).toBe(0); // preparar não grava nada
    expect(resumirPlano(plano)).toMatchObject({ novos: 4, revisar: 2, repetidos: 0, ignorados: 4, estornos: 0 });
    expect(resumirPlano(plano).porMotivo).toEqual({ codigo: 1, propaganda: 1, recusada: 1, 'pix-recebido': 1 });

    await aplicarImportacao(plano);
    const gastos = await db.gastos.orderBy('data').toArray();
    expect(gastos).toHaveLength(5);
    expect(gastos.every((g) => g.origem === 'txt')).toBe(true);
    expect(await db.pendencias.count()).toBe(1);
  });

  it('categoriza pelas regras: iFood comida, Uber transporte, Uber Eats comida; loja nova sem categoria', async () => {
    await importar(arquivo);
    const cat = async (loja: string) => {
      const g = (await db.gastos.toArray()).find((x) => x.descricao === loja)!;
      return g.categoriaId ? (await db.categorias.get(g.categoriaId))!.nome : null;
    };
    expect(await cat('IFOOD')).toBe('Comida');
    expect(await cat('UBER *TRIP')).toBe('Transporte');
    expect(await cat('UBER EATS')).toBe('Comida');
    expect(await cat('LOJA FICTICIA')).toBeNull();
  });

  it('duas compras iguais em horários diferentes entram as duas', async () => {
    await importar(arquivo);
    const ifood = (await db.gastos.toArray()).filter((g) => g.descricao === 'IFOOD');
    expect(ifood).toHaveLength(2);
  });

  it('reimportar o mesmo arquivo não duplica nada', async () => {
    await importar(arquivo);
    const antes = await db.gastos.count();
    const resumo = await importar(arquivo);
    expect(resumo).toMatchObject({ novos: 0, revisar: 0, ignorados: 0, repetidos: 10 });
    expect(await db.gastos.count()).toBe(antes);
    expect(await db.pendencias.count()).toBe(1);
  });

  it('arquivo maior com registros antigos + novos: só os novos entram', async () => {
    await importar(arquivo);
    const resumo = await importar(arquivo + aviso('2026-01-20T10:00:00-03:00', 'Compra de R$ 7,00 em IFOOD'));
    expect(resumo).toMatchObject({ novos: 1, repetidos: 10 });
  });

  it('nunca guarda o texto do código de segurança', async () => {
    await importar(arquivo);
    const tudo = JSON.stringify({
      g: await db.gastos.toArray(),
      p: await db.pendencias.toArray(),
      i: await db.importados.toArray(),
      a: await db.ajustes.toArray(),
    });
    expect(tudo).not.toContain('482913');
    expect(tudo.toLowerCase()).not.toContain('segurança');
  });

  it('nada some em silêncio: cada registro vira gasto, ignorado, pendência ou repetido', async () => {
    const plano = await prepararImportacao(arquivo + arquivo);
    const r = resumirPlano(plano);
    expect(r.novos + r.revisar + r.ignorados + r.repetidos + r.estornos + r.anulados).toBe(plano.totalRegistros);
  });
});

describe('estornos', () => {
  it('estorno total no mesmo arquivo anula a compra', async () => {
    const r = await importar(
      aviso('2026-01-15T12:00:00-03:00', 'Compra de R$ 32,90 em IFOOD') +
        aviso('2026-01-15T14:00:00-03:00', 'Estorno de R$ 32,90 em IFOOD'),
    );
    expect(r.estornos).toBe(1);
    expect(r.anulados).toBe(1);
    expect(r.novos + r.revisar + r.ignorados + r.repetidos + r.estornos + r.anulados).toBe(2);
    expect(await db.gastos.count()).toBe(0);
  });

  it('estorno parcial abate de uma compra já salva', async () => {
    await importar(aviso('2026-01-10T12:00:00-03:00', 'Compra de R$ 100,00 em LOJA FICTICIA'));
    await importar(aviso('2026-01-12T09:00:00-03:00', 'Estorno de R$ 30,00 em LOJA FICTICIA'));
    const [g] = await db.gastos.toArray();
    expect(g.valorCentavos).toBe(7000);
  });

  it('prefere a compra de mesmo valor', async () => {
    await importar(
      aviso('2026-01-10T12:00:00-03:00', 'Compra de R$ 50,00 em LOJA FICTICIA') +
        aviso('2026-01-11T12:00:00-03:00', 'Compra de R$ 80,00 em LOJA FICTICIA') +
        aviso('2026-01-12T12:00:00-03:00', 'Estorno de R$ 50,00 em LOJA FICTICIA'),
    );
    expect((await db.gastos.toArray()).map((g) => g.valorCentavos)).toEqual([8000]);
  });

  it('sem a compra original vai para "A revisar" e pode ser abatido à mão', async () => {
    const r = await importar(aviso('2026-01-12T09:00:00-03:00', 'Estorno de R$ 30,00 em LOJA SUMIDA'));
    expect(r.revisar).toBe(1);
    const [p] = await db.pendencias.toArray();
    expect(p).toMatchObject({ tipo: 'estorno', valorCentavos: 3000, loja: 'LOJA SUMIDA' });

    const { gasto } = await adicionarGasto({ valorCentavos: 4500, descricao: 'Loja certa', categoriaId: null, data: '2026-01-10' });
    expect(await abaterEstorno(p.id, gasto.id)).toBe('abatido');
    expect((await db.gastos.get(gasto.id))!.valorCentavos).toBe(1500);
    expect(await db.pendencias.count()).toBe(0);
    // e não volta ao reimportar
    expect((await importar(aviso('2026-01-12T09:00:00-03:00', 'Estorno de R$ 30,00 em LOJA SUMIDA'))).repetidos).toBe(1);
  });

  it('não abate estorno maior que o gasto escolhido', async () => {
    await importar(aviso('2026-01-12T09:00:00-03:00', 'Estorno de R$ 30,00 em LOJA SUMIDA'));
    const [p] = await db.pendencias.toArray();
    const { gasto } = await adicionarGasto({ valorCentavos: 1000, descricao: 'x', categoriaId: null, data: '2026-01-10' });
    await expect(abaterEstorno(p.id, gasto.id)).rejects.toThrow(/maior/);
  });
});

describe('pendências', () => {
  it('lançar como gasto e descartar; nenhum dos dois volta ao reimportar', async () => {
    const txt =
      aviso('2026-01-16T18:00:00-03:00', 'Mensagem estranha 1') + aviso('2026-01-16T19:00:00-03:00', 'Mensagem estranha 2');
    await importar(txt);
    const [a, b] = await db.pendencias.orderBy('criadoEm').toArray();
    await lancarPendencia(a.id, { valorCentavos: 1500, descricao: 'Corrigido', categoriaId: null, data: '2026-01-16' });
    await descartarPendencia(b.id);
    expect(await db.pendencias.count()).toBe(0);
    expect((await db.gastos.toArray()).map((g) => [g.descricao, g.origem])).toEqual([['Corrigido', 'txt']]);
    expect((await importar(txt)).repetidos).toBe(2);
  });
});

describe('regras', () => {
  it('cria, atualiza pelo mesmo texto e aplica aos gastos sem categoria daquela loja', async () => {
    await importar(
      aviso('2026-01-16T13:00:00-03:00', 'Compra de R$ 10,00 em TABACARIA FICTICIA 01') +
        aviso('2026-01-17T13:00:00-03:00', 'Compra de R$ 20,00 em TABACARIA FICTICIA 02') +
        aviso('2026-01-17T14:00:00-03:00', 'Compra de R$ 5,00 em OUTRA LOJA'),
    );
    const outros = await catId('Outros');
    const r1 = await salvarRegra('Tabacaria Fictícia', await catId('Lazer'));
    const r2 = await salvarRegra('tabacaria ficticia', outros);
    expect(r2.id).toBe(r1.id);
    expect(await aplicarRegraAosSemCategoria('tabacaria ficticia', outros)).toBe(2);
    const semCat = (await db.gastos.toArray()).filter(precisaRevisar).map((g) => g.descricao);
    expect(semCat).toEqual(['OUTRA LOJA']);
    // a próxima compra já chega categorizada
    await importar(aviso('2026-01-20T13:00:00-03:00', 'Compra de R$ 8,00 em TABACARIA FICTICIA 03'));
    const nova = (await db.gastos.toArray()).find((g) => g.descricao === 'TABACARIA FICTICIA 03')!;
    expect(nova.categoriaId).toBe(outros);
  });

  it('recusa regra vazia', async () => {
    await expect(salvarRegra(' ', await catId('Outros'))).rejects.toThrow();
  });

  it('banco novo já vem com as regras do pedido', async () => {
    const regras = await db.regras.toArray();
    const mapa = Object.fromEntries(
      await Promise.all(regras.map(async (r) => [r.texto, (await db.categorias.get(r.categoriaId))!.nome])),
    );
    expect(mapa).toMatchObject({ ifood: 'Comida', uber: 'Transporte', 'uber eats': 'Comida' });
  });
});
