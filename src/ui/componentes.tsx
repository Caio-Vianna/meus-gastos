import { corCss } from '../lib/cores';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import type { Cartao, Categoria, Gasto } from '../db/db';
import { formatarDia, formatarMes, mesAtualSP, somarMeses } from '../lib/dates';
import { digitosParaCentavos, formatarReais, formatarSemSimbolo } from '../lib/money';
import { precisaRevisar } from '../lib/resumo';
import { IconeAlerta, IconeDireita, IconeEsquerda, IconeInfo } from './icones';

// ---------- Troca de mês ----------

export function TrocaMes({ mes, onMudar }: { mes: string; onMudar: (m: string) => void }) {
  const atual = mesAtualSP();
  return (
    <div className="troca-mes">
      <button type="button" aria-label="Mês anterior" onClick={() => onMudar(somarMeses(mes, -1))}>
        <IconeEsquerda />
      </button>
      <button
        type="button"
        className="rotulo"
        onClick={() => onMudar(atual)}
        aria-label={mes === atual ? `${formatarMes(mes)}, mês atual` : `${formatarMes(mes)}. Toque para voltar ao mês atual`}
      >
        {formatarMes(mes)}
      </button>
      <button
        type="button"
        aria-label="Próximo mês"
        disabled={mes >= atual}
        onClick={() => onMudar(somarMeses(mes, 1))}
      >
        <IconeDireita />
      </button>
    </div>
  );
}

// ---------- Folha (diálogo que sobe de baixo) ----------

export function Folha({
  titulo,
  aberta,
  onFechar,
  children,
}: {
  titulo: string;
  aberta: boolean;
  onFechar: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const idTitulo = useId();
  useEffect(() => {
    if (!aberta) return;
    const anterior = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && onFechar();
    document.addEventListener('keydown', tecla);
    return () => {
      document.removeEventListener('keydown', tecla);
      anterior?.focus?.();
    };
  }, [aberta, onFechar]);
  if (!aberta) return null;
  return (
    <div className="veu" onClick={(e) => e.target === e.currentTarget && onFechar()}>
      <div className="folha" role="dialog" aria-modal="true" aria-labelledby={idTitulo} ref={ref} tabIndex={-1}>
        <h2 id={idTitulo}>{titulo}</h2>
        {children}
      </div>
    </div>
  );
}

export function Confirmar({
  aberta,
  titulo,
  texto,
  rotuloConfirmar,
  perigo,
  onConfirmar,
  onCancelar,
}: {
  aberta: boolean;
  titulo: string;
  texto: ReactNode;
  rotuloConfirmar: string;
  perigo?: boolean;
  onConfirmar: () => void;
  onCancelar: () => void;
}) {
  return (
    <Folha titulo={titulo} aberta={aberta} onFechar={onCancelar}>
      <div>{texto}</div>
      <div className="botoes">
        <button type="button" className="btn" onClick={onCancelar}>
          Cancelar
        </button>
        <button type="button" className={`btn ${perigo ? 'btn-perigo' : 'btn-primario'}`} onClick={onConfirmar}>
          {rotuloConfirmar}
        </button>
      </div>
    </Folha>
  );
}

// ---------- Aviso ----------

export function Aviso({ tom = 'aviso', children }: { tom?: 'aviso' | 'perigo' | 'info'; children: ReactNode }) {
  return (
    <div className="aviso" data-tom={tom} role={tom === 'info' ? undefined : 'alert'}>
      {tom === 'info' ? <IconeInfo /> : <IconeAlerta />}
      <div>{children}</div>
    </div>
  );
}

// ---------- Campo de valor (teclado numérico, estilo maquininha) ----------

export function CampoValor({
  centavos,
  onMudar,
  autoFocus,
  rotulo = 'Valor',
}: {
  centavos: number;
  onMudar: (c: number) => void;
  autoFocus?: boolean;
  rotulo?: string;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="sr">
        {rotulo} em reais
      </label>
      <div className="valor-grande">
        <span className="moeda" aria-hidden="true">
          R$
        </span>
        <input
          id={id}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="off"
          enterKeyHint="next"
          autoFocus={autoFocus}
          data-zero={centavos === 0}
          value={formatarSemSimbolo(centavos)}
          onChange={(e) => onMudar(digitosParaCentavos(e.target.value))}
          onFocus={(e) => {
            const el = e.target;
            requestAnimationFrame(() => el.setSelectionRange(el.value.length, el.value.length));
          }}
          size={Math.max(4, formatarSemSimbolo(centavos).length)}
        />
      </div>
      <div className="sublinha-valor" />
    </div>
  );
}

// ---------- Escolha de categoria ----------

export function ChipsCategorias({
  categorias,
  selecionada,
  onEscolher,
  permitirNenhuma,
}: {
  categorias: Categoria[];
  selecionada: string | null;
  onEscolher: (id: string | null) => void;
  permitirNenhuma?: boolean;
}) {
  return (
    <div className="chips" role="group" aria-label="Categoria">
      {categorias.map((c) => (
        <button
          key={c.id}
          type="button"
          className="chip"
          aria-pressed={selecionada === c.id}
          onClick={() => onEscolher(selecionada === c.id && permitirNenhuma ? null : c.id)}
        >
          <span className="ponto" style={{ background: corCss(c.cor) }} />
          {c.nome}
        </button>
      ))}
    </div>
  );
}

// ---------- Gastos em lista ----------

export function LinhaGasto({
  gasto,
  categoria,
  cartao,
  onAbrir,
  mostrarData,
}: {
  gasto: Gasto;
  categoria?: Categoria;
  cartao?: Cartao;
  onAbrir: () => void;
  mostrarData?: boolean;
}) {
  return (
    <button type="button" className="item" onClick={onAbrir}>
      <span className="ponto" style={{ background: corCss(categoria?.cor) }} />
      <span className="meio">
        <span className="titulo" style={{ display: 'block' }}>
          {gasto.descricao || 'Sem descrição'}
        </span>
        <span className="sub">
          {categoria?.nome ?? 'Sem categoria'}
          {cartao && <> · {cartao.apelido}</>}
          {mostrarData && <> · {formatarDia(gasto.data)}</>}
          {precisaRevisar(gasto) && <span className="marca-revisar">· revisar</span>}
        </span>
      </span>
      <span className="valor">{formatarReais(gasto.valorCentavos)}</span>
    </button>
  );
}

export function ListaPorDia({
  gastos,
  categorias,
  cartoes,
  onAbrir,
}: {
  gastos: Gasto[];
  categorias: Map<string, Categoria>;
  cartoes?: Map<string, Cartao>;
  onAbrir: (g: Gasto) => void;
}) {
  const grupos: Array<{ data: string; itens: Gasto[]; total: number }> = [];
  for (const g of gastos) {
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo.data === g.data) {
      ultimo.itens.push(g);
      ultimo.total += g.valorCentavos;
    } else grupos.push({ data: g.data, itens: [g], total: g.valorCentavos });
  }
  return (
    <div>
      {grupos.map((grupo) => (
        <section key={grupo.data} aria-label={formatarDia(grupo.data)}>
          <div className="dia">
            <span>{formatarDia(grupo.data)}</span>
            <span className="num">{formatarReais(grupo.total)}</span>
          </div>
          <ul className="lista cartao">
            {grupo.itens.map((g) => (
              <li key={g.id}>
                <LinhaGasto
                  gasto={g}
                  categoria={g.categoriaId ? categorias.get(g.categoriaId) : undefined}
                  cartao={g.cartaoId ? cartoes?.get(g.cartaoId) : undefined}
                  onAbrir={() => onAbrir(g)}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
