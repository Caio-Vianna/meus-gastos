import { db, novoId, type Gasto, type Importado } from './db';
import { cartoesComComprasImportadas, cartoesDaFatura, faturaJaContada, nomeCartao, relacaoCartao } from '../lib/cartoes';
import type { ExtratoLido, LinhaExtrato, LinhaRuim } from '../lib/extrato';
import { sha256Hex } from '../lib/hash';
import { explicarSugestao, pareceEntrada, sugerirCategoria } from '../lib/categorizar';
import { normalizarTexto } from '../lib/regras';

export const DIAS_TOLERANCIA = 3;

/** fatura = pagamento de fatura de cartão cadastrado cujas compras já foram importadas (não é gasto) */
export type Situacao = 'faltando' | 'talvez' | 'no-app' | 'repetido' | 'fatura';

export interface ItemConciliacao {
  chave: string;
  linha: LinhaExtrato;
  /** valor do gasto, sempre positivo */
  valorCentavos: number;
  situacao: Situacao;
  /** gasto do app que corresponde (no-app) ou se parece (talvez) */
  par?: Pick<Gasto, 'id' | 'descricao' | 'data' | 'valorCentavos'> & {
    /** o par estava com "cartão a confirmar": ao adicionar, recebe o cartão deste extrato */
    aConfirmar?: boolean;
    /** o par não tem cartão definido: só pode ser "talvez" */
    semCartao?: boolean;
  };
  categoriaId: string | null;
  /** por que esta categoria: regra do usuário ou palavra comum */
  porque?: string;
  /** vem marcado para adicionar? */
  marcado: boolean;
  aviso?: string;
}

export interface Conciliacao {
  origem: 'ofx' | 'csv';
  /** cartão ou conta do extrato; null = não informado */
  cartaoId: string | null;
  itens: ItemConciliacao[];
  /** entradas de dinheiro (créditos), que não são gastos */
  creditos: number;
  ruins: LinhaRuim[];
}

const PALAVRAS_GENERICAS = new Set(
  'compra compras cartao credito debito pix transf transferencia ted doc pagamento pagto pgto pag enviado enviada recebido loja ltda eireli epp com www br sao paulo visa master mastercard elo nacional internacional parcela parc de da do das dos para em no na brasil'.split(
    ' ',
  ),
);

function palavras(s: string): string[] {
  return normalizarTexto(s)
    .split(' ')
    .filter((p) => p.length >= 3 && !/^\d+$/.test(p) && !PALAVRAS_GENERICAS.has(p));
}

/** Lojas parecidas: dividem uma palavra significativa ("IFOOD" x "IFD*IFOOD.COM AGENCIA"). */
export function lojasParecidas(a: string, b: string): boolean {
  // descrições iguais (mesmo só com palavras curtas ou genéricas, como "LOJA X") são a mesma loja
  const ia = normalizarTexto(a);
  if (ia && ia === normalizarTexto(b)) return true;
  const pa = palavras(a);
  const pb = new Set(palavras(b));
  if (pa.some((p) => pb.has(p))) return true;
  // "PAG*FARMACIAFICTICIA" x "Farmacia Ficticia": compara as palavras significativas coladas
  const na = pa.join('');
  const nb = [...pb].join('');
  return na.length >= 4 && nb.length >= 4 && (na.includes(nb) || nb.includes(na));
}

function diasEntreDatas(a: string, b: string): number {
  return Math.abs(Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86_400_000;
}

function somarDias(data: string, dias: number): string {
  const d = new Date(`${data}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

const RE_FATURA = /\b(pagamento|pagto|pgto|pag) (de |da )?fatura\b|\bfatura (do )?cartao\b/;

/**
 * Compara o extrato com os gastos do app, SEM gravar nada.
 * Um gasto do app casa com no máximo uma linha do extrato.
 */
export async function prepararConciliacao(
  lido: ExtratoLido,
  origem: 'ofx' | 'csv',
  gastoNegativo: boolean,
  cartaoId: string | null = null,
): Promise<Conciliacao> {
  const debitos: Array<{ linha: LinhaExtrato; valor: number }> = [];
  let creditos = 0;
  for (const linha of lido.linhas) {
    const v = gastoNegativo ? -linha.valorCentavos : linha.valorCentavos;
    if (v > 0) debitos.push({ linha, valor: v });
    else if (v < 0) creditos++;
  }

  // impressão digital de cada linha; linhas idênticas no mesmo arquivo ganham um número de ordem
  const repeticoes = new Map<string, number>();
  const chaves = await Promise.all(
    debitos.map(({ linha }) => {
      // o cartão entra na impressão digital: o mesmo extrato importado para outro cartão não é repetido
      const base = `${origem}|${cartaoId ?? ''}|${linha.id ?? ''}|${linha.data}|${normalizarTexto(linha.descricao)}|${linha.valorCentavos}`;
      const n = (repeticoes.get(base) ?? 0) + 1;
      repeticoes.set(base, n);
      return sha256Hex(`${base}|${n}`);
    }),
  );

  const datas = debitos.map((d) => d.linha.data).sort();
  const [regras, categorias, importados, todos, cartoes] = await Promise.all([
    db.regras.toArray(),
    db.categorias.toArray(),
    db.importados.bulkGet(chaves),
    db.gastos.toArray(),
    db.cartoes.toArray(),
  ]);
  const gastos = datas.length
    ? todos.filter((g) => g.data >= somarDias(datas[0], -DIAS_TOLERANCIA) && g.data <= somarDias(datas[datas.length - 1], DIAS_TOLERANCIA))
    : [];
  const comImportadas = cartoesComComprasImportadas(todos);
  const jaImportadas = new Set(importados.filter((x): x is Importado => !!x).map((x) => x.hash));

  const itens: ItemConciliacao[] = debitos.map(({ linha, valor }, i) => {
    const sugestao = sugerirCategoria(linha.descricao, regras, categorias);
    const fatura = RE_FATURA.test(normalizarTexto(linha.descricao));
    const repetido = jaImportadas.has(chaves[i]);
    // "Pix recebido" nunca vem marcado, mesmo se o arquivo não usar sinal nas entradas
    const entrada = pareceEntrada(linha.descricao);
    // pagamento de fatura de cartão cadastrado com compras importadas: não é gasto
    const deCartao = fatura ? cartoesDaFatura(linha.descricao, null, cartoes, cartaoId) : [];
    if (!repetido && fatura && faturaJaContada(deCartao, comImportadas)) {
      return {
        chave: chaves[i],
        linha,
        valorCentavos: valor,
        situacao: 'fatura' as const,
        categoriaId: null,
        marcado: false,
        aviso: `Pagamento da fatura de ${deCartao.map(nomeCartao).join(' ou ')}: as compras já estão no app.`,
      };
    }
    return {
      chave: chaves[i],
      linha,
      valorCentavos: valor,
      situacao: repetido ? ('repetido' as const) : ('faltando' as const),
      categoriaId: sugestao?.categoriaId ?? null,
      ...(sugestao ? { porque: explicarSugestao(sugestao) } : {}),
      // só vem marcado o que falta de verdade (não fatura, não dinheiro recebido)
      marcado: !repetido && !fatura && !entrada,
      ...(entrada ? { aviso: 'Parece dinheiro recebido, que não é gasto.' } : {}),
      ...(fatura ? { aviso: 'Parece pagamento de fatura: as compras do cartão talvez já estejam no app.' } : {}),
    };
  });

  // pares possíveis: mesmo valor e até 3 dias de diferença; loja parecida vem primeiro
  // Duplicata só no mesmo cartão ou com cartão a confirmar. Compra igual em outro cartão é outro gasto.
  // Gasto sem cartão definido pode ser a mesma compra, mas só como "talvez" (você confere).
  const pares: Array<{ item: ItemConciliacao; gasto: Gasto; nota: number; parecida: boolean; rel: ReturnType<typeof relacaoCartao> }> = [];
  for (const item of itens) {
    if (item.situacao === 'repetido' || item.situacao === 'fatura') continue;
    for (const g of gastos) {
      if (g.valorCentavos !== item.valorCentavos) continue;
      const dias = diasEntreDatas(g.data, item.linha.data);
      if (dias > DIAS_TOLERANCIA) continue;
      const rel = relacaoCartao(g, cartaoId);
      if (rel === 'outro') continue;
      const parecida = rel !== 'sem-cartao' && lojasParecidas(g.descricao, item.linha.descricao);
      pares.push({ item, gasto: g, nota: (parecida ? 0 : rel === 'sem-cartao' ? 200 : 100) + dias, parecida, rel });
    }
  }
  pares.sort((a, b) => a.nota - b.nota);
  // gastos que vieram de linhas deste extrato já importadas antes não servem de par para outras linhas
  const usados = new Set<string>(importados.flatMap((x) => (x?.gastoId ? [x.gastoId] : [])));
  for (const p of pares) {
    if (usados.has(p.gasto.id) || p.item.par) continue;
    usados.add(p.gasto.id);
    p.item.par = {
      id: p.gasto.id,
      descricao: p.gasto.descricao,
      data: p.gasto.data,
      valorCentavos: p.gasto.valorCentavos,
      ...(p.rel === 'a-confirmar' && cartaoId ? { aConfirmar: true } : {}),
      ...(p.rel === 'sem-cartao' ? { semCartao: true } : {}),
    };
    p.item.situacao = p.parecida ? 'no-app' : 'talvez';
    p.item.marcado = false;
  }

  return { origem, cartaoId, itens, creditos, ruins: lido.ruins };
}

export function resumirConciliacao(c: Conciliacao) {
  const conta = (s: Situacao) => c.itens.filter((i) => i.situacao === s);
  const faltando = conta('faltando');
  return {
    faltando: faltando.length,
    totalFaltando: faltando.reduce((s, i) => s + i.valorCentavos, 0),
    talvez: conta('talvez').length,
    noApp: conta('no-app').length,
    repetidos: conta('repetido').length,
    creditos: c.creditos,
    ruins: c.ruins.length,
    faturas: conta('fatura').length,
    /** gastos "a confirmar" do app que este extrato confirma */
    confirmaCartao: conta('no-app').filter((i) => i.par?.aConfirmar).length,
  };
}

/**
 * Adiciona só as linhas escolhidas, no cartão do extrato. Gastos "a confirmar" que o
 * extrato encontrou recebem esse cartão.
 */
export async function adicionarDoExtrato(
  c: Conciliacao,
  escolhidas: Set<string>,
  agora: Date = new Date(),
): Promise<{ adicionados: number; confirmados: number }> {
  const iso = agora.toISOString();
  const alvo = c.itens.filter((i) => escolhidas.has(i.chave) && (i.situacao === 'faltando' || i.situacao === 'talvez'));
  return db.transaction('rw', db.gastos, db.importados, async () => {
    const ja = new Set((await db.importados.bulkGet(alvo.map((i) => i.chave))).filter((x): x is Importado => !!x).map((x) => x.hash));
    let n = 0;
    for (const i of alvo) {
      if (ja.has(i.chave)) continue;
      const gasto: Gasto = {
        id: novoId(),
        valorCentavos: i.valorCentavos,
        descricao: i.linha.descricao,
        categoriaId: i.categoriaId,
        data: i.linha.data,
        origem: c.origem,
        revisar: false,
        cartaoId: c.cartaoId,
        criadoEm: iso,
        atualizadoEm: iso,
      };
      await db.gastos.add(gasto);
      await db.importados.add({ hash: i.chave, resultado: 'gasto', gastoId: gasto.id, importadoEm: iso });
      n++;
    }
    let confirmados = 0;
    if (c.cartaoId) {
      for (const i of c.itens) {
        if (i.situacao !== 'no-app' || !i.par?.aConfirmar) continue;
        const g = await db.gastos.get(i.par.id);
        if (!g?.cartaoAConfirmar) continue;
        await db.gastos.update(g.id, { cartaoId: c.cartaoId, cartaoAConfirmar: undefined, cartoesPossiveis: undefined, atualizadoEm: iso });
        confirmados++;
      }
    }
    return { adicionados: n, confirmados };
  });
}
