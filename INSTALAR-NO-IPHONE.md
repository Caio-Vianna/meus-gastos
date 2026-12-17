# Instalar o Meus Gastos no iPhone

Endereço do app: **https://caio-vianna.github.io/meus-gastos/**

O site é público, mas **os seus gastos nunca saem do iPhone**: ficam guardados no próprio aparelho (IndexedDB). O app não tem
login, não manda nada para a internet e funciona sem conexão depois da primeira abertura.

## 1. Instalar na Tela de Início

1. Abra o endereço acima **no Safari** (outros navegadores do iPhone podem não oferecer a opção de instalar).
2. Toque no botão **Compartilhar** (quadrado com a seta para cima).
3. Role e toque em **Adicionar à Tela de Início**.
4. Deixe o nome "Gastos" (ou o que preferir) e toque em **Adicionar**.
5. A partir de agora, **abra sempre pelo ícone** da Tela de Início. O app instalado guarda os dados separado do Safari: o que
   você lançar no ícone não aparece numa aba do Safari, e vice-versa.

Para conferir que funciona sem internet: abra o app uma vez com internet, feche, ative o Modo Avião e abra de novo pelo ícone.

## 2. Primeiros ajustes (aba Ajustes)

- **Cartões e contas**: cadastre apelido, banco (escrito como aparece nos avisos), tipo e, se quiser, os 4 últimos dígitos.
  Nunca o número completo. Para crédito, informe os dias de fechamento e vencimento.
- **Categorias e limites**: ajuste os limites mensais; o app avisa em 80% e 100%.
- **Regras por loja**: já vêm algumas (iFood, Uber, Uber Eats…). Ao corrigir a categoria de um gasto importado, o app pergunta se
  deve valer para as próximas compras da loja.

## 3. Backup (importante)

Se o iPhone apagar os dados do app (por exemplo, ao remover o ícone), só o backup traz eles de volta.

- **Ajustes → Exportar backup → Salvar em Arquivos** e escolha uma pasta no **iCloud Drive**.
- O app mostra a data do último backup e lembra depois de 30 dias.
- Para voltar: **Ajustes → Restaurar de um arquivo**. O app confere o arquivo e pede confirmação antes de substituir os dados.

## 4. Atalhos: gravar os avisos do banco no gastos.txt

O iPhone não deixa nenhum app ler as notificações de outro app. Quem grava os avisos é uma **automação do app Atalhos**, que
acrescenta cada aviso ao arquivo `gastos.txt`. Depois você importa esse arquivo no Meus Gastos.

Os nomes das ações podem variar um pouco conforme a versão do iOS. Não consegui testar no seu iPhone: confira o primeiro
registro gravado e me avise se o app não entender algum.

### Opção A: o banco avisa por SMS ou iMessage

1. Atalhos → **Automação** → **Nova Automação** → **Mensagem**.
2. Em **Remetente**, escolha o contato do banco (ou use **Mensagem Contém** com uma palavra como "Compra").
3. Marque **Executar Imediatamente** (sem pedir confirmação) e toque em **Seguinte** → **Nova Automação em Branco**.
4. Adicione as ações, nesta ordem:
   1. **Data Atual**.
   2. **Formatar Data**: formato **ISO 8601**, com hora. Fica algo como `2026-01-15T12:30:45-03:00`.
   3. **Texto**, com exatamente estas três partes, uma por linha:
      ```
      ###
      [Data Formatada] | Banco Exemplo
      [Entrada do Atalho → Conteúdo]
      ```
      Troque "Banco Exemplo" pelo nome do banco **igual ao cadastrado em Cartões e contas**.
   4. **Acrescentar ao Arquivo de Texto**: arquivo `gastos.txt`, na pasta **iCloud Drive/Atalhos**, com **Criar Nova Linha**
      ligado.
5. Repita para cada banco que manda SMS.

### Opção B: compras com Apple Pay (Carteira)

1. Atalhos → **Automação** → **Nova Automação** → **Transação**.
2. Escolha os cartões e marque **Executar Imediatamente**.
3. Ações:
   1. **Data Atual** → **Formatar Data** (ISO 8601, com hora).
   2. **Texto**:
      ```
      ###
      [Data Formatada] | Banco Exemplo
      Compra de [Valor] em [Comerciante]
      ```
      Se o "Valor" vier sem o "R$", escreva `Compra de R$ [Valor] em [Comerciante]`. Para separar cartões do mesmo banco,
      acrescente uma linha com `final 1234`, os 4 últimos dígitos do cartão daquela automação.
   3. **Acrescentar ao Arquivo de Texto**: `gastos.txt`, como na opção A.

### Opção C: o banco avisa por e-mail

Igual à opção A, mas com o gatilho **E-mail** (remetente do banco), usando o assunto e o corpo do e-mail no **Texto**.

> Se o banco só manda notificação pelo próprio app (sem SMS, e-mail ou Apple Pay), o Atalhos não consegue pegar. Nesse caso,
> use a importação de extrato (OFX ou CSV) ou lance à mão.

## 5. Importar

- **gastos.txt**: Ajustes → **Importar gastos.txt** → escolha o arquivo em iCloud Drive/Atalhos. Pode importar o arquivo
  inteiro sempre: o que já entrou não se repete. Antes de salvar, o app mostra o resumo (novos, a revisar, repetidos, ignorados).
- **Extrato OFX ou CSV**: baixe no app ou site do banco, salve em Arquivos e use **Ajustes → Importar extrato**. O app pergunta
  de qual cartão ou conta é, compara com o que já está lançado e só adiciona o que você marcar.

## 6. Atualizações

Quando houver uma versão nova, o app mostra "Nova versão do app instalada. Toque para recarregar." Seus dados continuam onde
estão.

## Problemas comuns

- **Não aparece "Adicionar à Tela de Início"**: abra o endereço no Safari, não dentro de outro app.
- **O app abriu vazio**: provavelmente foi aberto no Safari em vez do ícone (são armazenamentos separados).
- **"Armazenamento persistente não garantido"** em Ajustes: com o app instalado na Tela de Início, o iOS costuma manter os dados;
  mantenha os backups em dia de qualquer forma.
- **Privacidade do endereço**: todos os sites `caio-vianna.github.io/...` da mesma conta do GitHub compartilham a mesma origem no
  navegador. No app instalado no iPhone os dados ficam separados do Safari, mas evite publicar páginas de terceiros nessa conta.
