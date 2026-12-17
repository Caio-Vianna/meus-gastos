import type { Cartao } from '../db/db';
import { NOME_TIPO, nomeCartao } from '../lib/cartoes';

/** Escolha de cartão ou conta. `primeiro` põe na frente os cartões possíveis de um "a confirmar". */
export function ChipsCartoes({
  cartoes,
  selecionado,
  onEscolher,
  permitirNenhum,
  primeiro,
  rotulo = 'Cartão ou conta',
}: {
  cartoes: Cartao[];
  selecionado: string | null;
  onEscolher: (id: string | null) => void;
  permitirNenhum?: boolean;
  primeiro?: string[];
  rotulo?: string;
}) {
  const ordenados = primeiro?.length
    ? [...cartoes.filter((c) => primeiro.includes(c.id)), ...cartoes.filter((c) => !primeiro.includes(c.id))]
    : cartoes;
  return (
    <div className="chips" role="group" aria-label={rotulo}>
      {ordenados.map((c) => (
        <button
          key={c.id}
          type="button"
          className="chip chip-cartao"
          aria-pressed={selecionado === c.id}
          data-possivel={primeiro?.includes(c.id) || undefined}
          onClick={() => onEscolher(selecionado === c.id && permitirNenhum ? null : c.id)}
        >
          <span>
            <span style={{ display: 'block' }}>{nomeCartao(c)}</span>
            <span className="chip-sub">{NOME_TIPO[c.tipo]} · {c.banco}</span>
          </span>
        </button>
      ))}
    </div>
  );
}
