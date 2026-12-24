// Datas guardadas como "AAAA-MM-DD" no fuso America/Sao_Paulo.
// Para exibir, montamos a data ao meio-dia UTC e formatamos em UTC,
// assim nenhum fuso do aparelho consegue empurrar o dia para trás.

export const FUSO = 'America/Sao_Paulo';

const partesSP = new Intl.DateTimeFormat('en-US', {
  timeZone: FUSO,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

/** Instante qualquer -> "AAAA-MM-DD" no horário de São Paulo. */
export function dataSP(instante: Date): string {
  const p = Object.fromEntries(partesSP.formatToParts(instante).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

/** Instante -> "HH:MM" no horário de São Paulo. */
export function horaSP(instante: Date): string {
  const p = Object.fromEntries(partesSP.formatToParts(instante).map((x) => [x.type, x.value]));
  return `${p.hour}:${p.minute}`;
}

export function hojeSP(agora: Date = new Date()): string {
  return dataSP(agora);
}

export function mesDe(data: string): string {
  return data.slice(0, 7);
}

export function mesAtualSP(agora: Date = new Date()): string {
  return mesDe(hojeSP(agora));
}

export function dataValida(data: unknown): data is string {
  if (typeof data !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(data)) return false;
  const [a, m, d] = data.split('-').map(Number);
  const dt = new Date(Date.UTC(a, m - 1, d));
  return dt.getUTCFullYear() === a && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function mesValido(mes: unknown): mes is string {
  return typeof mes === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(mes);
}

/** "2026-12" + 1 -> "2027-01" */
export function somarMeses(mes: string, n: number): string {
  const [a, m] = mes.split('-').map(Number);
  const total = a * 12 + (m - 1) + n;
  const ano = Math.floor(total / 12);
  const novoMes = (total % 12) + 1;
  return `${ano}-${String(novoMes).padStart(2, '0')}`;
}

/** Primeiro e último dia do mês, para consultas por intervalo. */
export function limitesDoMes(mes: string): [string, string] {
  const [a, m] = mes.split('-').map(Number);
  const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return [`${mes}-01`, `${mes}-${String(ultimo).padStart(2, '0')}`];
}

function meioDiaUTC(data: string): Date {
  const [a, m, d] = data.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d, 12));
}

const fmtCurta = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' });
const fmtDia = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'long' });
const fmtMes = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', month: 'long', year: 'numeric' });
const fmtMesNome = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', month: 'long' });

/** "2026-12-17" -> "17/12/2026" */
export function formatarData(data: string): string {
  return fmtCurta.format(meioDiaUTC(data));
}

/** "2026-12-17" -> "Hoje", "Ontem" ou "qui., 17 de dezembro" */
export function formatarDia(data: string, hoje: string = hojeSP()): string {
  if (data === hoje) return 'Hoje';
  const ontem = dataSP(new Date(meioDiaUTC(hoje).getTime() - 86_400_000));
  if (data === ontem) return 'Ontem';
  return capitalizar(fmtDia.format(meioDiaUTC(data)));
}

/** "2026-12" -> "Dezembro de 2026" */
export function formatarMes(mes: string): string {
  return capitalizar(fmtMes.format(meioDiaUTC(`${mes}-15`)));
}

/** "2026-12" -> "dezembro" */
export function nomeDoMes(mes: string): string {
  return fmtMesNome.format(meioDiaUTC(`${mes}-15`));
}

/** Data e hora de um ISO, exibida no fuso de São Paulo: "17/12/2026 às 14:05" */
export function formatarMomento(iso: string): string {
  const d = new Date(iso);
  return `${formatarData(dataSP(d))} às ${horaSP(d)}`;
}

/** Dias inteiros entre dois instantes. */
export function diasEntre(deISO: string, ate: Date = new Date()): number {
  return Math.floor((ate.getTime() - new Date(deISO).getTime()) / 86_400_000);
}

export function capitalizar(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const fmtMesCurto = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', month: 'short' });

/** "2026-12" -> "Dez" */
export function abreviarMes(mes: string): string {
  return capitalizar(fmtMesCurto.format(meioDiaUTC(`${mes}-15`)).replace('.', ''));
}
