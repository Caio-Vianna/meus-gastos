import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db/db';
import { adicionarGasto, gravarAjuste } from '../db/repo';
import { gerarBackup, nomeDoArquivo, restaurarBackup, validarBackup } from '../lib/backup';

beforeEach(async () => {
  await db.delete();
  await db.open();
});

async function popular() {
  const [comida] = await db.categorias.orderBy('ordem').toArray();
  await adicionarGasto({ valorCentavos: 3290, descricao: 'Lanche fictício', categoriaId: comida.id, data: '2026-12-01' });
  await adicionarGasto({ valorCentavos: 150, descricao: 'Sem categoria', categoriaId: null, data: '2026-12-02' });
  await db.regras.add({ id: 'r1', texto: 'loja exemplo', categoriaId: comida.id, criadoEm: '2026-12-01T00:00:00Z' });
  await gravarAjuste('limiteGeralCentavos', 300000);
  await gravarAjuste('ultimoBackupEm', '2026-11-01T10:00:00.000Z');
}

describe('backup', () => {
  it('exporta e restaura tudo, ida e volta', async () => {
    await popular();
    const b = await gerarBackup(new Date('2026-12-17T15:00:00Z'));
    expect(nomeDoArquivo(b)).toBe('meus-gastos-backup-2026-12-17.json');
    const texto = JSON.stringify(b);

    await db.gastos.clear();
    await db.categorias.clear();
    await adicionarGasto({ valorCentavos: 999, descricao: 'Será apagado', categoriaId: null, data: '2026-12-10' });

    const r = validarBackup(texto);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    await restaurarBackup(r.backup);

    const gastos = await db.gastos.orderBy('data').toArray();
    expect(gastos.map((g) => [g.descricao, g.valorCentavos])).toEqual([
      ['Lanche fictício', 3290],
      ['Sem categoria', 150],
    ]);
    expect(await db.categorias.count()).toBe(7);
    expect(await db.regras.get('r1')).toBeDefined();
    expect(await db.regras.count()).toBe(10); // 9 iniciais + 1
    expect((await db.ajustes.get('limiteGeralCentavos'))?.valor).toBe(300000);
  });

  it('a data do último backup não vem dentro do arquivo e é preservada ao restaurar', async () => {
    await popular();
    const b = await gerarBackup();
    expect(b.dados.ajustes.find((a) => a.chave === 'ultimoBackupEm')).toBeUndefined();
    await restaurarBackup(b);
    expect((await db.ajustes.get('ultimoBackupEm'))?.valor).toBe('2026-11-01T10:00:00.000Z');
  });

  it('descarta campos desconhecidos', async () => {
    await popular();
    const b = await gerarBackup();
    (b.dados.gastos[0] as unknown as Record<string, unknown>).campoEstranho = '<script>';
    const r = validarBackup(JSON.stringify(b));
    expect(r.ok && 'campoEstranho' in r.backup.dados.gastos[0]).toBe(false);
  });
});

describe('validação do arquivo de backup', () => {
  let modelo: string | null = null;
  beforeEach(() => {
    modelo = null;
  });
  async function backupValido() {
    if (!modelo) {
      await popular();
      modelo = JSON.stringify(await gerarBackup());
    }
    return JSON.parse(modelo);
  }
  const erros = (x: unknown) => {
    const r = validarBackup(typeof x === 'string' ? x : JSON.stringify(x));
    return r.ok ? [] : r.erros;
  };

  it('recusa o que não é JSON ou não é do app', () => {
    expect(erros('não é json')).toEqual(['O arquivo não é um JSON válido.']);
    expect(erros({ app: 'outro' })[0]).toMatch(/não é um backup/);
    expect(erros([])[0]).toMatch(/não é um backup/);
    expect(erros({ app: 'meus-gastos', formato: 99, dados: {} })[0]).toMatch(/não suportado/);
    expect(erros({ app: 'meus-gastos', formato: 1, exportadoEm: '2026-12-01T00:00:00Z', dados: {} })[0]).toMatch(/incompleto/);
  });

  it('recusa valor que não é centavos inteiros positivos', async () => {
    const b = await backupValido();
    b.dados.gastos[0].valorCentavos = 32.9;
    expect(erros(b)[0]).toMatch(/Gasto 1: valor inválido/);
    b.dados.gastos[0].valorCentavos = -100;
    expect(erros(b)[0]).toMatch(/valor inválido/);
    b.dados.gastos[0].valorCentavos = '3290';
    expect(erros(b)[0]).toMatch(/valor inválido/);
  });

  it('recusa data inválida, categoria inexistente e ids repetidos', async () => {
    const b = await backupValido();
    b.dados.gastos[0].data = '2026-02-31';
    expect(erros(b)[0]).toMatch(/data inválida/);

    const b2 = await backupValido();
    b2.dados.gastos[0].categoriaId = 'fantasma';
    expect(erros(b2)[0]).toMatch(/categoria que não existe/);

    const b3 = await backupValido();
    b3.dados.gastos[1].id = b3.dados.gastos[0].id;
    expect(erros(b3)[0]).toMatch(/id repetido/);

    const b4 = await backupValido();
    b4.dados.regras[0].categoriaId = 'fantasma';
    expect(erros(b4)[0]).toMatch(/Regra 1/);
  });

  it('se o arquivo for inválido, nada no aparelho muda', async () => {
    const b = await backupValido();
    b.dados.gastos[0].valorCentavos = 0;
    const antes = await db.gastos.count();
    expect(validarBackup(JSON.stringify(b)).ok).toBe(false);
    expect(await db.gastos.count()).toBe(antes);
  });
});

describe('backup com dados da importação (formato 2)', () => {
  it('leva os registros importados e as pendências, e reimportar depois de restaurar não duplica', async () => {
    const { prepararImportacao, aplicarImportacao } = await import('../db/importacao');
    const txt =
      '###\n2026-01-15T12:30:45-03:00 | Banco Exemplo\nCompra de R$ 32,90 em IFOOD\n' +
      '###\n2026-01-15T13:00:00-03:00 | Banco Exemplo\nAviso estranho fictício\n';
    await aplicarImportacao(await prepararImportacao(txt));
    const b = await gerarBackup();
    expect(b.formato).toBe(3); // formato atual (3 = com cartões)
    expect(b.dados.importados).toHaveLength(2);
    expect(b.dados.pendencias).toHaveLength(1);

    await db.delete();
    await db.open();
    const r = validarBackup(JSON.stringify(b));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    await restaurarBackup(r.backup);
    expect(await db.pendencias.count()).toBe(1);
    const plano = await prepararImportacao(txt);
    expect(plano.repetidos).toBe(2);
  });

  it('aceita backup do formato 1 (Etapa 1)', async () => {
    await popular();
    const b = JSON.parse(JSON.stringify(await gerarBackup()));
    b.formato = 1;
    delete b.dados.importados;
    delete b.dados.pendencias;
    const r = validarBackup(JSON.stringify(b));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.backup.dados.importados).toEqual([]);
  });

  it('recusa formato 2 sem as listas novas ou com impressão digital inválida', async () => {
    await popular();
    const b = JSON.parse(JSON.stringify(await gerarBackup()));
    delete b.dados.importados;
    expect(validarBackup(JSON.stringify(b)).ok).toBe(false);
    b.dados.importados = [{ hash: 'abc', resultado: 'gasto', importadoEm: '2026-01-01T00:00:00Z' }];
    const r = validarBackup(JSON.stringify(b));
    expect(!r.ok && r.erros[0]).toMatch(/impressão digital/);
  });
});
