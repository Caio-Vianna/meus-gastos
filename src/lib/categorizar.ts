import type { Categoria, Regra } from '../db/db';
import { normalizarTexto, regraParaLoja } from './regras';

/**
 * Palavras comuns em nomes de loja -> categoria inicial. Só valem quando nenhuma regra
 * do usuário serve. A palavra mais longa vence. Tudo local: nada é consultado fora do app.
 *
 * - "bar" casa só com a palavra inteira;
 * - "supermerc*" casa com o começo da palavra, porque os bancos cortam e juntam nomes
 *   ("SUPERMERC MODELO", "SUPERMERCADOSMODELO").
 * - null = palavra que engana ("mercado pago" não é mercado): não sugere nada.
 */
const PALAVRAS: Array<[string | null, string]> = [
  [
    'comida',
    `ifd|padaria*|panif*|confeitaria*|doceria*|docerias|rest|restaur*|lanch*|pizza*|pizz|hamburg*|burger*|burguer*|burger king|mcdonald*|mc donald*|bk brasil
    |subway|habibs|bobs|giraffas|spoleto|outback|madero|starbucks|dominos|kfc|popeyes|china in box|coco bambu|cacau show|kopenhagen|oakberry|rei do mate|ragazzo
    |churrasc*|espetinho*|espetaria|sushi*|temaker*|yakisoba|acai*|sorvet*|gelateria*|gelato*|cafe|cafes|cafeteria*|coffee|marmit*|pastel|pastelaria*|pasteis
    |salgados|salgadinho*|salgaderia*|salgadaria*|coxinha*|esfiha*|tapioca*|bistro|cantina*|quiosque*|kiosque*|self service|refeic*|refeitorio|gastronom*|galeteria|rotisser*|food|99food|99 food
    |aiqfome|delivery much|almoco|jantar|lanche`,
  ],
  [
    'bebida',
    'bar|bares|boteco*|botequim|adega*|cervej*|choper*|chopp*|bebida*|vinho|vinhos|vinhoteca*|vinicola*|pub|beer|drinks|ze delivery|emporio da cerveja',
  ],
  [
    'transporte',
    `posto|postos|posto*|auto posto|autoposto*|combustiv*|gasolina|etanol|shell box|estacionam*|estapar|parking|zona azul|pedagio*|sem parar|semparar|conectcar|veloe
    |taggy|metro|metrorio|cptm|bilhete unico|onibus|viacao|rodoviaria|buser|clickbus|blablacar|taxi*|99app*|99 app|99 pop|99pop|99 ride|99 99|99 tecnologia|99 taxi|99taxi*
    |cabify|uber|ubertrip|uberrides|uber trip|localiza rent*|latam`,
  ],
  [
    'mercado',
    `merc|mercado|mercado*|supermerc*|hipermerc*|minimerc*|mini mercado|mercear*|mercearia*|hortif*|sacolao|quitanda|acoug*|casa de carnes|frigorif*|atacad*
    |pao de acucar|sams club|carrefour*|assai*|tenda atacado|savegnago|jau serve|zaffari|angeloni|muffato|conveniencia*`,
  ],
  [
    'lazer',
    `cinema*|cinemark*|cinepolis|teatro|ingresso*|sympla|eventim|ticketmaster|ticket360|steam|steamgames*|steampowered|playstation|xbox|nintendo|riot games|epic games|twitch|netflix*|spotify*
    |deezer|disney*|globoplay|prime video|amazon prime|youtube*|hbo*|paramount*|crunchyroll|airbnb*|hotel|hoteis|pousada*|boliche|karaoke`,
  ],
  [
    'contas',
    `boleto|energia|enel|cpfl|cemig|copel|celesc|equatorial|energisa|neoenergia|sabesp|sanepar|copasa|cedae|saneamento|conta de luz|conta de agua|comgas|internet
    |telecom*|claro|vivo|tim|condomin*|aluguel|iptu|ipva|mensalidade|faculdade|anuidade|tarifa|iof|darf|financiamento|consorcio`,
  ],
  [
    'outros',
    `farm|farmac*|drog|drogar*|drogas*|droga raia|pague menos|petshop*|pet shop|petz|cobasi|mercado livre|mercadolivre*|amazon|amazonmkt*|amazonprime*|shopee*|magalu*|magazine luiza|shein*
    |aliexpress*|kabum|casas bahia|havan|renner|riachuelo|decathlon|centauro|leroy merlin|kalunga|papelaria*|livraria*|barbear*|barber*|cabeleir*|salao|otica*|clinica*
    |laboratorio*|hospital|odonto*|academia*|smartfit|smart fit|wellhub|lavander*`,
  ],
  [null, 'mercado pago|mercadopago*'],
];

interface Palavra {
  texto: string;
  prefixo: boolean;
  categoria: string | null;
}

const LISTA: Palavra[] = PALAVRAS.flatMap(([categoria, textos]) =>
  textos.split('|').map((bruto) => {
    const t = bruto.trim();
    return { texto: t.replace('*', ''), prefixo: t.endsWith('*'), categoria };
  }),
).sort((a, b) => b.texto.length - a.texto.length); // a mais longa é testada primeiro

function palavraComum(loja: string): Palavra | undefined {
  const alvo = ` ${normalizarTexto(loja)} `;
  return LISTA.find((p) => alvo.includes(p.prefixo ? ` ${p.texto}` : ` ${p.texto} `));
}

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
  if (pareceEntrada(loja)) return undefined;
  const palavra = palavraComum(loja);
  if (!palavra?.categoria) return undefined;
  const cat = categorias.find((c) => normalizarTexto(c.nome) === palavra.categoria);
  return cat && { categoriaId: cat.id, texto: palavra.texto, origem: 'palavra' };
}

/** `regra "ifood"` ou `palavra "padaria"`, para explicar a escolha na tela. */
export function explicarSugestao(s: Pick<Sugestao, 'texto' | 'origem'>): string {
  return `${s.origem} "${s.texto}"`;
}

const RE_ENTRADA =
  /\b(pix|transferencia|transf|ted|doc|deposito|pagamento|valor) recebid[ao]\b|\brecebid[ao] (pelo|por|via|de) pix\b|\brecebimento (de |via )?(pix|transferencia|ted)\b|\bvoce recebeu\b|\brecebeu (um )?pix\b/;

/** O texto diz que é dinheiro que entrou ("Pix recebido de..."): não é gasto, seja qual for o sinal. */
export function pareceEntrada(descricao: string): boolean {
  return RE_ENTRADA.test(normalizarTexto(descricao));
}
