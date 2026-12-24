# Fina

Planejamento financeiro pessoal e familiar, para rodar na sua própria máquina.
Seus dados ficam no seu computador: não há nuvem, não há conta em serviço
nenhum, e nada sai daí sem você mandar.

O Fina responde três perguntas que uma planilha responde mal:

- **Quanto eu tenho hoje**, somando todas as contas e descontando o cartão.
- **Quanto vou ter nos próximos meses**, considerando o que já está combinado —
  contas fixas, parcelas do cartão, faturas em aberto — em três cenários.
- **Para onde o dinheiro foi**, por categoria, por mês e comparado ao que você
  tinha planejado gastar.

Ele é **multiusuário**: você convida quem divide as contas com você, e os dois
enxergam o mesmo espaço, ao vivo. Uma pessoa lança no celular e a tela da outra
se atualiza sozinha.

---

## O que você precisa

- **Docker** (Desktop no Windows e no Mac, Engine no Linux)
- **Node 24** e **pnpm 11** — só se for rodar em modo de desenvolvimento

Se for usar o modo Docker completo, o Node e o pnpm não são necessários.

## Subir a aplicação

```bash
git clone <url-do-repositorio> fina
cd fina
cp .env.example .env          # e troque o JWT_SECRET: com o de exemplo a API não sobe
docker compose --profile full up -d
```

Abra <http://localhost:3000>. A primeira conta criada vira o **administrador**
do sistema.

| Onde                             | O quê                                 |
| -------------------------------- | ------------------------------------- |
| <http://localhost:3000>          | a aplicação                           |
| <http://localhost:8025>          | os e-mails que ela enviaria (Mailpit) |
| <http://localhost:3001/api/docs> | a documentação da API                 |

A primeira subida leva alguns minutos montando as imagens. As seguintes são
rápidas. A migração do banco roda sozinha, e o worker só sobe depois que ela
termina.

Para derrubar tudo sem perder nada: `docker compose --profile full down`.
Para derrubar **e apagar os dados**: `docker compose --profile full down -v`.

## Rodar em modo de desenvolvimento

```bash
pnpm install
docker compose up -d          # só banco, NATS e servidor de e-mail de teste
pnpm db:migrate
pnpm dev
pnpm demo                     # opcional, com a API no ar: cria um espaço de demonstração
```

| Onde                             | O quê                                 |
| -------------------------------- | ------------------------------------- |
| <http://localhost:3000>          | a aplicação                           |
| <http://localhost:8025>          | os e-mails que ela enviaria (Mailpit) |
| <http://localhost:3001/api/docs> | a documentação da API                 |

O `pnpm demo` cria o usuário `demo@fina.local` com a senha `fina-demo-123` e
seis meses de dados plausíveis — contas, cartão com parcelamento, faturas pagas,
previstos, orçamentos e metas. Ele escreve pela API, então precisa dela no ar, e
não duplica nada se rodar de novo.

### Abrir no celular, na rede de casa

Descubra o IP do computador (`ipconfig` no Windows, `ip addr` no Linux) e abra
`http://<ip>:3000` no celular. O cookie de sessão segue o protocolo do browser
(`COOKIE_SECURE=auto`), então o login funciona em HTTP dentro de casa. Para usar
**fora** de casa, ponha um túnel com HTTPS na frente da porta 3000 (Tailscale ou
Cloudflare Tunnel) em vez de abrir porta no roteador.

---

## Como usar

**Comece pelas contas.** Cadastre onde o seu dinheiro está: conta corrente,
poupança, dinheiro em espécie, cartão de crédito. O saldo inicial é o que tem
hoje; o Fina calcula o resto a partir dos lançamentos.

**Depois o que se repete todo mês.** Em _Planejamento_, cadastre o salário, o
aluguel, as assinaturas. O que varia (luz, supermercado) pode entrar como uma
faixa de valores ou como uma média das últimas vezes. É isso que alimenta a
previsão — sem esse passo, o Fina só sabe o passado.

**Aí é só manter em dia.** Lance o que acontece, ou importe o extrato do banco
em _Importar_ (OFX ou CSV). A importação nunca grava nada sem você conferir:
ela mostra o que leu, marca o que parece repetido e sugere categorias.

### O que vale saber

**Transferência é um lançamento só.** Sair de uma conta e entrar na outra é um
registro, não dois — e ela não aparece como receita nem como despesa em
relatório nenhum. É dinheiro mudando de lugar.

**Cartão não tem "pagar a conta do cartão" como despesa.** A despesa foi a
compra, no mês em que ela aconteceu. Pagar a fatura é uma transferência da conta
para o cartão. Contar as duas coisas somaria o mesmo dinheiro duas vezes.

**Fatura paga não pode ser editada.** Se precisar corrigir uma compra que já
está numa fatura quitada, remova o pagamento, corrija e pague de novo — a tela
diz isso quando você tenta.

**Pendente não é o mesmo que efetivado.** Um lançamento `pendente` entra no
saldo projetado e fica de fora do saldo real. É como se lança o que está
combinado mas ainda não caiu.

**Os três cenários da previsão não são otimismo e pessimismo em cima do mesmo
número.** O conservador é o **pior caso** — receita só se for certa, despesa
inteira. O otimista é o espelho. Se os dois fecharem no azul, é porque fecha
mesmo.

---

## Operação

### Backup

```bash
pnpm backup
```

Gera `data/backups/<timestamp>/` com o dump do banco e os arquivos enviados.
Guarde essa pasta onde o computador não alcança.

### Restaurar

```bash
pnpm restore data/backups/20260315-030000
```

Pede confirmação, porque apaga o conteúdo atual do banco. O NATS não é
restaurado — ele é transporte, e o que ficou pendente volta a ser publicado
sozinho.

### Administração

Quem tem o papel `ADMIN` encontra em **Administração**, dentro de **Tudo**:

- quem usa o sistema, com último acesso — e **nenhum dado financeiro**;
- desativar uma conta, o que derruba as sessões abertas na hora;
- abrir e fechar o cadastro de novas contas (o convite continua funcionando);
- gerar um link de redefinição de senha, para quando não há e-mail configurado;
- a saúde do sistema: NATS, fila de eventos e última execução de cada tarefa
  automática;
- reprocessar eventos que falharam.

**O administrador não vê o dinheiro de ninguém.** Para ver as finanças de um
espaço é preciso ser membro dele, e isso vale para ele como vale para qualquer
um.

### E-mail

Sem `SMTP_HOST` configurado, o Fina não envia e-mail e **isso não quebra nada**:
tudo continua chegando pelos avisos dentro da aplicação, e o link de redefinição de
senha pode ser gerado pela tela de administração.

Em desenvolvimento, o Mailpit em <http://localhost:8025> recebe tudo.

---

## Atalhos

Funcionam em qualquer tela, fora dos campos de texto — digitar continua sendo
digitar. `?` mostra a lista completa.

Quem prefere o mouse tem Início, Extrato e Planejamento no topo, e **Tudo** abre a
lista completa. Embaixo, em qualquer tela, "Escreva o que gastou ou recebeu"
aceita uma frase como `86,40 no Hortifruti, no cartão`.

| Tecla | Vai para        |
| ----- | --------------- |
| `n`   | novo lançamento |
| `l`   | extrato         |
| `i`   | início          |
| `m`   | planejamento    |
| `p`   | previsão        |
| `o`   | orçamentos      |
| `r`   | relatórios      |
| `c`   | cartões         |

---

## Configuração

Tudo mora no `.env`, e o `.env.example` traz os valores de desenvolvimento
prontos. Os que importam numa instalação de verdade:

| Variável             | Para quê                                                                                  |
| -------------------- | ----------------------------------------------------------------------------------------- |
| `JWT_SECRET`         | **Troque.** É o que assina as sessões. Em produção a API não sobe com o valor de exemplo. |
| `COOKIE_SECURE`      | `auto` (padrão): cookie `Secure` só quando o browser usa HTTPS.                           |
| `DATABASE_URL`       | Onde o Postgres está.                                                                     |
| `ALLOW_REGISTRATION` | Valor inicial do cadastro aberto. Depois o admin muda na tela.                            |
| `UPLOAD_DIR`         | Onde ficam extratos e comprovantes.                                                       |
| `SMTP_HOST`          | Sem isto, não há e-mail — e a aplicação funciona do mesmo jeito.                          |
| `TZ`                 | O fuso em que "hoje" é calculado.                                                         |

---

## Desenvolvimento

```bash
pnpm dev          # tudo em modo watch
pnpm test         # unitários e integração (precisa do Docker de pé)
pnpm typecheck
pnpm lint
pnpm build
pnpm e2e          # fluxo multiusuário no browser, com a aplicação rodando
pnpm visual       # capturas e teclado, sem banco nem API (ver COMANDOS.md)
```

A arquitetura, as decisões e o porquê de cada uma estão em
[docs/ARQUITETURA.md](docs/ARQUITETURA.md). O caminho que foi percorrido para
construir, etapa por etapa, com o que foi feito diferente do planejado e por
quê, está em [docs/PLANO-DE-IMPLEMENTACAO.md](docs/PLANO-DE-IMPLEMENTACAO.md).
O visual de hoje está na §11.1 da arquitetura. A repaginação da etapa 12 está em [docs/PLANO-UX.md](docs/PLANO-UX.md), e o que
ficou para depois — um furo a corrigir, as funções novas em ordem e o que não
fazer agora — em [SUGESTOES.md](SUGESTOES.md).
