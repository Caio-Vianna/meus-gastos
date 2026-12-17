import { describe, expect, it } from 'vitest';
import { digitosParaCentavos, formatarReais, formatarSemSimbolo, lerReais, porcentagem } from '../lib/money';

describe('lerReais', () => {
  it.each([
    ['R$ 32,90', 3290],
    ['R$ 1.234,56', 123456],
    ['R$1.234,56', 123456],
    ['1234,56', 123456],
    ['32,9', 3290],
    ['0,05', 5],
    ['R$ 12.345.678,90', 1234567890],
    ['1.234', 123400],
    ['1234.56', 123456],
    ['1,234.56', 123456],
    ['-15,00', -1500],
    ['R$ -15,00', -1500],
    ['10', 1000],
    ['R$ 32,90', 3290],
  ])('%s -> %i centavos', (texto, esperado) => {
    expect(lerReais(texto)).toBe(esperado);
  });

  it.each(['', 'abc', 'R$', '1,234,56', '12,345', '1.23.4', '1.2345,00', '--5'])('rejeita %s', (texto) => {
    expect(lerReais(texto)).toBeNull();
  });

  it('não usa ponto flutuante: 0,29 + 0,01 vira exatamente 30', () => {
    expect(lerReais('0,29')! + lerReais('0,01')!).toBe(30);
  });
});

describe('formatação', () => {
  it('formata em reais com padrão brasileiro', () => {
    expect(formatarReais(3290)).toBe('R$ 32,90');
    expect(formatarReais(123456)).toBe('R$ 1.234,56');
    expect(formatarReais(0)).toBe('R$ 0,00');
  });
  it('formata sem símbolo', () => {
    expect(formatarSemSimbolo(5)).toBe('0,05');
    expect(formatarSemSimbolo(123456789)).toBe('1.234.567,89');
    expect(formatarSemSimbolo(-1500)).toBe('-15,00');
  });
});

describe('teclado estilo maquininha', () => {
  it('trata os dois últimos dígitos como centavos', () => {
    expect(digitosParaCentavos('3290')).toBe(3290);
    expect(digitosParaCentavos('0,032')).toBe(32);
    expect(digitosParaCentavos('1.234,56')).toBe(123456);
    expect(digitosParaCentavos('')).toBe(0);
    expect(digitosParaCentavos('abc')).toBe(0);
  });
  it('limita o tamanho para não virar número absurdo', () => {
    expect(digitosParaCentavos('9'.repeat(30))).toBe(99999999999);
  });
});

describe('porcentagem', () => {
  it('arredonda para baixo e protege divisão por zero', () => {
    expect(porcentagem(799, 1000)).toBe(79);
    expect(porcentagem(800, 1000)).toBe(80);
    expect(porcentagem(10, 0)).toBe(0);
  });
});
