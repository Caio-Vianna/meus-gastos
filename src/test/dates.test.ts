import { describe, expect, it } from 'vitest';
import {
  dataSP,
  dataValida,
  formatarData,
  formatarDia,
  formatarMes,
  hojeSP,
  limitesDoMes,
  mesAtualSP,
  somarMeses,
} from '../lib/dates';

describe('fuso America/Sao_Paulo', () => {
  it('23h30 em São Paulo ainda é o mesmo dia, mesmo já sendo o dia seguinte em UTC', () => {
    // 2026-01-15 23:30 -03:00 = 2026-01-16 02:30 UTC
    expect(hojeSP(new Date('2026-01-16T02:30:00Z'))).toBe('2026-01-15');
  });
  it('converte horário com fuso explícito para a data de São Paulo', () => {
    expect(dataSP(new Date('2026-01-15T12:30:45-03:00'))).toBe('2026-01-15');
    expect(dataSP(new Date('2026-01-16T01:00:00+00:00'))).toBe('2026-01-15');
  });
  it('mês atual vira no fuso de São Paulo, não em UTC', () => {
    expect(mesAtualSP(new Date('2027-01-01T02:00:00Z'))).toBe('2026-12');
  });
});

describe('datas brasileiras', () => {
  it('formata dd/mm/aaaa', () => {
    expect(formatarData('2026-12-07')).toBe('07/12/2026');
  });
  it('mês por extenso com maiúscula', () => {
    expect(formatarMes('2026-03')).toBe('Março de 2026');
  });
  it('hoje e ontem por nome', () => {
    expect(formatarDia('2026-12-17', '2026-12-17')).toBe('Hoje');
    expect(formatarDia('2026-12-16', '2026-12-17')).toBe('Ontem');
    expect(formatarDia('2026-12-10', '2026-12-17')).toMatch(/10 de dezembro/);
  });
});

describe('cálculos de mês', () => {
  it('soma meses atravessando o ano', () => {
    expect(somarMeses('2026-12', 1)).toBe('2027-01');
    expect(somarMeses('2026-01', -1)).toBe('2025-12');
    expect(somarMeses('2026-05', -17)).toBe('2024-12');
  });
  it('limites do mês respeitam fevereiro e bissextos', () => {
    expect(limitesDoMes('2026-02')).toEqual(['2026-02-01', '2026-02-28']);
    expect(limitesDoMes('2028-02')).toEqual(['2028-02-01', '2028-02-29']);
    expect(limitesDoMes('2026-12')).toEqual(['2026-12-01', '2026-12-31']);
  });
  it('valida datas reais', () => {
    expect(dataValida('2026-02-28')).toBe(true);
    expect(dataValida('2026-02-30')).toBe(false);
    expect(dataValida('17/12/2026')).toBe(false);
    expect(dataValida(20261217)).toBe(false);
  });
});
