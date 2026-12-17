import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Gasto } from '../db/db';
import { NOME_TIPO, faturaAtual, nomeCartao } from '../lib/cartoes';
import { formatarData, hojeSP, nomeDoMes } from '../lib/dates';
import { formatarReais } from '../lib/money';
import { useCartoes } from '../ui/dados';
import { IconeDireita } from '../ui/icones';
import { ir } from '../ui/rota';

/** Início: total do mês por cartão e a fatura atual (aberta hoje) de cada cartão de crédito. */
export function PorCartao({ mes, gastosDoMes }: { mes: string; gastosDoMes: Gasto[] }) {
  const cartoes = useCartoes();
  const hoje = hojeSP();
  const faturas = useLiveQuery(async () => {
    const lista = await db.cartoes.toArray();
    const resultado = new Map<string, { total: number; fim: string; vencimento: string }>();
    for (const c of lista) {
      const p = faturaAtual(c, hoje);
      if (!p) continue;
      const doCartao = await db.gastos.where('cartaoId').equals(c.id).toArray();
      const total = doCartao.filter((g) => g.data >= p.inicio && g.data <= p.fim).reduce((s, g) => s + g.valorCentavos, 0);
      resultado.set(c.id, { total, fim: p.fim, vencimento: p.vencimento });
    }
    return resultado;
  }, [hoje]);

  if (!cartoes || cartoes.length === 0) return null;

  const soma = (f: (g: Gasto) => boolean) => gastosDoMes.filter(f).reduce((s, g) => s + g.valorCentavos, 0);
  const aConfirmar = soma((g) => !!g.cartaoAConfirmar);
  const semCartao = soma((g) => !g.cartaoId && !g.cartaoAConfirmar);
  const total = soma(() => true);

  return (
    <>
      <h2 className="secao-titulo">
        <span>Por cartão em {nomeDoMes(mes)}</span>
      </h2>
      <ul className="lista cartao">
        {cartoes.map((c) => {
          const f = faturas?.get(c.id);
          return (
            <li key={c.id}>
              <button type="button" className="linha-ajuste" onClick={() => ir('gastos', `cartao:${c.id}`)}>
                <span className="meio">
                  <span style={{ display: 'block' }}>{nomeCartao(c)}</span>
                  {f ? (
                    <span className="dica">
                      Fatura atual <strong className="num">{formatarReais(f.total)}</strong> · fecha {formatarData(f.fim).slice(0, 5)} · vence{' '}
                      {formatarData(f.vencimento).slice(0, 5)}
                    </span>
                  ) : (
                    <span className="dica">{NOME_TIPO[c.tipo]}</span>
                  )}
                </span>
                <span className="lado num" style={{ color: 'var(--tinta)', fontWeight: 600 }}>
                  {formatarReais(soma((g) => g.cartaoId === c.id))}
                </span>
                <IconeDireita className="seta" />
              </button>
            </li>
          );
        })}
        {aConfirmar > 0 && (
          <li>
            <button type="button" className="linha-ajuste" onClick={() => ir('gastos', 'cartao:confirmar')}>
              <span className="meio">
                <span style={{ display: 'block' }}>Cartão a confirmar</span>
                <span className="dica">já somados no total; confirme em A revisar</span>
              </span>
              <span className="lado num" style={{ color: 'var(--aviso)', fontWeight: 600 }}>
                {formatarReais(aConfirmar)}
              </span>
              <IconeDireita className="seta" />
            </button>
          </li>
        )}
        {semCartao > 0 && (
          <li>
            <button type="button" className="linha-ajuste" onClick={() => ir('gastos', 'cartao:sem')}>
              <span className="meio">Sem cartão</span>
              <span className="lado num" style={{ color: 'var(--tinta)', fontWeight: 600 }}>
                {formatarReais(semCartao)}
              </span>
              <IconeDireita className="seta" />
            </button>
          </li>
        )}
        <li className="linha-ajuste" style={{ cursor: 'default' }}>
          <span className="meio" style={{ fontWeight: 600 }}>
            Total geral
          </span>
          <span className="num" style={{ fontWeight: 700 }}>
            {formatarReais(total)}
          </span>
        </li>
      </ul>
    </>
  );
}
