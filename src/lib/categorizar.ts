import type { Categoria, Regra } from '../db/db';
import { normalizarTexto, regraParaLoja } from './regras';

/**
 * Palavras comuns em nomes de loja -> categoria inicial. Só valem quando nenhuma regra
 * do usuário serve. Comparadas por palavra inteira; a mais longa vence.
 * null = palavra que engana ("mercado pago" não é mercado): não sugere nada.
 */
const PALAVRAS: Array<[string | null, string]> = [
  [
    'comida',
    'ifd|padaria|panificadora|confeitaria|doceria|restaurante|rest|lanchonete|lanches|pizzaria|pizza|hamburgueria|burger|burguer|burger king|mcdonalds|mc donalds|subway|habibs|outback|churrascaria|espetinho|sushi|temakeria|acai|sorveteria|sorvetes|cafeteria|cafe|marmitaria|marmitex|pastelaria|salgados|almoco|jantar|lanche',
  ],
  ['bebida', 'bar|boteco|adega|cervejaria|choperia|bebidas|ze delivery|emporio da cerveja'],
  [
    'transporte',
    'posto|auto posto|combustivel|combustiveis|gasolina|etanol|estacionamento|estapar|pedagio|sem parar|conectcar|metro|metrorio|cptm|bilhete unico|onibus|viacao|rodoviaria|taxi|99app|99 app|99 pop|99 tecnologia|99 taxi|cabify|uber',
  ],
  ['mercado', 'mercado|supermercado|supermercados|hipermercado|minimercado|mercearia|hortifruti|sacolao|quitanda|acougue|atacadista|pao de acucar|sams club'],
  [
    'lazer',
    'cinema|cinemark|cinepolis|teatro|ingresso|ingressos|steam|playstation|xbox|nintendo|netflix|spotify|deezer|disney|globoplay|prime video|youtube premium|hbo',
  ],
  [
    'contas',
    'boleto|energia|enel|cpfl|cemig|copel|equatorial|sabesp|sanepar|copasa|saneamento|conta de luz|conta de agua|comgas|internet|telecom|claro|vivo|tim|condominio|aluguel|iptu|ipva|mensalidade',
  ],
  ['outros', 'farmacia|farmacias|drogaria|drogarias|drogasil|droga raia|pague menos|petshop|pet shop|mercado livre|mercadolivre|amazon|shopee|magalu|shein|aliexpress'],
  [null, 'mercado pago|mercadopago'],
];

const LISTA = PALAVRAS.flatMap(([categoria, textos]) => textos.split('|').map((texto) => ({ texto, categoria })));

export interface Sugestao {
  categoriaId: string;
  /** texto da regra ou palavra que decidiu */
  texto: string;
  origem: 'regra' | 'palavra';
}

/** Categoria para uma loja: primeiro as regras do usuário, depois as palavras comuns. */
export function sugerirCategoria(
  loja: string,
  regras: Array<Pick<Regra, 'texto' | 'categoriaId'>>,
  categorias: Array<Pick<Categoria, 'id' | 'nome'>>,
): Sugestao | undefined {
  const regra = regraParaLoja(loja, regras);
  if (regra) return { categoriaId: regra.categoriaId, texto: regra.texto, origem: 'regra' };
  const palavra = regraParaLoja(loja, LISTA);
  if (!palavra?.categoria) return undefined;
  const cat = categorias.find((c) => normalizarTexto(c.nome) === palavra.categoria);
  return cat && { categoriaId: cat.id, texto: palavra.texto, origem: 'palavra' };
}

/** "regra "ifood"" ou "palavra "padaria"", para explicar a escolha na tela. */
export function explicarSugestao(s: Pick<Sugestao, 'texto' | 'origem'>): string {
  return `${s.origem} "${s.texto}"`;
}
