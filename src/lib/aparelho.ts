// Coisas que dependem do navegador/aparelho: tema, armazenamento persistente, arquivos.

export type Tema = 'auto' | 'claro' | 'escuro';

export function lerTema(): Tema {
  const t = localStorage.getItem('tema');
  return t === 'claro' || t === 'escuro' ? t : 'auto';
}

export function aplicarTema(t: Tema) {
  if (t === 'auto') {
    delete document.documentElement.dataset.tema;
    localStorage.removeItem('tema');
  } else {
    document.documentElement.dataset.tema = t;
    localStorage.setItem('tema', t);
  }
}

export type EstadoArmazenamento = 'persistente' | 'nao-garantido' | 'indisponivel';

/** Pede ao navegador para não apagar os dados quando faltar espaço. */
export async function pedirPersistencia(): Promise<EstadoArmazenamento> {
  if (!navigator.storage?.persist) return 'indisponivel';
  try {
    if (await navigator.storage.persisted()) return 'persistente';
    return (await navigator.storage.persist()) ? 'persistente' : 'nao-garantido';
  } catch {
    return 'indisponivel';
  }
}

export type ResultadoArquivo = 'compartilhado' | 'baixado' | 'cancelado';

/**
 * No iPhone abre a folha de compartilhar ("Salvar em Arquivos");
 * no computador baixa o arquivo direto.
 */
export async function salvarArquivo(nome: string, conteudo: string, tipo = 'application/json'): Promise<ResultadoArquivo> {
  const arquivo = new File([conteudo], nome, { type: tipo });
  const toque = window.matchMedia?.('(pointer: coarse)').matches;
  if (toque && navigator.canShare?.({ files: [arquivo] })) {
    try {
      await navigator.share({ files: [arquivo], title: nome });
      return 'compartilhado';
    } catch (e) {
      if ((e as DOMException)?.name === 'AbortError') return 'cancelado';
      // se o compartilhamento falhar por outro motivo, tenta baixar
    }
  }
  const url = URL.createObjectURL(arquivo);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'baixado';
}
