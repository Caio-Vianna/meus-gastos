// Lojas, avisos e extratos fictícios.
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db/db';
import { adicionarDoExtrato, prepararConciliacao } from '../db/extrato';
import { adicionarGasto, criarCategoria, salvarRegra, separarSemCategoria } from '../db/repo';
import { sugerirCategoria } from '../lib/categorizar';
import { adivinharMapa, aplicarMapa, lerCSV, pularPreambulo } from '../lib/extrato';
import { extrairLoja, extrairValor } from '../lib/gastosTxt';
import { regraCasa, sugerirTextoRegra } from '../lib/regras';

beforeEach(async () => {
  await db.delete();
  await db.open();
});

async function nomes() {
  return new Map((await db.categorias.toArray()).map((c) => [c.id, c.nome]));
}
async function importarCSV(csv: string) {
  const linhas = pularPreambulo(lerCSV(csv));
  const mapa = adivinharMapa(linhas);
  const lido = aplicarMapa(linhas, mapa);
  const c = await prepararConciliacao(lido, 'csv', mapa.gastoNegativo);
  await adicionarDoExtrato(c, new Set(c.itens.filter((i) => i.marcado).map((i) => i.chave)));
  const cat = await nomes();
  const gastos = (await db.gastos.orderBy('data').toArray()).map((g) => [g.descricao, g.valorCentavos, g.categoriaId && cat.get(g.categoriaId)]);
  return { mapa, gastos, creditos: c.creditos, ruins: lido.ruins };
}

describe('categoria pelas palavras comuns', () => {
  const sugerir = async (loja: string) => {
    const s = sugerirCategoria(loja, await db.regras.toArray(), await db.categorias.toArray());
    return s && (await nomes()).get(s.categoriaId);
  };

  it.each([
    ['Compra no débito - PADARIA FICTICIA', 'Comida'],
    ['BAR E RESTAURANTE EXEMPLO', 'Comida'],
    ['ADEGA MODELO', 'Bebida'],
    ['AUTO POSTO EXEMPLO LTDA', 'Transporte'],
    ['SUPERMERCADO MODELO', 'Mercado'],
    ['CINEMA FICTICIO', 'Lazer'],
    ['Pagamento de boleto - OPERADORA FICTICIA', 'Contas'],
    ['DROGARIA EXEMPLO', 'Outros'],
    ['MERCADO LIVRE', 'Outros'],
    ['UBER *TRIP', 'Transporte'],
    ['UBER EATS', 'Comida'],
    // nomes cortados, colados ou com intermediador, como vêm nos extratos
    ['SUPERMERC MODELO', 'Mercado'],
    ['SUPERMERCADOSMODELO', 'Mercado'],
    ['LANCH EXEMPLO', 'Comida'],
    ['PAG*LANCHONETEMODELO', 'Comida'],
    ['MP *PADARIAMODELO', 'Comida'],
    ['POSTOMODELO', 'Transporte'],
    ['PG *99 RIDE', 'Transporte'],
    ['99FOOD', 'Comida'],
    ['DROG EXEMPLO', 'Outros'],
    ['AMAZON PRIME', 'Lazer'],
  ])('%s -> %s', async (loja, categoria) => {
    expect(await sugerir(loja)).toBe(categoria);
  });

  it.each(['MERCADO PAGO *FULANO', 'LOJAS FICTICIA', 'LOJA 99', 'Pix enviado - FULANO FICTICIO', 'Pix enviado - FULANA SALGADO', 'Pix enviado - FULANO VINHOTE', 'BAZAR AMAZONAS', 'Pix recebido - PADARIA FICTICIA'])('não inventa: %s', async (loja) => {
    expect(await sugerir(loja)).toBeUndefined();
  });

  it('a regra do usuário ganha da palavra comum, mesmo mais curta', async () => {
    const lazer = (await db.categorias.toArray()).find((c) => c.nome === 'Lazer')!;
    await salvarRegra('modelo', lazer.id);
    expect(await sugerir('SUPERMERCADO MODELO')).toBe('Lazer');
  });

  it('se a categoria foi apagada, não sugere', async () => {
    const mercado = (await db.categorias.toArray()).find((c) => c.nome === 'Mercado')!;
    await db.categorias.delete(mercado.id);
    expect(await sugerir('SUPERMERCADO MODELO')).toBeUndefined();
  });

  it('separa os gastos que já estão no app sem mexer em quem já tem categoria', async () => {
    const propria = await criarCategoria({ nome: 'Viagem', cor: '#257de0', limiteCentavos: null });
    const base = { valorCentavos: 100, data: '2026-12-01' };
    await adicionarGasto({ ...base, descricao: 'PADARIA FICTICIA', categoriaId: null });
    await adicionarGasto({ ...base, descricao: 'PADARIA DA VIAGEM', categoriaId: propria.id });
    await adicionarGasto({ ...base, descricao: 'COISA QUALQUER', categoriaId: null });
    expect(await separarSemCategoria()).toBe(1);
    const cat = await nomes();
    const r = Object.fromEntries((await db.gastos.toArray()).map((g) => [g.descricao, g.categoriaId && cat.get(g.categoriaId)]));
    expect(r).toEqual({ 'PADARIA FICTICIA': 'Comida', 'PADARIA DA VIAGEM': 'Viagem', 'COISA QUALQUER': null });
  });
});

describe('formatos de CSV dos bancos', () => {
  it('pula as linhas do banco antes da tabela e prefere "Descrição" a "Histórico"', async () => {
    const r = await importarCSV(`Extrato Conta Corrente
Conta;00000;;
Período;01/11/2026 a 30/11/2026;;

Data Lançamento;Histórico;Descrição;Valor;Saldo
03/11/2026;Compra no débito;PADARIA FICTICIA;-45,90;1.000,00
04/11/2026;Pix enviado;FULANO FICTICIO;-60,00;940,00
05/11/2026;Compra no débito;IFOOD;-34,00;906,00`);
    expect(r.ruins).toEqual([]);
    expect(r.gastos).toEqual([
      ['PADARIA FICTICIA', 4590, 'Comida'],
      ['FULANO FICTICIO', 6000, null],
      ['IFOOD', 3400, 'Comida'],
    ]);
  });

  it('débito e crédito em colunas separadas: usa o débito, nunca o número do documento', async () => {
    const r = await importarCSV(`Data;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)
03/11/2026;PADARIA FICTICIA;123;;45,90;1.000,00
04/11/2026;IFOOD;124;0,00;-34,00;966,00
05/11/2026;PIX RECEBIDO;125;500,00;;1.466,00`);
    expect(r.mapa).toMatchObject({ data: 0, descricao: 1, valor: 4, credito: 3, gastoNegativo: true });
    expect(r.creditos).toBe(1);
    expect(r.gastos).toEqual([
      ['PADARIA FICTICIA', 4590, 'Comida'],
      ['IFOOD', 3400, 'Comida'],
    ]);
  });

  it('sem nomes conhecidos, não confunde número de documento nem saldo com valor', () => {
    const m = adivinharMapa(lerCSV('Dia;Doc;Texto;Total;Saldo\n03/11/2026;123;PADARIA;-45,90;100,00\n04/11/2026;124;POSTO;-20,00;80,00'));
    expect(m).toMatchObject({ data: 0, descricao: 2, valor: 3 });
  });

  it('tabela sem cabeçalho depois de linhas soltas', () => {
    const linhas = pularPreambulo(lerCSV('Banco Fictício;;\nCliente;X;\n;;Resumo\n03/11/2026;PADARIA;-45,90\n04/11/2026;POSTO;-20,00'));
    const r = aplicarMapa(linhas, adivinharMapa(linhas));
    expect(r.linhas.map((l) => [l.descricao, l.valorCentavos])).toEqual([
      ['PADARIA', -4590],
      ['POSTO', -2000],
    ]);
  });
});

describe('aviso de compra parcelada', () => {
  it.each([
    'Compra de R$ 300,00 em 3x em LOJA FICTICIA',
    'Compra de R$ 300,00 em 3x de R$ 100,00 sem juros em LOJA FICTICIA',
  ])('%s', (texto) => {
    expect(extrairLoja(texto)).toBe('LOJA FICTICIA');
    expect(extrairValor(texto).centavos).toBe(30000);
  });
});

describe('texto sugerido para a regra', () => {
  it.each([
    ['Compra no débito - PADARIA FICTICIA', 'padaria ficticia'],
    ['BAR E RESTAURANTE EXEMPLO', 'bar e restaurante'],
    ['PIX ENVIADO FULANO DE TAL', 'fulano de tal'],
    ['LOJA 24 HORAS', 'loja 24 horas'],
    ['PAG*TABACARIA EXEMPLO 01', 'tabacaria exemplo'],
  ])('%s -> %s', (loja, texto) => {
    expect(sugerirTextoRegra(loja)).toBe(texto);
    expect(regraCasa(texto, loja)).toBe(true); // a regra tem que valer para a própria loja
  });
});

describe('dinheiro recebido no extrato', () => {
  it('"Pix recebido" não vem marcado quando o arquivo traz tudo positivo, mas continua visível', async () => {
    const linhas = lerCSV('Data;Descrição;Valor\n03/11/2026;PADARIA FICTICIA;45,90\n04/11/2026;Pix recebido Fulano Ficticio;39,00\n05/11/2026;Transferência Recebida - FULANA;80,00');
    const mapa = adivinharMapa(linhas);
    const c = await prepararConciliacao(aplicarMapa(linhas, mapa), 'csv', mapa.gastoNegativo);
    expect(c.itens.map((i) => [i.linha.descricao, i.marcado, i.aviso])).toEqual([
      ['PADARIA FICTICIA', true, undefined],
      ['Pix recebido Fulano Ficticio', false, 'Parece dinheiro recebido, que não é gasto.'],
      ['Transferência Recebida - FULANA', false, 'Parece dinheiro recebido, que não é gasto.'],
    ]);
  });
});
