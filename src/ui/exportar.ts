import { gravarAjuste } from '../db/repo';
import { salvarArquivo } from '../lib/aparelho';
import { gerarBackup, nomeDoArquivo } from '../lib/backup';

/** Gera o JSON, entrega ao usuário e anota a data do backup. */
export async function exportarBackup(): Promise<boolean> {
  const backup = await gerarBackup();
  const r = await salvarArquivo(nomeDoArquivo(backup), JSON.stringify(backup, null, 2));
  if (r === 'cancelado') return false;
  await gravarAjuste('ultimoBackupEm', backup.exportadoEm);
  return true;
}
