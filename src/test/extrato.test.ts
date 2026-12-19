// Todos os extratos aqui são fictícios.
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db/db';
import { adicionarDoExtrato, lojasParecidas, prepararConciliacao, resumirConciliacao } from '../db/extrato';
import { adicionarGasto } from '../db/repo';
import {
  adivinharMapa,
  aplicarMapa,
  centavosDecimal,
  decodificar,
  detectarSeparador,
  lerCSV,
  lerDataExtrato,
  lerOFX,
  lerValorExtrato,
  pareceOFX,
} from '../lib/extrato';

const OFX_SGML = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
CHARSET:1252

<OFX>
<BANKMSGSRSV1><STMTTRNRS><STMTRS>
<BANKTRANLIST>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261210120000[-3:BRT]
<TRNAMT>-32.90
<FITID>F001
<MEMO>COMPRA CARTAO - IFD*IFOOD.COM AGENCIA
</STMTTRN>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20261211
<TRNAMT>1500.00
<FITID>F002
<MEMO>PIX RECEBIDO PESSOA FICTICIA
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261212
<TRNAMT>-89,50
<FITID>F003
<NAME>PADARIA SÃO JOÃO
<MEMO>PADARIA SÃO JOÃO
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>xx
<TRNAMT>-1.00
</STMTTRN>
</BANKTRANLIST>
</STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

describe('OFX', () => {
  it('lê OFX 1.x sem tags de fechamento, com ponto ou vírgula decimal', () => {
    expect(pareceOFX(OFX_SGML)).toBe(true);
    const r = lerOFX(OFX_SGML);
    expect(r.linhas.map((l) => [l.data, l.valorCentavos, l.descricao, l.id])).toEqual([
      ['2026-12-10', -3290, 'COMPRA CARTAO - IFD*IFOOD.COM AGENCIA', 'F001'],
      ['2026-12-11', 150000, 'PIX RECEBIDO PESSOA FICTICIA', 'F002'],
      ['2026-12-12', -8950, 'PADARIA SÃO JOÃO', 'F003'],
    ]);
    expect(r.ruins).toHaveLength(1);
    expect(r.ruins[0].motivo).toBe('Data ilegível');
  });

  it('lê OFX 2.x em XML com entidades', () => {
    const xml = `<?xml version="1.0"?><OFX><STMTTRN><TRNTYPE>DEBIT</TRNTYPE><DTPOSTED>20261215</DTPOSTED><TRNAMT>-10.5</TRNAMT><NAME>A &amp; B LTDA</NAME></STMTTRN></OFX>`;
    expect(lerOFX(xml).linhas[0]).toMatchObject({ data: '2026-12-15', valorCentavos: -1050, descricao: 'A & B LTDA' });
  });

  it('decodifica Windows-1252 (acentos dos bancos brasileiros)', () => {
    const bytes = new Uint8Array([...new TextEncoder().encode('CHARSET:1252\n<NAME>PADARIA S'), 0xc3, ...new TextEncoder().encode('O JO'), 0xc3, 0x4f]);
    expect(decodificar(bytes)).toContain('PADARIA SÃO JOÃO');
    const semCabecalho = new Uint8Array([0x41, 0xe7, 0xfa, 0x63, 0x61, 0x72]); // "Açúcar" em 1252
    expect(decodificar(semCabecalho)).toBe('Açúcar');
    expect(decodificar(new TextEncoder().encode('﻿Açúcar'))).toBe('Açúcar');
  });

  it('valor decimal arredonda a 3ª casa sem usar float', () => {
    expect(centavosDecimal('-32.90')).toBe(-3290);
    expect(centavosDecimal('0.105')).toBe(11);
    expect(centavosDecimal('1234')).toBe(123400);
    expect(centavosDecimal('abc')).toBeNull();
  });
});

describe('CSV', () => {
  it('detecta separador e respeita aspas', () => {
    const txt = 'Data;Descrição;Valor\n10/12/2026;"Loja; com ponto e vírgula";-32,90\n11/12/2026;"Diz ""oi""";-1.234,56\n';
    expect(detectarSeparador(txt)).toBe(';');
    expect(lerCSV(txt)).toEqual([
      ['Data', 'Descrição', 'Valor'],
      ['10/12/2026', 'Loja; com ponto e vírgula', '-32,90'],
      ['11/12/2026', 'Diz "oi"', '-1.234,56'],
    ]);
  });

  it('adivinha colunas pelo cabeçalho e o sinal dos gastos (extrato de conta)', () => {
    const linhas = lerCSV('Data,Valor,Identificador,Descrição\n10/12/2026,-32.90,abc,IFOOD\n11/12/2026,-10.00,def,UBER\n12/12/2026,500.00,ghi,PIX RECEBIDO\n');
    expect(adivinharMapa(linhas)).toEqual({ data: 0, descricao: 3, valor: 1, cabecalho: true, gastoNegativo: true });
  });

  it('fatura de cartão com valores positivos e sem cabeçalho', () => {
    const linhas = lerCSV('2026-12-10,IFOOD *IFOOD,32.90\n2026-12-11,UBER *TRIP,18.40\n2026-12-12,Pagamento recebido,-500.00\n');
    const mapa = adivinharMapa(linhas);
    expect(mapa).toEqual({ data: 0, descricao: 1, valor: 2, cabecalho: false, gastoNegativo: false });
    expect(aplicarMapa(linhas, mapa).linhas.map((l) => l.valorCentavos)).toEqual([3290, 1840, -50000]);
  });

  it('valores e datas em vários formatos brasileiros', () => {
    expect(lerValorExtrato('R$ -1.234,56')).toBe(-123456);
    expect(lerValorExtrato('(32,90)')).toBe(-3290);
    expect(lerValorExtrato('32,90-')).toBe(-3290);
    expect(lerValorExtrato('32,90 D')).toBe(-3290);
    expect(lerValorExtrato('32,90 C')).toBe(3290);
    expect(lerValorExtrato('')).toBeNull();
    expect(lerDataExtrato('15/01/2026')).toBe('2026-01-15');
    expect(lerDataExtrato('5/1/26')).toBe('2026-01-05');
    expect(lerDataExtrato('2026-01-15 10:30:00')).toBe('2026-01-15');
    expect(lerDataExtrato('15.01.2026')).toBe('2026-01-15');
    expect(lerDataExtrato('31/02/2026')).toBeNull();
  });

  it('linhas que não dá para ler ficam listadas com o motivo', () => {
    const linhas = lerCSV('Data;Descrição;Valor\n10/12/2026;OK;-1,00\nontem;X;-2,00\n12/12/2026;Y;abc\n');
    const r = aplicarMapa(linhas, { data: 0, descricao: 1, valor: 2, cabecalho: true, gastoNegativo: true });
    expect(r.linhas).toHaveLength(1);
    expect(r.ruins.map((x) => [x.linha, x.motivo])).toEqual([
      [3, 'Data ilegível'],
      [4, 'Valor ilegível'],
    ]);
  });
});

describe('comparação com os gastos do app', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  const linha = (n: number, data: string, descricao: string, valor: number) => ({ linha: n, data, descricao, valorCentavos: valor });
  const conciliar = (linhas: ReturnType<typeof linha>[]) => prepararConciliacao({ linhas, ruins: [] }, 'csv', true);

  it('lojas parecidas ignoram palavras genéricas', () => {
    expect(lojasParecidas('IFOOD', 'COMPRA CARTAO - IFD*IFOOD.COM AGENCIA')).toBe(true);
    expect(lojasParecidas('Farmacia Ficticia', 'PAG*FARMACIAFICTICIA')).toBe(true);
    expect(lojasParecidas('Compra cartão', 'Compra cartão Loja B')).toBe(false);
    expect(lojasParecidas('UBER *TRIP', 'PADARIA')).toBe(false);
  });

  it('mesmo valor, loja parecida e até 3 dias = já está no app; 4 dias ou outro valor = faltando', async () => {
    await adicionarGasto({ valorCentavos: 3290, descricao: 'IFOOD', categoriaId: null, data: '2026-12-10' });
    await adicionarGasto({ valorCentavos: 5000, descricao: 'LOJA A', categoriaId: null, data: '2026-12-01' });
    const c = await conciliar([
      linha(1, '2026-12-13', 'IFD*IFOOD.COM', -3290), // 3 dias depois: casa
      linha(2, '2026-12-05', 'LOJA A', -5000), // 4 dias: não casa
      linha(3, '2026-12-10', 'IFOOD', -3300), // outro valor
      linha(4, '2026-12-10', 'PIX RECEBIDO', 10000), // crédito
    ]);
    expect(c.itens.map((i) => i.situacao)).toEqual(['no-app', 'faltando', 'faltando']);
    expect(c.creditos).toBe(1);
    expect(resumirConciliacao(c)).toMatchObject({ faltando: 2, totalFaltando: 8300, noApp: 1, talvez: 0, creditos: 1 });
  });

  it('valor e data batem mas a loja não: "talvez", desmarcado', async () => {
    await adicionarGasto({ valorCentavos: 8000, descricao: 'Fulano de Tal', categoriaId: null, data: '2026-12-10' });
    const c = await conciliar([linha(1, '2026-12-10', 'PIX TRANSF BELTRANO', -8000)]);
    expect(c.itens[0]).toMatchObject({ situacao: 'talvez', marcado: false, par: { descricao: 'Fulano de Tal' } });
  });

  it('um gasto do app só casa com uma linha: duas compras iguais no extrato e uma no app = uma faltando', async () => {
    await adicionarGasto({ valorCentavos: 3290, descricao: 'IFOOD', categoriaId: null, data: '2026-12-10' });
    const c = await conciliar([linha(1, '2026-12-10', 'IFOOD', -3290), linha(2, '2026-12-10', 'IFOOD', -3290)]);
    expect(c.itens.map((i) => i.situacao).sort()).toEqual(['faltando', 'no-app']);
  });

  it('prefere o par com loja parecida, mesmo com data mais distante', async () => {
    await adicionarGasto({ valorCentavos: 2000, descricao: 'OUTRA COISA', categoriaId: null, data: '2026-12-10' });
    const { gasto } = await adicionarGasto({ valorCentavos: 2000, descricao: 'PADARIA', categoriaId: null, data: '2026-12-08' });
    const c = await conciliar([linha(1, '2026-12-10', 'PADARIA CENTRAL', -2000)]);
    expect(c.itens[0]).toMatchObject({ situacao: 'no-app', par: { id: gasto.id } });
  });

  it('aplica as regras e desmarca pagamento de fatura', async () => {
    const c = await conciliar([linha(1, '2026-12-10', 'UBER *TRIP', -1840), linha(2, '2026-12-10', 'PAGAMENTO DE FATURA', -90000)]);
    const transporte = (await db.categorias.toArray()).find((x) => x.nome === 'Transporte')!.id;
    expect(c.itens[0]).toMatchObject({ categoriaId: transporte, porque: 'regra "uber"', marcado: true });
    expect(c.itens[1]).toMatchObject({ marcado: false });
    expect(c.itens[1].aviso).toMatch(/fatura/);
  });

  it('só adiciona o que foi escolhido; reimportar mostra como repetido e não duplica', async () => {
    const linhas = [linha(1, '2026-12-10', 'LOJA A', -1000), linha(2, '2026-12-11', 'LOJA B', -2000), linha(3, '2026-12-11', 'LOJA B', -2000)];
    const c = await conciliar(linhas);
    const escolhidas = new Set([c.itens[0].chave, c.itens[2].chave]);
    expect((await adicionarDoExtrato(c, escolhidas)).adicionados).toBe(2);
    const gastos = await db.gastos.toArray();
    expect(gastos.map((g) => [g.descricao, g.valorCentavos, g.origem]).sort()).toEqual([
      ['LOJA A', 1000, 'csv'],
      ['LOJA B', 2000, 'csv'],
    ]);

    const de_novo = await conciliar(linhas);
    expect(de_novo.itens.map((i) => i.situacao)).toEqual(['repetido', 'faltando', 'repetido']);
    expect(de_novo.itens.map((i) => i.marcado)).toEqual([false, true, false]);
    // a linha 2 (idêntica à 3) não pode casar com o gasto que veio da linha 3
    expect((await adicionarDoExtrato(de_novo, new Set(de_novo.itens.map((i) => i.chave)))).adicionados).toBe(1);
    expect((await adicionarDoExtrato(de_novo, new Set(de_novo.itens.map((i) => i.chave)))).adicionados).toBe(0);
  });

  it('não adiciona linhas que já estão no app nem créditos, mesmo se escolhidas', async () => {
    await adicionarGasto({ valorCentavos: 3290, descricao: 'IFOOD', categoriaId: null, data: '2026-12-10' });
    const c = await conciliar([linha(1, '2026-12-10', 'IFOOD', -3290)]);
    expect((await adicionarDoExtrato(c, new Set([c.itens[0].chave]))).adicionados).toBe(0);
    expect(await db.gastos.count()).toBe(1);
  });
});
