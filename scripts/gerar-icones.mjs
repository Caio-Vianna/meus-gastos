// Gera os ícones PNG do app sem nenhuma dependência externa (só zlib do Node).
// Desenho: fundo azul-caneta com um cupom fiscal branco de borda serrilhada.
// Uso: npm run icons
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const AZUL = [0x1d, 0x3f, 0xbf];
const BRANCO = [0xff, 0xff, 0xff];
const TINTA = [0x9d, 0xab, 0xe6];

// Coordenadas normalizadas (0..1). Devolve a cor do ponto.
function cor(x, y) {
  const esq = 0.29, dir = 0.71, topo = 0.2, base = 0.76, dente = 0.0525;
  // borda serrilhada embaixo
  const fase = ((x - esq) / (dente * 2)) % 1;
  const tri = 1 - Math.abs(fase * 2 - 1); // 0..1..0
  const limiteBaixo = base + tri * dente;
  const dentroCupom = x >= esq && x <= dir && y >= topo && y <= limiteBaixo;
  if (!dentroCupom) return AZUL;
  // linhas impressas
  const linhas = [
    [0.29, 0.36, 0.62],
    [0.385, 0.36, 0.56],
    [0.48, 0.36, 0.6],
  ];
  for (const [ly, x0, x1] of linhas) if (y >= ly && y <= ly + 0.035 && x >= x0 && x <= x1) return TINTA;
  // total (barra mais grossa e escura)
  if (y >= 0.6 && y <= 0.66 && x >= 0.36 && x <= 0.64) return AZUL;
  return BRANCO;
}

function png(tamanho) {
  const AMOSTRAS = 4; // 4x4 supersampling para bordas suaves
  const linhaBytes = tamanho * 3 + 1;
  const bruto = Buffer.alloc(linhaBytes * tamanho);
  for (let py = 0; py < tamanho; py++) {
    bruto[py * linhaBytes] = 0;
    for (let px = 0; px < tamanho; px++) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < AMOSTRAS; sy++)
        for (let sx = 0; sx < AMOSTRAS; sx++) {
          const c = cor((px + (sx + 0.5) / AMOSTRAS) / tamanho, (py + (sy + 0.5) / AMOSTRAS) / tamanho);
          r += c[0]; g += c[1]; b += c[2];
        }
      const n = AMOSTRAS * AMOSTRAS;
      const i = py * linhaBytes + 1 + px * 3;
      bruto[i] = Math.round(r / n);
      bruto[i + 1] = Math.round(g / n);
      bruto[i + 2] = Math.round(b / n);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(tamanho, 0);
  ihdr.writeUInt32BE(tamanho, 4);
  ihdr[8] = 8; // bits
  ihdr[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    bloco('IHDR', ihdr),
    bloco('IDAT', deflateSync(bruto, { level: 9 })),
    bloco('IEND', Buffer.alloc(0)),
  ]);
}

function bloco(tipo, dados) {
  const t = Buffer.from(tipo, 'ascii');
  const tam = Buffer.alloc(4);
  tam.writeUInt32BE(dados.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, dados])));
  return Buffer.concat([tam, t, dados, crc]);
}

const TABELA = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = TABELA[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

mkdirSync('public/icons', { recursive: true });
writeFileSync('public/icons/apple-touch-icon.png', png(180));
writeFileSync('public/icons/icone-192.png', png(192));
writeFileSync('public/icons/icone-512.png', png(512));

// SVG para a aba do navegador
const dentes = [];
for (let i = 0; i < 4; i++) {
  dentes.push(`L${71 - i * 10.5 - 5.25} 81.25 L${71 - (i + 1) * 10.5} 76`);
}
writeFileSync(
  'public/icons/icone.svg',
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="#1d3fbf"/>` +
    `<path d="M29 20H71V76 ${dentes.join(' ')}Z" fill="#fff"/>` +
    `<path d="M36 30.5H62M36 40H56M36 49.5H60" stroke="#9dabe6" stroke-width="3.5"/>` +
    `<rect x="36" y="60" width="28" height="6" fill="#1d3fbf"/></svg>\n`,
);
console.log('Ícones gerados em public/icons/');
