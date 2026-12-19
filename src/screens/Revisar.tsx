import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useMemo, useState } from 'react';
import { db, type Gasto, type Pendencia } from '../db/db';
import { abaterEstorno, confirmarCartao, descartarPendencia, excluirGasto, resolverRevisao, separarSemCategoria } from '../db/repo';
import { sugerirCategoria } from '../lib/categorizar';
import { nomeCartao } from '../lib/cartoes';
import { ChipsCartoes } from '../ui/cartoes';
import { formatarData, formatarDia } from '../lib/dates';
import { textoDoAlerta } from '../lib/limites';
import { formatarReais } from '../lib/money';
import { normalizarTexto } from '../lib/regras';
import { ordenarRecentes } from '../lib/resumo';
import { ChipsCategorias, Confirmar, Folha } from '../ui/componentes';
import { useCartoes, useCategorias, useMapaCartoes, useMapaCategorias, useParaRevisar, usePendencias, useRegras } from '../ui/dados';
import { PerguntaRegra } from '../ui/PerguntaRegra';
import { ir } from '../ui/rota';
import { useToast } from '../ui/toast';

export function Revisar() {
  const itens = useParaRevisar();
  const pendencias = usePendencias();
  const regras = useRegras();
  const categorias = useCategorias();
  const mapa = useMapaCategorias(categorias);
  const cartoes = useCartoes();
  const mapaCartoes = useMapaCartoes(cartoes);
  const toast = useToast();
  const [excluindo, setExcluindo] = useState<Gasto | null>(null);
  const [descartando, setDescartando] = useState<Pendencia | null>(null);
  const [estorno, setEstorno] = useState<Pendencia | null>(null);
  const [pergunta, setPergunta] = useState<{ loja: string; categoriaId: string } | null>(null);
  const lista = useMemo(() => ordenarRecentes(itens ?? []), [itens]);
  const fecharPergunta = useCallback(() => setPergunta(null), []);

  if (!itens || !categorias || !pendencias || !regras) return null;
  const separaveis = itens.filter((g) => g.categoriaId === null && sugerirCategoria(g.descricao, regras, categorias)).length;

  async function separar() {
    const n = await separarSemCategoria();
    toast(`${n} ${n === 1 ? 'gasto separado' : 'gastos separados'} por categoria`);
  }

  async function escolher(g: Gasto, categoriaId: string) {
    const alertas = await resolverRevisao(g.id, categoriaId);
    toast(`Revisado: ${mapa.get(categoriaId)?.nome}`);
    for (const a of alertas) toast(textoDoAlerta(a), a.nivel === 'estourou' ? 'perigo' : 'aviso');
    // gasto importado: pergunta se a correção vale para as próximas compras da loja
    if (g.origem !== 'manual' && g.descricao.trim()) setPergunta({ loja: g.descricao, categoriaId });
  }

  async function escolherCartao(g: Gasto, cartaoId: string) {
    await confirmarCartao(g.id, cartaoId);
    const c = mapaCartoes.get(cartaoId);
    toast(`Cartão confirmado: ${c ? nomeCartao(c) : ''}`);
  }

  async function confirmarExclusao() {
    if (!excluindo) return;
    await excluirGasto(excluindo.id);
    setExcluindo(null);
    toast('Gasto excluído');
  }

  async function confirmarDescarte() {
    if (!descartando) return;
    await descartarPendencia(descartando.id);
    setDescartando(null);
    toast('Aviso descartado');
  }

  const vazio = lista.length === 0 && pendencias.length === 0;

  return (
    <div className="tela">
      <div className="cabecalho">
        <h1>A revisar</h1>
      </div>
      <p className="dica" style={{ paddingLeft: 4, marginTop: -8 }}>
        Gastos sem categoria, leituras incertas e avisos que o app não entendeu.
      </p>

      {vazio && (
        <div className="cartao vazio">
          <strong>Nada para revisar.</strong>
          Quando um gasto ficar sem categoria ou um aviso não for entendido, ele aparece aqui.
        </div>
      )}

      {separaveis > 0 && (
        <button type="button" className="btn btn-primario btn-bloco" onClick={separar}>
          Separar {separaveis} {separaveis === 1 ? 'gasto' : 'gastos'} por categoria
        </button>
      )}

      {pendencias.length > 0 && (
        <h2 className="secao-titulo">
          <span>Avisos não entendidos ({pendencias.length})</span>
        </h2>
      )}
      {pendencias.map((p) => (
        <article key={p.id} className="cartao cartao-pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'baseline' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 600 }}>{p.tipo === 'estorno' ? `Estorno${p.loja ? ` · ${p.loja}` : ''}` : (p.loja ?? 'Aviso')}</div>
              <div className="dica">
                {[
                  p.data ? formatarDia(p.data) : 'data ilegível',
                  p.banco,
                  p.cartaoId && mapaCartoes.get(p.cartaoId) ? nomeCartao(mapaCartoes.get(p.cartaoId)!) : p.cartoesPossiveis?.length ? 'cartão a confirmar' : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            </div>
            {p.valorCentavos !== null && (
              <div className="num" style={{ fontWeight: 700, fontSize: 20, whiteSpace: 'nowrap' }}>
                {p.tipo === 'estorno' ? '−' : ''}
                {formatarReais(p.valorCentavos)}
              </div>
            )}
          </div>
          <p className="aviso-motivo">{p.motivo}</p>
          {p.trecho && <blockquote className="trecho">{p.trecho}</blockquote>}
          <div className="botoes">
            {p.tipo === 'estorno' ? (
              <button type="button" className="btn btn-pequeno btn-primario" disabled={p.valorCentavos === null} onClick={() => setEstorno(p)}>
                Escolher a compra
              </button>
            ) : (
              <button type="button" className="btn btn-pequeno btn-primario" onClick={() => ir('adicionar', p.id)}>
                Lançar como gasto
              </button>
            )}
            <button type="button" className="btn btn-pequeno" onClick={() => setDescartando(p)}>
              Descartar
            </button>
          </div>
        </article>
      ))}

      {lista.length > 0 && pendencias.length > 0 && (
        <h2 className="secao-titulo">
          <span>Gastos ({lista.length})</span>
        </h2>
      )}
      {lista.map((g) => (
        <article key={g.id} className="cartao cartao-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'baseline' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 600 }}>{g.descricao || 'Sem descrição'}</div>
              <div className="dica">
                {formatarDia(g.data)}
                {g.categoriaId && mapa.get(g.categoriaId) ? ` · ${mapa.get(g.categoriaId)!.nome}` : ' · sem categoria'}
                {g.origem === 'txt' ? ' · importado' : ''}
              </div>
            </div>
            <div className="num" style={{ fontWeight: 700, fontSize: 20, whiteSpace: 'nowrap' }}>
              {formatarReais(g.valorCentavos)}
            </div>
          </div>
          {g.motivoRevisao && <p className="aviso-motivo">{g.motivoRevisao}</p>}
          {(g.categoriaId === null || g.revisar) && (
            <ChipsCategorias
              categorias={categorias}
              selecionada={g.revisar ? g.categoriaId : null}
              onEscolher={(id) => id && escolher(g, id)}
            />
          )}
          {g.cartaoAConfirmar && cartoes && (
            <div className="campo">
              <p className="aviso-motivo">
                Cartão a confirmar{g.cartoesPossiveis?.length ? `: ${g.cartoesPossiveis.map((id) => mapaCartoes.get(id)?.apelido).filter(Boolean).join(' ou ')}` : ''}. Já conta
                no total.
              </p>
              <ChipsCartoes
                cartoes={cartoes}
                selecionado={null}
                primeiro={g.cartoesPossiveis}
                onEscolher={(id) => id && escolherCartao(g, id)}
                rotulo="Qual cartão?"
              />
            </div>
          )}
          <div className="botoes">
            <button type="button" className="btn btn-pequeno" onClick={() => ir('gasto', g.id)}>
              Editar
            </button>
            <button type="button" className="btn btn-pequeno btn-perigo" onClick={() => setExcluindo(g)}>
              Excluir
            </button>
          </div>
        </article>
      ))}

      <Confirmar
        aberta={!!excluindo}
        titulo="Excluir este gasto?"
        texto={
          excluindo && (
            <p>
              {excluindo.descricao || 'Sem descrição'}, {formatarReais(excluindo.valorCentavos)} em {formatarData(excluindo.data)}. Não
              dá para desfazer.
            </p>
          )
        }
        rotuloConfirmar="Excluir gasto"
        perigo
        onConfirmar={confirmarExclusao}
        onCancelar={() => setExcluindo(null)}
      />
      <Confirmar
        aberta={!!descartando}
        titulo="Descartar este aviso?"
        texto={<p>Ele sai de "A revisar" e não volta quando você importar o mesmo arquivo de novo. Nenhum gasto é criado.</p>}
        rotuloConfirmar="Descartar aviso"
        perigo
        onConfirmar={confirmarDescarte}
        onCancelar={() => setDescartando(null)}
      />
      {estorno && <EscolherCompraDoEstorno pendencia={estorno} onFechar={() => setEstorno(null)} />}
      {pergunta && <PerguntaRegra loja={pergunta.loja} categoriaId={pergunta.categoriaId} onFim={fecharPergunta} />}
    </div>
  );
}

/** Lista as compras que podem receber o estorno, as mais parecidas primeiro. */
function EscolherCompraDoEstorno({ pendencia, onFechar }: { pendencia: Pendencia; onFechar: () => void }) {
  const toast = useToast();
  const [busca, setBusca] = useState('');
  const valor = pendencia.valorCentavos ?? 0;
  const candidatos = useLiveQuery(
    () => db.gastos.filter((g) => g.valorCentavos >= valor && (!pendencia.data || g.data <= pendencia.data)).toArray(),
    [valor, pendencia.data],
  );
  const lojaNorm = normalizarTexto(pendencia.loja ?? '');
  const ordenados = useMemo(() => {
    const termo = normalizarTexto(busca);
    return [...(candidatos ?? [])]
      .filter((g) => !termo || normalizarTexto(g.descricao).includes(termo))
      .map((g) => ({
        g,
        pontos:
          (lojaNorm && normalizarTexto(g.descricao).includes(lojaNorm) ? 4 : 0) +
          (g.valorCentavos === valor ? 2 : 0),
      }))
      .sort((a, b) => b.pontos - a.pontos || b.g.data.localeCompare(a.g.data))
      .slice(0, 30);
  }, [candidatos, busca, lojaNorm, valor]);

  async function escolher(g: Gasto) {
    try {
      const r = await abaterEstorno(pendencia.id, g.id);
      toast(r === 'zerado' ? `Estorno total: "${g.descricao}" saiu dos gastos` : `Estorno abatido de "${g.descricao}"`);
      onFechar();
    } catch (e) {
      toast((e as Error).message, 'perigo');
    }
  }

  return (
    <Folha titulo={`De qual compra abater ${formatarReais(valor)}?`} aberta onFechar={onFechar}>
      <input
        className="entrada"
        type="search"
        placeholder="Buscar compra"
        value={busca}
        onChange={(e) => setBusca(e.target.value)}
        aria-label="Buscar compra"
      />
      {ordenados.length === 0 ? (
        <p className="dica">Nenhum gasto de pelo menos {formatarReais(valor)} antes desta data.</p>
      ) : (
        <ul className="lista cartao">
          {ordenados.map(({ g }) => (
            <li key={g.id}>
              <button type="button" className="item" onClick={() => escolher(g)}>
                <span className="meio">
                  <span className="titulo" style={{ display: 'block' }}>
                    {g.descricao || 'Sem descrição'}
                  </span>
                  <span className="sub">{formatarData(g.data)}</span>
                </span>
                <span className="valor">{formatarReais(g.valorCentavos)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="btn btn-bloco" onClick={onFechar}>
        Cancelar
      </button>
    </Folha>
  );
}
