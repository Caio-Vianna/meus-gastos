import { useCallback, useEffect, useRef, useState } from 'react';
import { aplicarRegraAosSemCategoria, salvarRegra, semCategoriaQueCasam } from '../db/repo';
import { regraParaLoja, sugerirTextoRegra } from '../lib/regras';
import { Folha } from './componentes';
import { useCategorias, useRegras } from './dados';
import { useToast } from './toast';

/**
 * Depois de corrigir a categoria de um gasto importado:
 * "Usar Comida nas próximas compras de ifood?"
 * Se já existe regra dando essa mesma categoria para a loja, não pergunta nada.
 */
export function PerguntaRegra({ loja, categoriaId, onFim }: { loja: string; categoriaId: string; onFim: () => void }) {
  const regras = useRegras();
  const categorias = useCategorias();
  const toast = useToast();
  const [texto, setTexto] = useState(() => sugerirTextoRegra(loja));
  const [aplicarAosOutros, setAplicarAosOutros] = useState(true);
  const [parecidos, setParecidos] = useState(0);
  const [erro, setErro] = useState('');
  // encerra uma vez só, mesmo que o efeito rode de novo antes de a folha sumir
  const encerrado = useRef(false);
  const fim = useCallback(() => {
    if (encerrado.current) return;
    encerrado.current = true;
    onFim();
  }, [onFim]);

  const atual = regras ? regraParaLoja(loja, regras) : undefined;
  const jaCoberta = !!atual && atual.categoriaId === categoriaId;
  const nomeCat = categorias?.find((c) => c.id === categoriaId)?.nome ?? '';

  useEffect(() => {
    if (regras && jaCoberta) fim();
  }, [regras, jaCoberta, fim]);

  useEffect(() => {
    let vivo = true;
    semCategoriaQueCasam(texto).then((g) => vivo && setParecidos(g.length));
    return () => {
      vivo = false;
    };
  }, [texto]);

  if (!regras || !categorias || jaCoberta) return null;

  async function criar() {
    try {
      await salvarRegra(texto, categoriaId);
      const n = aplicarAosOutros ? await aplicarRegraAosSemCategoria(texto, categoriaId) : 0;
      toast(n > 0 ? `Regra criada e ${n} ${n === 1 ? 'gasto recebeu' : 'gastos receberam'} ${nomeCat}` : `Regra criada: "${texto.trim()}" → ${nomeCat}`);
      fim();
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  return (
    <Folha titulo={`Usar ${nomeCat} nas próximas compras?`} aberta onFechar={fim}>
      <p>
        Compras futuras cuja loja tenha este texto entram direto em <strong>{nomeCat}</strong>
        {atual ? ` (hoje a regra "${atual.texto}" manda para outra categoria)` : ''}.
      </p>
      <label className="campo">
        <span>Texto da loja</span>
        <input className="entrada" value={texto} onChange={(e) => setTexto(e.target.value)} autoComplete="off" maxLength={40} />
      </label>
      <p className="dica">Loja deste gasto: {loja}</p>
      {parecidos > 0 && (
        <label style={{ display: 'flex', gap: 10, alignItems: 'center', minHeight: 44 }}>
          <input
            type="checkbox"
            checked={aplicarAosOutros}
            onChange={(e) => setAplicarAosOutros(e.target.checked)}
            style={{ width: 22, height: 22 }}
          />
          Aplicar também {parecidos === 1 ? 'ao gasto' : `aos ${parecidos} gastos`} sem categoria desta loja
        </label>
      )}
      {erro && (
        <p className="erros" role="alert">
          {erro}
        </p>
      )}
      <div className="botoes">
        <button type="button" className="btn" onClick={fim}>
          Só desta vez
        </button>
        <button type="button" className="btn btn-primario" onClick={criar}>
          Criar regra
        </button>
      </div>
    </Folha>
  );
}
