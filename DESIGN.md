# O desenho do Fina

Este arquivo decide como o Fina se parece. Um componente novo sai daqui. Se o
código e este texto discordarem, um dos dois está errado: conserte-o na mesma
mudança.

O redesenho vai por partes. A moldura, o Início, o Extrato e o Planejamento já seguem tudo o que está aqui. As
outras telas receberam a cor, a letra e os campos, mas ainda têm a estrutura
antiga; [Onde estamos](#onde-estamos) diz o que falta em cada uma.

## A tese

**O que sobra do mês.** O Fina não guarda dinheiro: ele mostra quanto do dinheiro
que já está nas suas contas ainda é seu. Cada compromisso leva um pedaço, no dia
dele. O que chega ao fim do mês é o livre.

A tela, então, desenha uma subtração ao longo do tempo. Não é painel de banco, com
saldo em destaque e cartões iguais, nem página de texto.

## O elemento marcante: o rio

O dinheiro das contas é uma faixa. **A espessura é quanto dinheiro há, e a posição é
o dia.** Cada parte se desprende da faixa no dia em que sai, cai e se abre no quadro
que a explica. O livre segue inteiro até a borda.

|              | Computador (1100px ou mais)                   | Celular                                      |
| ------------ | --------------------------------------------- | -------------------------------------------- |
| O rio        | corre deitado, com os dias em cima            | desce pela margem esquerda, ao lado do texto |
| O livre      | é escrito dentro do próprio rio               | é o bloco do topo                            |
| Os quadros   | ficam embaixo, na ordem em que o dinheiro sai | vêm um depois do outro, na mesma ordem       |
| O que já foi | é só um contorno: o lugar que ocupava         | é a última lista da tela                     |

Regras do rio:

- **A forma sai dos números**, em `features/home/river.ts`, e nunca é ajustada à
  mão. Uma parte pequena tem 3px de espessura mínima, para não sumir.
- **Ele não substitui texto.** O desenho é `aria-hidden`, e tudo o que mostra está
  escrito nos quadros.
- **Com os valores ocultos ele fica cego** (`blindRiver`): todas as faixas saem da
  mesma espessura. Senão a forma contaria o que a tarja esconde.
- **Quando falta dinheiro** não há faixa verde. O lugar dela é um contorno vermelho
  tracejado, do tamanho do que falta.
- **É um por aplicativo**, e mora no Início. Outra tela pode usar a cor de uma
  parte, mas não o rio como enfeite.

## A cor

O cinza faz a estrutura. A cor responde a uma pergunta só: **de quem é este
dinheiro?**

| Token       | Claro     | Escuro    | O que diz                                     |
| ----------- | --------- | --------- | --------------------------------------------- |
| `--free`    | `#006e57` | `#147a66` | é seu: o livre                                |
| `--income`  | `#006e57` | `#7fd6c0` | o mesmo verde, em texto: o que entra, com "+" |
| `--saved`   | `#9fd3c4` | `#8fcdbb` | é seu, mas guardado                           |
| `--credit`  | `#4553a5` | `#5a69c4` | é do cartão                                   |
| `--due`     | `#59595b` | `#adafb0` | é de quem você ainda vai pagar                |
| `--river`   | `#c9cbcd` | `#4b4d4f` | já passou                                     |
| `--wait`    | `#ffd23f` | `#ffd550` | espera a sua confirmação                      |
| `--warning` | `#83420c` | `#f2ad78` | passou da data                                |
| `--danger`  | `#9c2b2e` | `#ff9d95` | falta dinheiro, ou algo falhou                |

A estrutura:

| Token                | Claro     | Escuro    | Uso                                      |
| -------------------- | --------- | --------- | ---------------------------------------- |
| `--background`       | `#eff0f1` | `#1d1e1f` | a página                                 |
| `--card`             | `#fdfeff` | `#141416` | campo, navegação do celular              |
| `--accent`           | `#e5e6e7` | `#2c2d2e` | por baixo do ponteiro, ou ligado         |
| `--muted`            | `#d9dadb` | `#3a3b3d` | o lugar do que não chegou ou está oculto |
| `--foreground`       | `#262627` | `#ebecee` | texto                                    |
| `--muted-foreground` | `#525254` | `#b7b9ba` | texto de apoio                           |
| `--border`           | `#cdcecf` | `#414243` | linha entre itens                        |
| `--input`            | `#7b7b7c` | `#828385` | contorno de controle                     |
| `--primary`          | `#1f2023` | `#eceded` | a ação principal                         |

Regras da cor:

- **O amarelo tem um significado só.** Ele aparece no atraso que falta confirmar, na
  frase interpretada antes de salvar e na linha de importação em revisão. Nunca no
  livre, num botão comum ou como destaque.
- **A cor vem em bloco**, e não em ícone, borda ou etiqueta: use `ground` com
  `ground-free`, `ground-saved`, `ground-credit`, `ground-due` ou `ground-wait`. O
  chão troca os papéis de texto, botão, linha, foco e tarja, e o que está em cima
  continua legível sem saber onde está.
- **Entrada e saída se distinguem pelo sinal e pela palavra.** O verde da entrada é
  reforço. Saída não tem cor.
- **Cor nunca é a única pista.** Cada quadro tem título, e cada estado, símbolo e
  palavra.
- **O escuro é escolhido**, e não invertido. Mudou um token, confira os dois temas.
- **Contraste:** 4,5:1 em todo texto e 3:1 em todo contorno de controle.
- Nenhum componente escreve cor em hexadecimal.

## A letra

**Encode Sans**, servida de `src/app/fonts` (44 KB, licença OFL na mesma pasta).
Entrou por três razões: os algarismos tabulares têm todos a mesma largura, os
acentos do português estão completos, e o eixo de largura (75 a 125) deixa um valor
comprido caber sem trocar de tamanho. Ela não tem itálico, e por isso o itálico não
significa nada aqui.

- Os algarismos são tabulares no documento inteiro. `proportional` desliga isso
  dentro de uma frase.
- O corpo tem 16px e segue o tamanho escolhido no navegador. Nada fica abaixo de
  13px, a não ser o rótulo da navegação do celular (12,5px).
- O texto diz o que ele **é**, e não o tamanho: `type-free` (o livre, um por tela),
  `type-page`, `type-section`, `type-panel`, `type-group`, `type-lead`, `type-item`.
- Hierarquia vem de tamanho, peso e largura. Rótulo se escreve como frase, sem caixa
  alta.

## Os estados

Todo estado tem símbolo e palavra. As peças são `StateMark` (os dois) e `StateIcon`
(só o símbolo, para a régua dos dias, onde a palavra está no quadro logo abaixo).

| Estado       | Símbolo                  | Quando                            |
| ------------ | ------------------------ | --------------------------------- |
| já aconteceu | círculo cheio com visto  | o dinheiro se moveu               |
| previsto     | círculo vazio            | tem data e valor                  |
| adiado       | relógio                  | mudou de data                     |
| atrasado     | triângulo cheio          | passou da data, falta confirmar   |
| estimado     | dois fios ondulados, "≈" | o valor é um palpite              |
| a estimar    | dois fios ondulados      | ainda não tem valor, e não é zero |
| pulado       | duas setas               | não vai acontecer                 |

E a situação da tela:

- **Carregando:** tarja do tamanho do que vem, com um texto para o leitor de tela.
- **Falhou:** `LoadError`, com "Tentar de novo". **Nunca** se parece com lista vazia.
- **Vazio:** só quando a API respondeu que não há nada. Diz o que fazer em seguida.
- **Parte falhou:** o que carregou continua na tela, e o buraco diz o que faltou. Sem
  o histórico, o livre aparece e o passado do rio avisa.
- **Oculto:** todo dinheiro passa por `Money`, que vira tarja sem mudar de lugar.

## A moldura

- **Navegação sempre à vista:** Início, Extrato, Lançar, Planejamento e Contas.
  Embaixo no celular, no topo e fixa no computador. É um elemento só, para o leitor
  de tela não encontrar dois menus. Quem só vê o espaço não tem Lançar.
- **"Tudo"** abre todas as funções escritas por extenso. Nada mora só atrás de ícone.
- **O olho** oculta os valores a partir de qualquer tela.
- **Largura:** a página vai até 90rem. Tela de texto ou de formulário usa a medida
  dela, em `<Page width>`.
- **A troca de desenho** acontece em `desk` (68,75rem). Onde os dois desenhos têm
  formulário, monta-se um só (`useWide`); esconder com CSS deixaria campos em dobro
  para o teclado.

## As peças

- **Quadro (`Panel`):** chão de cor, título à esquerda e soma à direita. Sem raio,
  sombra nem borda. Os quadros têm larguras diferentes, pela importância.
- **Linha (`Entry`):** nome e valor; embaixo, o estado e a data.
- **Botão:** `primary` é o bloco, um por decisão. `secondary` é o contorno, para a
  resposta alternativa. `outline` e `ghost` são palavras.
- **Campo:** caixa com contorno de 3:1, rótulo em cima e fundo `--card`.
- **Pergunta de atraso:** uma aberta por vez, em amarelo, e as outras em fila. Cada
  resposta pode ser desfeita ali mesmo.
- **Lista por dia (Extrato):** o dia abre a lista dele, com um traço forte em cima e a
  soma do dia. Os filtros ficam ao lado no computador; no celular, atrás de um botão.
- **Grade de meses (Planejamento):** o que entra, o que sai e a faixa verde do que
  sobra. Falta de dinheiro sai do verde: contorno vermelho tracejado e a palavra
  "falta". Só a exceção leva símbolo na célula, e a legenda diz isso. O nome do item
  abre o cadastro dele: nenhuma tela repete a mesma coisa em grade e em lista.
- **Raio:** 3px no que se toca e nenhum no resto.
- **Toque:** 44px, em `min-h-target`.
- **Foco:** anel de 3px na cor do texto.
- **Movimento:** só responde a um gesto. Quem pediu menos movimento não recebe
  nenhuma transição.

## O logo

Um "F" feito do rio: a faixa de cima é o livre, que segue inteira, e a de baixo se
desprende. O desenho mora em `components/brand.tsx`, `app/icon.svg`, nos PNGs de
`public/` e em `offline.html`. Quem mudar um muda todos e sobe o `VERSION` de `sw.js`.

## Não use

- creme com serifa e terracota, nem preto com neon
- degradê, vidro ou sombra
- cartões iguais em grade, ou uma fileira de números grandes com rótulo pequeno
- pílula, ícone dentro de círculo, rótulo em caixa alta
- Inter, Space Grotesk, Literata ou Hanken Grotesk
- a parede, as janelas e a hachura do Age
- cor sem significado, ou uma cor nova para algo que já tem palavra
- marca-texto no livre: o amarelo é de outra coisa

## Onde estamos

| Tela                         | Situação                                                            |
| ---------------------------- | ------------------------------------------------------------------- |
| Moldura, Início, sem conexão | prontas                                                             |
| Extrato, Planejamento        | prontas                                                             |
| Lançar                       | falta dar o mesmo peso à frase e aos campos                         |
| Contas, Metas, Sugestões     | falta que se distingam sem ler o título                             |
| Todas as outras              | falta trocar negrito, itálico e riscado (`InState`) por `StateMark` |

## Como conferir

`medidas.spec.ts` mede o contraste, o toque e o que passa da borda do Início, do
Extrato e do Planejamento em seis larguras e nos dois temas, e confere que os valores ocultos não vazam pela forma do
rio. `pnpm visual` compara as fotos de todas as telas. Os comandos estão em
[COMANDOS.md](COMANDOS.md#capturas-das-telas).
