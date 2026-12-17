// Valores sempre em centavos inteiros. Nada de float para guardar dinheiro.

const formatador = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

/** 3290 -> "R$ 32,90" (com espaço comum, não o espaço duro do Intl). */
export function formatarReais(centavos: number): string {
  return formatador.format(centavos / 100).replace(/ /g, ' ');
}

/** 3290 -> "32,90" (sem o símbolo). */
export function formatarSemSimbolo(centavos: number): string {
  const negativo = centavos < 0;
  const abs = Math.abs(Math.trunc(centavos));
  const inteiro = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const frac = (abs % 100).toString().padStart(2, '0');
  return `${negativo ? '-' : ''}${inteiro},${frac}`;
}

/**
 * Lê um valor escrito em reais e devolve centavos, ou null se não entender.
 * Aceita "R$ 1.234,56", "1234,56", "32,9", "1.234", "R$32,90", "-15,00",
 * "1234.56" (ponto decimal, comum em OFX) e "1,234.56".
 */
export function lerReais(texto: string): number | null {
  if (typeof texto !== 'string') return null;
  let s = texto.trim().replace(/\s| /g, '');
  s = s.replace(/^R\$/i, '');
  let negativo = false;
  if (s.startsWith('-')) {
    negativo = true;
    s = s.slice(1);
  } else if (s.startsWith('+')) {
    s = s.slice(1);
  }
  s = s.replace(/^R\$/i, '');
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null;

  let inteiro: string;
  let fracao = '';
  const ultimaVirgula = s.lastIndexOf(',');
  const ultimoPonto = s.lastIndexOf('.');

  if (ultimaVirgula >= 0 && ultimaVirgula > ultimoPonto) {
    // vírgula é o separador decimal; pontos são milhar
    inteiro = s.slice(0, ultimaVirgula);
    fracao = s.slice(ultimaVirgula + 1);
    if (inteiro.includes('.') && !milharValido(inteiro, '.')) return null;
    inteiro = inteiro.replace(/\./g, '');
  } else if (ultimoPonto >= 0 && ultimoPonto > ultimaVirgula) {
    const depois = s.slice(ultimoPonto + 1);
    const pontos = (s.match(/\./g) ?? []).length;
    if (pontos === 1 && depois.length !== 3) {
      // "1234.56" ou "1.5": ponto decimal
      inteiro = s.slice(0, ultimoPonto);
      fracao = depois;
      if (inteiro.includes(',')) {
        if (!milharValido(inteiro, ',')) return null;
        inteiro = inteiro.replace(/,/g, '');
      }
    } else {
      // "1.234" ou "1.234.567": pontos de milhar
      if (!milharValido(s, '.')) return null;
      inteiro = s.replace(/\./g, '');
    }
  } else {
    inteiro = s;
  }

  if (fracao.length > 2 || !/^\d*$/.test(fracao) || !/^\d+$/.test(inteiro || '0')) return null;
  const centavos = Number(inteiro || '0') * 100 + Number(fracao.padEnd(2, '0') || '0');
  if (!Number.isSafeInteger(centavos)) return null;
  return negativo ? -centavos : centavos;
}

function milharValido(s: string, sep: string): boolean {
  const partes = s.split(sep);
  if (partes[0].length === 0 || partes[0].length > 3) return false;
  return partes.slice(1).every((p) => /^\d{3}$/.test(p));
}

/** Teclado de caixa: só dígitos, os dois últimos são centavos. "3290" -> 3290. */
export function digitosParaCentavos(texto: string): number {
  const digitos = texto.replace(/\D/g, '').replace(/^0+/, '').slice(0, 11);
  return digitos ? Number(digitos) : 0;
}

/** Porcentagem inteira (arredondada para baixo) de parte sobre total. */
export function porcentagem(parte: number, total: number): number {
  if (total <= 0) return 0;
  return Math.floor((parte * 100) / total);
}
