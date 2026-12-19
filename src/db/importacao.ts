import { db, novoId, type Gasto, type Importado, type Pendencia } from './db';
import {
  classificar,
  dataDoRegistro,
  impressaoDigital,
  lerRegistros,
  mascarar,
  type MotivoIgnorado,
  type Registro,
} from '../lib/gastosTxt';
import {
  camposDeCartao,
  cartoesComComprasImportadas,
  cartoesDaFatura,
  faturaJaContada,
  identificarCartao,
  relacaoCartao,
  type CartaoIdentificado,
} from '../lib/cartoes';
import { formatarReais } from '../lib/money';
import { explicarSugestao, sugerirCategoria } from '../lib/categorizar';
import { normalizarTexto } from '../lib/regras';

export interface NovoGasto {
  hash: string;
  gasto: Gasto;
  /** por que esta categoria: regra do usuário ou palavra comum */
  porque?: string;
}

export interface EstornoPlanejado {
  hash: string;
  valorCentavos: number;
  loja: string;
  data: string;
  alvo: { onde: 'banco' | 'lote'; gastoId: string; descricao: string; data: string; valorAntes: number };
}

export interface PlanoImportacao {
  totalRegistros: number;
  novos: NovoGasto[];
  estornos: EstornoPlanejado[];
  /** compras do próprio arquivo que um estorno zerou */
  anulados: string[];
  pendencias: Pendencia[];
  ignorados: Array<{ hash: string; motivo: MotivoIgnorado }>;
  repetidos: number;
}

/** Os quatro números do resumo, sem sobreposição. */
export function resumirPlano(p: PlanoImportacao) {
  const revisarNovos = p.novos.filter((n) => n.gasto.categoriaId === null || n.gasto.revisar || n.gasto.cartaoAConfirmar).length;
  const porMotivo: Partial<Record<MotivoIgnorado, number>> = {};
  for (const i of p.ignorados) porMotivo[i.motivo] = (porMotivo[i.motivo] ?? 0) + 1;
  return {
    novos: p.novos.length - revisarNovos,
    revisar: revisarNovos + p.pendencias.length,
    repetidos: p.repetidos,
    ignorados: p.ignorados.length,
    porMotivo,
    estornos: p.estornos.length,
    /** gastos que entram com "cartão a confirmar" (contam no total, ficam em A revisar) */
    aConfirmar: p.novos.filter((n) => n.gasto.cartaoAConfirmar).length,
    /** compras deste arquivo que um estorno do próprio arquivo zerou */
    anulados: p.anulados.length,
  };
}

const DIAS_ESTORNO = 120;

function lojaCasa(a: string, b: string): boolean {
  const x = normalizarTexto(a);
  const y = normalizarTexto(b);
  if (!x || !y) return false;
  return x === y || ` ${x} `.includes(` ${y} `) || ` ${y} `.includes(` ${x} `);
}

function menosDias(data: string, dias: number): string {
  const d = new Date(`${data}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - dias);
  return d.toISOString().slice(0, 10);
}

/**
 * Lê o gastos.txt e decide o que fazer com cada registro, SEM gravar nada.
 * O resultado alimenta o resumo mostrado antes de salvar.
 */
export async function prepararImportacao(texto: string, agora: Date = new Date()): Promise<PlanoImportacao> {
  const registros = lerRegistros(texto);
  const hashes = await Promise.all(registros.map(impressaoDigital));
  const [regras, categorias, jaImportados, gastosBanco, cartoes] = await Promise.all([
    db.regras.toArray(),
    db.categorias.toArray(),
    db.importados.bulkGet(hashes),
    db.gastos.toArray(),
    db.cartoes.toArray(),
  ]);
  const conhecidos = new Set(jaImportados.filter((x): x is Importado => !!x).map((x) => x.hash));
  const iso = agora.toISOString();

  const plano: PlanoImportacao = {
    totalRegistros: registros.length,
    novos: [],
    estornos: [],
    anulados: [],
    pendencias: [],
    ignorados: [],
    repetidos: 0,
  };

  // valor atual de cada gasto que um estorno pode abater (do banco e do próprio arquivo)
  const saldo = new Map<string, number>(gastosBanco.map((g) => [g.id, g.valorCentavos]));

  // ordem cronológica: o estorno precisa encontrar a compra que veio antes
  const ordem = registros
    .map((r, i) => ({ r, hash: hashes[i], i }))
    .sort((a, b) => (a.r.dataHora?.getTime() ?? Infinity) - (b.r.dataHora?.getTime() ?? Infinity) || a.i - b.i);

  const pendencia = (r: Registro, hash: string, tipo: Pendencia['tipo'], motivo: string, valor: number | null, loja: string | null) => {
    const ident = identificarCartao(r.banco, r.corpo, cartoes);
    plano.pendencias.push({
      id: novoId(),
      hash,
      tipo,
      motivo,
      banco: r.banco,
      data: dataDoRegistro(r),
      trecho: mascarar(r.corpo),
      valorCentavos: valor,
      loja,
      cartaoId: ident.cartaoId,
      ...(ident.aConfirmar ? { cartoesPossiveis: ident.possiveis } : {}),
      criadoEm: iso,
    });
  };

  // pagamentos de fatura são decididos no fim, quando já se sabe quais cartões tiveram compras importadas
  const faturas: Array<{ r: Registro; hash: string; valor: number | null; loja: string | null }> = [];

  const vistos = new Set<string>();
  for (const { r, hash } of ordem) {
    if (conhecidos.has(hash) || vistos.has(hash)) {
      plano.repetidos++;
      continue;
    }
    vistos.add(hash);
    const c = classificar(r);
    const data = dataDoRegistro(r);

    if (c.tipo === 'ignorado') {
      plano.ignorados.push({ hash, motivo: c.motivo });
      continue;
    }
    if (c.tipo === 'fatura') {
      faturas.push({ r, hash, valor: c.valorCentavos, loja: c.loja });
      continue;
    }
    if (!data) {
      const valor = c.valorCentavos;
      pendencia(r, hash, 'incerto', 'A data e a hora do aviso não foram entendidas.', valor, c.loja);
      continue;
    }

    if (c.tipo === 'compra') {
      const sugestao = c.loja ? sugerirCategoria(c.loja, regras, categorias) : undefined;
      const motivo = c.duvida ?? (c.loja ? undefined : 'A loja não foi identificada no aviso.');
      const gasto: Gasto = {
        id: novoId(),
        valorCentavos: c.valorCentavos,
        descricao: c.loja ?? `Compra (${r.banco || 'banco'})`,
        categoriaId: sugestao?.categoriaId ?? null,
        data,
        origem: 'txt',
        revisar: !!motivo,
        ...(motivo ? { motivoRevisao: motivo } : {}),
        ...camposDeCartao(identificarCartao(r.banco, r.corpo, cartoes)),
        criadoEm: iso,
        atualizadoEm: iso,
      };
      plano.novos.push({ hash, gasto, ...(sugestao ? { porque: explicarSugestao(sugestao) } : {}) });
      saldo.set(gasto.id, gasto.valorCentavos);
      continue;
    }

    if (c.tipo === 'estorno') {
      if (c.valorCentavos === null || !c.loja) {
        pendencia(r, hash, 'estorno', 'Estorno sem valor ou loja legível: escolha a compra que ele abate.', c.valorCentavos, c.loja);
        continue;
      }
      const valor = c.valorCentavos;
      const loja = c.loja;
      const desde = menosDias(data, DIAS_ESTORNO);
      const cartaoDoEstorno = identificarCartao(r.banco, r.corpo, cartoes);
      const candidatos = [
        ...plano.novos.map((n) => ({ g: n.gasto, onde: 'lote' as const })),
        ...gastosBanco.map((g) => ({ g, onde: 'banco' as const })),
      ].filter(({ g }) => g.data <= data && g.data >= desde && (saldo.get(g.id) ?? 0) >= valor && lojaCasa(g.descricao, loja) && estornoServe(g, cartaoDoEstorno));
      candidatos.sort(
        (a, b) =>
          Number(saldo.get(b.g.id) === valor) - Number(saldo.get(a.g.id) === valor) || b.g.data.localeCompare(a.g.data),
      );
      const alvo = candidatos[0];
      if (!alvo) {
        pendencia(r, hash, 'estorno', 'Não achei a compra original deste estorno.', valor, loja);
        continue;
      }
      const antes = saldo.get(alvo.g.id)!;
      saldo.set(alvo.g.id, antes - valor);
      plano.estornos.push({
        hash,
        valorCentavos: valor,
        loja,
        data,
        alvo: { onde: alvo.onde, gastoId: alvo.g.id, descricao: alvo.g.descricao, data: alvo.g.data, valorAntes: antes },
      });
      if (alvo.onde === 'lote') {
        const i = plano.novos.findIndex((n) => n.gasto.id === alvo.g.id);
        if (antes === valor) plano.anulados.push(...plano.novos.splice(i, 1).map((n) => n.hash));
        else plano.novos[i] = { ...plano.novos[i], gasto: { ...plano.novos[i].gasto, valorCentavos: antes - valor } };
      }
      continue;
    }

    pendencia(r, hash, 'incerto', c.motivo, c.valorCentavos, c.loja);
  }

  const comImportadas = cartoesComComprasImportadas([...gastosBanco, ...plano.novos.map((n) => n.gasto)]);
  for (const f of faturas) {
    const possiveis = cartoesDaFatura(f.r.corpo, f.r.banco, cartoes);
    if (faturaJaContada(possiveis, comImportadas)) {
      plano.ignorados.push({ hash: f.hash, motivo: 'fatura-cartao' });
      continue;
    }
    pendencia(
      f.r,
      f.hash,
      'incerto',
      cartoes.some((c) => c.tipo === 'credito')
        ? 'Pagamento de fatura de um cartão sem compras importadas (ou não cadastrado). Se as compras dele já estão no app, descarte este aviso.'
        : 'Pagamento de fatura do cartão. Cadastre seus cartões em Ajustes para o app reconhecer; se as compras já estão no app, descarte este aviso.',
      f.valor,
      f.loja,
    );
  }
  return plano;
}

/** O estorno só abate compra do mesmo cartão, de cartão a confirmar ou sem cartão definido. */
function estornoServe(g: Gasto, ident: CartaoIdentificado): boolean {
  if (!ident.cartaoId && !ident.aConfirmar) return true;
  if (ident.cartaoId) return relacaoCartao(g, ident.cartaoId) !== 'outro';
  return g.cartaoId === null || g.cartaoId === undefined || !!g.cartaoAConfirmar || ident.possiveis.includes(g.cartaoId);
}

export interface ResultadoImportacao {
  gastos: number;
  estornos: number;
  pendencias: number;
  ignorados: number;
}

/** Grava o plano numa transação só. Registros que já entraram (corrida) são pulados. */
export async function aplicarImportacao(plano: PlanoImportacao, agora: Date = new Date()): Promise<ResultadoImportacao> {
  const iso = agora.toISOString();
  return db.transaction('rw', db.gastos, db.importados, db.pendencias, async () => {
    const todos = [
      ...plano.novos.map((n) => n.hash),
      ...plano.estornos.map((e) => e.hash),
      ...plano.anulados,
      ...plano.pendencias.map((p) => p.hash),
      ...plano.ignorados.map((i) => i.hash),
    ];
    const ja = new Set((await db.importados.bulkGet(todos)).filter((x): x is Importado => !!x).map((x) => x.hash));
    const r: ResultadoImportacao = { gastos: 0, estornos: 0, pendencias: 0, ignorados: 0 };
    const marcar = (hash: string, resultado: Importado['resultado'], gastoId?: string) =>
      db.importados.add({ hash, resultado, ...(gastoId ? { gastoId } : {}), importadoEm: iso });

    for (const n of plano.novos) {
      if (ja.has(n.hash)) continue;
      await db.gastos.add(n.gasto);
      await marcar(n.hash, 'gasto', n.gasto.id);
      r.gastos++;
    }
    for (const h of plano.anulados) if (!ja.has(h)) await marcar(h, 'estorno');

    for (const e of plano.estornos) {
      if (ja.has(e.hash)) continue;
      if (e.alvo.onde === 'banco') {
        const g = await db.gastos.get(e.alvo.gastoId);
        if (!g || g.valorCentavos < e.valorCentavos) {
          await db.pendencias.add({
            id: novoId(),
            hash: e.hash,
            tipo: 'estorno',
            motivo: 'A compra original mudou desde a leitura do arquivo: escolha de qual gasto abater.',
            banco: '',
            data: e.data,
            trecho: `Estorno de ${formatarReais(e.valorCentavos)} em ${e.loja}`,
            valorCentavos: e.valorCentavos,
            loja: e.loja,
            criadoEm: iso,
          });
          await marcar(e.hash, 'pendencia');
          r.pendencias++;
          continue;
        }
        if (g.valorCentavos === e.valorCentavos) await db.gastos.delete(g.id);
        else await db.gastos.update(g.id, { valorCentavos: g.valorCentavos - e.valorCentavos, atualizadoEm: iso });
      }
      await marcar(e.hash, 'estorno', e.alvo.gastoId);
      r.estornos++;
    }

    for (const p of plano.pendencias) {
      if (ja.has(p.hash)) continue;
      await db.pendencias.add(p);
      await marcar(p.hash, 'pendencia');
      r.pendencias++;
    }
    for (const i of plano.ignorados) {
      if (ja.has(i.hash)) continue;
      await marcar(i.hash, 'ignorado');
      r.ignorados++;
    }
    return r;
  });
}
