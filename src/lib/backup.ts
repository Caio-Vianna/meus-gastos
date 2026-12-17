import {
  CORES_ANTIGAS,
  db,
  type Ajuste,
  type Categoria,
  type Gasto,
  type Importado,
  type Origem,
  type Pendencia,
  type Cartao,
  type TipoCartao,
  type Regra,
} from '../db/db';
import { dataValida } from './dates';

/** 1 = Etapa 1; 2 = inclui registros importados e pendências (Etapa 2). */
/** 3 = inclui cartões e contas. Os formatos 1 e 2 continuam aceitos (gastos ficam sem cartão). */
export const FORMATO_BACKUP = 3;
const TIPOS_CARTAO: TipoCartao[] = ['credito', 'debito', 'conta'];
const RESULTADOS: Importado['resultado'][] = ['gasto', 'ignorado', 'estorno', 'pendencia'];
const ORIGENS: Origem[] = ['manual', 'txt', 'ofx', 'csv'];
/** Ajustes que não fazem sentido levar para outro aparelho/restauração. */
const AJUSTES_LOCAIS = new Set(['ultimoBackupEm']);

export interface Backup {
  app: 'meus-gastos';
  formato: number;
  exportadoEm: string;
  dados: {
    categorias: Categoria[];
    gastos: Gasto[];
    regras: Regra[];
    ajustes: Ajuste[];
    importados: Importado[];
    pendencias: Pendencia[];
    cartoes: Cartao[];
  };
}

export async function gerarBackup(agora: Date = new Date()): Promise<Backup> {
  return db.transaction('r', [db.categorias, db.gastos, db.regras, db.ajustes, db.importados, db.pendencias, db.cartoes], async () => ({
    app: 'meus-gastos' as const,
    formato: FORMATO_BACKUP,
    exportadoEm: agora.toISOString(),
    dados: {
      categorias: await db.categorias.orderBy('ordem').toArray(),
      gastos: await db.gastos.orderBy('data').toArray(),
      regras: await db.regras.toArray(),
      ajustes: (await db.ajustes.toArray()).filter((a) => !AJUSTES_LOCAIS.has(a.chave)),
      importados: await db.importados.toArray(),
      cartoes: await db.cartoes.orderBy('ordem').toArray(),
      pendencias: await db.pendencias.toArray(),
    },
  }));
}

export function nomeDoArquivo(b: Backup): string {
  return `meus-gastos-backup-${b.exportadoEm.slice(0, 10)}.json`;
}

export type ResultadoValidacao =
  | { ok: true; backup: Backup }
  | { ok: false; erros: string[] };

const LIMITE_BYTES = 50 * 1024 * 1024;
const MAX_ERROS = 8;

/** Lê o texto do arquivo, confere tudo e devolve uma cópia limpa (só campos conhecidos). */
export function validarBackup(texto: string): ResultadoValidacao {
  if (texto.length > LIMITE_BYTES) return { ok: false, erros: ['Arquivo grande demais para ser um backup do Meus Gastos.'] };
  let bruto: unknown;
  try {
    bruto = JSON.parse(texto);
  } catch {
    return { ok: false, erros: ['O arquivo não é um JSON válido.'] };
  }
  const erros: string[] = [];
  const erro = (m: string) => {
    if (erros.length < MAX_ERROS) erros.push(m);
  };

  if (!obj(bruto) || bruto.app !== 'meus-gastos') {
    return { ok: false, erros: ['Este arquivo não é um backup do Meus Gastos.'] };
  }
  if (bruto.formato !== 1 && bruto.formato !== 2 && bruto.formato !== FORMATO_BACKUP) {
    return { ok: false, erros: [`Formato de backup ${String(bruto.formato)} não suportado por esta versão do app.`] };
  }
  if (typeof bruto.exportadoEm !== 'string' || Number.isNaN(Date.parse(bruto.exportadoEm))) erro('Data de exportação inválida.');
  const d = bruto.dados;
  if (!obj(d) || !Array.isArray(d.categorias) || !Array.isArray(d.gastos) || !Array.isArray(d.regras) || !Array.isArray(d.ajustes)) {
    return { ok: false, erros: ['O backup está incompleto: faltam listas de dados.'] };
  }
  // backups do formato 1 não têm estas listas
  const listaImportados = bruto.formato === 1 ? (d.importados ?? []) : d.importados;
  const listaPendencias = bruto.formato === 1 ? (d.pendencias ?? []) : d.pendencias;
  if (!Array.isArray(listaImportados) || !Array.isArray(listaPendencias)) {
    return { ok: false, erros: ['O backup está incompleto: faltam os registros de importação.'] };
  }
  // formatos 1 e 2 não têm cartões
  const listaCartoes = bruto.formato === FORMATO_BACKUP ? d.cartoes : (d.cartoes ?? []);
  if (!Array.isArray(listaCartoes)) return { ok: false, erros: ['O backup está incompleto: falta a lista de cartões.'] };

  const cartoes: Cartao[] = [];
  const idsCartao = new Set<string>();
  const diaOk = (x: unknown) => x === null || (typeof x === 'number' && Number.isInteger(x) && x >= 1 && x <= 31);
  listaCartoes.forEach((c, i) => {
    const onde = `Cartão ${i + 1}`;
    if (!obj(c) || !texto1(c.id) || !texto1(c.apelido) || typeof c.banco !== 'string') return erro(`${onde}: campos obrigatórios ausentes.`);
    if (idsCartao.has(c.id)) return erro(`${onde}: id repetido.`);
    if (!TIPOS_CARTAO.includes(c.tipo as TipoCartao)) return erro(`${onde}: tipo inválido.`);
    // nunca aceita mais que os 4 últimos dígitos
    if (c.final !== null && !(typeof c.final === 'string' && /^\d{4}$/.test(c.final))) return erro(`${onde}: final precisa ter só 4 dígitos.`);
    if (!diaOk(c.fechamentoDia) || !diaOk(c.vencimentoDia)) return erro(`${onde}: dia de fechamento ou vencimento inválido.`);
    if (typeof c.ordem !== 'number' || typeof c.criadoEm !== 'string') return erro(`${onde}: ordem ou data ausente.`);
    idsCartao.add(c.id);
    cartoes.push({
      id: c.id,
      apelido: c.apelido,
      banco: c.banco,
      tipo: c.tipo as TipoCartao,
      final: c.final as string | null,
      fechamentoDia: c.fechamentoDia as number | null,
      vencimentoDia: c.vencimentoDia as number | null,
      ordem: c.ordem,
      criadoEm: c.criadoEm,
    });
  });
  const listaDeCartoes = (x: unknown) => Array.isArray(x) && x.every((id) => typeof id === 'string' && idsCartao.has(id));

  const categorias: Categoria[] = [];
  const idsCat = new Set<string>();
  d.categorias.forEach((c, i) => {
    const onde = `Categoria ${i + 1}`;
    if (!obj(c) || !texto1(c.id) || !texto1(c.nome) || typeof c.cor !== 'string') return erro(`${onde}: campos obrigatórios ausentes.`);
    if (idsCat.has(c.id)) return erro(`${onde}: id repetido.`);
    if (c.limiteCentavos !== null && !centavos(c.limiteCentavos, true)) return erro(`${onde}: limite inválido.`);
    if (typeof c.ordem !== 'number' || !Number.isFinite(c.ordem)) return erro(`${onde}: ordem inválida.`);
    idsCat.add(c.id);
    categorias.push({ id: c.id, nome: c.nome, cor: CORES_ANTIGAS[c.cor.toLowerCase()] ?? c.cor, limiteCentavos: c.limiteCentavos as number | null, ordem: c.ordem });
  });

  const gastos: Gasto[] = [];
  const idsGasto = new Set<string>();
  d.gastos.forEach((g, i) => {
    const onde = `Gasto ${i + 1}`;
    if (!obj(g) || !texto1(g.id)) return erro(`${onde}: sem identificador.`);
    if (idsGasto.has(g.id)) return erro(`${onde}: id repetido.`);
    if (!centavos(g.valorCentavos, false)) return erro(`${onde}: valor inválido (precisa ser centavos inteiros maiores que zero).`);
    if (typeof g.descricao !== 'string') return erro(`${onde}: descrição ausente.`);
    if (!dataValida(g.data)) return erro(`${onde}: data inválida.`);
    if (g.categoriaId !== null && !(typeof g.categoriaId === 'string' && idsCat.has(g.categoriaId))) {
      return erro(`${onde}: categoria que não existe no backup.`);
    }
    if (!ORIGENS.includes(g.origem as Origem)) return erro(`${onde}: origem inválida.`);
    if (g.cartaoId !== undefined && g.cartaoId !== null && !(typeof g.cartaoId === 'string' && idsCartao.has(g.cartaoId))) {
      return erro(`${onde}: cartão que não existe no backup.`);
    }
    if (g.cartaoAConfirmar !== undefined && (g.cartaoAConfirmar !== true || !listaDeCartoes(g.cartoesPossiveis))) {
      return erro(`${onde}: "cartão a confirmar" inválido.`);
    }
    if (typeof g.revisar !== 'boolean') return erro(`${onde}: campo "revisar" inválido.`);
    if (typeof g.criadoEm !== 'string' || typeof g.atualizadoEm !== 'string') return erro(`${onde}: datas de registro ausentes.`);
    idsGasto.add(g.id);
    gastos.push({
      id: g.id,
      valorCentavos: g.valorCentavos as number,
      descricao: g.descricao,
      categoriaId: g.categoriaId as string | null,
      data: g.data,
      origem: g.origem as Origem,
      revisar: g.revisar,
      ...(typeof g.motivoRevisao === 'string' ? { motivoRevisao: g.motivoRevisao } : {}),
      criadoEm: g.criadoEm,
      atualizadoEm: g.atualizadoEm,
      cartaoId: (g.cartaoId as string | null | undefined) ?? null,
      ...(g.cartaoAConfirmar === true ? { cartaoAConfirmar: true, cartoesPossiveis: g.cartoesPossiveis as string[] } : {}),
    });
  });

  const regras: Regra[] = [];
  d.regras.forEach((r, i) => {
    const onde = `Regra ${i + 1}`;
    if (!obj(r) || !texto1(r.id) || !texto1(r.texto) || typeof r.criadoEm !== 'string') return erro(`${onde}: campos obrigatórios ausentes.`);
    if (typeof r.categoriaId !== 'string' || !idsCat.has(r.categoriaId)) return erro(`${onde}: categoria que não existe no backup.`);
    regras.push({ id: r.id, texto: r.texto, categoriaId: r.categoriaId, criadoEm: r.criadoEm });
  });

  const ajustes: Ajuste[] = [];
  d.ajustes.forEach((a, i) => {
    if (!obj(a) || !texto1(a.chave)) return erro(`Ajuste ${i + 1}: sem chave.`);
    if (!AJUSTES_LOCAIS.has(a.chave)) ajustes.push({ chave: a.chave, valor: a.valor });
  });

  const importados: Importado[] = [];
  const hashes = new Set<string>();
  listaImportados.forEach((x, i) => {
    const onde = `Registro importado ${i + 1}`;
    if (!obj(x) || typeof x.hash !== 'string' || !/^[0-9a-f]{64}$/.test(x.hash)) return erro(`${onde}: impressão digital inválida.`);
    if (hashes.has(x.hash)) return erro(`${onde}: repetido.`);
    if (!RESULTADOS.includes(x.resultado as Importado['resultado'])) return erro(`${onde}: resultado inválido.`);
    if (typeof x.importadoEm !== 'string') return erro(`${onde}: data ausente.`);
    hashes.add(x.hash);
    importados.push({
      hash: x.hash,
      resultado: x.resultado as Importado['resultado'],
      ...(typeof x.gastoId === 'string' ? { gastoId: x.gastoId } : {}),
      importadoEm: x.importadoEm,
    });
  });

  const pendencias: Pendencia[] = [];
  const idsPend = new Set<string>();
  listaPendencias.forEach((p, i) => {
    const onde = `Item a revisar ${i + 1}`;
    if (!obj(p) || !texto1(p.id) || typeof p.hash !== 'string' || typeof p.motivo !== 'string') return erro(`${onde}: campos obrigatórios ausentes.`);
    if (idsPend.has(p.id)) return erro(`${onde}: id repetido.`);
    if (p.tipo !== 'incerto' && p.tipo !== 'estorno') return erro(`${onde}: tipo inválido.`);
    if (p.data !== null && !dataValida(p.data)) return erro(`${onde}: data inválida.`);
    if (p.valorCentavos !== null && !centavos(p.valorCentavos, false)) return erro(`${onde}: valor inválido.`);
    if (p.loja !== null && typeof p.loja !== 'string') return erro(`${onde}: loja inválida.`);
    if (typeof p.banco !== 'string' || typeof p.trecho !== 'string' || typeof p.criadoEm !== 'string') return erro(`${onde}: campos de texto ausentes.`);
    idsPend.add(p.id);
    pendencias.push({
      id: p.id,
      hash: p.hash,
      tipo: p.tipo,
      motivo: p.motivo,
      banco: p.banco,
      data: p.data as string | null,
      trecho: p.trecho,
      valorCentavos: p.valorCentavos as number | null,
      loja: p.loja as string | null,
      ...(typeof p.cartaoId === 'string' && idsCartao.has(p.cartaoId) ? { cartaoId: p.cartaoId } : {}),
      ...(listaDeCartoes(p.cartoesPossiveis) ? { cartoesPossiveis: p.cartoesPossiveis as string[] } : {}),
      criadoEm: p.criadoEm,
    });
  });

  if (erros.length) return { ok: false, erros };
  return {
    ok: true,
    backup: {
      app: 'meus-gastos',
      formato: FORMATO_BACKUP,
      exportadoEm: bruto.exportadoEm as string,
      dados: { categorias, gastos, regras, ajustes, importados, pendencias, cartoes },
    },
  };
}

/** Apaga tudo e grava o conteúdo do backup, numa única transação. */
export async function restaurarBackup(b: Backup): Promise<void> {
  await db.transaction('rw', [db.categorias, db.gastos, db.regras, db.ajustes, db.importados, db.pendencias, db.cartoes], async () => {
    const ultimoBackup = await db.ajustes.get('ultimoBackupEm');
    await Promise.all([
      db.categorias.clear(),
      db.gastos.clear(),
      db.regras.clear(),
      db.ajustes.clear(),
      db.importados.clear(),
      db.pendencias.clear(),
      db.cartoes.clear(),
    ]);
    await db.categorias.bulkAdd(b.dados.categorias);
    await db.gastos.bulkAdd(b.dados.gastos);
    await db.regras.bulkAdd(b.dados.regras);
    await db.ajustes.bulkAdd(b.dados.ajustes);
    await db.importados.bulkAdd(b.dados.importados);
    await db.pendencias.bulkAdd(b.dados.pendencias);
    await db.cartoes.bulkAdd(b.dados.cartoes);
    if (ultimoBackup) await db.ajustes.put(ultimoBackup);
  });
}

function obj(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}
function texto1(x: unknown): x is string {
  return typeof x === 'string' && x.trim().length > 0;
}
function centavos(x: unknown, aceitaZero: boolean): boolean {
  return typeof x === 'number' && Number.isSafeInteger(x) && (aceitaZero ? x >= 0 : x > 0);
}
