import { useEffect, useState } from 'react';

// Rotas pelo "#" da URL: funcionam offline e em qualquer subpasta (GitHub Pages).
export type NomeRota = 'inicio' | 'adicionar' | 'gastos' | 'grafico' | 'revisar' | 'ajustes' | 'gasto';

export interface Rota {
  nome: NomeRota;
  param?: string;
}

const VALIDAS: NomeRota[] = ['inicio', 'adicionar', 'gastos', 'grafico', 'revisar', 'ajustes', 'gasto'];

export function lerRota(hash: string): Rota {
  const [nome, param] = hash.replace(/^#\/?/, '').split('/');
  if (VALIDAS.includes(nome as NomeRota)) return { nome: nome as NomeRota, param: param ? decodeURIComponent(param) : undefined };
  return { nome: 'inicio' };
}

export function ir(nome: NomeRota, param?: string) {
  location.hash = `#/${nome}${param ? `/${encodeURIComponent(param)}` : ''}`;
}

export function voltar(padrao: NomeRota = 'inicio') {
  if (history.length > 1) history.back();
  else ir(padrao);
}

export function useRota(): Rota {
  const [rota, setRota] = useState(() => lerRota(location.hash));
  useEffect(() => {
    const ao = () => {
      setRota(lerRota(location.hash));
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', ao);
    return () => window.removeEventListener('hashchange', ao);
  }, []);
  return rota;
}
