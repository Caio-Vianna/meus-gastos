import { useRef, useState } from 'react';
import { aplicarImportacao, prepararImportacao, resumirPlano, type PlanoImportacao } from '../db/importacao';
import { formatarData, mesDe } from '../lib/dates';
import { TEXTO_IGNORADO, type MotivoIgnorado } from '../lib/gastosTxt';
import { formatarReais } from '../lib/money';
import { Folha } from '../ui/componentes';
import { useCartoes, useCategorias, useMapaCartoes, useMapaCategorias } from '../ui/dados';
import { nomeCartao } from '../lib/cartoes';
import { ir } from '../ui/rota';
import { useToast } from '../ui/toast';

const LIMITE_ARQUIVO = 10 * 1024 * 1024;

/** Botão "Importar gastos.txt" + resumo antes de salvar. */
export function ImportarTxt({ setMes }: { setMes: (m: string) => void }) {
  const entrada = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const categorias = useCategorias();
  const mapa = useMapaCategorias(categorias);
  const cartoes = useCartoes();
  const mapaCartoes = useMapaCartoes(cartoes);
  const [lendo, setLendo] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [plano, setPlano] = useState<PlanoImportacao | null>(null);
  const [erro, setErro] = useState('');
  const [detalhe, setDetalhe] = useState(false);

  async function escolher(arquivo: File | undefined) {
    if (entrada.current) entrada.current.value = '';
    if (!arquivo) return;
    setErro('');
    if (arquivo.size > LIMITE_ARQUIVO) return setErro('O arquivo passa de 10 MB. Confira se escolheu o gastos.txt certo.');
    setLendo(true);
    try {
      const p = await prepararImportacao(await arquivo.text());
      if (p.totalRegistros === 0) setErro('Nenhum registro encontrado. O arquivo precisa ter blocos começando com ###.');
      else {
        setDetalhe(false);
        setPlano(p);
      }
    } catch (e) {
      setErro(`Não foi possível ler o arquivo: ${(e as Error).message}`);
    } finally {
      setLendo(false);
    }
  }

  async function salvar() {
    if (!plano) return;
    setSalvando(true);
    try {
      const r = await aplicarImportacao(plano);
      const partes = [
        r.gastos && `${r.gastos} ${r.gastos === 1 ? 'gasto salvo' : 'gastos salvos'}`,
        r.estornos && `${r.estornos} ${r.estornos === 1 ? 'estorno abatido' : 'estornos abatidos'}`,
        r.pendencias && `${r.pendencias} para revisar`,
      ].filter(Boolean);
      toast(partes.length ? partes.join(', ') : 'Nada novo para salvar');
      const temRevisar = resumirPlano(plano).revisar > 0;
      // mostra o que entrou: abre o mês do gasto mais recente do arquivo
      const ultima = plano.novos.map((n) => n.gasto.data).sort().at(-1);
      setPlano(null);
      if (ultima) setMes(mesDe(ultima));
      if (temRevisar) ir('revisar');
      else if (ultima) ir('gastos');
    } catch (e) {
      toast(`A importação falhou e nada foi salvo: ${(e as Error).message}`, 'perigo');
    } finally {
      setSalvando(false);
    }
  }

  const r = plano ? resumirPlano(plano) : null;
  const nadaNovo = r && r.novos + r.revisar + r.estornos === 0;

  return (
    <>
      <button type="button" className="btn btn-bloco" disabled={lendo} onClick={() => entrada.current?.click()}>
        {lendo ? 'Lendo o arquivo…' : 'Importar gastos.txt'}
      </button>
      <input
        ref={entrada}
        type="file"
        accept=".txt,text/plain"
        className="sr"
        tabIndex={-1}
        onChange={(e) => escolher(e.target.files?.[0])}
      />
      {erro && (
        <p className="erros" role="alert">
          {erro}
        </p>
      )}

      <Folha titulo="Resumo da importação" aberta={!!plano} onFechar={() => setPlano(null)}>
        {plano && r && (
          <>
            <p className="dica">
              {plano.totalRegistros} {plano.totalRegistros === 1 ? 'registro lido' : 'registros lidos'}. Nada foi salvo ainda.
            </p>
            <ul className="lista cartao">
              <LinhaResumo rotulo="Novos" valor={r.novos} dica="entram com categoria" />
              <LinhaResumo
                rotulo="A revisar"
                valor={r.revisar}
                dica={
                  r.aConfirmar
                    ? `sem categoria, leitura incerta ou cartão a confirmar (${r.aConfirmar}); estes já contam no total`
                    : 'sem categoria ou leitura incerta'
                }
                destaque={r.revisar > 0}
              />
              {r.estornos > 0 && (
                <LinhaResumo
                  rotulo="Estornos"
                  valor={r.estornos}
                  dica={
                    r.anulados > 0
                      ? `abatidos da compra original; ${r.anulados} ${r.anulados === 1 ? 'compra deste arquivo foi anulada' : 'compras deste arquivo foram anuladas'} por inteiro`
                      : 'abatidos da compra original'
                  }
                />
              )}
              <LinhaResumo rotulo="Repetidos" valor={r.repetidos} dica="já importados antes" />
              <LinhaResumo
                rotulo="Ignorados"
                valor={r.ignorados}
                dica={
                  Object.entries(r.porMotivo)
                    .map(([m, n]) => `${TEXTO_IGNORADO[m as MotivoIgnorado]}: ${n}`)
                    .join(' · ') || 'nenhum'
                }
              />
            </ul>

            {(plano.novos.length > 0 || plano.estornos.length > 0) && (
              <button type="button" className="link" onClick={() => setDetalhe((d) => !d)} style={{ alignSelf: 'flex-start' }}>
                {detalhe ? 'Esconder os gastos' : 'Ver os gastos que vão entrar'}
              </button>
            )}
            {detalhe && (
              <ul className="lista cartao">
                {plano.novos.map((n) => {
                  const cat = n.gasto.categoriaId ? mapa.get(n.gasto.categoriaId) : undefined;
                  return (
                    <li key={n.hash} className="item" style={{ cursor: 'default' }}>
                      <span className="meio">
                        <span className="titulo" style={{ display: 'block' }}>
                          {n.gasto.descricao}
                        </span>
                        <span className="sub">
                          {formatarData(n.gasto.data)} · {cat ? cat.nome : 'sem categoria'}
                          {n.porque ? ` (${n.porque})` : ''}
                          {n.gasto.cartaoId && mapaCartoes.get(n.gasto.cartaoId) ? ` · ${nomeCartao(mapaCartoes.get(n.gasto.cartaoId)!)}` : ''}
                          {n.gasto.cartaoAConfirmar && <span className="marca-revisar">· cartão a confirmar</span>}
                          {n.gasto.revisar && <span className="marca-revisar">· revisar</span>}
                        </span>
                      </span>
                      <span className="valor">{formatarReais(n.gasto.valorCentavos)}</span>
                    </li>
                  );
                })}
                {plano.estornos.map((e) => (
                  <li key={e.hash} className="item" style={{ cursor: 'default' }}>
                    <span className="meio">
                      <span className="titulo" style={{ display: 'block' }}>
                        Estorno · {e.loja}
                      </span>
                      <span className="sub">
                        {e.alvo.onde === 'lote' && e.alvo.valorAntes === e.valorCentavos
                          ? `anula a compra de ${formatarData(e.alvo.data)} deste arquivo`
                          : `abate da compra de ${formatarData(e.alvo.data)} (${formatarReais(e.alvo.valorAntes)})`}
                      </span>
                    </span>
                    <span className="valor">−{formatarReais(e.valorCentavos)}</span>
                  </li>
                ))}
              </ul>
            )}

            <div className="botoes">
              <button type="button" className="btn" onClick={() => setPlano(null)}>
                {nadaNovo ? 'Fechar' : 'Cancelar'}
              </button>
              {!nadaNovo && (
                <button type="button" className="btn btn-primario" disabled={salvando} onClick={salvar}>
                  Salvar importação
                </button>
              )}
            </div>
          </>
        )}
      </Folha>
    </>
  );
}

function LinhaResumo({ rotulo, valor, dica, destaque }: { rotulo: string; valor: number; dica: string; destaque?: boolean }) {
  return (
    <li className="linha-ajuste" style={{ cursor: 'default' }}>
      <span className="meio">
        <span style={{ display: 'block', fontWeight: 600 }}>{rotulo}</span>
        <span className="dica">{dica}</span>
      </span>
      <span className="num" style={{ fontSize: 22, fontWeight: 700, color: destaque ? 'var(--aviso)' : undefined }}>
        {valor}
      </span>
    </li>
  );
}
