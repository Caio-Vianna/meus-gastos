import { CORES } from '../db/db';

/**
 * Cor de uma categoria pronta para CSS. As cores da paleta viram variáveis
 * (--cat-1 ... --cat-8, --cat-cinza) para o modo escuro usar seus próprios tons;
 * qualquer outra cor passa direto.
 */
export function corCss(cor: string | null | undefined): string {
  if (!cor) return 'var(--sem-cat)';
  const i = (CORES as readonly string[]).indexOf(cor.toLowerCase());
  if (i === CORES.length - 1) return 'var(--cat-cinza)';
  if (i >= 0) return `var(--cat-${i + 1})`;
  return cor;
}
