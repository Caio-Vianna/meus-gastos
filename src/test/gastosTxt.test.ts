// Todos os avisos aqui são fictícios.
import { describe, expect, it } from 'vitest';
import { classificar, extrairLoja, extrairValor, lerDataHora, lerRegistros, mascarar, type Registro } from '../lib/gastosTxt';
import { regraParaLoja, sugerirTextoRegra } from '../lib/regras';

const reg = (corpo: string): Registro => ({
  bruto: corpo,
  dataHora: new Date('2026-01-15T12:30:45-03:00'),
  banco: 'Banco Exemplo',
  corpo,
});

describe('separar registros', () => {
  it('lê cabeçalho, corpo de várias linhas, CRLF e BOM', () => {
    const txt =
      '﻿###\r\n2026-01-15T12:30:45-03:00 | Banco Exemplo\r\nCompra aprovada\r\nCompra de R$ 32,90 em IFOOD\r\n\r\n###\n2026-01-16T08:00:00-03:00 | Outro Banco\nLinha 1\nLinha 2\n';
    const r = lerRegistros(txt);
    expect(r).toHaveLength(2);
    expect(r[0].banco).toBe('Banco Exemplo');
    expect(r[0].corpo).toBe('Compra aprovada\nCompra de R$ 32,90 em IFOOD');
    expect(r[0].dataHora?.toISOString()).toBe('2026-01-15T15:30:45.000Z');
    expect(r[1].corpo).toBe('Linha 1\nLinha 2');
  });

  it('mesmo texto com espaços diferentes no fim das linhas gera o mesmo registro', () => {
    const a = lerRegistros('###\n2026-01-15T12:30:45-03:00 | B\nCompra de R$ 1,00 em X   \n');
    const b = lerRegistros('###\r\n2026-01-15T12:30:45-03:00 | B\r\nCompra de R$ 1,00 em X\r\n\r\n');
    expect(a[0].bruto).toBe(b[0].bruto);
  });

  it('cabeçalho ilegível e texto antes do primeiro ### não somem', () => {
    const r = lerRegistros('texto solto\n###\nontem | Banco\nCompra de R$ 5,00 em X\n###\n\n');
    expect(r).toHaveLength(2);
    expect(r[0].dataHora).toBeNull();
    expect(r[1].dataHora).toBeNull();
    expect(r[1].corpo).toBe('Compra de R$ 5,00 em X');
  });

  it('data e hora: com fuso, sem fuso (assume Brasília) e inválida', () => {
    expect(lerDataHora('2026-01-15T23:30:00-03:00')?.toISOString()).toBe('2026-01-16T02:30:00.000Z');
    expect(lerDataHora('2026-01-15T23:30:00')?.toISOString()).toBe('2026-01-16T02:30:00.000Z');
    expect(lerDataHora('2026-01-15T23:30:00-0300')?.toISOString()).toBe('2026-01-16T02:30:00.000Z');
    expect(lerDataHora('15/01/2026')).toBeNull();
  });
});

describe('valor e loja', () => {
  it.each([
    ['Compra de R$ 32,90 em IFOOD', 3290, 'IFOOD'],
    ['Compra aprovada: R$ 1.234,56 em LOJA EXEMPLO LTDA', 123456, 'LOJA EXEMPLO LTDA'],
    ['Compra aprovada em PADARIA FICTICIA no valor de R$ 12,50', 1250, 'PADARIA FICTICIA'],
    ['Compra de R$ 45,00 em UBER *TRIP em 15/01 às 12:30', 4500, 'UBER *TRIP'],
    ['Pix enviado de R$ 80,00 para Fulano de Tal', 8000, 'Fulano de Tal'],
    ['Compra de R$ 20,00 no MERCADO TESTE, cartão final 1234', 2000, 'MERCADO TESTE'],
    ['Compra de R$ 30,00 em LOJA SEM FINAL', 3000, 'LOJA SEM FINAL'],
    ['Compra de R$ 30,00 em LOJA K final 1234', 3000, 'LOJA K'],
  ])('%s', (corpo, valor, loja) => {
    expect(extrairValor(corpo).centavos).toBe(valor);
    expect(extrairLoja(corpo)).toBe(loja);
  });

  it('ignora limite disponível e saldo', () => {
    expect(extrairValor('Compra de R$ 50,00 em LOJA X. Limite disponível: R$ 2.000,00').centavos).toBe(5000);
    expect(extrairValor('Saldo R$ 300,00. Débito de R$ 25,00 em LOJA Y').centavos).toBe(2500);
  });

  it('marca dúvida quando há dois valores sem pista de qual é a compra', () => {
    const v = extrairValor('Parcela R$ 10,00 de R$ 30,00 em LOJA Z');
    expect(v.duvida).toBeTruthy();
  });
});

describe('classificação', () => {
  it('compra comum', () => {
    expect(classificar(reg('Compra aprovada\nCompra de R$ 32,90 em IFOOD'))).toEqual({
      tipo: 'compra',
      valorCentavos: 3290,
      loja: 'IFOOD',
    });
  });

  it.each([
    ['Seu código de segurança é 482913. Não compartilhe.', 'codigo'],
    ['Token para sua compra de R$ 99,00: 123456', 'codigo'],
    ['Compra de R$ 200,00 em LOJA X recusada por limite insuficiente', 'recusada'],
    ['Compra não aprovada: R$ 15,00 em LOJA W', 'recusada'],
    ['Pix recebido de R$ 100,00 de Ciclano', 'pix-recebido'],
    ['Você recebeu um Pix de R$ 20,00', 'pix-recebido'],
    ['Aproveite! Empréstimo pré-aprovado de até R$ 5.000,00', 'propaganda'],
    ['Ganhe cashback na sua próxima compra!', 'propaganda'],
  ])('ignora: %s', (corpo, motivo) => {
    expect(classificar(reg(corpo))).toEqual({ tipo: 'ignorado', motivo });
  });

  it('estorno', () => {
    expect(classificar(reg('Estorno de R$ 32,90 em IFOOD'))).toEqual({ tipo: 'estorno', valorCentavos: 3290, loja: 'IFOOD' });
  });

  it('o que não entende vai para revisão com o motivo', () => {
    const c = classificar(reg('Atualização cadastral concluída'));
    expect(c.tipo).toBe('incerto');
    const sem = classificar(reg('Compra aprovada no cartão'));
    expect(sem).toMatchObject({ tipo: 'incerto', valorCentavos: null });
    expect(classificar(reg('Pagamento de fatura de R$ 900,00 realizado')).tipo).toBe('fatura');
  });
});

describe('máscara do texto guardado', () => {
  it('esconde números longos mas mantém valores e datas', () => {
    expect(mascarar('Cartão final 1234, conta 987654, R$ 1.234,56 e R$ 1234,56 em 15/01/2026')).toBe(
      'Cartão final ••••, conta ••••, R$ 1.234,56 e R$ 1234,56 em 15/01/2026',
    );
  });
});

describe('regras por loja', () => {
  const regras = [
    { texto: 'uber', cat: 'transporte' },
    { texto: 'Uber Eats', cat: 'comida' },
    { texto: 'iFood', cat: 'comida' },
    { texto: '99', cat: 'transporte' },
    { texto: 'Padaria São João', cat: 'comida' },
  ];
  const cat = (loja: string) => regraParaLoja(loja, regras)?.cat;

  it('a mais específica vence: Uber Eats é comida, Uber é transporte', () => {
    expect(cat('UBER *TRIP')).toBe('transporte');
    expect(cat('UBER EATS')).toBe('comida');
    expect(cat('Uber   Eats *Pedido')).toBe('comida');
    expect(cat('IFOOD *IFOOD')).toBe('comida');
  });
  it('compara palavras inteiras e ignora acentos', () => {
    expect(cat('LOJA 199')).toBeUndefined();
    expect(cat('99 POP')).toBe('transporte');
    expect(cat('PADARIA SAO JOAO LTDA')).toBe('comida');
    expect(cat('UBERLANDIA SHOPPING')).toBeUndefined();
  });
  it('sugere um texto curto para a regra', () => {
    expect(sugerirTextoRegra('IFOOD *IFOOD')).toBe('ifood');
    expect(sugerirTextoRegra('UBER *TRIP')).toBe('uber');
    expect(sugerirTextoRegra('PAG*FARMACIA EXEMPLO')).toBe('farmacia exemplo');
    expect(sugerirTextoRegra('Padaria São João Ltda 01')).toBe('padaria sao joao');
  });
});
