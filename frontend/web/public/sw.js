/**
 * O service worker da Fina (etapa 11).
 *
 * A REGRA QUE ORGANIZA ESTE ARQUIVO, e que vale mais que qualquer ganho de
 * velocidade: **dado financeiro nunca é servido do cache**. Um saldo velho
 * exibido como se fosse o atual é pior que um erro de rede — o erro a pessoa
 * vê e entende; o número velho ela usa para decidir. Por isso `/api/*` é
 * network-only, sem exceção e sem fallback.
 *
 * O que o cache guarda é só o que não envelhece: os arquivos estáticos do
 * Next, que têm hash no nome, e os ícones. Com eles a aplicação abre
 * instantaneamente na segunda vez e tem casca para mostrar quando não há rede.
 *
 * Três políticas, nessa ordem de verificação:
 *
 *   /api/*            network-only          nunca cacheia, nunca serve velho
 *   navegação         network, cai na casca offline se falhar
 *   estático com hash cache-first           o nome muda quando o conteúdo muda
 */

const VERSION = 'fina-v1';
const SHELL = `${VERSION}-shell`;
const OFFLINE_URL = '/offline.html';

const PRECACHE = [OFFLINE_URL, '/icon-192.png', '/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((cache) => cache.addAll(PRECACHE))
      // `skipWaiting` para a versão nova assumir sem esperar todas as abas
      // fecharem: um service worker antigo servindo a casca de uma versão
      // anterior é exatamente o tipo de inconsistência difícil de diagnosticar.
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => !key.startsWith(VERSION)).map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Só GET: um POST repetido do cache criaria lançamento duplicado.
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Outra origem (fontes do Google, por exemplo): deixa passar direto.
  if (url.origin !== self.location.origin) return;

  // 1. A API. Nunca cacheada — ver o bloco no topo do arquivo.
  if (url.pathname.startsWith('/api/')) return;

  // 2. Navegação. Tenta a rede; sem rede, mostra a casca offline em vez da
  //    tela de dinossauro do navegador, que não diz que a aplicação existe.
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match(OFFLINE_URL)));
    return;
  }

  // 3. Estático. O Next põe hash no nome, então um arquivo que existe no
  //    cache é, por definição, o arquivo certo para aquela versão.
  const estatico =
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/icon-') ||
    url.pathname === '/favicon-32.png';

  if (!estatico) return;

  event.respondWith(
    caches.match(request).then(
      (hit) =>
        hit ??
        fetch(request).then((response) => {
          // Só guarda resposta completa e bem-sucedida: cachear um 206 ou um
          // erro deixaria a aplicação quebrada até a próxima limpeza.
          if (response.ok && response.status === 200) {
            const copy = response.clone();
            void caches.open(SHELL).then((cache) => cache.put(request, copy));
          }
          return response;
        }),
    ),
  );
});
