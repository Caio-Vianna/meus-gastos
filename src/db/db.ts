import Dexie, { type EntityTable } from 'dexie';

export type Origem = 'manual' | 'txt' | 'ofx' | 'csv';

export interface Categoria {
  id: string;
  nome: string;
  cor: string;
  /** Limite mensal em centavos, ou null se não houver. */
  limiteCentavos: number | null;
  ordem: number;
}

export interface Gasto {
  id: string;
  /** Sempre positivo, em centavos. */
  valorCentavos: number;
  descricao: string;
  /** null = sem categoria (aparece em "A revisar"). */
  categoriaId: string | null;
  /** "AAAA-MM-DD" no fuso de São Paulo. */
  data: string;
  origem: Origem;
  /** Leitura incerta: precisa de conferência mesmo com categoria. */
  revisar: boolean;
  motivoRevisao?: string;
  /** Cartão ou conta do gasto; null = sem cartão definido. */
  cartaoId: string | null;
  /** Mais de um cartão possível (ex.: dois cartões do mesmo banco): conta no total, mas aparece em "A revisar". */
  cartaoAConfirmar?: boolean;
  /** Cartões que podem ser o deste gasto, quando está "a confirmar". */
  cartoesPossiveis?: string[];
  criadoEm: string;
  atualizadoEm: string;
}

export type TipoCartao = 'credito' | 'debito' | 'conta';

/**
 * Cartão ou conta. Guarda só os 4 últimos dígitos, nunca o número completo.
 */
export interface Cartao {
  id: string;
  apelido: string;
  banco: string;
  tipo: TipoCartao;
  /** 4 últimos dígitos, opcional */
  final: string | null;
  /** só para crédito: dia do mês em que a fatura fecha */
  fechamentoDia: number | null;
  /** só para crédito: dia do mês em que a fatura vence */
  vencimentoDia: number | null;
  ordem: number;
  criadoEm: string;
}

export interface Regra {
  id: string;
  /** Texto procurado na descrição/loja, sem diferenciar maiúsculas e acentos. */
  texto: string;
  categoriaId: string;
  criadoEm: string;
}

export interface Ajuste {
  chave: string;
  valor: unknown;
}

/**
 * Registro do gastos.txt já processado. Guarda só a impressão digital (SHA-256)
 * do registro completo, com data e hora: é o que impede duplicar ao reimportar.
 * O texto do registro não é guardado aqui.
 */
export interface Importado {
  hash: string;
  resultado: 'gasto' | 'ignorado' | 'estorno' | 'pendencia';
  gastoId?: string;
  importadoEm: string;
}

/** Aviso importado que o app não conseguiu transformar em gasto sozinho. */
export interface Pendencia {
  id: string;
  hash: string;
  tipo: 'incerto' | 'estorno';
  motivo: string;
  banco: string;
  /** Data "AAAA-MM-DD" (São Paulo) do aviso, se legível. */
  data: string | null;
  /** Texto do aviso com números longos mascarados. */
  trecho: string;
  valorCentavos: number | null;
  loja: string | null;
  /** cartão identificado no aviso (ao lançar, vira o cartão do gasto) */
  cartaoId?: string | null;
  cartoesPossiveis?: string[];
  criadoEm: string;
}

/**
 * Cores das categorias, nesta ordem fixa. As 8 primeiras foram validadas para
 * daltonismo e contraste (o modo escuro usa tons próprios: ver lib/cores.ts e
 * --cat-N em styles.css). A última é o cinza neutro, para "Outros".
 * A cor guardada no banco é sempre o tom do modo claro.
 */
export const CORES = [
  '#257de0', // azul
  '#f47230', // laranja
  '#00b894', // água
  '#f2a600', // amarelo
  '#ee7fac', // rosa
  '#008a17', // verde
  '#6a4ce2', // violeta
  '#ec4647', // vermelho
  '#7a8794', // cinza
] as const;

export const CATEGORIAS_INICIAIS: Array<Omit<Categoria, 'id'>> = [
  { nome: 'Comida', cor: CORES[0], limiteCentavos: null, ordem: 0 },
  { nome: 'Bebida', cor: CORES[1], limiteCentavos: null, ordem: 1 },
  { nome: 'Transporte', cor: CORES[2], limiteCentavos: null, ordem: 2 },
  { nome: 'Mercado', cor: CORES[3], limiteCentavos: null, ordem: 3 },
  { nome: 'Lazer', cor: CORES[4], limiteCentavos: null, ordem: 4 },
  { nome: 'Contas', cor: CORES[5], limiteCentavos: null, ordem: 5 },
  { nome: 'Outros', cor: CORES[8], limiteCentavos: null, ordem: 6 },
];

/** Paleta da versão 1 do app -> paleta validada (migração do banco). */
export const CORES_ANTIGAS: Record<string, string> = {
  '#e0563b': CORES[0],
  '#d9a21b': CORES[1],
  '#1f8fb8': CORES[2],
  '#2e9e6a': CORES[3],
  '#a04fd0': CORES[4],
  '#5b6ce0': CORES[5],
  '#d2457e': CORES[7],
  '#7a8794': CORES[8],
};

export class BancoGastos extends Dexie {
  gastos!: EntityTable<Gasto, 'id'>;
  categorias!: EntityTable<Categoria, 'id'>;
  regras!: EntityTable<Regra, 'id'>;
  ajustes!: EntityTable<Ajuste, 'chave'>;
  importados!: EntityTable<Importado, 'hash'>;
  pendencias!: EntityTable<Pendencia, 'id'>;
  cartoes!: EntityTable<Cartao, 'id'>;

  constructor(nome = 'meus-gastos') {
    super(nome);
    this.version(1).stores({
      gastos: 'id, data, categoriaId, criadoEm',
      categorias: 'id, ordem',
      regras: 'id, categoriaId',
      ajustes: 'chave',
    });
    // v2: troca a paleta antiga pela validada para daltonismo (mesmas tabelas).
    this.version(2)
      .stores({})
      .upgrade((tx) =>
        tx
          .table('categorias')
          .toCollection()
          .modify((c: Categoria) => {
            const nova = CORES_ANTIGAS[c.cor.toLowerCase()];
            if (nova) c.cor = nova;
          }),
      );
    // v3: importação do gastos.txt (impressões digitais e pendências) + regras iniciais.
    this.version(3)
      .stores({ importados: 'hash', pendencias: 'id, criadoEm' })
      .upgrade(async (tx) => {
        if ((await tx.table('regras').count()) > 0) return;
        const categorias: Categoria[] = await tx.table('categorias').toArray();
        await tx.table('regras').bulkAdd(montarRegrasIniciais(categorias));
      });
    // v4: cartões e contas; gastos antigos ficam "sem cartão".
    this.version(4)
      .stores({ cartoes: 'id, ordem', gastos: 'id, data, categoriaId, cartaoId, criadoEm' })
      .upgrade((tx) =>
        tx
          .table('gastos')
          .toCollection()
          .modify((g: Gasto) => {
            if (g.cartaoId === undefined) g.cartaoId = null;
          }),
      );
    this.on('populate', (tx) => {
      const agora = new Date().toISOString();
      const categorias = CATEGORIAS_INICIAIS.map((c) => ({ ...c, id: novoId() }));
      tx.table('categorias').bulkAdd(categorias);
      tx.table('regras').bulkAdd(montarRegrasIniciais(categorias));
      tx.table('ajustes').add({ chave: 'primeiroUsoEm', valor: agora });
    });
  }
}

/** Regras que já vêm prontas (texto da loja -> nome da categoria inicial). */
export const REGRAS_INICIAIS: Array<[string, string]> = [
  ['ifood', 'Comida'],
  ['uber eats', 'Comida'],
  ['rappi', 'Comida'],
  ['uber', 'Transporte'],
  ['carrefour', 'Mercado'],
  ['assai', 'Mercado'],
  ['atacadao', 'Mercado'],
  ['netflix', 'Lazer'],
  ['spotify', 'Lazer'],
];

function montarRegrasIniciais(categorias: Categoria[]): Regra[] {
  const agora = new Date().toISOString();
  return REGRAS_INICIAIS.flatMap(([texto, nome]) => {
    const cat = categorias.find((c) => c.nome === nome);
    return cat ? [{ id: novoId(), texto, categoriaId: cat.id, criadoEm: agora }] : [];
  });
}

export function novoId(): string {
  return crypto.randomUUID();
}

export const db = new BancoGastos();
