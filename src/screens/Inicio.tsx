import { corCss } from '../lib/cores';
import { useMemo, useState } from 'react';
import { dataSP, diasEntre, formatarData, formatarMes, mesAtualSP, nomeDoMes } from '../lib/dates';
import { alertasDoMes, nivelDoLimite, textoDoAlerta } from '../lib/limites';
import { formatarReais, formatarSemSimbolo, porcentagem } from '../lib/money';
import { ordenarRecentes, resumirMes } from '../lib/resumo';
import { Aviso, LinhaGasto, TrocaMes } from '../ui/componentes';
import { useAjuste, useCategorias, useContagemRevisar, useGastosDoMes, useMapaCategorias } from '../ui/dados';
import { exportarBackup } from '../ui/exportar';
import { ir } from '../ui/rota';
import { PorCartao } from './PorCartao';
import { useToast } from '../ui/toast';

export function Inicio({ mes, setMes }: { mes: string; setMes: (m: string) => void }) {
  const gastos = useGastosDoMes(mes);
  const categorias = useCategorias();
  const mapa = useMapaCategorias(categorias);
  const limiteGeral = useAjuste<number | null>('limiteGeralCentavos', null);
  const ultimoBackup = useAjuste<string | null>('ultimoBackupEm', null);
  const primeiroUso = useAjuste<string | null>('primeiroUsoEm', null);
  const paraRevisar = useContagemRevisar();
  const toast = useToast();
  const [exportando, setExportando] = useState(false);

  const resumo = useMemo(() => resumirMes(gastos ?? [], categorias ?? []), [gastos, categorias]);
  const alertas = useMemo(
    () => alertasDoMes(gastos ?? [], categorias ?? [], limiteGeral ?? null),
    [gastos, categorias, limiteGeral],
  );
  const recentes = useMemo(() => ordenarRecentes(gastos ?? []).slice(0, 5), [gastos]);

  if (!gastos || !categorias) return null;

  const mesAtual = mes === mesAtualSP();
  const diasSemBackup = ultimoBackup ? diasEntre(ultimoBackup) : primeiroUso ? diasEntre(primeiroUso) : 0;
  const lembrarBackup = diasSemBackup >= 30;
  const nivelGeral = nivelDoLimite(resumo.totalCentavos, limiteGeral ?? null);

  async function fazerBackup() {
    setExportando(true);
    try {
      if (await exportarBackup()) toast('Backup salvo');
    } finally {
      setExportando(false);
    }
  }

  return (
    <div className="tela">
      <TrocaMes mes={mes} onMudar={setMes} />

      {lembrarBackup && (
        <Aviso tom="info">
          <p>
            {ultimoBackup
              ? `Seu último backup foi em ${formatarData(dataSP(new Date(ultimoBackup)))}, há ${diasSemBackup} dias.`
              : 'Você ainda não fez nenhum backup.'}{' '}
            Se o iPhone apagar os dados do app, só o backup traz eles de volta.
          </p>
          <div className="acoes">
            <button type="button" className="btn btn-pequeno btn-primario" disabled={exportando} onClick={fazerBackup}>
              Fazer backup agora
            </button>
          </div>
        </Aviso>
      )}

      {alertas.map((a) => (
        <Aviso key={a.chave} tom={a.nivel === 'estourou' ? 'perigo' : 'aviso'}>
          <p>
            <strong>{textoDoAlerta(a)}</strong> {formatarReais(a.gastoCentavos)} de {formatarReais(a.limiteCentavos)}.
          </p>
        </Aviso>
      ))}

      <div className="cupom-sombra">
        <section className="cupom" aria-label={`Resumo de ${formatarMes(mes)}`}>
          <div className="cupom-topo">
            <span>Gastos de {nomeDoMes(mes)}</span>
            <span>{mes.slice(0, 4)}</span>
          </div>
          <div className="cupom-total" aria-label={`Total: ${formatarReais(resumo.totalCentavos)}`}>
            <span className="moeda">R$</span>
            {formatarSemSimbolo(resumo.totalCentavos)}
          </div>
          <div className="cupom-sub">
            {resumo.quantidade === 0
              ? 'Nenhum gasto lançado'
              : `${resumo.quantidade} ${resumo.quantidade === 1 ? 'gasto' : 'gastos'}`}
            {limiteGeral ? ` · limite ${formatarReais(limiteGeral)}` : ''}
          </div>
          {limiteGeral ? (
            <div className="trilho" data-nivel={nivelGeral} aria-hidden="true">
              <span style={{ width: `${Math.min(100, porcentagem(resumo.totalCentavos, limiteGeral))}%` }} />
            </div>
          ) : null}

          {resumo.linhas.length > 0 && (
            <>
              <hr className="picote" />
              <ul className="cupom-linhas">
                {resumo.linhas.map((l) => {
                  const lim = l.categoria?.limiteCentavos ?? null;
                  const nivel = nivelDoLimite(l.totalCentavos, lim);
                  const pct = lim ? porcentagem(l.totalCentavos, lim) : 0;
                  return (
                    <li key={l.categoria?.id ?? 'sem'}>
                      <div className="cupom-linha">
                        <span className="nome">
                          <span className="ponto" style={{ background: corCss(l.categoria?.cor) }} />
                          {l.categoria?.nome ?? 'Sem categoria'}
                        </span>
                        <span className="pontos" />
                        <span className="valor">{formatarReais(l.totalCentavos)}</span>
                      </div>
                      {lim ? (
                        <>
                          <div className="trilho" data-nivel={nivel} aria-hidden="true">
                            <span style={{ width: `${Math.min(100, pct)}%` }} />
                          </div>
                          <div className="cupom-limite" data-nivel={nivel}>
                            <span>
                              {pct}% de {formatarReais(lim)}
                            </span>
                            <span>
                              {lim > l.totalCentavos
                                ? `sobram ${formatarReais(lim - l.totalCentavos)}`
                                : `passou ${formatarReais(l.totalCentavos - lim)}`}
                            </span>
                          </div>
                        </>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </section>
      </div>

      <PorCartao mes={mes} gastosDoMes={gastos} />

      {!!paraRevisar && (
        <button type="button" className="btn btn-bloco" onClick={() => ir('revisar')}>
          {paraRevisar} {paraRevisar === 1 ? 'item para revisar' : 'itens para revisar'}
        </button>
      )}

      <h2 className="secao-titulo">
        <span>Últimos gastos</span>
        {gastos.length > 5 && (
          <button type="button" className="link" onClick={() => ir('gastos')}>
            Ver todos
          </button>
        )}
      </h2>
      {recentes.length === 0 ? (
        <div className="cartao vazio">
          <strong>Nenhum gasto em {nomeDoMes(mes)}.</strong>
          {mesAtual ? 'Toque no + para lançar o primeiro.' : 'Use as setas para ver outro mês.'}
        </div>
      ) : (
        <ul className="lista cartao">
          {recentes.map((g) => (
            <li key={g.id}>
              <LinhaGasto
                gasto={g}
                categoria={g.categoriaId ? mapa.get(g.categoriaId) : undefined}
                onAbrir={() => ir('gasto', g.id)}
                mostrarData
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
