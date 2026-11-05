# Fina — Plano da repaginação (etapa 12)

> O que foi pedido: passar pela aplicação inteira procurando problemas e falhas
> de desenho, olhar o que outros aplicativos de finanças fazem bem, avaliar a
> arquitetura de serviços, e repaginar a interface com foco em UX — com o
> Nubank como principal referência, paleta tirada de um livro e escolha de
> tema claro, escuro ou do sistema.
>
> A criptografia dos dados fica de fora daqui, de propósito: é a próxima
> conversa, e este documento termina listando o que ela precisa saber.

---

## 1. Decisões tomadas com o dono do projeto

| Pergunta                | Resposta                                                                                                                                                               |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Paleta                  | **Nº 286 "Ardósia"** do livro _A Dictionary of Color Combinations_ (Sanzo Wada, 1933), escolhida entre oito combinações mostradas aplicadas ao app, em claro e escuro. |
| Paleta por usuário?     | **Não.** Uma paleta só para todo mundo; o que cada pessoa escolhe é **claro, escuro ou sistema**.                                                                      |
| Integração com bancos   | **Melhorar a importação**, continuando 100% local. Nada de agregador de Open Finance por enquanto (os dados passariam por terceiros).                                  |
| Quem usa                | **Família e alguns amigos** — pensar como produto aberto ao público: cadastro claro, primeiro uso guiado, cada um com seu espaço.                                      |
| Fundir ou remover telas | **Pode.** Nenhuma regra de negócio some; muda onde ela aparece.                                                                                                        |

---

## 2. O que os outros fazem bem, e o que o Fina pega de cada um

| Referência               | O que vale copiar                                                                                                                                                                                                                                     | Como entra no Fina                                                                                           |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| **Nubank**               | Uma tela inicial que responde "quanto eu tenho" antes de qualquer coisa; o **olho que oculta os valores** (privacidade em público); a fileira de **atalhos redondos** com as ações do dia; cartão de crédito como um bloco com fatura atual e limite. | Início reescrito nesse formato; modo "ocultar valores" global e persistente; ações rápidas; bloco do cartão. |
| **C6 / bancos digitais** | Modo escuro de verdade, não um filtro invertido; números grandes com espaçamento fechado; hierarquia por tamanho, não por caixas.                                                                                                                     | Paleta escura escolhida (não invertida), tipografia numérica, menos bordas.                                  |
| **Mobills / Organizze**  | Lançar a partir da **notificação do banco** (eles leem a notificação do celular; aqui, sem permissão de sistema, a pessoa **cola** o texto). Extrato agrupado por dia. Categorias com ícone.                                                          | "Colar notificação" vira lançamento pré-preenchido; extrato por dia com total diário; círculos de categoria. |
| **YNAB**                 | Cada real com destino; conferir o mês antes de fechá-lo.                                                                                                                                                                                              | O "Fecho do mês" deixa de ser uma tela solta e vira o cartão "Para revisar" do Início.                       |
| **Monarch**              | Feito para casal/família: tudo compartilhado, cada um com seu login.                                                                                                                                                                                  | O Fina já tem espaços e convites; o redesenho deixa isso discreto e explica no primeiro uso.                 |
| **Copilot**              | Recorrências detectadas viram sugestões de uma linha, com o fato medido ("6 cobranças, todo dia 12").                                                                                                                                                 | As sugestões saem do menu e aparecem como aviso no Início, com contagem.                                     |

Fontes: [Mobills — apps de controle financeiro 2026](https://www.mobills.com.br/blog/apps-de-controle-financeiro/), [Serasa — aplicativos de controle financeiro](https://www.serasa.com.br/ensina/suas-economias/aplicativo-controle-financeiro), [Tecnoblog — Nubank adota cards na vertical](https://tecnoblog.net/368511/nubank-simplifica-interface-do-app-e-adota-cards-na-vertical/), [Rest of World — Nubank](https://restofworld.org/2023/nubank-digital-bank-success/), [Asian Efficiency — Copilot × Monarch × YNAB](https://www.asianefficiency.com/technology/copilot-money-vs-monarch-vs-ynab/), [UsabilityGeek — "Hide my account balance, please"](https://medium.com/usabilitygeek/hide-my-account-balance-please-a-zenith-bank-mobile-app-ux-review-c7d338438f8).

---

## 3. Auditoria

### 3.1 Defeitos encontrados (e corrigidos nesta etapa)

| Onde                 | O que estava errado                                                                                                                                                                                                                                                                                      | Correção                                                                                                       |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `.env.example`       | `JWT_SECRET=troque-isto` tem 11 caracteres e a validação exige 16. Seguir o README ao pé da letra (`cp .env.example .env`) dava uma API que **não sobe**.                                                                                                                                                | Valor de exemplo longo o bastante, e a API **recusa** subir em produção enquanto ele não for trocado.          |
| Cookie de sessão     | `Secure` sempre que `NODE_ENV=production` — e o Docker roda em produção. Quem abre o Fina pelo celular na rede de casa (`http://192.168.x.x:3000`) faz login "com sucesso" e nunca entra: o browser descarta cookie `Secure` vindo de HTTP. Para uso em família, isso trava justamente o caso principal. | `COOKIE_SECURE=auto`: o cookie é `Secure` quando o browser usou HTTPS, lido do `X-Forwarded-Proto` do proxy.   |
| Limite de tentativas | A API não confiava no proxy, então **todo** request chegava com o IP do Next. O limite de 10 logins por minuto era da casa inteira: alguém errando a senha trancava todo mundo.                                                                                                                          | `trust proxy` para endereços de rede local; o limite volta a ser por pessoa.                                   |
| `docker-compose.yml` | Postgres (com a senha do exemplo), NATS, monitor do NATS, Mailpit e API publicados em **todas** as interfaces. Na rede de casa, qualquer aparelho alcançava o banco.                                                                                                                                     | Tudo em `127.0.0.1`, menos o `web` — que é a porta da aplicação.                                               |
| README / seed        | O README diz que `pnpm db:seed` cria `demo@fina.local`. O seed não cria usuário nenhum.                                                                                                                                                                                                                  | `pnpm demo`: seis meses de dados plausíveis, criados **pela API** (mesmo caminho de escrita da tela).          |
| Importação CSV       | O CSV do **cartão** Nubank traz compras com valor **positivo**. O parser lê positivo como receita: importar a fatura viraria R$ 3.000 de "entrada".                                                                                                                                                      | `invertSign` no mapeamento e modelos prontos por banco que já sabem disso.                                     |
| Início               | "Patrimônio R$ 47 mil" ao lado de "saldo final de novembro R$ 54 mil" com sobra **negativa** no mês. As duas contas estão certas — patrimônio desconta a dívida inteira do cartão (inclusive parcelas de 2027), a previsão é de **caixa** —, mas a tela mistura as bases sem dizer.                      | O número principal passa a ser **saldo em contas** (caixa, a mesma base da previsão); patrimônio vira detalhe. |
| Lançamentos          | Sem filtro, a lista abre com as **parcelas futuras** no topo ("Notebook 10/10 — 14 mai", sem o ano, que é 2027).                                                                                                                                                                                         | Abre no mês corrente, agrupada por dia; data com ano quando não é o ano atual.                                 |
| Início, celular      | "Plano de poupança" estoura a largura em 390px (o valor sai da tela).                                                                                                                                                                                                                                    | Bloco reescrito.                                                                                               |
| Planejamento         | Item `VARIABLE` sem histórico mostra **R$ 0,00 "estimada"** em todos os meses, e o "Ainda vem neste mês" do Início lista "Energia R$ 0,00".                                                                                                                                                              | A tela diz "sem estimativa ainda" em vez de afirmar zero.                                                      |

### 3.2 Problemas de experiência

1. **Não existe primeiro lugar no Início.** Dez blocos de peso parecido; análise ("fixo e escolha", essencial × supérfluo) disputa espaço com o que se olha todo dia.
2. **Onze destinos no menu**, dois deles (Sugestões, Fecho do mês) são telas que se visitam uma vez por mês, ou nunca, porque ninguém lembra que existem.
3. **No celular, a barra de baixo é uma lista de atalhos**, sem a ação principal no centro; o botão "+" flutua por cima do conteúdo.
4. **Nenhuma privacidade em público**: abrir o app no ônibus mostra o patrimônio para quem estiver do lado.
5. **Lançar é sempre digitar tudo.** Não há atalho para o caso mais comum — a notificação do banco que acabou de chegar.
6. **Tema escondido** no menu do usuário, sem página de preferências de aparência.
7. **Formulários de data** dependem do seletor nativo, que mostra `mm/dd/yyyy` em sistemas em inglês.

### 3.3 Arquitetura — a parte de "microsserviços"

O Fina **não** é uma arquitetura de microsserviços, e isso é uma qualidade: é um
**monólito modular com dois processos** (API e worker) que conversam por eventos
no NATS JetStream, com outbox transacional. Avaliação:

| Ponto                                                       | Veredito                                                                                                                                                                                                             |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fronteira API × worker (síncrono × assíncrono)              | **Certa.** Separar por entidade (transação, fatura, orçamento) criaria consistência eventual onde o domínio exige consistência forte.                                                                                |
| Outbox + `ProcessedEvent` + DLQ                             | **Bem feito.** Nenhum evento sai sem o dado gravado; reprocessar é idempotente.                                                                                                                                      |
| Um banco para os dois processos                             | **Certo** para o porte. "Um banco por serviço" aqui só traria sincronização.                                                                                                                                         |
| Regras de camada no ESLint                                  | **Ótimo.** A arquitetura se defende sozinha no CI.                                                                                                                                                                   |
| Peso operacional (NATS + worker + Mailpit para uma família) | **Aceitável**, porque o `docker compose` esconde. Não vale dividir mais nada; o próximo passo, se um dia for preciso, é réplica da API — que já é stateless.                                                         |
| SSE pelo NATS core                                          | Correto (toda réplica recebe). Se o NATS cair, a API não sobe: ok com o `healthcheck` do compose.                                                                                                                    |
| Rede e borda                                                | Era o ponto fraco (ver 3.1: portas abertas, IP do proxy, cookie). Para uso **fora de casa**, a recomendação é um túnel com HTTPS (Tailscale ou Cloudflare Tunnel) na frente do `web`, nunca abrir porta no roteador. |

### 3.4 Funções: o que sai, o que se funde, o que entra

**Fundidas (a função continua, muda o lugar):**

- **Sugestões** → aviso no Início ("3 cobranças se repetem todo mês") e aba dentro de Planejamento.
- **Fecho do mês** → cartão "Para revisar" no Início, que aparece com os passos que faltam; a tela completa continua acessível por ele.
- **Fixo e escolha / essencial × não essencial** → saem do Início e ficam em Relatórios, que é onde análise mora.
- **Plano de poupança** no Início → resumido dentro do bloco de metas.
- **Lista de previstos duplicada** sob a grade do Planejamento → recolhida.

**Novas nesta etapa:**

- Ocultar valores (olho no topo, lembrado entre visitas).
- Ações rápidas no Início: lançar, transferir, colar notificação, importar extrato, pagar fatura.
- Colar notificação → lançamento pré-preenchido (parser puro em `shared/parsers`, com testes).
- Modelos de extrato por banco reconhecidos pelo cabeçalho — Nubank (conta e fatura do cartão) e Inter —, e para os demais um palpite pelos nomes das colunas que entende entrada e saída em colunas separadas e nunca toma o saldo por valor. O cabeçalho é achado mesmo com linhas de conta e período antes dele.
- Importar a fatura do cartão (a tela escondia os cartões; a confirmação já resolvia a fatura pela data).
- Arrastar e soltar o arquivo na importação.
- Configurações → Aparência (claro, escuro, sistema) e Privacidade (abrir com valores ocultos).

**Propostas para depois (registradas, não feitas aqui):**

- **Conciliação do lançamento DIGITADO com o previsto**: a importação já faz
  isso (UC-112 — a linha do extrato que bate com uma ocorrência prevista é
  oferecida como confirmação dela), mas um aluguel lançado à mão, sem passar
  por "confirmar" no Planejamento, não realiza o previsto, e a previsão conta
  os dois. O formulário deveria oferecer o vínculo quando conta, categoria,
  valor e data batem. Mexe na regra da etapa 4 e merece etapa própria.
- **Estimativa variável com fallback** na mediana da categoria quando o item ainda não tem realização.
- **Divisão de despesas** entre membros do espaço (quem pagou, quem deve).
- **Calendário de contas** (mês em grade com vencimentos).
- Open Finance via agregador, se um dia a decisão sobre terceiros mudar.

---

## 4. Sistema visual novo

**Paleta — Wada nº 286.** Quatro cores do livro, cada uma com um papel só:

| Papel        | Cor do livro            | Claro (texto)          | Escuro (texto)         |
| ------------ | ----------------------- | ---------------------- | ---------------------- |
| Marca e ação | Violet Blue `#40456a`   | `oklch(0.42 0.08 277)` | `oklch(0.79 0.07 277)` |
| Entrada      | Peacock Blue `#00939b`  | calculado para ≥ 4,6:1 | calculado para ≥ 4,8:1 |
| Saída        | Burnt Sienna `#ae5224`  | calculado para ≥ 4,6:1 | calculado para ≥ 4,8:1 |
| Aviso        | Orange Yellow `#fcb315` | calculado para ≥ 4,6:1 | calculado para ≥ 4,8:1 |

Os neutros carregam um fio do matiz da marca (277°), e as variantes de claro e
escuro foram calculadas em OKLCH a partir das cores do livro, com o contraste
de **todo** par texto/fundo verificado (≥ 4,5:1 para texto, ≥ 3:1 para
marcas de gráfico). Os valores exatos estão em `frontend/web/src/app/globals.css`.

**Tipografia:** Plus Jakarta Sans — geométrica, amigável, com algarismos
tabulares (`tnum`) para as colunas de dinheiro. Substitui a Inter.

**Ícones:** Lucide (já era a biblioteca), com categorias em círculos.

**Formas:** raio maior (cartões 20px, botões em pílula), cabeçalho do Início
com o degradê da marca, menos bordas e mais espaço.

---

## 5. Execução

| #   | Entrega                                                                                | Verificação                                                     |
| --- | -------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| 1   | Correções de backend e infraestrutura (3.1) + `pnpm demo`                              | typecheck, lint, testes; API sobe com o `.env.example`          |
| 2   | Tokens Ardósia (claro/escuro), tipografia, componentes base                            | contraste calculado; telas fotografadas nos dois modos          |
| 3   | Casca nova: lateral, barra de baixo com "+" central, topo com olho, sino e menu        | desktop 1440px e celular 390px                                  |
| 4   | Início no formato Nubank, com o que foi fundido (sugestões, fecho do mês)              | números conferidos contra a API; nada afirmado sem dado         |
| 5   | Extrato (lançamentos) por dia, no mês corrente                                         | parcelas futuras fora do topo                                   |
| 6   | Ocultar valores, Configurações → Aparência e Privacidade                               | persistência entre recargas; sem flash de tema                  |
| 7   | Importação: modelos por banco, inversão de sinal, arrastar e soltar; colar notificação | testes unitários dos parsers com amostras reais de cada formato |
| 8   | Telas de entrada (login, cadastro) e primeiro uso                                      | fluxo de cadastro do zero até o primeiro lançamento             |
| 9   | Passada final em todas as telas, claro/escuro, celular/desktop                         | capturas; nenhum erro no console                                |

---

## 6. Para a conversa da criptografia

O que ela vai encontrar, para não começar do zero:

- **Onde está o dado sensível:** `Transaction.description`/`notes`, nomes de
  contas e metas, anexos em `data/uploads` (extratos e comprovantes, em
  claro no disco), `ImportRow` (linhas cruas de extrato), `AuditLog` (antes e
  depois de toda mutação — guarda cópias dos campos).
- **O que já é seguro:** senhas com argon2; refresh token opaco guardado por
  hash; cookie `httpOnly`.
- **Pontos de decisão:** criptografia em repouso do volume (LUKS/BitLocker) ×
  por coluna (pgcrypto ou na aplicação) × de ponta a ponta por espaço (chave
  derivada da senha dos membros — impede busca e relatórios no servidor);
  backup (`pnpm backup`) hoje gera dump em claro.
- **Transporte:** HTTP dentro de casa; para acesso externo, HTTPS por túnel
  (ver 3.3).
