import { useState } from 'react';
import type { Cartao, TipoCartao } from '../db/db';
import { contarGastosDoCartao, excluirCartao, salvarCartao } from '../db/repo';
import { NOME_TIPO, nomeCartao } from '../lib/cartoes';
import { Confirmar, Folha } from '../ui/componentes';
import { useCartoes } from '../ui/dados';
import { IconeDireita } from '../ui/icones';
import { useToast } from '../ui/toast';

/** Ajustes > Cartões e contas */
export function SecaoCartoes() {
  const cartoes = useCartoes();
  const [editando, setEditando] = useState<Cartao | 'novo' | null>(null);
  return (
    <>
      <h2 className="secao-titulo">
        <span>Cartões e contas</span>
      </h2>
      <p className="dica" style={{ paddingLeft: 4, marginTop: -8 }}>
        Com eles cadastrados, o app separa os gastos por cartão, mostra a fatura atual e evita contar duas vezes. Só os 4 últimos
        dígitos, nunca o número completo.
      </p>
      <ul className="lista cartao">
        {cartoes?.map((c) => (
          <li key={c.id}>
            <button type="button" className="linha-ajuste" onClick={() => setEditando(c)}>
              <span className="meio">
                <span style={{ display: 'block' }}>{nomeCartao(c)}</span>
                <span className="dica">
                  {NOME_TIPO[c.tipo]} · {c.banco}
                  {c.tipo === 'credito' && c.fechamentoDia ? ` · fecha dia ${c.fechamentoDia}, vence dia ${c.vencimentoDia}` : ''}
                </span>
              </span>
              <IconeDireita className="seta" />
            </button>
          </li>
        ))}
        <li>
          <button
            type="button"
            className="linha-ajuste"
            style={{ color: 'var(--caneta)', fontWeight: 600 }}
            onClick={() => setEditando('novo')}
          >
            + Novo cartão ou conta
          </button>
        </li>
      </ul>
      {editando && <EditorCartao cartao={editando === 'novo' ? null : editando} onFechar={() => setEditando(null)} />}
    </>
  );
}

const TIPOS: TipoCartao[] = ['credito', 'debito', 'conta'];

function EditorCartao({ cartao, onFechar }: { cartao: Cartao | null; onFechar: () => void }) {
  const toast = useToast();
  const [apelido, setApelido] = useState(cartao?.apelido ?? '');
  const [banco, setBanco] = useState(cartao?.banco ?? '');
  const [tipo, setTipo] = useState<TipoCartao>(cartao?.tipo ?? 'credito');
  const [final, setFinal] = useState(cartao?.final ?? '');
  const [fechamento, setFechamento] = useState(cartao?.fechamentoDia?.toString() ?? '');
  const [vencimento, setVencimento] = useState(cartao?.vencimentoDia?.toString() ?? '');
  const [erro, setErro] = useState('');
  const [excluindo, setExcluindo] = useState<number | null>(null);

  const dia = (s: string) => (s.trim() ? Number(s) : null);

  async function salvar() {
    try {
      await salvarCartao(
        { apelido, banco, tipo, final: final || null, fechamentoDia: dia(fechamento), vencimentoDia: dia(vencimento) },
        cartao?.id,
      );
      toast(cartao ? 'Cartão atualizado' : `"${apelido.trim()}" cadastrado`);
      onFechar();
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  async function excluir() {
    if (!cartao) return;
    const n = await excluirCartao(cartao.id);
    toast(n ? `Cartão excluído. ${n} ${n === 1 ? 'gasto ficou' : 'gastos ficaram'} sem cartão.` : 'Cartão excluído');
    onFechar();
  }

  return (
    <>
      <Folha titulo={cartao ? 'Editar cartão ou conta' : 'Novo cartão ou conta'} aberta={excluindo === null} onFechar={onFechar}>
        <label className="campo">
          <span>Apelido</span>
          <input className="entrada" value={apelido} onChange={(e) => setApelido(e.target.value)} placeholder="Ex.: Roxinho, Conta salário" maxLength={30} autoComplete="off" />
        </label>
        <label className="campo">
          <span>Banco (como aparece nos avisos)</span>
          <input className="entrada" value={banco} onChange={(e) => setBanco(e.target.value)} placeholder="Ex.: Banco Exemplo" maxLength={40} autoComplete="off" />
        </label>
        <div className="campo">
          <span className="rotulo-campo">Tipo</span>
          <div className="segmentos" role="group" aria-label="Tipo">
            {TIPOS.map((t) => (
              <button key={t} type="button" aria-pressed={tipo === t} onClick={() => setTipo(t)}>
                {NOME_TIPO[t]}
              </button>
            ))}
          </div>
        </div>
        <label className="campo">
          <span>4 últimos dígitos (opcional)</span>
          <input
            className="entrada"
            value={final}
            onChange={(e) => setFinal(e.target.value.replace(/\D/g, '').slice(0, 4))}
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={4}
            autoComplete="off"
            placeholder="Ex.: 1234"
          />
          <span className="dica" style={{ fontWeight: 400 }}>
            Ajuda a separar cartões do mesmo banco. Nunca digite o número completo.
          </span>
        </label>
        {tipo === 'credito' && (
          <div className="botoes">
            <label className="campo">
              <span>Fecha no dia</span>
              <input className="entrada" value={fechamento} onChange={(e) => setFechamento(e.target.value.replace(/\D/g, '').slice(0, 2))} inputMode="numeric" placeholder="1 a 31" />
            </label>
            <label className="campo">
              <span>Vence no dia</span>
              <input className="entrada" value={vencimento} onChange={(e) => setVencimento(e.target.value.replace(/\D/g, '').slice(0, 2))} inputMode="numeric" placeholder="1 a 31" />
            </label>
          </div>
        )}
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
            {cartao ? 'Salvar' : 'Cadastrar'}
          </button>
        </div>
        {cartao && (
          <button type="button" className="btn btn-perigo btn-bloco" onClick={async () => setExcluindo(await contarGastosDoCartao(cartao.id))}>
            Excluir cartão
          </button>
        )}
      </Folha>
      <Confirmar
        aberta={excluindo !== null}
        titulo={`Excluir "${cartao?.apelido}"?`}
        texto={
          <p>
            {excluindo
              ? `${excluindo} ${excluindo === 1 ? 'gasto deste cartão continua' : 'gastos deste cartão continuam'} no app, mas sem cartão definido.`
              : 'Nenhum gasto usa este cartão.'}
          </p>
        }
        rotuloConfirmar="Excluir cartão"
        perigo
        onConfirmar={excluir}
        onCancelar={() => setExcluindo(null)}
      />
    </>
  );
}
