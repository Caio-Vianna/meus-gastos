import { useCallback, useState, type FormEvent } from 'react';
import type { Gasto, Pendencia } from '../db/db';
import { adicionarGasto, atualizarGasto, excluirGasto, lancarPendencia } from '../db/repo';
import { explicarSugestao, pareceEntrada, sugerirCategoria } from '../lib/categorizar';
import { PerguntaRegra } from '../ui/PerguntaRegra';
import { dataValida, formatarData, hojeSP } from '../lib/dates';
import { textoDoAlerta, type Alerta } from '../lib/limites';
import { formatarReais } from '../lib/money';
import { CampoValor, ChipsCategorias, Confirmar } from '../ui/componentes';
import { useCartoes, useCategorias, useRegras } from '../ui/dados';
import { ChipsCartoes } from '../ui/cartoes';
import { IconeLixo } from '../ui/icones';
import { voltar } from '../ui/rota';
import { useToast } from '../ui/toast';

/**
 * Formulário de gasto: novo, edição (inicial) ou lançamento de um aviso
 * importado que o app não entendeu (pendencia).
 */
export function FormGasto({ inicial, pendencia }: { inicial?: Gasto; pendencia?: Pendencia }) {
  const categorias = useCategorias();
  const cartoes = useCartoes();
  const regras = useRegras();
  const toast = useToast();
  const [centavos, setCentavos] = useState(inicial?.valorCentavos ?? pendencia?.valorCentavos ?? 0);
  const [descricao, setDescricao] = useState(inicial?.descricao ?? pendencia?.loja ?? '');
  const [categoriaId, setCategoriaId] = useState<string | null>(inicial?.categoriaId ?? null);
  const [data, setData] = useState(inicial?.data ?? pendencia?.data ?? hojeSP());
  const [cartaoId, setCartaoId] = useState<string | null>(inicial?.cartaoId ?? pendencia?.cartaoId ?? null);
  // cartões possíveis de um gasto/aviso "a confirmar"; vale enquanto nenhum cartão for escolhido
  const possiveis = inicial?.cartaoAConfirmar ? (inicial.cartoesPossiveis ?? []) : (pendencia?.cartoesPossiveis ?? []);
  const aConfirmar = !cartaoId && possiveis.length > 0;
  const camposCartao = cartaoId
    ? { cartaoId, cartaoAConfirmar: undefined, cartoesPossiveis: undefined }
    : aConfirmar
      ? { cartaoId: null, cartaoAConfirmar: true, cartoesPossiveis: possiveis }
      : { cartaoId: null, cartaoAConfirmar: undefined, cartoesPossiveis: undefined };
  // a regra só escolhe a categoria enquanto você não tocar em uma
  const [categoriaTocada, setCategoriaTocada] = useState(!!inicial);
  const [pergunta, setPergunta] = useState<{ loja: string; categoriaId: string } | null>(null);
  const terminarPergunta = useCallback(() => voltar('inicio'), []);

  const sugestao =
    !categoriaTocada && regras && categorias && descricao.trim() ? sugerirCategoria(descricao, regras, categorias) : undefined;
  const categoriaFinal = categoriaTocada ? categoriaId : (sugestao?.categoriaId ?? null);

  function escolherCategoria(id: string | null) {
    setCategoriaTocada(true);
    setCategoriaId(id);
  }
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [confirmarExclusao, setConfirmarExclusao] = useState(false);

  function avisarLimites(alertas: Alerta[]) {
    for (const a of alertas) toast(textoDoAlerta(a), a.nivel === 'estourou' ? 'perigo' : 'aviso');
  }

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (centavos <= 0) return setErro('Digite o valor do gasto.');
    if (!dataValida(data)) return setErro('Escolha uma data válida.');
    setErro('');
    setSalvando(true);
    const categoriaId = categoriaFinal;
    try {
      if (pendencia) {
        const alertas = await lancarPendencia(pendencia.id, { valorCentavos: centavos, descricao, categoriaId, data, ...camposCartao });
        toast(`${formatarReais(centavos)} salvo`);
        avisarLimites(alertas);
        voltar('revisar');
        return;
      }
      if (inicial) {
        const alertas = await atualizarGasto(inicial.id, {
          valorCentavos: centavos,
          descricao: descricao.trim(),
          categoriaId,
          data,
          ...camposCartao,
          // salvar pela edição conta como conferido
          ...(categoriaId ? { revisar: false, motivoRevisao: undefined } : {}),
        });
        toast('Gasto atualizado');
        avisarLimites(alertas);
        // corrigiu a categoria de um gasto importado: pergunta se vale para a loja
        if (inicial.origem !== 'manual' && categoriaId && categoriaId !== inicial.categoriaId && descricao.trim()) {
          setPergunta({ loja: descricao.trim(), categoriaId });
          return;
        }
      } else {
        const { alertas } = await adicionarGasto({ valorCentavos: centavos, descricao, categoriaId, data, ...camposCartao });
        toast(categoriaId ? `${formatarReais(centavos)} salvo` : `${formatarReais(centavos)} salvo em "A revisar" (sem categoria)`);
        avisarLimites(alertas);
      }
      voltar('inicio');
    } catch (err) {
      setErro((err as Error).message);
      setSalvando(false);
    }
  }

  async function excluir() {
    if (!inicial) return;
    await excluirGasto(inicial.id);
    setConfirmarExclusao(false);
    toast('Gasto excluído');
    voltar('gastos');
  }

  return (
    <form className="tela" onSubmit={salvar} noValidate>
      <div className="cabecalho">
        <h1>{inicial ? 'Editar gasto' : pendencia ? 'Lançar aviso' : 'Novo gasto'}</h1>
        {inicial && (
          <button type="button" className="btn-icone" aria-label="Excluir gasto" onClick={() => setConfirmarExclusao(true)}>
            <IconeLixo />
          </button>
        )}
      </div>

      <div className="cartao">
        <CampoValor centavos={centavos} onMudar={setCentavos} autoFocus={!inicial} />
      </div>

      {pendencia && (
        <div className="campo">
          <span className="rotulo-campo">Aviso recebido{pendencia.banco ? ` · ${pendencia.banco}` : ''}</span>
          <blockquote className="trecho">{pendencia.trecho}</blockquote>
        </div>
      )}

      {inicial?.motivoRevisao && (
        <p className="dica">
          <strong>Por que está em revisão:</strong> {inicial.motivoRevisao}
        </p>
      )}

      <label className="campo">
        <span>Descrição</span>
        <input
          className="entrada"
          type="text"
          value={descricao}
          onChange={(e) => setDescricao(e.target.value)}
          placeholder="Ex.: almoço, Uber, farmácia"
          autoComplete="off"
          autoCapitalize="sentences"
          enterKeyHint="done"
          maxLength={120}
        />
      </label>

      {pareceEntrada(descricao) && (
        <p className="aviso-motivo">Parece dinheiro recebido. Aqui entram só gastos: se você salvar, este valor soma no total.</p>
      )}

      <div className="campo">
        <span className="rotulo-campo">Categoria</span>
        {categorias && (
          <ChipsCategorias categorias={categorias} selecionada={categoriaFinal} onEscolher={escolherCategoria} permitirNenhuma />
        )}
        {sugestao && <p className="dica-regra">Escolhida pela {explicarSugestao(sugestao)}. Toque em outra para trocar.</p>}
        {!categoriaFinal && <p className="dica">Sem categoria, o gasto fica em "A revisar".</p>}
      </div>

      {cartoes && cartoes.length > 0 && (
        <div className="campo">
          <span className="rotulo-campo">Cartão ou conta (opcional)</span>
          <ChipsCartoes cartoes={cartoes} selecionado={cartaoId} onEscolher={setCartaoId} permitirNenhum primeiro={aConfirmar ? possiveis : undefined} />
          {aConfirmar && <p className="aviso-motivo">Cartão a confirmar: escolha um dos destacados.</p>}
        </div>
      )}

      <label className="campo">
        <span>Data</span>
        <input className="entrada" type="date" value={data} onChange={(e) => setData(e.target.value)} required />
      </label>

      {erro && (
        <p className="erros" role="alert" style={{ paddingLeft: 4 }}>
          {erro}
        </p>
      )}

      <div className="rodape-fixo botoes">
        <button type="button" className="btn" onClick={() => voltar('inicio')}>
          Cancelar
        </button>
        <button type="submit" className="btn btn-primario" disabled={salvando}>
          {inicial ? 'Salvar alterações' : centavos > 0 ? `Salvar ${formatarReais(centavos)}` : 'Salvar gasto'}
        </button>
      </div>

      <Confirmar
        aberta={confirmarExclusao}
        titulo="Excluir este gasto?"
        texto={
          inicial && (
            <p>
              {inicial.descricao || 'Sem descrição'}, {formatarReais(inicial.valorCentavos)} em {formatarData(inicial.data)}. Não dá
              para desfazer.
            </p>
          )
        }
        rotuloConfirmar="Excluir gasto"
        perigo
        onConfirmar={excluir}
        onCancelar={() => setConfirmarExclusao(false)}
      />
      {pergunta && <PerguntaRegra loja={pergunta.loja} categoriaId={pergunta.categoriaId} onFim={terminarPergunta} />}
    </form>
  );
}
