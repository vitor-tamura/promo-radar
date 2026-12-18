import type { Metadata, Viewport } from "next";
import "./globals.css";

/** Codigo da meta google-site-verification do Search Console do dono do app. */
const GOOGLE_SITE_VERIFICATION = "4cRTz59kl9f_CxLmFJv1wvdoT2AEKf7QBc3Ja9oiNUI";

export const metadata: Metadata = {
  title: "Promo Radar",
  description:
    "Radar de promocao, cupom e erro de preco nas lojas brasileiras: Amazon, KaBuM, Mercado Livre, Magalu, Casas Bahia e mais.",
  manifest: "/manifest.webmanifest",
  applicationName: "Promo Radar",
  appleWebApp: {
    // Sem isso o iPhone abre o atalho dentro do Safari, com barra de endereco.
    capable: true,
    title: "Promo Radar",
    statusBarStyle: "default"
  },
  icons: {
    icon: "/icons/icon192.png",
    apple: "/icons/icon192.png"
  },
  /*
   * Prova de dono do site para o Google Search Console, que a Chrome Web Store
   * exige para aceitar o app como "site oficial" da extensao. Nao e segredo: o
   * codigo aparece no HTML de qualquer forma. A variavel GOOGLE_SITE_VERIFICATION
   * na Vercel tem precedencia, para um deploy de outra pessoa provar o proprio.
   */
  verification: { google: process.env.GOOGLE_SITE_VERIFICATION || GOOGLE_SITE_VERIFICATION }
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // A tela tem listas longas e campos de texto: o zoom do navegador atrapalha
  // mais do que ajuda, mas bloquea-lo de vez prejudicaria quem precisa dele.
  maximumScale: 5,
  // Cor da barra do sistema no PWA instalado. Sao duas porque a escolha e do
  // sistema ate o app montar; dali em diante ele reescreve a meta com o tema
  // que estiver valendo, inclusive um fixado pelo usuario.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F7FAF9" },
    { media: "(prefers-color-scheme: dark)", color: "#0B1220" }
  ],
  // O app desenha ate a borda; o recuo das areas seguras vem do proprio layout.
  viewportFit: "cover"
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      {/*
        O app mora num container proprio, com id, em vez de solto no body. O
        react-native-web anexa ao body os seus containers de portal (modal,
        medicao), e sem um alvo nomeado a regra de altura do CSS teria de mirar
        "body > div" — acertando esses tambem e esticando cada um ate a altura da
        janela, o que empilha alturas e cria uma segunda barra de rolagem.
      */}
      <body>
        <div id="promo-root">{children}</div>
      </body>
    </html>
  );
}
