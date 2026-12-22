import { NextResponse, type NextRequest } from 'next/server';

/**
 * Checagem leve: se não há cookie de sessão, manda para o login sem nem tentar
 * a API. A AUTORIDADE continua sendo a API — este middleware só evita a tela
 * piscar e uma chamada garantida a falhar (§11).
 *
 * A lista é de prefixos PROTEGIDOS, e não de públicos, de propósito: esquecer
 * de adicionar uma rota aqui deixa ela aberta no middleware, mas a API continua
 * exigindo sessão. O contrário — esquecer de liberar uma rota pública — deixaria
 * o login inacessível.
 */
const PROTECTED_PREFIXES = ['/w/', '/configuracoes', '/workspaces'];

export function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  // A raiz também é protegida: é ela que redireciona para o último espaço
  const needsAuth =
    pathname === '/' || PROTECTED_PREFIXES.some((prefix) => pathname.startsWith(prefix));
  if (!needsAuth) return NextResponse.next();

  const hasSession = request.cookies.has('fina_access');
  if (hasSession) return NextResponse.next();

  const login = new URL('/login', request.url);
  // Com os parâmetros: sem eles, o atalho `/?novo=1` de quem precisou entrar de
  // novo terminava no Início, e um link com filtro perdia o filtro.
  login.searchParams.set('next', pathname + search);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|api).*)'],
};
