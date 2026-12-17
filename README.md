# Meus Gastos

Controle pessoal de gastos para iPhone, em português do Brasil. É um PWA: instala na Tela de Início e funciona offline.

App: **https://caio-vianna.github.io/meus-gastos/** · Para instalar no iPhone, veja [INSTALAR-NO-IPHONE.md](INSTALAR-NO-IPHONE.md).

## Privacidade

- Sem backend, login, analytics, anúncios ou IA externa.
- Os dados ficam só no aparelho, em IndexedDB. Nada é enviado para lugar nenhum.
- Uma Content Security Policy bloqueia qualquer conexão com outros domínios. Fontes, ícones e bibliotecas vão no próprio app.
- O app nunca pede senha nem número de cartão ou conta (só, opcionalmente, os 4 últimos dígitos).
- Os testes usam apenas dados fictícios. Arquivos `.txt`, `.ofx`, `.csv` e backups ficam fora do repositório (`.gitignore`).

## O que faz

- Lançamento manual com teclado numérico, categorias, limites mensais (avisos em 80% e 100%).
- Importação do `gastos.txt` gerado pelo Atalhos do iPhone, sem duplicar em reimportações.
- Importação de extratos OFX e CSV, comparando com o que já foi lançado.
- Cartões e contas: identifica o cartão dos avisos, mostra a fatura atual e o total por cartão.
- Gráfico de pizza por categoria, backup e restauração em JSON.

## Desenvolvimento

Requer Node.js 24.

```sh
npm install
npm run dev       # desenvolvimento em http://localhost:5190
npm test          # testes (Vitest)
npm run build     # build de produção em dist/
npm run preview   # serve o build em http://localhost:4190 (com service worker e CSP)
```

Valores são guardados em centavos inteiros; datas em `AAAA-MM-DD` no fuso America/Sao_Paulo.

## Publicação

Cada push na branch `main` roda os testes e, se passarem, publica no GitHub Pages
(`.github/workflows/publicar.yml`).
