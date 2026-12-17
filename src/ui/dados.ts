import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';
import { db, type Cartao, type Categoria } from '../db/db';
import { categoriasOrdenadas, gastosDoMes, lerAjuste } from '../db/repo';
import { precisaRevisar } from '../lib/resumo';

// Consultas "vivas": a tela se atualiza sozinha quando o banco muda.

export function useCategorias() {
  return useLiveQuery(categoriasOrdenadas, []);
}

export function useMapaCategorias(categorias: Categoria[] | undefined) {
  return useMemo(() => new Map((categorias ?? []).map((c) => [c.id, c])), [categorias]);
}

export function useGastosDoMes(mes: string) {
  return useLiveQuery(() => gastosDoMes(mes), [mes]);
}

export function useAjuste<T>(chave: string, padrao: T): T | undefined {
  return useLiveQuery(() => lerAjuste<T>(chave, padrao), [chave]);
}

export function useParaRevisar() {
  return useLiveQuery(() => db.gastos.filter(precisaRevisar).toArray(), []);
}

/** Gastos a revisar + avisos importados que o app não entendeu. */
export function useContagemRevisar() {
  return useLiveQuery(async () => (await db.gastos.filter(precisaRevisar).count()) + (await db.pendencias.count()), []);
}

export function usePendencias() {
  return useLiveQuery(() => db.pendencias.orderBy('criadoEm').reverse().toArray(), []);
}

export function useRegras() {
  return useLiveQuery(() => db.regras.toArray(), []);
}

export function useCartoes() {
  return useLiveQuery(() => db.cartoes.orderBy('ordem').toArray(), []);
}

export function useMapaCartoes(cartoes: Cartao[] | undefined) {
  return useMemo(() => new Map((cartoes ?? []).map((c) => [c.id, c])), [cartoes]);
}
