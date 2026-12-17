import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';

export type Tom = 'normal' | 'aviso' | 'perigo';
interface Toast {
  id: number;
  texto: string;
  tom: Tom;
}

const Ctx = createContext<(texto: string, tom?: Tom) => void>(() => {});

export function ProvedorToast({ children }: { children: ReactNode }) {
  const [lista, setLista] = useState<Toast[]>([]);
  const proximo = useRef(1);

  const mostrar = useCallback((texto: string, tom: Tom = 'normal') => {
    const id = proximo.current++;
    setLista((l) => [...l.slice(-2), { id, texto, tom }]);
    setTimeout(() => setLista((l) => l.filter((t) => t.id !== id)), tom === 'normal' ? 2600 : 5200);
  }, []);

  return (
    <Ctx.Provider value={mostrar}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {lista.map((t) => (
          <div
            key={t.id}
            className="toast"
            data-tom={t.tom}
            onClick={() => setLista((l) => l.filter((x) => x.id !== t.id))}
          >
            {t.texto}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export function useToast() {
  return useContext(Ctx);
}
