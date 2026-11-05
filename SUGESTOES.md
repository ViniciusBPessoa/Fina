# Fina — Sugestões e próximos passos

> Escrito ao fim da etapa 12 (repaginação, importação por banco, caixa ×
> patrimônio), em novembro de 2026. Junta num lugar só o que ficou para
> depois: um furo a corrigir, as funções novas que valem a pena, em ordem, e o
> que **não** fazer agora. O plano e a auditoria da etapa 12 estão em
> [`docs/PLANO-UX.md`](./docs/PLANO-UX.md).

---

## Sumário

| #   | Item                                                                                       | Esforço | Por quê                                         |
| --- | ------------------------------------------------------------------------------------------ | ------- | ----------------------------------------------- |
| 0   | [Conferir na máquina](#0-conferir-na-máquina)                                              | P       | O worker não rodou de ponta a ponta na etapa 12 |
| 1   | [Não duplicar o lançamento manual](#1-não-duplicar-o-lançamento-feito-à-mão-na-importação) | M       | **Furo real**: colar + importar duplica         |
| 2   | [Categoria sugerida ao lançar](#2-categoria-sugerida-no-lançamento-digitado)               | P       | O passo mais chato de lançar                    |
| 3   | [Colar boleto ou Pix](#3-colar-boleto-ou-pix)                                              | M       | Conta a pagar em um toque, sem serviço de fora  |
| 4   | [Lembrete no celular](#4-lembrete-no-celular-web-push)                                     | M       | Hoje o aviso é só no app e por e-mail           |
| 5   | [Dividir despesas](#5-dividir-despesas--quem-deve-a-quem)                                  | G       | Família e amigos usando                         |
| 6   | [IR e retrospectiva do ano](#6-imposto-de-renda-e-retrospectiva-do-ano)                    | M       | Os comprovantes já estão anexados               |
| 7   | [Assinaturas](#7-assinaturas)                                                              | P       | A detecção de recorrência já existe             |
| 8   | [Reserva em meses](#8-reserva-de-emergência-em-meses)                                      | P       | Um número que diz mais que o saldo              |
| 9   | [Menores](#9-menores)                                                                      | —       | Calendário, compartilhar, conciliação, fallback |

P = pequeno (um dia ou menos) · M = médio (alguns dias) · G = grande (etapa
própria).

**Ordem sugerida:** 1 e 2 juntos (curtos, e o 1 corrige um furo), depois 3 e 4,
depois 5. A criptografia é a próxima conversa e pode vir antes de qualquer um
deles — ver [o final](#criptografia).

---

## 0. Conferir na máquina

- **Worker e NATS:** na etapa 12 o servidor NATS não pôde ser baixado no
  ambiente onde o trabalho foi feito, então o worker (que processa a
  importação e roda os crons de fechamento de fatura e avisos) **não foi
  exercitado de ponta a ponta**. Os testes de integração cobrem a importação
  — inclusive o CSV da fatura do Nubank —, mas vale subir tudo com
  `docker compose up` e fazer uma importação real de cada banco.
- **Node 24:** o `package.json` exige Node `>=24`. Com 22 o pnpm só avisa, mas
  é a versão que o CI e a imagem usam.
- **`pnpm demo`** cria a conta demo@fina.local / `fina-demo-123` com meses de
  histórico — bom para olhar as telas sem usar dado real.

---

## 1. Não duplicar o lançamento feito à mão na importação

**O problema.** A importação só reconhece como duplicata o que veio de OUTRA
importação: a comparação é pelo `importHash` (conta + data + valor +
descrição normalizada + identificador do banco), e lançamento digitado não tem
`importHash`. Então:

1. A compra no Ifood é lançada na hora pelo **Colar notificação** (descrição
   "Ifood").
2. No fim do mês o extrato é importado, com a linha "IFOOD \*IFOOD".
3. A revisão mostra a linha como nova e marcada. Confirmada, o gasto conta
   **duas vezes** no saldo, no orçamento e nos relatórios.

O "colar notificação" da etapa 12 deixou isso mais provável, porque incentiva
lançar na hora.

**A proposta.**

- Na montagem da revisão (`backend/packages/core/src/finance/imports.ts`, onde
  já se buscam `existing`, `rules` e `candidates` uma vez por arquivo), buscar
  também os lançamentos **sem `importHash`** da mesma conta, no intervalo de
  datas do arquivo ± 3 dias.
- Casar por **mesmo valor e mesmo tipo**, data a até 3 dias (a notificação é
  do dia da compra; o extrato pode trazer o dia da compensação). Descrição
  parecida desempata quando há mais de um candidato, mas não é exigida.
- A regra de casamento é pura e vai para `@fina/domain`, com testes, como
  `importHash`.
- A linha casada aparece como **"parece já lançado: Ifood, 03/11"**, desmarcada
  — igual à duplicata viva de hoje (UC-110) —, e a pessoa pode remarcar.
- Ao confirmar a revisão, o lançamento manual casado **recebe o `importHash`**
  da linha. Assim a próxima importação do mesmo extrato o reconhece pelo
  caminho que já existe.
- Cada lançamento manual casa com uma linha só (o primeiro que casar sai da
  lista de candidatos).

**Teste que prova:** lançar à mão "Ifood R$ 54,90" em 03/11, importar CSV com
"IFOOD \*IFOOD; -54,90; 04/11" → a linha vem desmarcada e apontando para o
lançamento; confirmar → um lançamento só, agora com `importHash`.

---

## 2. Categoria sugerida no lançamento digitado

**O problema.** As regras de categoria (`CategoryRule`, UC-044) só atuam na
importação. No formulário de lançamento e no "colar notificação" a pessoa
escolhe a categoria toda vez, mesmo para o Ifood de sempre.

**A proposta.**

- Ao digitar a descrição (com atraso de ~300 ms), o formulário pergunta à API a
  categoria sugerida: primeiro pela **regra** (`suggestCategory`, que já existe
  em `backend/packages/core/src/finance/rules.ts` e é a mesma que a importação
  usa), depois pelo **histórico** — a categoria mais usada nos
  últimos lançamentos com a mesma descrição normalizada.
- A sugestão **preenche** o campo e mostra de onde veio ("pela regra 'ifood'" ou
  "como da última vez"). Nunca grava sozinha — mesma filosofia das regras na
  importação.
- O "colar notificação" já abre o formulário preenchido, então ganha isso de
  graça.
- Endpoint de leitura no módulo de regras, por exemplo
  `GET /w/:wsId/category-rules/suggest?description=…&type=EXPENSE`; contrato
  em `shared/contracts`.

---

## 3. Colar boleto ou Pix

**A ideia.** Os números do boleto e o Pix copia e cola já carregam os dados
de que uma conta a pagar precisa. Dá para ler tudo **no próprio aparelho**,
sem serviço de fora, do mesmo jeito que `parseNotification` lê a notificação.

**Boleto bancário** (linha digitável de 47 dígitos):

- O 5º campo tem 14 dígitos: **fator de vencimento** (4) + **valor em
  centavos** (10).
- O fator conta dias a partir de uma data base. Ele chegou a 9999 em
  21/02/2025 e **recomeçou em 1000 em 22/02/2025** — o parser precisa tratar
  as duas janelas (escolher a data mais próxima de hoje).
- Validar os dígitos verificadores (módulo 10 nos três primeiros campos,
  módulo 11 no geral) antes de propor qualquer coisa: linha com DV errado é
  linha copiada errada.

**Boleto de arrecadação** (48 dígitos, começa com 8 — água, luz, telefone,
tributos): traz o **valor**, mas nem sempre o vencimento. Sem vencimento, a
tela pede a data.

**Pix copia e cola** (BR Code, formato EMV em pares tag-tamanho-valor):

- `59` nome de quem recebe, `60` cidade, `54` **valor** (opcional — no QR
  dinâmico costuma faltar), `26` chave ou URL, `63` CRC16 (validar).

**Na tela:** uma entrada nova nas ações rápidas, **"Colar boleto ou Pix"**, que
mostra "o que eu entendi" (valor, vencimento, quem recebe) e oferece:

- **Conta a pagar** → previsto de ocorrência única no Planejamento, na data do
  vencimento;
- **Já paguei** → lançamento de despesa, pelo formulário de sempre.

O parser vai para `shared/parsers` (`boleto.ts`, `pix.ts`), puro e com testes,
ao lado de `notification.ts`. Nada é gravado sem passar pela tela.

---

## 4. Lembrete no celular (Web Push)

**O problema.** O Fina já é instalável (PWA: `manifest.ts`, `public/sw.js`),
mas os avisos só chegam dentro do app e por e-mail
(`NotificationPreference.inApp` / `email`). Aviso de vencimento que só aparece
quando se abre o app chega tarde.

**A proposta.**

- Os tipos de aviso já existem (`NOTIFICATION_TYPES` em
  `shared/contracts/src/notifications.ts`); o push é só um canal novo para
  eles. Os que valem um toque no celular: **conta vence** (`PLANNED_DUE`),
  **fatura vence em breve** (`INVOICE_DUE_SOON`), **orçamento no limite**
  (`BUDGET_THRESHOLD`), **saldo vai ficar negativo**
  (`FORECAST_NEGATIVE_BALANCE`) e **importação pronta para revisar**
  (`IMPORT_READY`).
- **Web Push** com chaves VAPID:
  - tabela `PushSubscription` (usuário, endpoint, chaves, aparelho, criada em);
  - coluna `push` em `NotificationPreference`, ao lado de `inApp` e `email`;
  - o worker já reage aos eventos que geram notificação — o envio é mais um
    canal ali, com a biblioteca `web-push`;
  - `sw.js` ganha os handlers `push` e `notificationclick` (abrir a tela
    certa);
  - assinatura expirada (HTTP 404/410 no envio) é apagada.
- **iPhone:** só funciona com o Fina adicionado à tela inicial e iOS 16.4 ou
  mais novo. A tela de preferências precisa explicar isso em vez de mostrar um
  botão que não faz nada.
- **Privacidade:** o texto do push passa pelo servidor do fabricante (Google,
  Apple). Mandar "A fatura do cartão vence em 3 dias", **sem valor**, e
  mostrar o valor só dentro do app. Encaixa com a conversa da criptografia.

---

## 5. Dividir despesas — quem deve a quem

Já estava em "propostas para depois" no `PLANO-UX.md`; com família e amigos
usando, sobe de prioridade. Viagem, churrasco, contas da casa.

- Um lançamento pode ser **dividido** entre membros do espaço — e também entre
  pessoas sem conta no Fina (só o nome), para os amigos que não usam.
- Divisão igual, por valor ou por porcentagem.
- Uma tela **"Acertos"**: quanto cada um deve a quem, já compensado (A deve 50
  a B e B deve 30 a A → A deve 20 a B).
- **Registrar o acerto** gera a transferência/recebimento de verdade, para o
  saldo bater.
- Decisão a tomar antes: no relatório, a despesa dividida conta **inteira** ou
  só a **sua parte**? (A parte é o mais honesto para orçamento; o valor inteiro
  é o que saiu da conta. Provavelmente: saldo pelo inteiro, orçamento e
  relatório pela parte.)

Mexe no modelo de dados e no relatório — etapa própria.

---

## 6. Imposto de Renda e retrospectiva do ano

- Marcar categorias como **dedutíveis** (saúde, educação, previdência PGBL,
  pensão) — uma vez, nas configurações da categoria.
- Uma tela **"Imposto de Renda — ano 2026"**: os lançamentos dedutíveis
  agrupados, com os **comprovantes já anexados** (`Attachment`) e o aviso dos
  que estão sem comprovante.
- Exportar a lista (CSV e PDF) e os anexos num `.zip`.
- A mesma tela vira a **retrospectiva**: para onde foi o dinheiro no ano, o mês
  mais caro, quanto sobrou, quanto as metas andaram.

A temporada da declaração é de março a maio: vale estar pronto em fevereiro.

---

## 7. Assinaturas

As Sugestões (etapa 11) já detectam cobranças que se repetem. Falta:

- uma lista **"Assinaturas"** com o total por mês e por ano ("R$ 187,40/mês,
  R$ 2.248,80/ano");
- aviso quando o **preço sobe** ("Spotify foi de R$ 21,90 para R$ 23,90") —
  comparar a ocorrência com as anteriores do mesmo previsto ou padrão;
- aviso de cobrança que **parou** (talvez tenha cancelado e esquecido o
  previsto — já é o "previsto parado" das Sugestões).

Cálculo na leitura, como o resto das Sugestões; nada de tabela nova.

---

## 8. Reserva de emergência em meses

- Mostrar **"sua reserva cobre 4,2 meses do seu custo de vida"**.
- Custo de vida = média das despesas dos últimos 6 meses (os relatórios já
  calculam). A reserva = saldo das contas marcadas como reserva (ou de uma meta
  marcada como reserva de emergência).
- No Início, dentro do bloco de metas; a referência comum é de 3 a 6 meses.

---

## 9. Menores

- **Calendário de contas:** o mês em grade com vencimentos e fechamento de
  fatura (já estava no `PLANO-UX.md`).
- **Receber pelo "Compartilhar" do celular** (Web Share Target): compartilhar o
  CSV/OFX ou o texto da notificação direto do app do banco para o Fina. **Só
  Android** com o Fina instalado; no iPhone não existe.
- **Conciliação do lançamento DIGITADO com o previsto** (do `PLANO-UX.md`): um
  aluguel lançado à mão, sem "confirmar" no Planejamento, não realiza o
  previsto e a previsão conta os dois. O formulário deveria oferecer o vínculo
  quando conta, categoria, valor e data batem. É parente do item 1 — vale fazer
  junto ou logo depois.
- **Estimativa variável com fallback** na mediana da categoria quando o
  previsto ainda não tem realização (do `PLANO-UX.md`).
- **Atalho ⌘K / Ctrl+K** no computador: busca de lançamento, ir para tela e
  "novo lançamento" num lugar só (os atalhos de uma tecla, como `n`, já
  existem em `features/shortcuts`; falta a paleta).

---

## O que não fazer agora

- **Chat ou assistente com IA sobre as finanças.** Hoje o Fina não tem nenhum
  agente nem prompt: toda a "inteligência" é regra fixa e testada (leitor de
  notificação, regras de categoria, sugestões, previsão). IA aqui significa
  mandar lançamentos para um serviço de fora; essa decisão vem **depois** de
  definir o que fica cifrado. Se um dia entrar: opcional por espaço, mandando
  agregados e não lançamentos, e sempre propondo pela mesma tela de
  confirmação — nunca gravando sozinha.
- **Open Finance / agregador.** Decidido na etapa 12: o Fina fica 100% local, e
  a importação foi melhorada no lugar.
- **Investimentos com cotação.** Muito trabalho (fontes de preço, proventos,
  IR de renda variável) para pouco uso. Uma conta "Investimentos" com o saldo
  atualizado à mão resolve o patrimônio.
- **Ditado por voz.** Descartado.
- **Gamificação** (pontos, medalhas). Não combina com uma ferramenta de
  decisão.

---

## Criptografia

É a próxima conversa. O que ela precisa saber está em
[`docs/PLANO-UX.md` §6](./docs/PLANO-UX.md#6-para-a-conversa-da-criptografia):
onde está o dado sensível (descrições, anexos em `data/uploads`, `ImportRow`,
`AuditLog`), o que já é seguro (argon2, refresh token por hash, cookie
`httpOnly`), os pontos de decisão (volume × coluna × ponta a ponta) e o backup,
que hoje gera dump em claro.

Itens desta lista que dependem dela: **4** (texto do push sem valor) e o
**assistente com IA**, se um dia for feito.
