import { useRef, useState } from 'react';
import { adicionarDoExtrato, prepararConciliacao, resumirConciliacao, DIAS_TOLERANCIA, type Conciliacao, type ItemConciliacao } from '../db/extrato';
import { gravarAjuste, lerAjuste } from '../db/repo';
import { corCss } from '../lib/cores';
import { formatarData, mesDe, nomeDoMes } from '../lib/dates';
import {
  adivinharMapa,
  aplicarMapa,
  assinaturaCSV,
  decodificar,
  lerCSV,
  lerOFX,
  pularPreambulo,
  pareceOFX,
  type ExtratoLido,
  type MapaCSV,
} from '../lib/extrato';
import { formatarReais } from '../lib/money';
import { Folha } from '../ui/componentes';
import { useCartoes, useCategorias, useMapaCartoes, useMapaCategorias } from '../ui/dados';
import { ChipsCartoes } from '../ui/cartoes';
import { nomeCartao } from '../lib/cartoes';
import { ir } from '../ui/rota';
import { useToast } from '../ui/toast';

const LIMITE_ARQUIVO = 10 * 1024 * 1024;

type Passo =
  | { tipo: 'nada' }
  /** de qual cartão ou conta é o extrato */
  | { tipo: 'cartao'; ofx?: ExtratoLido; csv?: string[][]; sugestao: string | null }
  | { tipo: 'colunas'; linhas: string[][]; mapa: MapaCSV; cartaoId: string | null }
  | { tipo: 'conferir'; conc: Conciliacao; escolhidas: Set<string> };

/** Botão "Importar extrato" + escolha de colunas (CSV) + conferência antes de adicionar. */
export function ImportarExtrato({ setMes }: { setMes: (m: string) => void }) {
  const entrada = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const [passo, setPasso] = useState<Passo>({ tipo: 'nada' });
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const cartoes = useCartoes();

  async function escolher(arquivo: File | undefined) {
    if (entrada.current) entrada.current.value = '';
    if (!arquivo) return;
    setErro('');
    if (arquivo.size > LIMITE_ARQUIVO) return setErro('O arquivo passa de 10 MB. Confira se escolheu o extrato certo.');
    setOcupado(true);
    try {
      const texto = decodificar(new Uint8Array(await arquivo.arrayBuffer()));
      if (pareceOFX(texto)) {
        const lido = lerOFX(texto);
        if (!lido.linhas.length && !lido.ruins.length) return setErro('Nenhuma transação encontrada neste OFX.');
        // sugere o cartão pelos 4 últimos dígitos da conta no OFX (usados só agora, não são guardados)
        const porFinal = cartoes?.filter((c) => c.final && c.final === lido.finalConta) ?? [];
        const porTipo = lido.ehCartao ? (cartoes?.filter((c) => c.tipo === 'credito') ?? []) : [];
        const sugestao = porFinal.length === 1 ? porFinal[0].id : porTipo.length === 1 ? porTipo[0].id : null;
        setPasso({ tipo: 'cartao', ofx: lido, sugestao });
      } else {
        const linhas = pularPreambulo(lerCSV(texto));
        if (linhas.length < 1 || Math.max(...linhas.map((l) => l.length)) < 2) {
          return setErro('Não reconheci o arquivo. Use um extrato OFX ou CSV (colunas separadas por ; ou ,).');
        }
        setPasso({ tipo: 'cartao', csv: linhas, sugestao: null });
      }
    } catch (e) {
      setErro(`Não foi possível ler o arquivo: ${(e as Error).message}`);
    } finally {
      setOcupado(false);
    }
  }

  async function escolheuCartao(p: Extract<Passo, { tipo: 'cartao' }>, cartaoId: string | null) {
    setOcupado(true);
    try {
      if (p.ofx) return await conferir(await prepararConciliacao(p.ofx, 'ofx', true, cartaoId));
      const linhas = p.csv!;
      const lembrado = (await lerAjuste<Record<string, MapaCSV>>('mapasCsv2', {}))[assinaturaCSV(linhas)];
      setPasso({ tipo: 'colunas', linhas, mapa: lembrado ?? adivinharMapa(linhas), cartaoId });
    } finally {
      setOcupado(false);
    }
  }

  async function conferir(conc: Conciliacao) {
    setPasso({ tipo: 'conferir', conc, escolhidas: new Set(conc.itens.filter((i) => i.marcado).map((i) => i.chave)) });
  }

  async function continuarCSV(linhas: string[][], mapa: MapaCSV, cartaoId: string | null) {
    setOcupado(true);
    try {
      if (mapa.cabecalho) {
        const mapas = await lerAjuste<Record<string, MapaCSV>>('mapasCsv2', {});
        await gravarAjuste('mapasCsv2', { ...mapas, [assinaturaCSV(linhas)]: mapa });
      }
      await conferir(await prepararConciliacao(aplicarMapa(linhas, mapa), 'csv', mapa.gastoNegativo, cartaoId));
    } finally {
      setOcupado(false);
    }
  }

  async function adicionar(conc: Conciliacao, escolhidas: Set<string>) {
    setOcupado(true);
    try {
      const { adicionados: n, confirmados } = await adicionarDoExtrato(conc, escolhidas);
      const partes = [
        n && `${n} ${n === 1 ? 'gasto adicionado' : 'gastos adicionados'}`,
        confirmados && `${confirmados} ${confirmados === 1 ? 'cartão confirmado' : 'cartões confirmados'}`,
      ].filter(Boolean);
      // mostra o que entrou: abre Gastos no mês mais recente do extrato
      const entraram = conc.itens.filter((i) => escolhidas.has(i.chave) && (i.situacao === 'faltando' || i.situacao === 'talvez'));
      const meses = [...new Set(entraram.map((i) => mesDe(i.linha.data)))].sort();
      const sem = entraram.filter((i) => !i.categoriaId).length;
      if (n && sem) partes.push(`${sem} sem categoria (em A revisar)`);
      if (n && meses.length > 1) partes.push(`de ${nomeDoMes(meses[0])} a ${nomeDoMes(meses[meses.length - 1])}`);
      toast(partes.length ? partes.join(', ') : 'Nada adicionado');
      setPasso({ tipo: 'nada' });
      if (n) {
        setMes(meses[meses.length - 1]);
        ir('gastos');
      }
    } catch (e) {
      toast(`Nada foi adicionado: ${(e as Error).message}`, 'perigo');
    } finally {
      setOcupado(false);
    }
  }

  return (
    <>
      <button type="button" className="btn btn-bloco" disabled={ocupado} onClick={() => entrada.current?.click()}>
        {ocupado && passo.tipo === 'nada' ? 'Lendo o extrato…' : 'Importar extrato (OFX ou CSV)'}
      </button>
      <input
        ref={entrada}
        type="file"
        accept=".ofx,.csv,.txt,text/csv,application/x-ofx"
        className="sr"
        tabIndex={-1}
        onChange={(e) => escolher(e.target.files?.[0])}
      />
      {erro && (
        <p className="erros" role="alert">
          {erro}
        </p>
      )}
      {passo.tipo === 'cartao' && (
        <EscolherCartao
          sugestao={passo.sugestao}
          ocupado={ocupado}
          onCancelar={() => setPasso({ tipo: 'nada' })}
          onContinuar={(id) => escolheuCartao(passo, id)}
        />
      )}
      {passo.tipo === 'colunas' && (
        <EscolherColunas
          linhas={passo.linhas}
          inicial={passo.mapa}
          ocupado={ocupado}
          onCancelar={() => setPasso({ tipo: 'nada' })}
          onContinuar={(m) => continuarCSV(passo.linhas, m, passo.cartaoId)}
        />
      )}
      {passo.tipo === 'conferir' && (
        <Conferir
          conc={passo.conc}
          escolhidas={passo.escolhidas}
          ocupado={ocupado}
          onMudar={(e) => setPasso({ ...passo, escolhidas: e })}
          onCancelar={() => setPasso({ tipo: 'nada' })}
          onAdicionar={() => adicionar(passo.conc, passo.escolhidas)}
        />
      )}
    </>
  );
}

// ---------- De qual cartão ou conta é o extrato ----------

function EscolherCartao({
  sugestao,
  ocupado,
  onCancelar,
  onContinuar,
}: {
  sugestao: string | null;
  ocupado: boolean;
  onCancelar: () => void;
  onContinuar: (cartaoId: string | null) => void;
}) {
  const cartoes = useCartoes();
  const [escolhido, setEscolhido] = useState<string | null | undefined>(sugestao ?? undefined);
  if (!cartoes) return null;
  return (
    <Folha titulo="De qual cartão ou conta é este extrato?" aberta onFechar={onCancelar}>
      {cartoes.length === 0 ? (
        <p className="dica">
          Nenhum cartão cadastrado. Cadastre em "Cartões e contas", aqui em Ajustes, para o app separar os gastos por cartão e não
          confundir compras iguais de cartões diferentes. Ou continue sem cartão.
        </p>
      ) : (
        <>
          {sugestao && <p className="dica-regra">Sugestão pelo arquivo: {nomeCartao(cartoes.find((c) => c.id === sugestao)!)}.</p>}
          <ChipsCartoes cartoes={cartoes} selecionado={escolhido ?? null} onEscolher={(id) => setEscolhido(id)} />
          <button
            type="button"
            className="chip"
            aria-pressed={escolhido === null}
            onClick={() => setEscolhido(null)}
            style={{ justifyContent: 'center' }}
          >
            Não sei / nenhum
          </button>
          <p className="dica">
            Só compras deste cartão (ou com cartão a confirmar) contam como já lançadas. Compras iguais em outro cartão são outros
            gastos.
          </p>
        </>
      )}
      <div className="botoes rodape-folha">
        <button type="button" className="btn" onClick={onCancelar}>
          Cancelar
        </button>
        <button
          type="button"
          className="btn btn-primario"
          disabled={ocupado || (cartoes.length > 0 && escolhido === undefined)}
          onClick={() => onContinuar(cartoes.length === 0 ? null : (escolhido ?? null))}
        >
          {cartoes.length === 0 ? 'Continuar sem cartão' : 'Continuar'}
        </button>
      </div>
    </Folha>
  );
}

// ---------- CSV: quais colunas são data, descrição e valor ----------

function EscolherColunas({
  linhas,
  inicial,
  ocupado,
  onCancelar,
  onContinuar,
}: {
  linhas: string[][];
  inicial: MapaCSV;
  ocupado: boolean;
  onCancelar: () => void;
  onContinuar: (m: MapaCSV) => void;
}) {
  const [mapa, setMapa] = useState(inicial);
  const colunas = Math.max(...linhas.slice(0, 20).map((l) => l.length));
  const nomeColuna = (c: number) => {
    const exemplo = mapa.cabecalho ? linhas[0]?.[c] : linhas[0]?.[c];
    return `Coluna ${c + 1}${exemplo ? `: ${exemplo.slice(0, 24)}` : ''}`;
  };
  const amostra = aplicarMapa(linhas.slice(0, (mapa.cabecalho ? 1 : 0) + 4), mapa);
  const separadas = mapa.credito !== undefined;
  const campo = (rotulo: string, chave: 'data' | 'descricao' | 'valor') => (
    <label className="campo">
      <span>{rotulo}</span>
      <select className="entrada" value={mapa[chave]} onChange={(e) => setMapa({ ...mapa, [chave]: Number(e.target.value) })}>
        {Array.from({ length: colunas }, (_, c) => (
          <option key={c} value={c}>
            {nomeColuna(c)}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <Folha titulo="Quais são as colunas?" aberta onFechar={onCancelar}>
      <p className="dica">Confira o palpite do app. Ele lembra a escolha para os próximos arquivos com o mesmo cabeçalho.</p>
      <label style={{ display: 'flex', gap: 10, alignItems: 'center', minHeight: 44 }}>
        <input
          type="checkbox"
          checked={mapa.cabecalho}
          onChange={(e) => setMapa({ ...mapa, cabecalho: e.target.checked })}
          style={{ width: 22, height: 22 }}
        />
        A primeira linha é o cabeçalho (nomes das colunas)
      </label>
      {campo('Data', 'data')}
      {campo('Descrição', 'descricao')}
      {campo(separadas ? 'Débito (gastos)' : 'Valor', 'valor')}
      <label className="campo">
        <span>Crédito (entradas), se ficar em outra coluna</span>
        <select
          className="entrada"
          value={mapa.credito ?? ''}
          onChange={(e) =>
            setMapa({
              ...mapa,
              credito: e.target.value === '' ? undefined : Number(e.target.value),
              ...(e.target.value === '' ? {} : { gastoNegativo: true }),
            })
          }
        >
          <option value="">Não tem: é tudo na mesma coluna</option>
          {Array.from({ length: colunas }, (_, c) => (
            <option key={c} value={c}>
              {nomeColuna(c)}
            </option>
          ))}
        </select>
      </label>
      {!separadas && (<div className="campo">
        <span className="rotulo-campo">No arquivo, os gastos aparecem</span>
        <div className="segmentos" role="group" aria-label="Sinal dos gastos">
          <button type="button" aria-pressed={mapa.gastoNegativo} onClick={() => setMapa({ ...mapa, gastoNegativo: true })}>
            Negativos (−)
          </button>
          <button type="button" aria-pressed={!mapa.gastoNegativo} onClick={() => setMapa({ ...mapa, gastoNegativo: false })}>
            Positivos (+)
          </button>
        </div>
        <p className="dica">Extrato de conta costuma ter gastos negativos; fatura de cartão, positivos.</p>
      </div>)}

      <div className="campo">
        <span className="rotulo-campo">Como o app está lendo</span>
        <ul className="lista cartao">
          {amostra.linhas.map((l) => {
            const gasto = mapa.gastoNegativo ? -l.valorCentavos : l.valorCentavos;
            return (
              <li key={l.linha} className="item" style={{ cursor: 'default' }}>
                <span className="meio">
                  <span className="titulo" style={{ display: 'block' }}>
                    {l.descricao}
                  </span>
                  <span className="sub">
                    {formatarData(l.data)} · {gasto > 0 ? 'gasto' : 'entrada, será ignorada'}
                  </span>
                </span>
                <span className="valor">{formatarReais(Math.abs(l.valorCentavos))}</span>
              </li>
            );
          })}
          {amostra.ruins.map((r) => (
            <li key={`r${r.linha}`} className="item" style={{ cursor: 'default' }}>
              <span className="meio">
                <span className="titulo" style={{ display: 'block' }}>
                  Linha {r.linha}: {r.motivo}
                </span>
                <span className="sub">{r.texto}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div className="botoes rodape-folha">
        <button type="button" className="btn" onClick={onCancelar}>
          Cancelar
        </button>
        <button type="button" className="btn btn-primario" disabled={ocupado} onClick={() => onContinuar(mapa)}>
          Comparar com o app
        </button>
      </div>
    </Folha>
  );
}

// ---------- Conferência: o que falta no app ----------

function Conferir({
  conc,
  escolhidas,
  ocupado,
  onMudar,
  onCancelar,
  onAdicionar,
}: {
  conc: Conciliacao;
  escolhidas: Set<string>;
  ocupado: boolean;
  onMudar: (e: Set<string>) => void;
  onCancelar: () => void;
  onAdicionar: () => void;
}) {
  const categorias = useCategorias();
  const mapaCat = useMapaCategorias(categorias);
  const cartoes = useCartoes();
  const mapaCartoes = useMapaCartoes(cartoes);
  const cartaoDoExtrato = conc.cartaoId ? mapaCartoes.get(conc.cartaoId) : undefined;
  const [verNoApp, setVerNoApp] = useState(false);
  const [verRuins, setVerRuins] = useState(false);
  const r = resumirConciliacao(conc);
  const de = (s: ItemConciliacao['situacao']) => conc.itens.filter((i) => i.situacao === s);
  const adicionaveis = conc.itens.filter((i) => escolhidas.has(i.chave) && (i.situacao === 'faltando' || i.situacao === 'talvez'));
  const n = adicionaveis.length;
  const confirmar = r.confirmaCartao && conc.cartaoId ? r.confirmaCartao : 0;
  const total = adicionaveis.reduce((s, i) => s + i.valorCentavos, 0);

  const alternar = (chave: string) => {
    const e = new Set(escolhidas);
    if (e.has(chave)) e.delete(chave);
    else e.add(chave);
    onMudar(e);
  };

  const linhaItem = (i: ItemConciliacao, comCaixa: boolean) => {
    const cat = i.categoriaId ? mapaCat.get(i.categoriaId) : undefined;
    const conteudo = (
      <>
        <span className="meio">
          <span className="titulo" style={{ display: 'block' }}>
            {i.linha.descricao}
          </span>
          <span className="sub">
            {formatarData(i.linha.data)} ·{' '}
            {cat ? (
              <>
                <span className="ponto" style={{ background: corCss(cat.cor), width: 8, height: 8 }} /> {cat.nome}
              </>
            ) : (
              'sem categoria'
            )}
          </span>
          {i.par && (
            <span className="sub">
              {i.situacao === 'talvez' ? (i.par.semCartao ? 'Parecido com (sem cartão)' : 'Parecido com') : 'No app'}: {i.par.descricao} ·{' '}
              {formatarData(i.par.data)}
              {i.par.aConfirmar && cartaoDoExtrato ? ` · cartão será confirmado como ${cartaoDoExtrato.apelido}` : ''}
            </span>
          )}
          {i.aviso && <span className="marca-revisar">{i.aviso}</span>}
        </span>
        <span className="valor">{formatarReais(i.valorCentavos)}</span>
      </>
    );
    if (!comCaixa)
      return (
        <li key={i.chave} className="item" style={{ cursor: 'default' }}>
          {conteudo}
        </li>
      );
    return (
      <li key={i.chave}>
        <label className="item" style={{ cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={escolhidas.has(i.chave)}
            onChange={() => alternar(i.chave)}
            style={{ width: 22, height: 22, flex: 'none' }}
          />
          {conteudo}
        </label>
      </li>
    );
  };

  return (
    <Folha titulo="Comparação com o extrato" aberta onFechar={onCancelar}>
      <p className="dica">
        {cartaoDoExtrato ? (
          <>
            Extrato de <strong>{nomeCartao(cartaoDoExtrato)}</strong>. Contam como "já está no app" só gastos deste cartão (ou com
            cartão a confirmar) com mesmo valor, loja parecida e até {DIAS_TOLERANCIA} dias de diferença.
          </>
        ) : (
          <>Mesmo valor, loja parecida e até {DIAS_TOLERANCIA} dias de diferença contam como "já está no app".</>
        )}{' '}
        Nada é salvo até você tocar no botão.
      </p>
      <ul className="lista cartao">
        <Resumo rotulo="Faltando no app" valor={r.faltando} dica={r.faltando ? `somam ${formatarReais(r.totalFaltando)}` : 'nenhum'} destaque />
        {r.talvez > 0 && <Resumo rotulo="Talvez já lançados" valor={r.talvez} dica="mesmo valor e data, loja diferente" />}
        <Resumo rotulo="Já no app" valor={r.noApp + r.repetidos} dica={r.repetidos ? `${r.repetidos} vieram de extratos importados antes` : 'encontrados nos seus gastos'} />
        <Resumo rotulo="Entradas ignoradas" valor={r.creditos} dica="créditos e dinheiro recebido não são gastos" />
        {r.faturas > 0 && (
          <Resumo rotulo="Pagamentos de fatura ignorados" valor={r.faturas} dica="de cartões cadastrados com as compras já no app" />
        )}
        {r.confirmaCartao > 0 && cartaoDoExtrato && (
          <Resumo
            rotulo="Cartões a confirmar"
            valor={r.confirmaCartao}
            dica={`gastos do app que este extrato confirma como ${nomeCartao(cartaoDoExtrato)}`}
          />
        )}
        {r.ruins > 0 && <Resumo rotulo="Linhas não entendidas" valor={r.ruins} dica="data ou valor ilegível" />}
      </ul>

      {de('faltando').length > 0 && (
        <>
          <h3 className="secao-titulo">
            <span>Faltando no app</span>
          </h3>
          <ul className="lista cartao">{de('faltando').map((i) => linhaItem(i, true))}</ul>
        </>
      )}
      {de('talvez').length > 0 && (
        <>
          <h3 className="secao-titulo">
            <span>Talvez já lançados (confira)</span>
          </h3>
          <ul className="lista cartao">{de('talvez').map((i) => linhaItem(i, true))}</ul>
        </>
      )}
      {r.faturas > 0 && <ul className="lista cartao">{de('fatura').map((i) => linhaItem(i, false))}</ul>}
      {r.noApp + r.repetidos > 0 && (
        <button type="button" className="link" style={{ alignSelf: 'flex-start' }} onClick={() => setVerNoApp((v) => !v)}>
          {verNoApp ? 'Esconder os que já estão no app' : 'Ver os que já estão no app'}
        </button>
      )}
      {verNoApp && <ul className="lista cartao">{[...de('no-app'), ...de('repetido')].map((i) => linhaItem(i, false))}</ul>}
      {r.ruins > 0 && (
        <button type="button" className="link" style={{ alignSelf: 'flex-start' }} onClick={() => setVerRuins((v) => !v)}>
          {verRuins ? 'Esconder linhas não entendidas' : 'Ver linhas não entendidas'}
        </button>
      )}
      {verRuins && (
        <ul className="lista cartao">
          {conc.ruins.map((x) => (
            <li key={x.linha} className="item" style={{ cursor: 'default' }}>
              <span className="meio">
                <span className="titulo" style={{ display: 'block' }}>
                  Linha {x.linha}: {x.motivo}
                </span>
                <span className="sub">{x.texto}</span>
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="botoes rodape-folha">
        <button type="button" className="btn" onClick={onCancelar}>
          Cancelar
        </button>
        <button type="button" className="btn btn-primario" disabled={ocupado || (n === 0 && !confirmar)} onClick={onAdicionar}>
          {n ? `Adicionar ${n} (${formatarReais(total)})` : confirmar ? `Confirmar ${confirmar} ${confirmar === 1 ? 'cartão' : 'cartões'}` : 'Nada marcado'}
        </button>
      </div>
    </Folha>
  );
}

function Resumo({ rotulo, valor, dica, destaque }: { rotulo: string; valor: number; dica: string; destaque?: boolean }) {
  return (
    <li className="linha-ajuste" style={{ cursor: 'default' }}>
      <span className="meio">
        <span style={{ display: 'block', fontWeight: 600 }}>{rotulo}</span>
        <span className="dica">{dica}</span>
      </span>
      <span className="num" style={{ fontSize: 22, fontWeight: 700, color: destaque && valor ? 'var(--caneta)' : undefined }}>
        {valor}
      </span>
    </li>
  );
}
