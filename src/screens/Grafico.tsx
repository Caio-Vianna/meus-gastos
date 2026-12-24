import { useCallback, useMemo, useState, type PointerEvent } from 'react';
import type { Gasto } from '../db/db';
import { corCss } from '../lib/cores';
import { nomeDoMes } from '../lib/dates';
import { caminhoFatia, chaveDaLinha, montarFatias, rotuloPorcentagem, type Fatia } from '../lib/fatias';
import { formatarReais } from '../lib/money';
import { resumirMes } from '../lib/resumo';
import { TrocaMes } from '../ui/componentes';
import { useCartoes, useCategorias, useGastosDoMes } from '../ui/dados';
import { nomeCartao, passaFiltroCartao } from '../lib/cartoes';
import { ir } from '../ui/rota';
import { LinhaMeses } from './LinhaMeses';

const TAM = 240;
const R_EXT = 116;
const R_INT = 74;

export function Grafico({ mes, setMes }: { mes: string; setMes: (m: string) => void }) {
  const gastos = useGastosDoMes(mes);
  const categorias = useCategorias();
  const [selecionada, setSelecionada] = useState<string | null>(null);
  const [sobMouse, setSobMouse] = useState<string | null>(null);

  const cartoes = useCartoes();
  const [filtroCartao, setFiltroCartao] = useState('');
  // pizza do mês ou linha dos últimos 12 meses
  const [visao, setVisao] = useState<'mes' | 'linha'>('mes');
  const passaCartao = useCallback((g: Gasto) => passaFiltroCartao(g, filtroCartao), [filtroCartao]);
  const doFiltro = useMemo(() => (gastos ?? []).filter(passaCartao), [gastos, passaCartao]);
  const resumo = useMemo(() => resumirMes(doFiltro, categorias ?? []), [doFiltro, categorias]);
  const fatias = useMemo(() => montarFatias(resumo.linhas), [resumo]);
  const ranking = useMemo(() => resumo.linhas.filter((l) => l.totalCentavos > 0), [resumo]);

  if (!gastos || !categorias) return null;

  const total = resumo.totalCentavos;
  const maior = ranking[0]?.totalCentavos ?? 0;
  const ativa = sobMouse ?? selecionada;
  const linhaAtiva = ranking.find((l) => chaveDaLinha(l) === ativa);
  const fatiaAtiva = fatias.find((f) => f.chave === ativa);
  const destaca = (f: Fatia) => !ativa || f.chave === ativa || !!f.agrupa?.includes(ativa);

  const alternar = (chave: string) => setSelecionada((s) => (s === chave ? null : chave));
  const mouse = (chave: string | null) => (e: PointerEvent) => {
    if (e.pointerType === 'mouse') setSobMouse(chave);
  };

  const descricao = fatias.map((f) => `${f.nome} ${rotuloPorcentagem(f.fracao)}`).join(', ');
  // o que aparece no meio da rosca
  const centro = linhaAtiva
    ? { titulo: linhaAtiva.categoria?.nome ?? 'Sem categoria', valor: linhaAtiva.totalCentavos, pct: linhaAtiva.totalCentavos / total }
    : fatiaAtiva
      ? { titulo: fatiaAtiva.nome, valor: fatiaAtiva.totalCentavos, pct: fatiaAtiva.fracao }
      : null;

  return (
    <div className="tela">
      <div className="cabecalho">
        <h1>{visao === 'mes' ? 'Para onde foi' : 'Mês a mês'}</h1>
      </div>
      <div className="segmentos" role="group" aria-label="Tipo de gráfico">
        <button type="button" aria-pressed={visao === 'mes'} onClick={() => setVisao('mes')}>
          Por mês
        </button>
        <button type="button" aria-pressed={visao === 'linha'} onClick={() => setVisao('linha')}>
          12 meses
        </button>
      </div>
      {visao === 'mes' && (
        <TrocaMes
          mes={mes}
          onMudar={(m) => {
            setMes(m);
            setSelecionada(null);
          }}
        />
      )}

      {cartoes && cartoes.length > 0 && (
        <label className="campo">
          <span className="sr">Filtrar por cartão</span>
          <select
            className="entrada"
            value={filtroCartao}
            onChange={(e) => {
              setFiltroCartao(e.target.value);
              setSelecionada(null);
            }}
          >
            <option value="">Todos os cartões e contas</option>
            {cartoes.map((c) => (
              <option key={c.id} value={c.id}>
                {nomeCartao(c)}
              </option>
            ))}
            <option value="confirmar">Cartão a confirmar</option>
            <option value="sem">Sem cartão</option>
          </select>
        </label>
      )}

      {visao === 'linha' ? (
        <LinhaMeses
          categorias={categorias}
          passaCartao={passaCartao}
          onAbrirMes={(m) => {
            setMes(m);
            setSelecionada(null);
            setVisao('mes');
            window.scrollTo(0, 0);
          }}
        />
      ) : fatias.length === 0 ? (
        <div className="cartao vazio">
          <strong>Nenhum gasto em {nomeDoMes(mes)}.</strong>
          Quando você lançar gastos, a pizza mostra a fatia de cada categoria.
        </div>
      ) : (
        <>
          <div className="cartao cartao-pad">
            <div className="pizza-caixa">
              <svg
                viewBox={`0 0 ${TAM} ${TAM}`}
                role="img"
                aria-label={`Gastos de ${nomeDoMes(mes)} por categoria: ${descricao}`}
                onPointerLeave={mouse(null)}
              >
                <defs>
                  <pattern id="listras-demais" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                    <rect width="6" height="6" style={{ fill: 'var(--sem-cat)' }} />
                    <rect width="2.5" height="6" style={{ fill: 'var(--cat-cinza)' }} />
                  </pattern>
                </defs>
                {fatias.map((f) => (
                  <path
                    key={f.chave}
                    className="fatia"
                    d={caminhoFatia(TAM / 2, TAM / 2, R_EXT, R_INT, f.inicio, f.fim)}
                    style={{
                      fill: f.chave === 'demais' ? 'url(#listras-demais)' : corCss(f.cor),
                      opacity: destaca(f) ? 1 : 0.28,
                      // anel inteiro (uma categoria só): sem a linha de separação entre as metades
                      ...(f.fracao >= 0.9999 ? { stroke: 'none' } : {}),
                    }}
                    onClick={() => alternar(f.chave)}
                    onPointerEnter={mouse(f.chave)}
                  />
                ))}
              </svg>
              <div className="pizza-centro" aria-live="polite">
                {centro ? (
                  <>
                    <span className="pizza-rotulo">{centro.titulo}</span>
                    <span className="pizza-valor num">{formatarReais(centro.valor)}</span>
                    <span className="pizza-rotulo">{rotuloPorcentagem(centro.pct)} do mês</span>
                  </>
                ) : (
                  <>
                    <span className="pizza-rotulo">Total de {nomeDoMes(mes)}</span>
                    <span className="pizza-valor num">{formatarReais(total)}</span>
                    <span className="pizza-rotulo">
                      {ranking.length} {ranking.length === 1 ? 'categoria' : 'categorias'}
                    </span>
                  </>
                )}
              </div>
            </div>
            <p className="dica" style={{ textAlign: 'center', marginTop: 12 }}>
              {selecionada ? 'Toque de novo para ver o mês todo.' : 'Toque numa fatia ou numa linha para ver o valor.'}
            </p>
          </div>

          <h2 className="secao-titulo">
            <span>Do maior para o menor</span>
          </h2>
          <ul className="lista cartao">
            {ranking.map((l) => {
              const chave = chaveDaLinha(l);
              const marcada = selecionada === chave;
              return (
                <li key={chave}>
                  <button
                    type="button"
                    className="item ranking"
                    aria-pressed={marcada}
                    onClick={() => alternar(chave)}
                    onPointerEnter={mouse(chave)}
                    onPointerLeave={mouse(null)}
                    style={{ opacity: ativa && ativa !== chave ? 0.55 : 1 }}
                  >
                    <span className="ponto" style={{ background: corCss(l.categoria?.cor) }} />
                    <span className="meio">
                      <span className="ranking-linha">
                        <span className="titulo">{l.categoria?.nome ?? 'Sem categoria'}</span>
                        <span className="valor">{formatarReais(l.totalCentavos)}</span>
                      </span>
                      <span className="ranking-linha">
                        <span className="trilho" aria-hidden="true">
                          <span style={{ width: `${(l.totalCentavos / maior) * 100}%`, background: corCss(l.categoria?.cor) }} />
                        </span>
                        <span className="pct num">{rotuloPorcentagem(l.totalCentavos / total)}</span>
                      </span>
                    </span>
                  </button>
                  {marcada && (
                    <button type="button" className="link ver-gastos" onClick={() => ir('gastos', `cat:${chave}`)}>
                      {l.quantidade === 1 ? 'Ver o gasto' : `Ver os ${l.quantidade} gastos`} de {l.categoria?.nome ?? 'sem categoria'} →
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
