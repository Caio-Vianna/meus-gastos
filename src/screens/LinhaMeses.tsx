import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { db, type Categoria, type Gasto } from '../db/db';
import { abreviarMes, formatarMes, limitesDoMes, mesAtualSP, nomeDoMes, somarMeses } from '../lib/dates';
import { formatarReais } from '../lib/money';
import { MESES_DA_LINHA, marcasDoEixo, montarSerie, resumirSerie, rotuloDoEixo } from '../lib/serie';
import { IconeDireita } from '../ui/icones';

const LARG = 340;
const ALT = 200;
// à esquerda cabem os valores do eixo, fora do caminho da linha
const MARGEM = { topo: 14, dir: 12, base: 24, esq: 70 };

/** Linha dos últimos 12 meses: o total ou uma categoria. O mês em andamento fica pontilhado. */
export function LinhaMeses({
  categorias,
  passaCartao,
  onAbrirMes,
}: {
  categorias: Categoria[];
  passaCartao: (g: Gasto) => boolean;
  onAbrirMes: (mes: string) => void;
}) {
  const mesAtual = mesAtualSP();
  const [categoria, setCategoria] = useState('');
  const [escolhido, setEscolhido] = useState<string | null>(null);
  const gastos = useLiveQuery(() => {
    const [ini] = limitesDoMes(somarMeses(mesAtual, 1 - MESES_DA_LINHA));
    const [, fim] = limitesDoMes(mesAtual);
    return db.gastos.where('data').between(ini, fim, true, true).toArray();
  }, [mesAtual]);

  const pontos = useMemo(
    () =>
      montarSerie(
        gastos ?? [],
        mesAtual,
        (g) => passaCartao(g) && (!categoria || (categoria === 'sem' ? g.categoriaId === null : g.categoriaId === categoria)),
      ),
    [gastos, mesAtual, categoria, passaCartao],
  );
  if (!gastos) return null;

  const comDados = pontos.filter((p) => p.totalCentavos !== null);
  if (!comDados.length)
    return (
      <div className="cartao vazio">
        <strong>Nenhum gasto nos últimos 12 meses.</strong>
        Lance gastos ou importe extratos para ver a linha.
      </div>
    );

  const resumo = resumirSerie(pontos);
  const marcas = marcasDoEixo(Math.max(...comDados.map((p) => p.totalCentavos!)));
  const topo = marcas[marcas.length - 1];
  const passoX = (LARG - MARGEM.esq - MARGEM.dir) / (MESES_DA_LINHA - 1);
  const x = (i: number) => MARGEM.esq + i * passoX;
  const y = (v: number) => ALT - MARGEM.base - (v / topo) * (ALT - MARGEM.topo - MARGEM.base);
  const sel = comDados.find((p) => p.mes === escolhido) ?? comDados[comDados.length - 1];
  const iSel = pontos.indexOf(sel);
  const nome = categoria ? (categorias.find((c) => c.id === categoria)?.nome ?? 'Sem categoria') : 'Total de gastos';

  return (
    <>
      <label className="campo">
        <span className="sr">Mostrar na linha</span>
        <select className="entrada" value={categoria} onChange={(e) => setCategoria(e.target.value)}>
          <option value="">Total de gastos</option>
          {categorias.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nome}
            </option>
          ))}
          <option value="sem">Sem categoria</option>
        </select>
      </label>

      <div className="cartao cartao-pad">
        <div className="serie-numeros">
          <div>
            <span className="dica">Média por mês</span>
            <strong className="num">{resumo.mediaCentavos === null ? '—' : formatarReais(resumo.mediaCentavos)}</strong>
          </div>
          <div>
            <span className="dica">Mês mais caro</span>
            <strong className="num">{resumo.maisCaro ? formatarReais(resumo.maisCaro.totalCentavos) : '—'}</strong>
            {resumo.maisCaro && <span className="dica">{formatarMes(resumo.maisCaro.mes)}</span>}
          </div>
        </div>

        <svg
          className="serie"
          viewBox={`0 0 ${LARG} ${ALT}`}
          role="img"
          aria-label={`${nome} por mês: ${comDados.map((p) => `${formatarMes(p.mes)} ${formatarReais(p.totalCentavos!)}${p.atual ? ' até agora' : ''}`).join(', ')}`}
        >
          {marcas.map((m) => (
            <g key={m}>
              <line className="serie-grade" x1={MARGEM.esq - 8} x2={LARG - MARGEM.dir} y1={y(m)} y2={y(m)} />
              <text className="serie-texto" textAnchor="end" x={MARGEM.esq - 14} y={y(m) + 4}>
                {rotuloDoEixo(m)}
              </text>
            </g>
          ))}
          <line className="serie-guia" x1={x(iSel)} x2={x(iSel)} y1={MARGEM.topo} y2={y(0)} />
          {pontos.slice(1).map((p, i) => {
            const ant = pontos[i];
            if (p.totalCentavos === null || ant.totalCentavos === null) return null; // mês sem dados: a linha para
            return (
              <line
                key={p.mes}
                className="serie-linha"
                x1={x(i)}
                y1={y(ant.totalCentavos)}
                x2={x(i + 1)}
                y2={y(p.totalCentavos)}
                strokeDasharray={p.atual ? '1 6' : undefined}
              />
            );
          })}
          {pontos.map(
            (p, i) =>
              p.totalCentavos !== null && (
                <circle key={p.mes} className="serie-ponto" data-atual={p.atual || undefined} cx={x(i)} cy={y(p.totalCentavos)} r={p === sel ? 6 : 4} />
              ),
          )}
          {pontos.map((p, i) => (
            <g key={p.mes}>
              {/* um rótulo sim, outro não, para caber no celular; o mês atual sempre aparece */}
              {(MESES_DA_LINHA - 1 - i) % 2 === 0 && (
                <text className="serie-texto" textAnchor={i === MESES_DA_LINHA - 1 ? 'end' : 'middle'} x={i === MESES_DA_LINHA - 1 ? LARG - 2 : x(i)} y={ALT - 6}>
                  {abreviarMes(p.mes)}
                </text>
              )}
              {p.totalCentavos !== null && (
                <rect className="serie-toque" x={x(i) - passoX / 2} y={0} width={passoX} height={ALT} onClick={() => setEscolhido(p.mes)} />
              )}
            </g>
          ))}
        </svg>

        <div className="serie-escolhido" aria-live="polite">
          <span>
            <span className="dica">
              {formatarMes(sel.mes)}
              {sel.atual ? ', até agora' : ''}
            </span>
            <strong className="num">{formatarReais(sel.totalCentavos!)}</strong>
          </span>
          <button type="button" className="btn btn-pequeno" onClick={() => onAbrirMes(sel.mes)}>
            Ver a pizza de {nomeDoMes(sel.mes)}
          </button>
        </div>
      </div>

      <p className="dica" style={{ paddingLeft: 4 }}>
        {resumo.mesesFechados === 0
          ? 'Só há gastos no mês atual, que ainda está em andamento. Para formar a linha, importe extratos dos meses anteriores.'
          : 'O ponto vazado é o mês atual, ainda em andamento. Ele não entra na média nem no mês mais caro. Meses sem gastos no app ficam em branco.'}
      </p>

      <h2 className="secao-titulo">
        <span>Valor de cada mês</span>
      </h2>
      <ul className="lista cartao">
        {[...comDados].reverse().map((p) => (
          <li key={p.mes}>
            <button type="button" className="linha-ajuste" onClick={() => onAbrirMes(p.mes)} aria-label={`${formatarMes(p.mes)}, ${formatarReais(p.totalCentavos!)}. Ver a pizza`}>
              <span className="meio">
                {formatarMes(p.mes)}
                {p.atual && <span className="dica"> até agora</span>}
              </span>
              <span className="num" style={{ fontWeight: 600 }}>
                {formatarReais(p.totalCentavos!)}
              </span>
              <IconeDireita className="seta" />
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
