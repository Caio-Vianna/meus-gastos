/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

// Política de segurança: o app só pode carregar e conversar com ele mesmo.
// Qualquer fetch, fonte, imagem ou script de outro domínio é bloqueado pelo navegador.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

/** Coloca a CSP no index.html do build (no modo dev o Vite precisa de scripts inline). */
function politicaDeSeguranca(): Plugin {
  return {
    name: 'meus-gastos-csp',
    apply: 'build',
    transformIndexHtml: (html) =>
      html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
  };
}

/** Gera dist/sw.js com a lista de todos os arquivos do build, para funcionar offline. */
function serviceWorker(): Plugin {
  let saida = 'dist';
  return {
    name: 'meus-gastos-sw',
    apply: 'build',
    configResolved(c) {
      saida = c.build.outDir;
    },
    closeBundle() {
      const arquivos: string[] = [];
      const hash = createHash('sha256');
      const andar = (pasta: string) => {
        for (const nome of readdirSync(pasta).sort()) {
          const caminho = join(pasta, nome);
          if (statSync(caminho).isDirectory()) andar(caminho);
          else if (nome !== 'sw.js') {
            arquivos.push(relative(saida, caminho).split(sep).join('/'));
            hash.update(nome).update(readFileSync(caminho));
          }
        }
      };
      andar(saida);
      const versao = hash.digest('hex').slice(0, 12);
      const lista = ['./', ...arquivos.map((a) => `./${a}`)];
      const modelo = readFileSync('src/sw-modelo.js', 'utf8');
      writeFileSync(
        join(saida, 'sw.js'),
        modelo.replace('__VERSAO__', versao).replace('__ARQUIVOS__', JSON.stringify(lista, null, 2)),
      );
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), politicaDeSeguranca(), serviceWorker()],
  build: {
    target: 'es2022',
    sourcemap: false,
  },
  server: {
    port: 5190,
    strictPort: true,
  },
  preview: {
    port: 4190,
    strictPort: true,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
