import { db, novoId, type Cartao, type Categoria, type Gasto, type Origem, type Regra, type TipoCartao } from './db';
import { sugerirCategoria } from '../lib/categorizar';
import { normalizarTexto, regraCasa } from '../lib/regras';
import { limitesDoMes, mesDe } from '../lib/dates';
import { alertasDoMes, alertasNovos, type Alerta } from '../lib/limites';

// ---------- Ajustes (chave/valor) ----------

export async function lerAjuste<T>(chave: string, padrao: T): Promise<T> {
  const a = await db.ajustes.get(chave);
  return a === undefined ? padrao : (a.valor as T);
}

export async function gravarAjuste(chave: string, valor: unknown): Promise<void> {
  await db.ajustes.put({ chave, valor });
}

// ---------- Consultas ----------

export function gastosDoMes(mes: string): Promise<Gasto[]> {
  const [ini, fim] = limitesDoMes(mes);
  return db.gastos.where('data').between(ini, fim, true, true).toArray();
}

export function categoriasOrdenadas(): Promise<Categoria[]> {
  return db.categorias.orderBy('ordem').toArray();
}

async function alertasAtuais(mes: string): Promise<Alerta[]> {
  const [gastos, categorias, limiteGeral] = await Promise.all([
    gastosDoMes(mes),
    db.categorias.toArray(),
    lerAjuste<number | null>('limiteGeralCentavos', null),
  ]);
  return alertasDoMes(gastos, categorias, limiteGeral);
}

// ---------- Gastos ----------

export interface DadosGasto {
  valorCentavos: number;
  descricao: string;
  categoriaId: string | null;
  data: string;
  origem?: Origem;
  revisar?: boolean;
  motivoRevisao?: string;
  cartaoId?: string | null;
  cartaoAConfirmar?: boolean;
  cartoesPossiveis?: string[];
}

function validarValor(valor: number) {
  if (!Number.isSafeInteger(valor) || valor <= 0) throw new Error('Valor precisa ser maior que zero.');
}

/** Salva e devolve os alertas de limite que este gasto acabou de disparar. */
export async function adicionarGasto(d: DadosGasto): Promise<{ gasto: Gasto; alertas: Alerta[] }> {
  validarValor(d.valorCentavos);
  const mes = mesDe(d.data);
  const antes = await alertasAtuais(mes);
  const agora = new Date().toISOString();
  const gasto: Gasto = {
    id: novoId(),
    valorCentavos: d.valorCentavos,
    descricao: d.descricao.trim(),
    categoriaId: d.categoriaId,
    data: d.data,
    origem: d.origem ?? 'manual',
    revisar: d.revisar ?? false,
    ...(d.motivoRevisao ? { motivoRevisao: d.motivoRevisao } : {}),
    cartaoId: d.cartaoAConfirmar ? null : (d.cartaoId ?? null),
    ...(d.cartaoAConfirmar ? { cartaoAConfirmar: true, cartoesPossiveis: d.cartoesPossiveis ?? [] } : {}),
    criadoEm: agora,
    atualizadoEm: agora,
  };
  await db.gastos.add(gasto);
  const depois = await alertasAtuais(mes);
  return { gasto, alertas: alertasNovos(antes, depois) };
}

export async function atualizarGasto(
  id: string,
  mudancas: Partial<Omit<Gasto, 'id' | 'criadoEm'>>,
): Promise<Alerta[]> {
  const atual = await db.gastos.get(id);
  if (!atual) throw new Error('Gasto não encontrado.');
  if (mudancas.valorCentavos !== undefined) validarValor(mudancas.valorCentavos);
  const mes = mesDe(mudancas.data ?? atual.data);
  const antes = await alertasAtuais(mes);
  await db.gastos.update(id, { ...mudancas, atualizadoEm: new Date().toISOString() });
  const depois = await alertasAtuais(mes);
  return alertasNovos(antes, depois);
}

/** Marca como conferido: define a categoria e tira da lista "A revisar". */
export async function resolverRevisao(id: string, categoriaId: string): Promise<Alerta[]> {
  return atualizarGasto(id, { categoriaId, revisar: false, motivoRevisao: undefined });
}

export async function excluirGasto(id: string): Promise<void> {
  await db.gastos.delete(id);
}

// ---------- Categorias ----------

export async function criarCategoria(dados: Omit<Categoria, 'id' | 'ordem'>): Promise<Categoria> {
  const nome = dados.nome.trim();
  await garantirNomeLivre(nome);
  const ultima = await db.categorias.orderBy('ordem').last();
  const cat: Categoria = { ...dados, nome, id: novoId(), ordem: (ultima?.ordem ?? -1) + 1 };
  await db.categorias.add(cat);
  return cat;
}

export async function editarCategoria(id: string, dados: Partial<Omit<Categoria, 'id'>>): Promise<void> {
  if (dados.nome !== undefined) {
    dados = { ...dados, nome: dados.nome.trim() };
    await garantirNomeLivre(dados.nome!, id);
  }
  await db.categorias.update(id, dados);
}

async function garantirNomeLivre(nome: string, ignorarId?: string) {
  if (!nome) throw new Error('Dê um nome à categoria.');
  const todas = await db.categorias.toArray();
  const igual = todas.find((c) => c.id !== ignorarId && c.nome.toLocaleLowerCase('pt-BR') === nome.toLocaleLowerCase('pt-BR'));
  if (igual) throw new Error(`Já existe a categoria "${igual.nome}".`);
}

export function contarGastosDaCategoria(id: string): Promise<number> {
  return db.gastos.where('categoriaId').equals(id).count();
}

/**
 * Exclui a categoria. Os gastos dela vão para `destinoId`;
 * com destino null ficam sem categoria e aparecem em "A revisar".
 * Regras que apontavam para ela seguem o mesmo destino (ou são apagadas).
 */
export async function excluirCategoria(id: string, destinoId: string | null): Promise<number> {
  if (destinoId === id) throw new Error('Escolha outra categoria como destino.');
  return db.transaction('rw', db.categorias, db.gastos, db.regras, async () => {
    if (destinoId && !(await db.categorias.get(destinoId))) throw new Error('Categoria de destino não existe.');
    const agora = new Date().toISOString();
    const movidos = await db.gastos
      .where('categoriaId')
      .equals(id)
      .modify({ categoriaId: destinoId, atualizadoEm: agora });
    if (destinoId) {
      await db.regras.where('categoriaId').equals(id).modify({ categoriaId: destinoId });
    } else {
      await db.regras.where('categoriaId').equals(id).delete();
    }
    await db.categorias.delete(id);
    return movidos;
  });
}

// ---------- Regras por loja ----------

/**
 * Cria a regra, ou atualiza a categoria de uma que já tenha o mesmo texto
 * (sem diferenciar maiúsculas e acentos). Devolve a regra salva.
 */
export async function salvarRegra(texto: string, categoriaId: string, id?: string): Promise<Regra> {
  const limpo = texto.trim().replace(/\s+/g, ' ');
  if (normalizarTexto(limpo).length < 2) throw new Error('Escreva ao menos 2 letras do nome da loja.');
  if (!(await db.categorias.get(categoriaId))) throw new Error('Escolha uma categoria.');
  return db.transaction('rw', db.regras, async () => {
    const todas = await db.regras.toArray();
    const igual = todas.find((r) => r.id !== id && normalizarTexto(r.texto) === normalizarTexto(limpo));
    if (igual && id) await db.regras.delete(igual.id); // editar para um texto que já existe: junta as duas
    const alvo = id ? todas.find((r) => r.id === id) : igual;
    if (alvo) {
      await db.regras.update(alvo.id, { texto: limpo, categoriaId });
      return { ...alvo, texto: limpo, categoriaId };
    }
    const nova: Regra = { id: novoId(), texto: limpo, categoriaId, criadoEm: new Date().toISOString() };
    await db.regras.add(nova);
    return nova;
  });
}

export async function excluirRegra(id: string): Promise<void> {
  await db.regras.delete(id);
}

/** Gastos sem categoria cuja loja casa com o texto da regra. */
export async function semCategoriaQueCasam(texto: string): Promise<Gasto[]> {
  if (normalizarTexto(texto).length < 2) return [];
  return db.gastos.filter((g) => g.categoriaId === null && regraCasa(texto, g.descricao)).toArray();
}

/** Dá a categoria da regra aos gastos sem categoria daquela loja. */
export async function aplicarRegraAosSemCategoria(texto: string, categoriaId: string): Promise<number> {
  const alvos = await semCategoriaQueCasam(texto);
  const agora = new Date().toISOString();
  await db.gastos.bulkUpdate(alvos.map((g) => ({ key: g.id, changes: { categoriaId, atualizadoEm: agora } })));
  return alvos.length;
}

/**
 * Separa os gastos sem categoria que já estão no app, pelas regras e palavras comuns.
 * Quem já tem categoria não muda. Devolve quantos foram separados.
 */
export async function separarSemCategoria(): Promise<number> {
  return db.transaction('rw', db.gastos, db.regras, db.categorias, async () => {
    const [regras, categorias] = await Promise.all([db.regras.toArray(), db.categorias.toArray()]);
    const atualizadoEm = new Date().toISOString();
    let n = 0;
    for (const g of await db.gastos.filter((x) => x.categoriaId === null).toArray()) {
      const s = sugerirCategoria(g.descricao, regras, categorias);
      if (!s) continue;
      await db.gastos.update(g.id, { categoriaId: s.categoriaId, atualizadoEm });
      n++;
    }
    return n;
  });
}

// ---------- Pendências da importação ("A revisar") ----------

/** Transforma o aviso pendente em gasto. */
export async function lancarPendencia(pendenciaId: string, dados: DadosGasto): Promise<Alerta[]> {
  const p = await db.pendencias.get(pendenciaId);
  if (!p) throw new Error('Este aviso já foi resolvido.');
  const { gasto, alertas } = await adicionarGasto({ ...dados, origem: 'txt' });
  await db.transaction('rw', db.pendencias, db.importados, async () => {
    await db.pendencias.delete(p.id);
    await db.importados.put({ hash: p.hash, resultado: 'gasto', gastoId: gasto.id, importadoEm: new Date().toISOString() });
  });
  return alertas;
}

/** Descarta o aviso. Ele não volta em importações futuras do mesmo arquivo. */
export async function descartarPendencia(pendenciaId: string): Promise<void> {
  await db.transaction('rw', db.pendencias, db.importados, async () => {
    const p = await db.pendencias.get(pendenciaId);
    if (!p) return;
    await db.pendencias.delete(p.id);
    await db.importados.put({ hash: p.hash, resultado: 'ignorado', importadoEm: new Date().toISOString() });
  });
}

/** Abate um estorno pendente do gasto escolhido (zerou = o gasto sai). */
export async function abaterEstorno(pendenciaId: string, gastoId: string): Promise<'abatido' | 'zerado'> {
  return db.transaction('rw', db.pendencias, db.importados, db.gastos, async () => {
    const p = await db.pendencias.get(pendenciaId);
    const g = await db.gastos.get(gastoId);
    if (!p || p.valorCentavos === null) throw new Error('Este estorno não tem valor; descarte e corrija o gasto à mão.');
    if (!g) throw new Error('Gasto não encontrado.');
    if (g.valorCentavos < p.valorCentavos) throw new Error('O estorno é maior que este gasto.');
    const agora = new Date().toISOString();
    const zerou = g.valorCentavos === p.valorCentavos;
    if (zerou) await db.gastos.delete(g.id);
    else await db.gastos.update(g.id, { valorCentavos: g.valorCentavos - p.valorCentavos, atualizadoEm: agora });
    await db.pendencias.delete(p.id);
    await db.importados.put({ hash: p.hash, resultado: 'estorno', gastoId: g.id, importadoEm: agora });
    return zerou ? 'zerado' : 'abatido';
  });
}

// ---------- Cartões e contas ----------

export interface DadosCartao {
  apelido: string;
  banco: string;
  tipo: TipoCartao;
  final: string | null;
  fechamentoDia: number | null;
  vencimentoDia: number | null;
}

/** Confere e limpa os dados. Nunca aceita mais que os 4 últimos dígitos. */
export function validarCartao(d: DadosCartao): DadosCartao {
  const apelido = d.apelido.trim().replace(/\s+/g, ' ');
  const banco = d.banco.trim().replace(/\s+/g, ' ');
  if (!apelido) throw new Error('Dê um apelido ao cartão ou conta.');
  if (!banco) throw new Error('Informe o banco.');
  const final = d.final?.trim() || null;
  if (final !== null && !/^\d{4}$/.test(final)) throw new Error('Use só os 4 últimos dígitos, nunca o número completo.');
  const dia = (x: number | null) => x !== null && Number.isInteger(x) && x >= 1 && x <= 31;
  if (d.tipo === 'credito') {
    if (!dia(d.fechamentoDia)) throw new Error('Informe o dia de fechamento da fatura (1 a 31).');
    if (!dia(d.vencimentoDia)) throw new Error('Informe o dia de vencimento da fatura (1 a 31).');
  }
  return {
    apelido,
    banco,
    tipo: d.tipo,
    final,
    fechamentoDia: d.tipo === 'credito' ? d.fechamentoDia : null,
    vencimentoDia: d.tipo === 'credito' ? d.vencimentoDia : null,
  };
}

export async function salvarCartao(d: DadosCartao, id?: string): Promise<Cartao> {
  const limpo = validarCartao(d);
  const todos = await db.cartoes.toArray();
  const igual = todos.find((c) => c.id !== id && c.apelido.toLocaleLowerCase('pt-BR') === limpo.apelido.toLocaleLowerCase('pt-BR'));
  if (igual) throw new Error(`Já existe "${igual.apelido}". Use outro apelido.`);
  if (id) {
    const atual = todos.find((c) => c.id === id);
    if (!atual) throw new Error('Cartão não encontrado.');
    await db.cartoes.update(id, limpo);
    return { ...atual, ...limpo };
  }
  const novo: Cartao = {
    ...limpo,
    id: novoId(),
    ordem: Math.max(-1, ...todos.map((c) => c.ordem)) + 1,
    criadoEm: new Date().toISOString(),
  };
  await db.cartoes.add(novo);
  return novo;
}

/** Exclui o cartão. Os gastos dele ficam "sem cartão"; ele sai das listas de "a confirmar". */
export async function excluirCartao(id: string): Promise<number> {
  return db.transaction('rw', db.cartoes, db.gastos, db.pendencias, async () => {
    const agora = new Date().toISOString();
    const n = await db.gastos.where('cartaoId').equals(id).modify({ cartaoId: null, atualizadoEm: agora });
    await db.gastos
      .filter((g) => !!g.cartaoAConfirmar && !!g.cartoesPossiveis?.includes(id))
      .modify((g) => {
        g.cartoesPossiveis = g.cartoesPossiveis!.filter((x) => x !== id);
        if (g.cartoesPossiveis.length === 0) {
          delete g.cartaoAConfirmar;
          delete g.cartoesPossiveis;
        }
      });
    await db.pendencias
      .filter((p) => p.cartaoId === id || !!p.cartoesPossiveis?.includes(id))
      .modify((p) => {
        if (p.cartaoId === id) p.cartaoId = null;
        if (p.cartoesPossiveis) p.cartoesPossiveis = p.cartoesPossiveis.filter((x) => x !== id);
      });
    await db.cartoes.delete(id);
    return n;
  });
}

/** Define o cartão do gasto e tira o "a confirmar". */
export async function confirmarCartao(gastoId: string, cartaoId: string | null): Promise<void> {
  await db.gastos.update(gastoId, {
    cartaoId,
    cartaoAConfirmar: undefined,
    cartoesPossiveis: undefined,
    atualizadoEm: new Date().toISOString(),
  });
}

export function contarGastosDoCartao(id: string): Promise<number> {
  return db.gastos.where('cartaoId').equals(id).count();
}
