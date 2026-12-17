import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { db } from '../db/db';
import { gastosDoMes } from '../db/repo';
import { formatarReais } from '../lib/money';
import { normalizar, ordenarRecentes, precisaRevisar } from '../lib/resumo';
import { ListaPorDia, TrocaMes } from '../ui/componentes';
import { useCartoes, useCategorias, useMapaCartoes, useMapaCategorias } from '../ui/dados';
import { nomeCartao } from '../lib/cartoes';
import { IconeBusca } from '../ui/icones';
import { ir } from '../ui/rota';

type Periodo = 'mes' | 'tudo';

export function Gastos({
  mes,
  setMes,
  filtroInicial,
}: {
  mes: string;
  setMes: (m: string) => void;
  /** "cat:<id>" ou "cartao:<id>" (vindo do gráfico ou do Início); sem prefixo = categoria */
  filtroInicial?: string;
}) {
  const [periodo, setPeriodo] = useState<Periodo>('mes');
  const [busca, setBusca] = useState('');
  const inicial = filtroInicial ?? '';
  const [filtroCat, setFiltroCat] = useState<string>(inicial.startsWith('cartao:') ? '' : inicial.replace(/^cat:/, ''));
  const [filtroCartao, setFiltroCartao] = useState<string>(inicial.startsWith('cartao:') ? inicial.slice(7) : '');
  const cartoes = useCartoes();
  const mapaCartoes = useMapaCartoes(cartoes);
  const categorias = useCategorias();
  const mapa = useMapaCategorias(categorias);
  const gastos = useLiveQuery(() => (periodo === 'mes' ? gastosDoMes(mes) : db.gastos.toArray()), [periodo, mes]);

  const filtrados = useMemo(() => {
    const termo = normalizar(busca);
    return ordenarRecentes(gastos ?? []).filter((g) => {
      if (filtroCat === 'sem' && g.categoriaId !== null) return false;
      if (filtroCat === 'revisar' && !precisaRevisar(g)) return false;
      if (filtroCat && !['sem', 'revisar'].includes(filtroCat) && g.categoriaId !== filtroCat) return false;
      if (filtroCartao === 'confirmar' && !g.cartaoAConfirmar) return false;
      if (filtroCartao === 'sem' && (g.cartaoId !== null || g.cartaoAConfirmar)) return false;
      if (filtroCartao && !['sem', 'confirmar'].includes(filtroCartao) && g.cartaoId !== filtroCartao) return false;
      if (!termo) return true;
      const cat = g.categoriaId ? mapa.get(g.categoriaId)?.nome ?? '' : '';
      return normalizar(`${g.descricao} ${cat}`).includes(termo);
    });
  }, [gastos, busca, filtroCat, filtroCartao, mapa]);

  const total = filtrados.reduce((s, g) => s + g.valorCentavos, 0);
  const filtrando = busca.trim() !== '' || filtroCat !== '' || filtroCartao !== '';

  return (
    <div className="tela">
      <div className="cabecalho">
        <h1>Gastos</h1>
      </div>

      <div className="segmentos" role="group" aria-label="Período">
        <button type="button" aria-pressed={periodo === 'mes'} onClick={() => setPeriodo('mes')}>
          Por mês
        </button>
        <button type="button" aria-pressed={periodo === 'tudo'} onClick={() => setPeriodo('tudo')}>
          Todos
        </button>
      </div>

      {periodo === 'mes' && <TrocaMes mes={mes} onMudar={setMes} />}

      <label className="campo" style={{ position: 'relative' }}>
        <span className="sr">Buscar</span>
        <input
          className="entrada"
          type="search"
          placeholder="Buscar por descrição ou categoria"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          enterKeyHint="search"
          style={{ paddingLeft: 44 }}
        />
        <IconeBusca
          style={{ position: 'absolute', left: 14, top: 14, color: 'var(--tinta-2)', pointerEvents: 'none' }}
        />
      </label>

      <label className="campo">
        <span className="sr">Filtrar por categoria</span>
        <select className="entrada" value={filtroCat} onChange={(e) => setFiltroCat(e.target.value)}>
          <option value="">Todas as categorias</option>
          {categorias?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nome}
            </option>
          ))}
          <option value="sem">Sem categoria</option>
          <option value="revisar">Só os que precisam de revisão</option>
        </select>
      </label>

      {cartoes && cartoes.length > 0 && (
        <label className="campo">
          <span className="sr">Filtrar por cartão</span>
          <select className="entrada" value={filtroCartao} onChange={(e) => setFiltroCartao(e.target.value)}>
            <option value="">Todos os cartões e contas</option>
            {cartoes.map((c) => (
              <option key={c.id} value={c.id}>
                {nomeCartao(c)}
              </option>
            ))}
            <option value="confirmar">Cartão a confirmar</option>
            <option value="sem">Sem cartão</option>
          </select>
        </label>
      )}

      {gastos && (
        <p className="dica" style={{ paddingLeft: 4 }}>
          {filtrados.length} {filtrados.length === 1 ? 'gasto' : 'gastos'} · <span className="num">{formatarReais(total)}</span>
        </p>
      )}

      {gastos && filtrados.length === 0 ? (
        <div className="cartao vazio">
          {filtrando ? (
            <>
              <strong>Nada encontrado.</strong>Tente outra palavra ou limpe o filtro.
            </>
          ) : (
            <>
              <strong>Nenhum gasto neste período.</strong>Toque no + para lançar um gasto.
            </>
          )}
        </div>
      ) : (
        <ListaPorDia gastos={filtrados} categorias={mapa} cartoes={mapaCartoes} onAbrir={(g) => ir('gasto', g.id)} />
      )}
    </div>
  );
}
