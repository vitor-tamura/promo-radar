import type { Metadata } from "next";
import styles from "./privacidade.module.css";

/**
 * Politica de privacidade do Promo Radar. E a URL que a Chrome Web Store pede no
 * cadastro da extensao, e vale tambem para o app web e o aplicativo Android.
 *
 * Cada afirmacao aqui descreve o codigo como ele e: o que fica no aparelho
 * (src/storage), para onde vao os pedidos (src/services/providers, httpClient,
 * exchangeRate) e o que a IA recebe (src/services/ai/aiClient.ts). Mudou um
 * desses, mude esta pagina junto e atualize a data.
 */

export const metadata: Metadata = {
  title: "Política de privacidade · Promo Radar",
  description: "Quais dados o Promo Radar usa, onde eles ficam e para quem são enviados."
};

const UPDATED_AT = "18 de dezembro de 2026";
const ISSUES_URL = "https://github.com/vitor-tamura/promo-radar/issues";

export default function PrivacyPage() {
  return (
    <div className={styles.scroller}>
      <main className={styles.page}>
        <h1>Política de privacidade do Promo Radar</h1>
        <p className={styles.updated}>Atualizada em {UPDATED_AT}</p>

        <p className={styles.summary}>
          <strong>Resumo:</strong> o Promo Radar não tem conta, não coleta dados pessoais, não usa
          análise de uso nem anúncios e não envia nada para o desenvolvedor. Suas preferências e o
          histórico de preços ficam no seu navegador ou aparelho. Para achar ofertas, ele visita as
          páginas públicas das lojas e dos sites de promoção com os termos que você escolheu.
        </p>

        <p>
          Esta política vale para a extensão do Chrome, o aplicativo web e o aplicativo Android do
          Promo Radar, um projeto de código aberto (
          <a href="https://github.com/vitor-tamura/promo-radar">github.com/vitor-tamura/promo-radar</a>
          ).
        </p>

        <h2>O que fica guardado, e onde</h2>
        <p>
          Tudo o que o Promo Radar guarda fica no próprio dispositivo: no armazenamento da extensão
          (<code>chrome.storage.local</code>), no armazenamento do navegador, no caso do app web, ou
          no armazenamento do aplicativo Android. São eles:
        </p>
        <ul>
          <li>
            suas preferências: termos de busca, palavras bloqueadas, lojas e canais do Telegram
            escolhidos, faixas de desconto e de preço, intervalo da varredura e tema;
          </li>
          <li>o histórico de preços dos produtos encontrados, usado para identificar quedas fora do padrão;</li>
          <li>a última lista de ofertas e a última busca, para a tela reabrir onde estava;</li>
          <li>
            se você configurar a inteligência artificial, o endereço do servidor e a senha de acesso
            que você informou.
          </li>
        </ul>
        <p>
          Esses dados não são enviados ao desenvolvedor nem a ninguém além do que está descrito
          abaixo. Ao desinstalar a extensão ou o aplicativo, ou ao limpar os dados do site no
          navegador, eles são apagados.
        </p>

        <h2>Para onde a varredura faz pedidos</h2>
        <p>
          Para encontrar ofertas, o Promo Radar abre as páginas públicas das fontes, como uma visita
          comum feita a partir da sua conexão: Amazon, KaBuM, Mercado Livre, Buscapé, Zoom, Promobit
          e a prévia pública de canais do Telegram (<code>t.me</code>). O endereço dessas páginas
          contém o termo pesquisado. Assim, cada fonte recebe o termo e o seu endereço IP, como em
          qualquer visita ao site. O Promo Radar não faz login nas fontes e não usa contas suas
          nelas.
        </p>
        <p>
          Quando uma fonte não responde ao acesso direto, a extensão e o aplicativo podem pedir a
          mesma página pelo leitor público <code>r.jina.ai</code> (Jina AI). Nesse caso, o endereço da
          página, com o termo pesquisado, passa por esse serviço.
        </p>
        <p>
          Para calcular o imposto de importação de ofertas em dólar, o Promo Radar consulta a cotação
          em <code>economia.awesomeapi.com.br</code>. Esse pedido não leva nenhum dado seu.
        </p>
        <p>
          No aplicativo web, os pedidos às fontes passam pelo servidor do próprio app, hospedado na
          Vercel, que repassa a leitura da página. O servidor não guarda essas leituras. A Vercel
          mantém registros técnicos de acesso, como em qualquer site, segundo a política dela.
        </p>

        <h2>Inteligência artificial</h2>
        <p>
          A análise das ofertas roda primeiro no próprio dispositivo, sem enviar nada. Opcionalmente,
          a busca pela lupa pode usar um modelo de IA generativa (Claude, da Anthropic) para refinar o
          termo e escolher as melhores ofertas.
        </p>
        <ul>
          <li>
            Na extensão e no aplicativo Android, isso só acontece se você informar o endereço de um
            servidor em <strong>Alertas › Inteligência artificial</strong>. Sem endereço, nada é
            enviado.
          </li>
          <li>
            Quando usada, a IA recebe o termo pesquisado, a faixa de preço escolhida e os dados
            públicos das ofertas candidatas: título, loja, preço, nota e número de avaliações. Não
            recebe suas preferências, seu histórico de preços nem dados pessoais.
          </li>
          <li>
            Esses dados vão para o servidor informado, que os repassa à API da Anthropic. A Anthropic
            os trata segundo a política de privacidade dela.
          </li>
        </ul>

        <h2>Notificações e links</h2>
        <p>
          Os avisos de oferta são gerados pelo próprio navegador ou aparelho, sem serviço de
          notificação externo. Ao abrir uma oferta, você vai para o site da loja. A partir daí vale a
          política de privacidade da loja. Alguns links vindos de canais do Telegram são links de
          afiliado dos próprios canais, e não do Promo Radar.
        </p>

        <h2>Permissões da extensão</h2>
        <ul>
          <li>
            <code>storage</code>: guardar no navegador as preferências, o histórico de preços e a
            lista de ofertas.
          </li>
          <li>
            <code>alarms</code>: repetir a varredura no intervalo que você escolheu, mesmo com o popup
            fechado.
          </li>
          <li>
            <code>notifications</code>: avisar quando aparece uma oferta que bate com seus alertas.
          </li>
          <li>
            Acesso aos sites das fontes listadas acima: ler as páginas públicas de busca e de ofertas.
            A extensão não lê nem altera as páginas que você visita.
          </li>
        </ul>

        <h2>Uso limitado</h2>
        <p>
          O uso das informações pela extensão segue a Política de Dados do Usuário da Chrome Web
          Store, incluindo os requisitos de Uso Limitado. Os dados são usados apenas para encontrar e
          mostrar ofertas para você. Eles não são vendidos, não são usados para publicidade, não são
          transferidos a terceiros fora dos casos descritos acima e não são usados para avaliar
          crédito.
        </p>

        <h2>Crianças</h2>
        <p>
          O Promo Radar não é direcionado a crianças e não coleta intencionalmente dados de ninguém.
        </p>

        <h2>Mudanças nesta política</h2>
        <p>
          Se o que o Promo Radar faz com dados mudar, esta página será atualizada junto, com nova
          data no topo.
        </p>

        <h2>Contato</h2>
        <p>
          Dúvidas ou pedidos sobre privacidade: abra uma issue em{" "}
          <a href={ISSUES_URL}>github.com/vitor-tamura/promo-radar/issues</a>.
        </p>
      </main>
    </div>
  );
}
