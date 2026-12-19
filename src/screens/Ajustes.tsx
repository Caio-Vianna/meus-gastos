import { corCss } from '../lib/cores';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState } from 'react';
import { CORES, db, type Categoria, type Regra } from '../db/db';
import {
  aplicarRegraAosSemCategoria,
  contarGastosDaCategoria,
  criarCategoria,
  editarCategoria,
  excluirCategoria,
  excluirRegra,
  gravarAjuste,
  salvarRegra,
} from '../db/repo';
import { normalizarTexto, regraParaLoja } from '../lib/regras';
import { ImportarTxt } from './Importar';
import { ImportarExtrato } from './ImportarExtrato';
import { SecaoCartoes } from './Cartoes';
import { aplicarTema, lerTema, pedirPersistencia, type EstadoArmazenamento, type Tema } from '../lib/aparelho';
import { restaurarBackup, validarBackup, type Backup } from '../lib/backup';
import { diasEntre, formatarMomento } from '../lib/dates';
import { formatarReais } from '../lib/money';
import { Aviso, CampoValor, ChipsCategorias, Confirmar, Folha } from '../ui/componentes';
import { useAjuste, useCategorias, useMapaCategorias, useRegras } from '../ui/dados';
import { exportarBackup } from '../ui/exportar';
import { IconeDireita } from '../ui/icones';
import { useToast } from '../ui/toast';

const NOMES_CORES = ['Azul', 'Laranja', 'Água', 'Amarelo', 'Rosa', 'Verde', 'Violeta', 'Vermelho', 'Cinza'];

export function Ajustes({ setMes }: { setMes: (m: string) => void }) {
  const categorias = useCategorias();
  const [editando, setEditando] = useState<Categoria | 'nova' | null>(null);
  const [editandoLimiteGeral, setEditandoLimiteGeral] = useState(false);
  const limiteGeral = useAjuste<number | null>('limiteGeralCentavos', null);

  return (
    <div className="tela">
      <div className="cabecalho">
        <h1>Ajustes</h1>
      </div>

      <h2 className="secao-titulo">
        <span>Categorias e limites</span>
      </h2>
      <ul className="lista cartao">
        {categorias?.map((c) => (
          <li key={c.id}>
            <button type="button" className="linha-ajuste" onClick={() => setEditando(c)}>
              <span className="ponto" style={{ background: corCss(c.cor), width: 14, height: 14 }} />
              <span className="meio">{c.nome}</span>
              <span className="lado num">{c.limiteCentavos ? `${formatarReais(c.limiteCentavos)}/mês` : 'sem limite'}</span>
              <IconeDireita className="seta" />
            </button>
          </li>
        ))}
        <li>
          <button type="button" className="linha-ajuste" style={{ color: 'var(--caneta)', fontWeight: 600 }} onClick={() => setEditando('nova')}>
            + Nova categoria
          </button>
        </li>
      </ul>

      <ul className="lista cartao">
        <li>
          <button type="button" className="linha-ajuste" onClick={() => setEditandoLimiteGeral(true)}>
            <span className="meio">Limite do mês (total)</span>
            <span className="lado num">{limiteGeral ? formatarReais(limiteGeral) : 'sem limite'}</span>
            <IconeDireita className="seta" />
          </button>
        </li>
      </ul>
      <p className="dica" style={{ paddingLeft: 4, marginTop: -8 }}>
        O app avisa quando o gasto chega a 80% e a 100% de cada limite.
      </p>

      <SecaoCartoes />

      <h2 className="secao-titulo">
        <span>Importar</span>
      </h2>
      <div className="cartao cartao-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <p className="dica">
          <strong>gastos.txt</strong>: o arquivo que o Atalhos grava (em Arquivos ou no iCloud Drive). Pode importar o arquivo
          inteiro sempre: o que já entrou não se repete.
        </p>
        <ImportarTxt setMes={setMes} />
        <p className="dica">
          <strong>Extrato</strong> (OFX ou CSV do banco): o app compara com seus gastos e mostra só o que falta. Você escolhe o que
          adicionar.
        </p>
        <ImportarExtrato setMes={setMes} />
      </div>

      <SecaoRegras />

      <SecaoBackup />
      <SecaoAparencia />
      <SecaoArmazenamento />

      {editando && (
        <EditorCategoria
          categoria={editando === 'nova' ? null : editando}
          todas={categorias ?? []}
          onFechar={() => setEditando(null)}
        />
      )}
      {editandoLimiteGeral && (
        <EditorLimiteGeral atual={limiteGeral ?? null} onFechar={() => setEditandoLimiteGeral(false)} />
      )}
    </div>
  );
}

// ---------- Categoria: criar, editar, excluir ----------

function EditorCategoria({
  categoria,
  todas,
  onFechar,
}: {
  categoria: Categoria | null;
  todas: Categoria[];
  onFechar: () => void;
}) {
  const toast = useToast();
  const [nome, setNome] = useState(categoria?.nome ?? '');
  // nova categoria: a primeira cor da paleta que ninguém usa (sem repetir em ciclo); senão, cinza
  const [cor, setCor] = useState<string>(
    () =>
      categoria?.cor ??
      CORES.slice(0, -1).find((c) => !todas.some((t) => t.cor.toLowerCase() === c)) ??
      CORES[CORES.length - 1],
  );
  const [limite, setLimite] = useState(categoria?.limiteCentavos ?? 0);
  const [erro, setErro] = useState('');
  const [excluir, setExcluir] = useState<{ emUso: number } | null>(null);
  const [destino, setDestino] = useState<string | null>(null);

  async function salvar() {
    try {
      const dados = { nome, cor, limiteCentavos: limite > 0 ? limite : null };
      if (categoria) await editarCategoria(categoria.id, dados);
      else await criarCategoria(dados);
      toast(categoria ? 'Categoria atualizada' : `Categoria "${nome.trim()}" criada`);
      onFechar();
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  async function pedirExclusao() {
    if (!categoria) return;
    const emUso = await contarGastosDaCategoria(categoria.id);
    setDestino(todas.find((c) => c.id !== categoria.id)?.id ?? null);
    setExcluir({ emUso });
  }

  async function confirmarExclusao() {
    if (!categoria || !excluir) return;
    const movidos = await excluirCategoria(categoria.id, excluir.emUso > 0 ? destino : null);
    const nomeDestino = destino ? todas.find((c) => c.id === destino)?.nome : null;
    toast(
      movidos > 0
        ? `Categoria excluída. ${movidos} ${movidos === 1 ? 'gasto foi' : 'gastos foram'} para ${nomeDestino ?? '"A revisar"'}.`
        : 'Categoria excluída',
    );
    onFechar();
  }

  if (excluir && categoria) {
    const outras = todas.filter((c) => c.id !== categoria.id);
    return (
      <Folha titulo={`Excluir "${categoria.nome}"?`} aberta onFechar={() => setExcluir(null)}>
        {excluir.emUso === 0 ? (
          <p>Nenhum gasto usa esta categoria.</p>
        ) : (
          <>
            <p>
              {excluir.emUso} {excluir.emUso === 1 ? 'gasto usa' : 'gastos usam'} esta categoria. Para onde eles vão?
            </p>
            <div className="chips" role="radiogroup" aria-label="Mover gastos para">
              {outras.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className="chip"
                  role="radio"
                  aria-checked={destino === c.id}
                  aria-pressed={destino === c.id}
                  onClick={() => setDestino(c.id)}
                >
                  <span className="ponto" style={{ background: corCss(c.cor) }} />
                  {c.nome}
                </button>
              ))}
              <button
                type="button"
                className="chip"
                role="radio"
                aria-checked={destino === null}
                aria-pressed={destino === null}
                onClick={() => setDestino(null)}
              >
                Sem categoria (A revisar)
              </button>
            </div>
          </>
        )}
        <div className="botoes">
          <button type="button" className="btn" onClick={() => setExcluir(null)}>
            Cancelar
          </button>
          <button type="button" className="btn btn-perigo" onClick={confirmarExclusao}>
            {excluir.emUso > 0 ? 'Mover e excluir' : 'Excluir categoria'}
          </button>
        </div>
      </Folha>
    );
  }

  return (
    <Folha titulo={categoria ? 'Editar categoria' : 'Nova categoria'} aberta onFechar={onFechar}>
      <label className="campo">
        <span>Nome</span>
        <input
          className="entrada"
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          maxLength={30}
          autoComplete="off"
          placeholder="Ex.: Farmácia"
        />
      </label>
      <div className="campo">
        <span className="rotulo-campo">Cor</span>
        <div className="cores" role="group" aria-label="Cor">
          {CORES.map((c, i) => (
            <button
              key={c}
              type="button"
              className="cor"
              style={{ background: corCss(c) }}
              aria-pressed={cor.toLowerCase() === c}
              aria-label={NOMES_CORES[i]}
              onClick={() => setCor(c)}
            />
          ))}
        </div>
      </div>
      <div className="campo">
        <span className="rotulo-campo">Limite mensal (deixe 0,00 para não ter limite)</span>
        <div className="cartao">
          <CampoValor centavos={limite} onMudar={setLimite} rotulo="Limite mensal" />
        </div>
      </div>
      {erro && (
        <p className="erros" role="alert">
          {erro}
        </p>
      )}
      <div className="botoes">
        <button type="button" className="btn" onClick={onFechar}>
          Cancelar
        </button>
        <button type="button" className="btn btn-primario" onClick={salvar}>
          {categoria ? 'Salvar' : 'Criar categoria'}
        </button>
      </div>
      {categoria && (
        <button type="button" className="btn btn-perigo btn-bloco" onClick={pedirExclusao}>
          Excluir categoria
        </button>
      )}
    </Folha>
  );
}

function EditorLimiteGeral({ atual, onFechar }: { atual: number | null; onFechar: () => void }) {
  const toast = useToast();
  const [valor, setValor] = useState(atual ?? 0);
  async function salvar(v: number) {
    await gravarAjuste('limiteGeralCentavos', v > 0 ? v : null);
    toast(v > 0 ? `Limite do mês: ${formatarReais(v)}` : 'Limite do mês removido');
    onFechar();
  }
  return (
    <Folha titulo="Limite do mês (total)" aberta onFechar={onFechar}>
      <p className="dica">Vale para a soma de todas as categorias. Deixe 0,00 para não ter limite.</p>
      <div className="cartao">
        <CampoValor centavos={valor} onMudar={setValor} rotulo="Limite do mês" />
      </div>
      <div className="botoes">
        <button type="button" className="btn" onClick={onFechar}>
          Cancelar
        </button>
        <button type="button" className="btn btn-primario" onClick={() => salvar(valor)}>
          Salvar
        </button>
      </div>
      {atual ? (
        <button type="button" className="btn btn-sutil btn-bloco" onClick={() => salvar(0)}>
          Remover limite
        </button>
      ) : null}
    </Folha>
  );
}

// ---------- Backup ----------

function SecaoBackup() {
  const toast = useToast();
  const ultimo = useAjuste<string | null>('ultimoBackupEm', null);
  const totalAtual = useLiveQuery(() => db.gastos.count(), []);
  const entrada = useRef<HTMLInputElement>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erros, setErros] = useState<string[] | null>(null);
  const [pendente, setPendente] = useState<Backup | null>(null);

  async function exportar() {
    setOcupado(true);
    try {
      if (await exportarBackup()) toast('Backup salvo');
    } catch (e) {
      toast(`Não foi possível gerar o backup: ${(e as Error).message}`, 'perigo');
    } finally {
      setOcupado(false);
    }
  }

  async function escolherArquivo(arquivo: File | undefined) {
    if (!arquivo) return;
    const r = validarBackup(await arquivo.text());
    if (entrada.current) entrada.current.value = '';
    if (r.ok) setPendente(r.backup);
    else setErros(r.erros);
  }

  async function restaurar() {
    if (!pendente) return;
    setOcupado(true);
    try {
      await restaurarBackup(pendente);
      toast(`Backup restaurado: ${pendente.dados.gastos.length} gastos`);
    } catch (e) {
      toast(`A restauração falhou e nada foi alterado: ${(e as Error).message}`, 'perigo');
    } finally {
      setPendente(null);
      setOcupado(false);
    }
  }

  const dias = ultimo ? diasEntre(ultimo) : null;

  return (
    <>
      <h2 className="secao-titulo">
        <span>Backup</span>
      </h2>
      <div className="cartao cartao-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <p className="dica">
          {ultimo
            ? `Último backup: ${formatarMomento(ultimo)}${dias !== null && dias >= 1 ? ` (há ${dias} ${dias === 1 ? 'dia' : 'dias'})` : ''}.`
            : 'Nenhum backup feito ainda.'}{' '}
          O arquivo .json fica com você: guarde em Arquivos ou no iCloud Drive.
        </p>
        <button type="button" className="btn btn-primario btn-bloco" disabled={ocupado} onClick={exportar}>
          Exportar backup
        </button>
        <button type="button" className="btn btn-bloco" disabled={ocupado} onClick={() => entrada.current?.click()}>
          Restaurar de um arquivo
        </button>
        <input
          ref={entrada}
          type="file"
          accept="application/json,.json"
          className="sr"
          tabIndex={-1}
          onChange={(e) => escolherArquivo(e.target.files?.[0])}
        />
      </div>

      <Folha titulo="Este arquivo não pode ser restaurado" aberta={!!erros} onFechar={() => setErros(null)}>
        <p>Nada foi alterado. Problemas encontrados:</p>
        <ul className="erros">{erros?.map((e, i) => <li key={i}>{e}</li>)}</ul>
        <button type="button" className="btn btn-bloco" onClick={() => setErros(null)}>
          Fechar
        </button>
      </Folha>

      <Confirmar
        aberta={!!pendente}
        titulo="Substituir os dados deste aparelho?"
        texto={
          pendente && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <p>
                Backup de <strong>{formatarMomento(pendente.exportadoEm)}</strong>: {pendente.dados.gastos.length} gastos,{' '}
                {pendente.dados.categorias.length} categorias e {pendente.dados.regras.length} regras.
              </p>
              <Aviso tom="perigo">
                <p>
                  Os {totalAtual ?? 0} gastos que estão no app agora serão apagados e trocados pelos do backup. Não dá para desfazer.
                </p>
              </Aviso>
              <button type="button" className="btn btn-bloco" disabled={ocupado} onClick={exportar}>
                Antes, exportar os dados atuais
              </button>
            </div>
          )
        }
        rotuloConfirmar="Substituir dados"
        perigo
        onConfirmar={restaurar}
        onCancelar={() => setPendente(null)}
      />
    </>
  );
}

// ---------- Aparência e armazenamento ----------

function SecaoAparencia() {
  const [tema, setTema] = useState<Tema>(lerTema);
  const opcoes: Array<[Tema, string]> = [
    ['auto', 'Automático'],
    ['claro', 'Claro'],
    ['escuro', 'Escuro'],
  ];
  return (
    <>
      <h2 className="secao-titulo">
        <span>Aparência</span>
      </h2>
      <div className="segmentos" role="group" aria-label="Tema">
        {opcoes.map(([valor, rotulo]) => (
          <button
            key={valor}
            type="button"
            aria-pressed={tema === valor}
            onClick={() => {
              aplicarTema(valor);
              setTema(valor);
            }}
          >
            {rotulo}
          </button>
        ))}
      </div>
    </>
  );
}

function SecaoArmazenamento() {
  const [estado, setEstado] = useState<EstadoArmazenamento | null>(null);
  useEffect(() => {
    pedirPersistencia().then(setEstado);
  }, []);
  const texto: Record<EstadoArmazenamento, string> = {
    persistente: 'Armazenamento persistente ativo: o sistema não deve apagar seus dados para liberar espaço.',
    'nao-garantido':
      'O sistema ainda não garantiu armazenamento persistente. No iPhone, instalar o app na Tela de Início ajuda. Mantenha backups em dia.',
    indisponivel: 'Este navegador não informa se o armazenamento é persistente. Mantenha backups em dia.',
  };
  return (
    <>
      <h2 className="secao-titulo">
        <span>Privacidade e dados</span>
      </h2>
      <div className="cartao cartao-pad" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <p className="dica">
          Seus gastos ficam só neste aparelho. O app não tem conta, não envia nada para a internet e não usa rastreamento.
        </p>
        {estado && <p className="dica">{texto[estado]}</p>}
      </div>
    </>
  );
}

// ---------- Regras por loja ----------

function SecaoRegras() {
  const regras = useRegras();
  const categorias = useCategorias();
  const mapa = useMapaCategorias(categorias);
  const [editando, setEditando] = useState<Regra | 'nova' | null>(null);
  const [todas, setTodas] = useState(false);
  const gastos = useLiveQuery(() => db.gastos.toArray(), []);
  // quantos gastos cada regra já categorizou (a regra vencedora da loja, na mesma categoria)
  const usos = new Map<string, number>();
  for (const g of gastos ?? []) {
    const r = regras && g.descricao ? regraParaLoja(g.descricao, regras) : undefined;
    if (r && r.categoriaId === g.categoriaId) usos.set(r.id, (usos.get(r.id) ?? 0) + 1);
  }
  const ordenadas = [...(regras ?? [])].sort((a, b) => normalizarTexto(a.texto).localeCompare(normalizarTexto(b.texto)));
  const visiveis = todas ? ordenadas : ordenadas.slice(0, 6);

  return (
    <>
      <h2 className="secao-titulo">
        <span>Regras por loja</span>
      </h2>
      <p className="dica" style={{ paddingLeft: 4, marginTop: -8 }}>
        Estas não são compras: são instruções para as próximas importações. Quando a loja de uma compra tem o texto da regra,
        ela entra direto na categoria. Se duas regras servem, vale a mais específica: "uber eats" ganha de "uber".
      </p>
      <ul className="lista cartao">
        {visiveis.map((r) => {
          const c = mapa.get(r.categoriaId);
          return (
            <li key={r.id}>
              <button type="button" className="linha-ajuste" onClick={() => setEditando(r)}>
                <span className="meio">
                  <span style={{ display: 'block' }}>Loja com “{r.texto}”</span>
                  <span className="dica">
                    {usos.get(r.id)
                      ? `${usos.get(r.id)} ${usos.get(r.id) === 1 ? 'gasto já categorizado' : 'gastos já categorizados'}`
                      : 'nenhuma compra desta loja ainda'}
                  </span>
                </span>
                <span className="lado" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  →
                  <span className="ponto" style={{ background: corCss(c?.cor) }} />
                  {c?.nome ?? '?'}
                </span>
                <IconeDireita className="seta" />
              </button>
            </li>
          );
        })}
        {ordenadas.length > 6 && (
          <li>
            <button type="button" className="linha-ajuste" style={{ color: 'var(--caneta)' }} onClick={() => setTodas((x) => !x)}>
              {todas ? 'Mostrar menos' : `Ver todas as ${ordenadas.length} regras`}
            </button>
          </li>
        )}
        <li>
          <button
            type="button"
            className="linha-ajuste"
            style={{ color: 'var(--caneta)', fontWeight: 600 }}
            onClick={() => setEditando('nova')}
          >
            + Nova regra
          </button>
        </li>
      </ul>
      {editando && categorias && (
        <EditorRegra regra={editando === 'nova' ? null : editando} categorias={categorias} onFechar={() => setEditando(null)} />
      )}
    </>
  );
}

function EditorRegra({ regra, categorias, onFechar }: { regra: Regra | null; categorias: Categoria[]; onFechar: () => void }) {
  const toast = useToast();
  const [texto, setTexto] = useState(regra?.texto ?? '');
  const [categoriaId, setCategoriaId] = useState<string | null>(regra?.categoriaId ?? null);
  const [aplicar, setAplicar] = useState(true);
  const [erro, setErro] = useState('');
  const [confirmarExclusao, setConfirmarExclusao] = useState(false);

  async function salvar() {
    if (!categoriaId) return setErro('Escolha uma categoria.');
    try {
      await salvarRegra(texto, categoriaId, regra?.id);
      const n = aplicar ? await aplicarRegraAosSemCategoria(texto, categoriaId) : 0;
      toast(n > 0 ? `Regra salva e aplicada a ${n} ${n === 1 ? 'gasto' : 'gastos'} sem categoria` : 'Regra salva');
      onFechar();
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  async function excluir() {
    if (!regra) return;
    await excluirRegra(regra.id);
    toast('Regra excluída');
    onFechar();
  }

  return (
    <>
      <Folha titulo={regra ? 'Editar regra' : 'Nova regra'} aberta={!confirmarExclusao} onFechar={onFechar}>
        <label className="campo">
          <span>Quando a loja tiver o texto</span>
          <input
            className="entrada"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Ex.: ifood, uber eats, farmacia"
            autoComplete="off"
            autoCapitalize="none"
            maxLength={40}
          />
        </label>
        <div className="campo">
          <span className="rotulo-campo">Colocar em</span>
          <ChipsCategorias categorias={categorias} selecionada={categoriaId} onEscolher={setCategoriaId} />
        </div>
        <label style={{ display: 'flex', gap: 10, alignItems: 'center', minHeight: 44 }}>
          <input type="checkbox" checked={aplicar} onChange={(e) => setAplicar(e.target.checked)} style={{ width: 22, height: 22 }} />
          Aplicar também aos gastos sem categoria que já estão no app
        </label>
        {erro && (
          <p className="erros" role="alert">
            {erro}
          </p>
        )}
        <div className="botoes">
          <button type="button" className="btn" onClick={onFechar}>
            Cancelar
          </button>
          <button type="button" className="btn btn-primario" onClick={salvar}>
            Salvar regra
          </button>
        </div>
        {regra && (
          <button type="button" className="btn btn-perigo btn-bloco" onClick={() => setConfirmarExclusao(true)}>
            Excluir regra
          </button>
        )}
      </Folha>
      <Confirmar
        aberta={confirmarExclusao}
        titulo={`Excluir a regra "${regra?.texto}"?`}
        texto={<p>Os gastos que já estão no app continuam com a categoria que têm. Só as próximas importações mudam.</p>}
        rotuloConfirmar="Excluir regra"
        perigo
        onConfirmar={excluir}
        onCancelar={() => setConfirmarExclusao(false)}
      />
    </>
  );
}
