import { Brand } from '@/components/brand';

/**
 * A casca das telas de entrada: login, cadastro, convite, senha.
 *
 * Uma coluna só, na mesma medida em qualquer tela. O formulário vem antes do
 * que o Fina é: quem chega aqui quase sempre já o conhece e quer entrar, e quem
 * chegou por um convite lê as três frases logo abaixo, sem elas terem empurrado
 * o botão para fora da tela do celular.
 */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh max-w-[28rem] flex-col px-5 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]">
      <Brand />
      <main className="mt-14 md:mt-24">{children}</main>
      <p className="text-muted-foreground mt-auto pt-20 text-sm">
        O Fina não guarda dinheiro: ele diz quanto você pode gastar até o fim do mês. Roda no seu
        computador, e nada vai para a nuvem de ninguém. Quem divide as contas com você pode ver o
        mesmo espaço.
      </p>
    </div>
  );
}
