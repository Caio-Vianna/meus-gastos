import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { db } from './db/db';
import { pedirPersistencia } from './lib/aparelho';
import { mesAtualSP } from './lib/dates';
import { Ajustes } from './screens/Ajustes';
import { FormGasto } from './screens/FormGasto';
import { Gastos } from './screens/Gastos';
import { Grafico } from './screens/Grafico';
import { Inicio } from './screens/Inicio';
import { Revisar } from './screens/Revisar';
import { useContagemRevisar } from './ui/dados';
import { IconeAjustes, IconeGrafico, IconeInicio, IconeLista, IconeMais } from './ui/icones';
import { ir, useRota, type NomeRota } from './ui/rota';
import { ProvedorToast } from './ui/toast';

export function App() {
  const rota = useRota();
  const [mes, setMes] = useState(mesAtualSP);

  useEffect(() => {
    // Pede para o navegador não apagar o IndexedDB quando faltar espaço.
    pedirPersistencia();
  }, []);

  let tela;
  switch (rota.nome) {
    case 'adicionar':
      tela = rota.param ? <LancarPendencia id={rota.param} /> : <FormGasto key="novo" />;
      break;
    case 'gasto':
      tela = <EditarGasto id={rota.param} />;
      break;
    case 'gastos':
      tela = <Gastos key={rota.param ?? ''} mes={mes} setMes={setMes} filtroInicial={rota.param} />;
      break;
    case 'grafico':
      tela = <Grafico mes={mes} setMes={setMes} />;
      break;
    case 'revisar':
      tela = <Revisar />;
      break;
    case 'ajustes':
      tela = <Ajustes setMes={setMes} />;
      break;
    default:
      tela = <Inicio mes={mes} setMes={setMes} />;
  }

  return (
    <ProvedorToast>
      <main className="app">{tela}</main>
      <BarraAbas atual={rota.nome} />
      <AvisoAtualizacao />
    </ProvedorToast>
  );
}

function EditarGasto({ id }: { id?: string }) {
  const gasto = useLiveQuery(() => (id ? db.gastos.get(id) : undefined), [id], null);
  if (gasto === null) return null; // carregando
  if (!gasto)
    return (
      <div className="tela">
        <div className="cartao vazio">
          <strong>Este gasto não existe mais.</strong>
          Ele pode ter sido excluído.
        </div>
        <button type="button" className="btn" onClick={() => ir('gastos')}>
          Ver gastos
        </button>
      </div>
    );
  return <FormGasto key={gasto.id} inicial={gasto} />;
}

/** "Lançar como gasto" de um aviso importado que o app não entendeu. */
function LancarPendencia({ id }: { id: string }) {
  const p = useLiveQuery(() => db.pendencias.get(id), [id], null);
  if (p === null) return null;
  if (!p)
    return (
      <div className="tela">
        <div className="cartao vazio">
          <strong>Este aviso já foi resolvido.</strong>
        </div>
        <button type="button" className="btn" onClick={() => ir('revisar')}>
          Voltar para A revisar
        </button>
      </div>
    );
  return <FormGasto key={p.id} pendencia={p} />;
}

function BarraAbas({ atual }: { atual: NomeRota }) {
  const revisar = useContagemRevisar() ?? 0;
  const aba = (nome: NomeRota, rotulo: string, Icone: typeof IconeInicio, selo?: number) => (
    <button
      type="button"
      className="aba"
      aria-current={atual === nome || (nome === 'gastos' && atual === 'gasto') || (nome === 'inicio' && atual === 'revisar') ? 'page' : undefined}
      onClick={() => ir(nome)}
    >
      <Icone />
      {rotulo}
      {!!selo && (
        <span className="selo" aria-label={`${selo} para revisar`}>
          {selo > 99 ? '99+' : selo}
        </span>
      )}
    </button>
  );
  return (
    <nav className="abas" aria-label="Navegação">
      <div className="abas-grade">
        {/* "A revisar" abre pelo aviso da tela Início; o número fica nesta aba */}
        {aba('inicio', 'Início', IconeInicio, revisar)}
        {aba('gastos', 'Gastos', IconeLista)}
        <button
          type="button"
          className="aba-mais"
          aria-label="Adicionar gasto"
          aria-current={atual === 'adicionar' ? 'page' : undefined}
          onClick={() => ir('adicionar')}
        >
          <IconeMais />
        </button>
        {aba('grafico', 'Gráfico', IconeGrafico)}
        {aba('ajustes', 'Ajustes', IconeAjustes)}
      </div>
    </nav>
  );
}

/** Quando o app é atualizado no servidor, o service worker avisa aqui. */
function AvisoAtualizacao() {
  const [pronta, setPronta] = useState(false);
  useEffect(() => {
    const ao = () => setPronta(true);
    window.addEventListener('meus-gastos:atualizacao', ao);
    return () => window.removeEventListener('meus-gastos:atualizacao', ao);
  }, []);
  if (!pronta) return null;
  return (
    <div className="toasts" style={{ top: 'auto', bottom: 'calc(var(--barra) + var(--base) + 12px)' }}>
      <button type="button" className="toast" style={{ border: 0, textAlign: 'left' }} onClick={() => location.reload()}>
        Nova versão do app instalada. Toque para recarregar.
      </button>
    </div>
  );
}
