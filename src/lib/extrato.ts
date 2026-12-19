// Leitura de extratos bancários: OFX (Money/Quicken, usado pelos bancos brasileiros) e CSV.
// Tudo puro, para testar com extratos fictícios.

import { dataValida } from './dates';
import { lerReais } from './money';
import { normalizarTexto } from './regras';

export interface LinhaExtrato {
  /** número da linha/transação no arquivo (para mostrar ao usuário) */
  linha: number;
  data: string;
  descricao: string;
  /** valor com o sinal que veio no arquivo, em centavos */
  valorCentavos: number;
  /** FITID do OFX, quando houver */
  id?: string;
}

export interface LinhaRuim {
  linha: number;
  texto: string;
  motivo: string;
}

export interface ExtratoLido {
  linhas: LinhaExtrato[];
  ruins: LinhaRuim[];
  /** OFX: 4 últimos dígitos da conta/cartão do arquivo, só para sugerir o cartão (nunca guardado) */
  finalConta?: string;
  /** OFX de cartão de crédito */
  ehCartao?: boolean;
}

// ---------- Arquivo -> texto ----------

/**
 * Muitos bancos brasileiros gravam OFX/CSV em Windows-1252 (Latin-1), não UTF-8.
 * Usa o que o cabeçalho declara; sem declaração, tenta UTF-8 e cai para 1252 se vier lixo.
 */
export function decodificar(bytes: Uint8Array): string {
  const cabeca = new TextDecoder('windows-1252').decode(bytes.slice(0, 800));
  if (/CHARSET:\s*(1252|8859|ISO-?8859)/i.test(cabeca) || /encoding=["'](windows-1252|iso-8859-1)["']/i.test(cabeca)) {
    return new TextDecoder('windows-1252').decode(bytes);
  }
  const utf8 = new TextDecoder('utf-8').decode(bytes);
  if (utf8.includes('�')) return new TextDecoder('windows-1252').decode(bytes);
  return utf8.replace(/^﻿/, '');
}

export function pareceOFX(texto: string): boolean {
  return /OFXHEADER|<OFX>/i.test(texto.slice(0, 2000));
}

// ---------- Valores e datas ----------

/** "-32.90", "-32,90", "1234.5" (ponto ou vírgula decimal, sem milhar) -> centavos */
export function centavosDecimal(s: string): number | null {
  const m = s.trim().replace(',', '.').match(/^([+-]?)(\d+)(?:\.(\d+))?$/);
  if (!m) return null;
  const frac = (m[3] ?? '').padEnd(3, '0');
  let centavos = Number(m[2]) * 100 + Number(frac.slice(0, 2));
  if (Number(frac[2]) >= 5) centavos += 1; // arredonda a 3ª casa
  return m[1] === '-' ? -centavos : centavos;
}

/** Valor de CSV brasileiro: "R$ -1.234,56", "(32,90)", "32,90-", "-32.90", "32,90 D" */
export function lerValorExtrato(bruto: string): number | null {
  let s = bruto.trim().replace(/\s+/g, ' ');
  if (!s) return null;
  let negativo = false;
  if (/^\(.*\)$/.test(s)) {
    negativo = true;
    s = s.slice(1, -1);
  }
  if (/\s?[Dd]$/.test(s)) {
    negativo = !negativo;
    s = s.replace(/\s?[Dd]$/, '');
  } else s = s.replace(/\s?[Cc]$/, '');
  if (/-$/.test(s)) {
    negativo = !negativo;
    s = s.slice(0, -1);
  }
  const v = lerReais(s.replace(/\s/g, ''));
  if (v === null) return null;
  return negativo ? -Math.abs(v) : v;
}

/** "15/01/2026", "15/01/26", "2026-01-15", "15-01-2026", "15.01.2026", com ou sem hora depois. */
export function lerDataExtrato(bruto: string): string | null {
  const s = bruto.trim().split(/[ T]/)[0];
  let a: string, m: string, d: string;
  let x = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (x) [, a, m, d] = x;
  else {
    x = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/);
    if (!x) {
      x = s.match(/^(\d{4})(\d{2})(\d{2})$/);
      if (!x) return null;
      [, a, m, d] = x;
    } else {
      [, d, m, a] = x;
      if (a.length === 2) a = `20${a}`;
    }
  }
  const data = `${a}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  return dataValida(data) ? data : null;
}

function limparDescricao(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

// ---------- OFX ----------

/** Lê OFX 1.x (SGML, sem tags de fechamento) e 2.x (XML). */
export function lerOFX(texto: string): ExtratoLido {
  const linhas: LinhaExtrato[] = [];
  const ruins: LinhaRuim[] = [];
  const blocos = texto.split(/<STMTTRN>/i).slice(1);
  blocos.forEach((bloco, i) => {
    const corpo = bloco.split(/<\/STMTTRN>|<\/BANKTRANLIST>/i)[0];
    const campo = (nome: string) => corpo.match(new RegExp(`<${nome}>([^<\\r\\n]*)`, 'i'))?.[1].trim() ?? '';
    const n = i + 1;
    const data = lerDataExtrato(campo('DTPOSTED').slice(0, 8));
    const valor = centavosDecimal(campo('TRNAMT'));
    const partes = [...new Set([campo('NAME'), campo('MEMO'), campo('PAYEE')].map(limparDescricao).filter(Boolean))];
    const descricao = partes.join(' - ').slice(0, 80);
    const resumo = `${campo('DTPOSTED')} ${campo('TRNAMT')} ${descricao}`.trim();
    if (!data) return ruins.push({ linha: n, texto: resumo, motivo: 'Data ilegível' });
    if (valor === null) return ruins.push({ linha: n, texto: resumo, motivo: 'Valor ilegível' });
    linhas.push({ linha: n, data, descricao: descricao || 'Sem descrição', valorCentavos: valor, ...(campo('FITID') ? { id: campo('FITID') } : {}) });
  });
  const conta = texto.match(/<ACCTID>([^<\r\n]+)/i)?.[1].replace(/\D/g, '') ?? '';
  return {
    linhas,
    ruins,
    ...(conta.length >= 4 ? { finalConta: conta.slice(-4) } : {}),
    ehCartao: /<CREDITCARDMSGSRSV1>|<CCSTMTRS>/i.test(texto),
  };
}

// ---------- CSV ----------

/**
 * O separador certo é o que divide mais linhas na mesma quantidade de colunas. Não exige que
 * todas dividam: muitos bancos põem linhas soltas (conta, período) antes da tabela.
 */
export function detectarSeparador(texto: string): string {
  const amostra = texto.split(/\r?\n/).filter((l) => l.trim()).slice(0, 40);
  let melhor = ',';
  let melhorNota = 0;
  for (const sep of [';', '\t', '|', ',']) {
    const vezes = new Map<number, number>();
    for (const l of amostra) {
      const n = contarFora(l, sep);
      if (n > 0) vezes.set(n, (vezes.get(n) ?? 0) + 1);
    }
    for (const [n, linhas] of vezes) {
      const nota = linhas * 100 + n;
      if (nota > melhorNota) {
        melhor = sep;
        melhorNota = nota;
      }
    }
  }
  return melhor;
}

function contarFora(linha: string, sep: string): number {
  let dentro = false;
  let n = 0;
  for (const c of linha) {
    if (c === '"') dentro = !dentro;
    else if (c === sep && !dentro) n++;
  }
  return n;
}

/** CSV com aspas, aspas duplicadas ("") e quebras de linha dentro de aspas. */
export function lerCSV(texto: string, sep = detectarSeparador(texto)): string[][] {
  const linhas: string[][] = [];
  let campo = '';
  let linha: string[] = [];
  let dentro = false;
  const t = texto.replace(/^﻿/, '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (dentro) {
      if (c === '"' && t[i + 1] === '"') {
        campo += '"';
        i++;
      } else if (c === '"') dentro = false;
      else campo += c;
    } else if (c === '"') dentro = true;
    else if (c === sep) {
      linha.push(campo);
      campo = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      linha.push(campo);
      linhas.push(linha);
      linha = [];
      campo = '';
    } else campo += c;
  }
  if (campo || linha.length) {
    linha.push(campo);
    linhas.push(linha);
  }
  return linhas.map((l) => l.map((x) => x.trim())).filter((l) => l.some((x) => x !== ''));
}

export interface MapaCSV {
  data: number;
  descricao: number;
  valor: number;
  /** coluna de entradas, quando débito e crédito vêm separados; "valor" é então a dos débitos */
  credito?: number;
  cabecalho: boolean;
  /** true: gastos vêm negativos (extrato de conta); false: positivos (fatura de cartão) */
  gastoNegativo: boolean;
}

const RE_COL = {
  data: /\b(data|date|dt)\b/,
  valor: /\b(valor|amount|quantia|montante|vlr)\b/,
  debito: /\b(debito|debitos|saida|saidas)\b/,
  credito: /\b(credito|creditos|entrada|entradas)\b/,
  saldo: /\b(saldo|balance)\b/,
};
/** da mais específica para a mais genérica: "Descrição" ganha de "Histórico" */
const RE_DESCRICAO = [
  /\b(descricao|description|detalhe|detalhes)\b/,
  /\b(estabelecimento|title|titulo)\b/,
  /\b(historico|memo)\b/,
  /\b(lancamento|lancamentos)\b/,
];
const COM_CENTAVOS = /\d[.,]\d{2}\b/;

/** Tira as linhas soltas (banco, conta, período) que vêm antes da tabela. */
export function pularPreambulo(linhas: string[][]): string[][] {
  const cab = linhas.slice(0, 40).findIndex((l) => {
    const nomes = l.map(normalizarTexto);
    const temData = nomes.some((n) => RE_COL.data.test(n));
    const temValor = nomes.some((n) => RE_COL.valor.test(n) || RE_COL.debito.test(n));
    return l.length >= 3 && temData && temValor && !l.some((c) => lerDataExtrato(c));
  });
  if (cab >= 0) return linhas.slice(cab);
  // sem nomes conhecidos: se a tabela começa mais abaixo, guarda a linha logo acima (pode ser o cabeçalho)
  const dado = linhas.findIndex((l) => l.some((c) => lerDataExtrato(c)) && l.some((c) => COM_CENTAVOS.test(c)));
  if (dado <= 1) return linhas;
  return linhas.slice(linhas[dado - 1].length === linhas[dado].length ? dado - 1 : dado);
}

/** Palpite inicial de colunas, cabeçalho e sinal. Você confere e corrige na tela. */
export function adivinharMapa(linhas: string[][]): MapaCSV {
  const primeira = linhas[0] ?? [];
  const colunas = Math.max(0, ...linhas.slice(0, 10).map((l) => l.length));
  const nomes = primeira.map(normalizarTexto);
  const cabecalho = primeira.length > 0 && !primeira.some((c) => lerDataExtrato(c)) && !primeira.some((c) => COM_CENTAVOS.test(c));
  const dados = linhas.slice(cabecalho ? 1 : 0, 30);
  const acharNome = (re: RegExp, evitar: number[] = []) =>
    cabecalho ? nomes.findIndex((n, c) => !evitar.includes(c) && re.test(n)) : -1;
  const acharDado = (ok: (v: string) => boolean, evitar: number[] = []) => {
    for (let c = 0; c < colunas; c++) {
      if (evitar.includes(c)) continue;
      const vals = dados.map((l) => l[c] ?? '').filter(Boolean);
      if (vals.length && vals.filter(ok).length / vals.length >= 0.8) return c;
    }
    return -1;
  };
  let data = acharNome(RE_COL.data);
  if (data < 0) data = acharDado((v) => !!lerDataExtrato(v));
  const saldo = acharNome(RE_COL.saldo);

  let valor = acharNome(RE_COL.valor, [data, saldo]);
  // débito e crédito em colunas separadas (sem uma coluna "Valor")
  let credito: number | undefined;
  if (valor < 0) {
    const deb = acharNome(RE_COL.debito, [data, saldo]);
    const cred = acharNome(RE_COL.credito, [data, saldo, deb]);
    if (deb >= 0) {
      valor = deb;
      if (cred >= 0) credito = cred;
    }
  }
  // com centavos primeiro: número de documento também é "número", mas não é dinheiro
  const dinheiro = (v: string) => lerValorExtrato(v) !== null && /\d[.,]\d{1,2}\b/.test(v);
  if (valor < 0) valor = acharDado(dinheiro, [data, saldo]);
  if (valor < 0) valor = acharDado((v) => lerValorExtrato(v) !== null, [data, saldo]);

  const usadas = [data, valor, saldo, credito ?? -1];
  let descricao = -1;
  for (const re of RE_DESCRICAO) if (descricao < 0) descricao = acharNome(re, usadas);
  if (descricao < 0) {
    // a coluna com mais texto que não é data nem valor
    let maior = -1;
    for (let c = 0; c < colunas; c++) {
      if (usadas.includes(c)) continue;
      const media = dados.reduce((s, l) => s + (l[c]?.length ?? 0), 0) / Math.max(1, dados.length);
      if (media > maior) {
        maior = media;
        descricao = c;
      }
    }
  }
  const valores = dados.map((l) => lerValorExtrato(l[valor] ?? '')).filter((v): v is number => v !== null && v !== 0);
  const negativos = valores.filter((v) => v < 0).length;
  return {
    data: Math.max(0, data),
    descricao: Math.max(0, descricao),
    valor: Math.max(0, valor),
    ...(credito !== undefined ? { credito } : {}),
    cabecalho,
    gastoNegativo: credito !== undefined || negativos >= valores.length / 2,
  };
}

/** Valor da linha, com sinal. Em colunas separadas: débito vira negativo e crédito, positivo. */
function valorDaLinha(l: string[], mapa: MapaCSV): number | null {
  const v = lerValorExtrato(l[mapa.valor] ?? '');
  if (mapa.credito === undefined) return v;
  if (v) return -Math.abs(v);
  const c = lerValorExtrato(l[mapa.credito] ?? '');
  return c === null ? v : Math.abs(c);
}

export function aplicarMapa(linhas: string[][], mapa: MapaCSV): ExtratoLido {
  const resultado: ExtratoLido = { linhas: [], ruins: [] };
  linhas.forEach((l, i) => {
    if (i === 0 && mapa.cabecalho) return;
    const n = i + 1;
    const texto = l.join(' | ').slice(0, 160);
    const data = lerDataExtrato(l[mapa.data] ?? '');
    const valor = valorDaLinha(l, mapa);
    const descricao = limparDescricao(l[mapa.descricao] ?? '');
    if (!data) return resultado.ruins.push({ linha: n, texto, motivo: 'Data ilegível' });
    if (valor === null) return resultado.ruins.push({ linha: n, texto, motivo: 'Valor ilegível' });
    resultado.linhas.push({ linha: n, data, descricao: descricao || 'Sem descrição', valorCentavos: valor });
  });
  return resultado;
}

/** Assinatura do cabeçalho, para lembrar as colunas escolhidas na próxima vez. */
export function assinaturaCSV(linhas: string[][]): string {
  return (linhas[0] ?? []).map(normalizarTexto).join('|').slice(0, 200);
}
