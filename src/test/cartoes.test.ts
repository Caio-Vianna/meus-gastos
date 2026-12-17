// Cartões, bancos e avisos fictícios: dois cartões do "Banco Exemplo" e um do "Outro Banco".
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { beforeEach, describe, expect, it } from 'vitest';
import { BancoGastos, db, type Cartao } from '../db/db';
import { adicionarDoExtrato, prepararConciliacao, resumirConciliacao } from '../db/extrato';
import { aplicarImportacao, prepararImportacao, resumirPlano } from '../db/importacao';
import { adicionarGasto, confirmarCartao, excluirCartao, salvarCartao, validarCartao } from '../db/repo';
import { gerarBackup, restaurarBackup, validarBackup } from '../lib/backup';
import { extrairFinal, faturaAtual, identificarCartao, relacaoCartao } from '../lib/cartoes';
import { precisaRevisar } from '../lib/resumo';

const base = { ordem: 0, criadoEm: '2026-12-01T00:00:00Z' };
const A: Cartao = { ...base, id: 'A', apelido: 'Exemplo Crédito', banco: 'Banco Exemplo', tipo: 'credito', final: '1111', fechamentoDia: 5, vencimentoDia: 12 };
const B: Cartao = { ...base, id: 'B', apelido: 'Exemplo Débito', banco: 'Banco Exemplo', tipo: 'debito', final: '2222', fechamentoDia: null, vencimentoDia: null };
const C: Cartao = { ...base, id: 'C', apelido: 'Outro Crédito', banco: 'Outro Banco', tipo: 'credito', final: '3333', fechamentoDia: 25, vencimentoDia: 5 };
const CARTOES = [A, B, C];

describe('identificar o cartão do aviso', () => {
  const id = (banco: string, texto: string) => identificarCartao(banco, texto, CARTOES);

  it('pelo banco e pelo final', () => {
    expect(id('Banco Exemplo', 'Compra de R$ 10,00 em LOJA X no cartão final 1111')).toEqual({ cartaoId: 'A', aConfirmar: false, possiveis: [] });
    expect(id('Banco Exemplo', 'Compra de R$ 10,00 em LOJA X, cartão final 2222')).toMatchObject({ cartaoId: 'B' });
    expect(id('OUTRO BANCO S.A.', 'Compra de R$ 10,00 em LOJA X')).toMatchObject({ cartaoId: 'C' });
  });

  it('dois cartões do mesmo banco sem final no aviso: "a confirmar"', () => {
    expect(id('Banco Exemplo', 'Compra de R$ 10,00 em LOJA X')).toEqual({ cartaoId: null, aConfirmar: true, possiveis: ['A', 'B'] });
  });

  it('usa "crédito", "débito" e Pix como pista para desempatar', () => {
    expect(id('Banco Exemplo', 'Compra no crédito de R$ 10,00 em LOJA X')).toMatchObject({ cartaoId: 'A' });
    expect(id('Banco Exemplo', 'Compra no débito de R$ 10,00 em LOJA X')).toMatchObject({ cartaoId: 'B' });
    expect(id('Banco Exemplo', 'Pix enviado de R$ 10,00 para Fulano')).toMatchObject({ cartaoId: 'B' });
  });

  it('banco não cadastrado ou final desconhecido: sem cartão', () => {
    expect(id('Banco Desconhecido', 'Compra de R$ 10,00 em LOJA X')).toEqual({ cartaoId: null, aConfirmar: false, possiveis: [] });
    expect(id('Banco Exemplo', 'Compra de R$ 10,00 em LOJA X final 9999')).toMatchObject({ cartaoId: null, aConfirmar: false });
  });

  it('acha o final em vários formatos', () => {
    expect(extrairFinal('cartão final: 1234')).toBe('1234');
    expect(extrairFinal('terminado em 5678')).toBe('5678');
    expect(extrairFinal('cartão ****9012')).toBe('9012');
    expect(extrairFinal('valor de R$ 1234,00')).toBeNull();
    expect(extrairFinal('final 123456')).toBeNull();
  });
});

describe('cadastro', () => {
  it('nunca aceita o número completo, só os 4 últimos dígitos', () => {
    const d = { apelido: 'X', banco: 'Y', tipo: 'debito' as const, fechamentoDia: null, vencimentoDia: null };
    expect(() => validarCartao({ ...d, final: '1234567890123456' })).toThrow(/4 últimos/);
    expect(() => validarCartao({ ...d, final: '12a4' })).toThrow();
    expect(validarCartao({ ...d, final: ' 1234 ' }).final).toBe('1234');
    expect(validarCartao({ ...d, final: '' }).final).toBeNull();
  });
  it('crédito exige fechamento e vencimento; débito e conta não guardam esses dias', () => {
    expect(() => validarCartao({ apelido: 'X', banco: 'Y', tipo: 'credito', final: null, fechamentoDia: null, vencimentoDia: 10 })).toThrow(/fechamento/);
    expect(() => validarCartao({ apelido: 'X', banco: 'Y', tipo: 'credito', final: null, fechamentoDia: 5, vencimentoDia: 32 })).toThrow(/vencimento/);
    expect(validarCartao({ apelido: 'X', banco: 'Y', tipo: 'conta', final: null, fechamentoDia: 5, vencimentoDia: 10 })).toMatchObject({
      fechamentoDia: null,
      vencimentoDia: null,
    });
  });
});

describe('fatura atual', () => {
  it('fecha dia 5 e vence dia 12', () => {
    expect(faturaAtual(A, '2026-12-17')).toEqual({ inicio: '2026-12-06', fim: '2027-01-05', vencimento: '2027-01-12' });
    expect(faturaAtual(A, '2026-12-05')).toEqual({ inicio: '2026-11-06', fim: '2026-12-05', vencimento: '2026-12-12' });
    expect(faturaAtual(A, '2026-12-06')).toEqual({ inicio: '2026-12-06', fim: '2027-01-05', vencimento: '2027-01-12' });
  });
  it('vencimento antes do fechamento cai no mês seguinte', () => {
    expect(faturaAtual(C, '2026-12-17')).toEqual({ inicio: '2026-11-26', fim: '2026-12-25', vencimento: '2027-01-05' });
  });
  it('fechamento no dia 31 em fevereiro usa o último dia do mês', () => {
    const c31 = { tipo: 'credito' as const, fechamentoDia: 31, vencimentoDia: 10 };
    expect(faturaAtual(c31, '2027-02-10')).toEqual({ inicio: '2027-02-01', fim: '2027-02-28', vencimento: '2027-03-10' });
  });
  it('débito e conta não têm fatura', () => {
    expect(faturaAtual(B, '2026-12-17')).toBeNull();
  });
});

describe('duplicata só no mesmo cartão', () => {
  it('relação entre cartões', () => {
    expect(relacaoCartao({ cartaoId: 'A' }, 'A')).toBe('mesmo');
    expect(relacaoCartao({ cartaoId: 'C' }, 'A')).toBe('outro');
    expect(relacaoCartao({ cartaoId: null, cartaoAConfirmar: true, cartoesPossiveis: ['A', 'B'] }, 'A')).toBe('a-confirmar');
    expect(relacaoCartao({ cartaoId: null, cartaoAConfirmar: true, cartoesPossiveis: ['A', 'B'] }, 'C')).toBe('outro');
    expect(relacaoCartao({ cartaoId: null }, 'A')).toBe('sem-cartao');
  });
});

// ---------- Com banco de dados ----------

const aviso = (quando: string, banco: string, ...linhas: string[]) => `###\n${quando} | ${banco}\n${linhas.join('\n')}\n`;

async function cadastrar() {
  await db.cartoes.bulkAdd(CARTOES);
}
async function importar(txt: string) {
  const plano = await prepararImportacao(txt);
  await aplicarImportacao(plano);
  return resumirPlano(plano);
}
const doCartao = async (id: string | null) => (await db.gastos.toArray()).filter((g) => g.cartaoId === id);

describe('gastos.txt com cartões', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
    await cadastrar();
  });

  it('identifica o cartão de cada compra; "a confirmar" conta no total e fica em A revisar', async () => {
    const r = await importar(
      aviso('2026-12-10T10:00:00-03:00', 'Banco Exemplo', 'Compra de R$ 10,00 em LOJA UM, cartão final 1111') +
        aviso('2026-12-10T11:00:00-03:00', 'Banco Exemplo', 'Compra de R$ 20,00 em LOJA DOIS, cartão final 2222') +
        aviso('2026-12-10T12:00:00-03:00', 'Banco Exemplo', 'Compra de R$ 30,00 em LOJA TRES') +
        aviso('2026-12-10T13:00:00-03:00', 'Outro Banco', 'Compra de R$ 40,00 em LOJA QUATRO'),
    );
    expect(r.aConfirmar).toBe(1);
    expect((await doCartao('A')).map((g) => g.valorCentavos)).toEqual([1000]);
    expect((await doCartao('B')).map((g) => g.valorCentavos)).toEqual([2000]);
    expect((await doCartao('C')).map((g) => g.valorCentavos)).toEqual([4000]);
    const duvida = (await db.gastos.toArray()).find((g) => g.cartaoAConfirmar)!;
    expect(duvida).toMatchObject({ valorCentavos: 3000, cartaoId: null, cartoesPossiveis: ['A', 'B'] });
    expect(precisaRevisar(duvida)).toBe(true);
    // conta no total do mês
    const total = (await db.gastos.toArray()).reduce((s, g) => s + g.valorCentavos, 0);
    expect(total).toBe(10000);

    await confirmarCartao(duvida.id, 'B');
    const confirmado = (await db.gastos.get(duvida.id))!;
    expect(confirmado.cartaoId).toBe('B');
    expect(confirmado.cartaoAConfirmar).toBeUndefined();
  });

  it('compras iguais, no mesmo horário, em cartões diferentes são dois gastos', async () => {
    await importar(
      aviso('2026-12-10T10:00:00-03:00', 'Banco Exemplo', 'Compra de R$ 50,00 em LOJA X, cartão final 1111') +
        aviso('2026-12-10T10:00:00-03:00', 'Outro Banco', 'Compra de R$ 50,00 em LOJA X, cartão final 3333'),
    );
    expect(await db.gastos.count()).toBe(2);
  });

  it('o estorno só abate a compra do mesmo cartão', async () => {
    await importar(
      aviso('2026-12-10T10:00:00-03:00', 'Banco Exemplo', 'Compra de R$ 30,00 em LOJA Y, cartão final 1111') +
        aviso('2026-12-10T11:00:00-03:00', 'Outro Banco', 'Compra de R$ 30,00 em LOJA Y, cartão final 3333') +
        aviso('2026-12-11T09:00:00-03:00', 'Outro Banco', 'Estorno de R$ 30,00 em LOJA Y, cartão final 3333'),
    );
    expect((await doCartao('A')).map((g) => g.valorCentavos)).toEqual([3000]);
    expect(await doCartao('C')).toEqual([]);
  });

  it('pagamento de fatura de cartão com compras importadas não é gasto; de cartão sem compras vai para revisar', async () => {
    await importar(aviso('2026-12-10T10:00:00-03:00', 'Banco Exemplo', 'Compra de R$ 80,00 em LOJA Z, cartão final 1111'));
    const r = await importar(
      aviso('2026-12-12T09:00:00-03:00', 'Banco Exemplo', 'Pagamento de fatura do cartão final 1111 de R$ 80,00 realizado') +
        aviso('2026-12-12T10:00:00-03:00', 'Outro Banco', 'Pagamento da fatura de R$ 500,00 realizado'),
    );
    expect(r.porMotivo).toEqual({ 'fatura-cartao': 1 });
    expect(r.revisar).toBe(1);
    expect(await db.gastos.count()).toBe(1);
    expect((await db.pendencias.toArray())[0]).toMatchObject({ valorCentavos: 50000, cartaoId: 'C' });
  });
});

describe('extrato com cartões', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
    await cadastrar();
  });
  const linha = (n: number, data: string, descricao: string, valor: number) => ({ linha: n, data, descricao, valorCentavos: valor });
  const conciliar = (cartao: string | null, ...linhas: ReturnType<typeof linha>[]) =>
    prepararConciliacao({ linhas, ruins: [] }, 'csv', true, cartao);

  it('compra igual em outro cartão não é duplicata', async () => {
    await adicionarGasto({ valorCentavos: 5000, descricao: 'LOJA X', categoriaId: null, data: '2026-12-10', cartaoId: 'C' });
    const c = await conciliar('A', linha(1, '2026-12-10', 'LOJA X', -5000));
    expect(c.itens[0].situacao).toBe('faltando');
    const doMesmo = await conciliar('C', linha(1, '2026-12-10', 'LOJA X', -5000));
    expect(doMesmo.itens[0].situacao).toBe('no-app');
  });

  it('casa com gasto "a confirmar" e confirma o cartão ao adicionar', async () => {
    const { gasto } = await adicionarGasto({
      valorCentavos: 3000,
      descricao: 'LOJA TRES',
      categoriaId: null,
      data: '2026-12-10',
      cartaoAConfirmar: true,
      cartoesPossiveis: ['A', 'B'],
    });
    const c = await conciliar('A', linha(1, '2026-12-11', 'LOJA TRES', -3000), linha(2, '2026-12-11', 'LOJA NOVA', -700));
    expect(c.itens[0]).toMatchObject({ situacao: 'no-app', par: { aConfirmar: true } });
    expect(resumirConciliacao(c).confirmaCartao).toBe(1);
    expect(await adicionarDoExtrato(c, new Set([c.itens[1].chave]))).toEqual({ adicionados: 1, confirmados: 1 });
    expect((await db.gastos.get(gasto.id))!.cartaoId).toBe('A');
    expect((await doCartao('A')).map((g) => g.descricao).sort()).toEqual(['LOJA NOVA', 'LOJA TRES']);
    // um extrato do Outro Banco não serve para um "a confirmar" entre A e B
    const outro = await adicionarGasto({ valorCentavos: 900, descricao: 'LOJA Q', categoriaId: null, data: '2026-12-10', cartaoAConfirmar: true, cartoesPossiveis: ['A', 'B'] });
    const c2 = await conciliar('C', linha(1, '2026-12-10', 'LOJA Q', -900));
    expect(c2.itens[0].situacao).toBe('faltando');
    expect(outro.gasto.cartaoAConfirmar).toBe(true);
  });

  it('gasto sem cartão definido só aparece como "talvez"', async () => {
    await adicionarGasto({ valorCentavos: 1200, descricao: 'PADARIA', categoriaId: null, data: '2026-12-10' });
    const c = await conciliar('A', linha(1, '2026-12-10', 'PADARIA', -1200));
    expect(c.itens[0]).toMatchObject({ situacao: 'talvez', marcado: false, par: { semCartao: true } });
  });

  it('o mesmo extrato importado para outro cartão não é "repetido"', async () => {
    const linhas = [linha(1, '2026-12-10', 'LOJA K', -1000)];
    const c = await conciliar('A', ...linhas);
    await adicionarDoExtrato(c, new Set([c.itens[0].chave]));
    expect((await conciliar('A', ...linhas)).itens[0].situacao).toBe('repetido');
    expect((await conciliar('C', ...linhas)).itens[0].situacao).toBe('faltando');
  });

  it('no extrato da conta, o pagamento da fatura de um cartão com compras importadas é ignorado', async () => {
    await adicionarGasto({ valorCentavos: 8000, descricao: 'LOJA Z', categoriaId: null, data: '2026-12-01', cartaoId: 'A', origem: 'txt' });
    const c = await conciliar('B', linha(1, '2026-12-12', 'PAGAMENTO DE FATURA CARTAO FINAL 1111', -8000));
    expect(c.itens[0]).toMatchObject({ situacao: 'fatura', marcado: false });
    expect(resumirConciliacao(c).faturas).toBe(1);
    expect((await adicionarDoExtrato(c, new Set([c.itens[0].chave]))).adicionados).toBe(0);
    // fatura de cartão sem compras importadas continua como faltando (desmarcada)
    const c2 = await conciliar('B', linha(1, '2026-12-12', 'PAGAMENTO DE FATURA OUTRO BANCO', -50000));
    expect(c2.itens[0]).toMatchObject({ situacao: 'faltando', marcado: false });
  });

  it('o gasto adicionado do extrato fica no cartão escolhido', async () => {
    const c = await conciliar('C', linha(1, '2026-12-10', 'LOJA M', -1500));
    await adicionarDoExtrato(c, new Set([c.itens[0].chave]));
    expect((await doCartao('C')).map((g) => [g.descricao, g.origem])).toEqual([['LOJA M', 'csv']]);
  });
});

describe('cartões no repositório e no backup', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('cria, impede apelido repetido e, ao excluir, os gastos ficam sem cartão', async () => {
    const a = await salvarCartao({ apelido: 'Crédito 1', banco: 'Banco Exemplo', tipo: 'credito', final: '1111', fechamentoDia: 5, vencimentoDia: 12 });
    const b = await salvarCartao({ apelido: 'Débito 1', banco: 'Banco Exemplo', tipo: 'debito', final: '2222', fechamentoDia: null, vencimentoDia: null });
    await expect(salvarCartao({ apelido: 'crédito 1', banco: 'X', tipo: 'conta', final: null, fechamentoDia: null, vencimentoDia: null })).rejects.toThrow(/Já existe/);
    await adicionarGasto({ valorCentavos: 100, descricao: 'x', categoriaId: null, data: '2026-12-10', cartaoId: a.id });
    const { gasto } = await adicionarGasto({
      valorCentavos: 200,
      descricao: 'y',
      categoriaId: null,
      data: '2026-12-10',
      cartaoAConfirmar: true,
      cartoesPossiveis: [a.id, b.id],
    });
    expect(await excluirCartao(a.id)).toBe(1);
    expect((await db.gastos.toArray()).every((g) => g.cartaoId !== a.id)).toBe(true);
    expect((await db.gastos.get(gasto.id))!.cartoesPossiveis).toEqual([b.id]);
  });

  it('backup leva os cartões e o cartão de cada gasto', async () => {
    await db.cartoes.bulkAdd(CARTOES);
    await adicionarGasto({ valorCentavos: 100, descricao: 'x', categoriaId: null, data: '2026-12-10', cartaoId: 'A' });
    await adicionarGasto({ valorCentavos: 200, descricao: 'y', categoriaId: null, data: '2026-12-10', cartaoAConfirmar: true, cartoesPossiveis: ['A', 'B'] });
    const b = await gerarBackup();
    expect(b.formato).toBe(3);
    await db.delete();
    await db.open();
    const r = validarBackup(JSON.stringify(b));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    await restaurarBackup(r.backup);
    expect((await db.cartoes.toArray()).map((c) => c.id).sort()).toEqual(['A', 'B', 'C']);
    expect((await db.gastos.toArray()).map((g) => [g.descricao, g.cartaoId, g.cartaoAConfirmar ?? false]).sort()).toEqual([
      ['x', 'A', false],
      ['y', null, true],
    ]);
  });

  it('backups antigos (formatos 1 e 2, sem cartões) continuam valendo: gastos ficam sem cartão', async () => {
    await adicionarGasto({ valorCentavos: 100, descricao: 'antigo', categoriaId: null, data: '2026-12-10' });
    for (const formato of [1, 2]) {
      const b = JSON.parse(JSON.stringify(await gerarBackup()));
      b.formato = formato;
      delete b.dados.cartoes;
      for (const g of b.dados.gastos) delete g.cartaoId;
      if (formato === 1) {
        delete b.dados.importados;
        delete b.dados.pendencias;
      }
      const r = validarBackup(JSON.stringify(b));
      expect(r.ok).toBe(true);
      if (r.ok) {
        expect(r.backup.dados.cartoes).toEqual([]);
        expect(r.backup.dados.gastos[0].cartaoId).toBeNull();
      }
    }
  });

  it('recusa backup com número de cartão completo ou gasto de cartão inexistente', async () => {
    await db.cartoes.bulkAdd(CARTOES);
    await adicionarGasto({ valorCentavos: 100, descricao: 'x', categoriaId: null, data: '2026-12-10', cartaoId: 'A' });
    const b = JSON.parse(JSON.stringify(await gerarBackup()));
    b.dados.cartoes[0].final = '1234567890123456';
    const r = validarBackup(JSON.stringify(b));
    expect(!r.ok && r.erros[0]).toMatch(/4 dígitos/);
    const b2 = JSON.parse(JSON.stringify(await gerarBackup()));
    b2.dados.gastos[0].cartaoId = 'fantasma';
    const r2 = validarBackup(JSON.stringify(b2));
    expect(!r2.ok && r2.erros[0]).toMatch(/cartão que não existe/);
  });
});

describe('migração v3 -> v4', () => {
  it('gastos antigos ganham cartaoId null e o banco ganha a tabela de cartões', async () => {
    const nome = 'teste-migracao-v4';
    const v3 = new Dexie(nome);
    v3.version(3).stores({
      gastos: 'id, data, categoriaId, criadoEm',
      categorias: 'id, ordem',
      regras: 'id, categoriaId',
      ajustes: 'chave',
      importados: 'hash',
      pendencias: 'id, criadoEm',
    });
    await v3.table('gastos').add({ id: 'g1', valorCentavos: 100, descricao: 'x', categoriaId: null, data: '2026-12-10', origem: 'manual', revisar: false, criadoEm: '', atualizadoEm: '' });
    v3.close();
    const v4 = new BancoGastos(nome);
    expect((await v4.gastos.get('g1'))!.cartaoId).toBeNull();
    expect(await v4.cartoes.count()).toBe(0);
    v4.close();
    await Dexie.delete(nome);
  });
});
