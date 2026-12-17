import { Platform } from "react-native";
import { isExtension } from "../platform/extension";

const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/**
 * Leitor com CORS liberado. No navegador o fetch direto nas lojas e bloqueado
 * pela politica de origem, entao passamos por ele pedindo o HTML bruto.
 */
const READER_PROXY = "https://r.jina.ai/";

const DIRECT_TIMEOUT_MS = 15000;
const PROXY_TIMEOUT_MS = 45000;
/** A funcao do servidor busca direto, sem a demora do leitor pelo caminho. */
const SERVER_PROXY_TIMEOUT_MS = 30000;

/**
 * Por que a fonte falhou. A varredura decide o que fazer com cada tipo: falha
 * passageira (rede, 5xx) merece outra tentativa; bloqueio e limite de taxa nao
 * melhoram insistindo, e a fonte e deixada de lado pelo resto da varredura.
 */
export type HttpErrorKind = "blocked" | "rate-limit" | "timeout" | "network" | "server" | "http" | "parse";

export class HttpError extends Error {
  readonly kind: HttpErrorKind;
  readonly status?: number;
  /** Espera pedida pela fonte (Retry-After), em ms. */
  readonly retryAfterMs?: number;

  constructor(message: string, kind: HttpErrorKind = "http", status?: number, retryAfterMs?: number) {
    super(message);
    this.name = "HttpError";
    this.kind = kind;
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

/** Falhas que costumam passar sozinhas em segundos. */
const isTransient = (error: unknown) =>
  error instanceof HttpError &&
  (error.kind === "timeout" || error.kind === "network" || error.kind === "server" || error.kind === "rate-limit");

/** Uma nova tentativa, com espera crescente: cobre o soluco sem dobrar a varredura. */
const MAX_RETRIES = 1;
const RETRY_BASE_MS = 900;
/** Retry-After maior que isso nao cabe numa varredura interativa. */
const MAX_RETRY_WAIT_MS = 5000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const withRetry = async <T>(run: () => Promise<T>): Promise<T> => {
  let attempt = 0;

  for (;;) {
    try {
      return await run();
    } catch (error) {
      if (attempt >= MAX_RETRIES || !isTransient(error)) {
        throw error;
      }

      const requested = error instanceof HttpError ? error.retryAfterMs : undefined;
      if (requested && requested > MAX_RETRY_WAIT_MS) {
        throw error;
      }

      attempt += 1;
      const jitter = Math.random() * 300;
      await sleep(requested ?? RETRY_BASE_MS * attempt + jitter);
    }
  }
};

const parseRetryAfter = (value: string | null) => {
  if (!value) {
    return undefined;
  }

  const seconds = Number(value);
  if (Number.isFinite(seconds)) {
    return seconds * 1000;
  }

  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now());
};

const errorForStatus = (status: number, retryAfter: string | null) => {
  if (status === 429) {
    return new HttpError("Limite de pedidos da fonte (HTTP 429)", "rate-limit", status, parseRetryAfter(retryAfter));
  }

  if (status === 403 || status === 401) {
    return new HttpError(`Acesso recusado pela fonte (HTTP ${status})`, "blocked", status);
  }

  if (status >= 500) {
    // 503 e a resposta classica da Amazon a robo; ainda assim vale uma tentativa.
    return new HttpError(`Fonte instavel (HTTP ${status})`, "server", status, parseRetryAfter(retryAfter));
  }

  return new HttpError(`HTTP ${status}`, "http", status);
};

/**
 * Paginas de bloqueio chegam com status 200: captcha da Amazon, "trafego
 * suspeito" do Mercado Livre, desafio do Cloudflare. Sem reconhece-las a fonte
 * aparece como "sem resultado", e ninguem desconfia que ela esta bloqueada.
 */
const BOT_WALL_PATTERNS = [
  /api-services-support@amazon\.com|\/errors\/validateCaptcha|Digite os caracteres que voc[eê] v[eê]/i,
  /account-verification|suspicious-traffic|tr[aá]fego suspeito/i,
  /cf-browser-verification|Just a moment\.\.\.|Attention Required! \| Cloudflare/i,
  /<title>\s*(Access Denied|Acesso negado|Robot Check)\s*<\/title>/i,
  /px-captcha|perimeterx|datadome/i,
  // Desafio do Akamai (Amazon): pagina de 2 KB, status 200, titulo vazio.
  /triggerInterstitialChallenge|akam-logo/i,
  // Firewall do GoCache (Promobit): "Verificacao de seguranca".
  /gocache-error-page/i
];

/** True quando o corpo e uma parede anti-robo, e nao a pagina pedida. */
const MAX_BOT_WALL_SIZE = 150000;

export const looksLikeBotWall = (body: string) =>
  // Paginas de bloqueio sao curtas; resultado de busca de verdade tem centenas de
  // KB e pode citar o nome do servico anti-robo num script qualquer sem estar
  // bloqueado. O teto evita confundir as duas coisas.
  body.length < MAX_BOT_WALL_SIZE && BOT_WALL_PATTERNS.some((pattern) => pattern.test(body));

export const assertNotBotWall = (body: string, source: string) => {
  if (looksLikeBotWall(body)) {
    throw new HttpError(`${source} pediu verificacao anti-robo (captcha)`, "blocked");
  }

  return body;
};

/**
 * A extensao roda no navegador mas nao sofre a restricao dele: o fetch sai com
 * as permissoes de host declaradas no manifesto, entao as lojas respondem direto,
 * como no app instalado, e as fontes que dependem de acesso direto ficam ativas.
 */
export const isWeb = Platform.OS === "web" && !isExtension;

/**
 * Endpoint da propria origem que repete a busca do lado do servidor.
 *
 * Quem tem um servidor proprio nao precisa do leitor: o app publicado na Vercel
 * registra aqui a sua rota, e dali em diante a chamada sai de la, onde a politica
 * de origem nao se aplica. E o que iguala o app web a extensao, inclusive nas
 * lojas que so respondem ao acesso direto.
 */
let serverProxyPath: string | undefined;

export const configureServerProxy = (path: string | undefined) => {
  serverProxyPath = path?.trim() || undefined;
};

export const hasServerProxy = () => Boolean(serverProxyPath);

const fetchWithTimeout = async (url: string, timeoutMs: number, headers: Record<string, string>) => {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, { headers, signal: controller.signal });

    if (!response.ok) {
      throw errorForStatus(response.status, response.headers.get("retry-after"));
    }

    return await response.text();
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new HttpError(`Tempo esgotado apos ${Math.round(timeoutMs / 1000)}s`, "timeout");
    }

    throw error instanceof HttpError ? error : new HttpError(describeError(error), "network");
  } finally {
    clearTimeout(timeoutId);
  }
};

const fetchDirect = (url: string, accept: string) =>
  withRetry(() =>
    fetchWithTimeout(url, DIRECT_TIMEOUT_MS, {
      "User-Agent": BROWSER_USER_AGENT,
      "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.6",
      Accept: accept
    })
  );

const fetchThroughProxy = (url: string) =>
  withRetry(() =>
    fetchWithTimeout(`${READER_PROXY}${url}`, PROXY_TIMEOUT_MS, {
      // Sem esse header o leitor devolve markdown e perdemos o JSON embutido da pagina.
      "x-return-format": "html"
    })
  );

/**
 * A funcao do servidor busca com os mesmos cabecalhos do acesso direto; o Accept
 * viaja como cabecalho proprio para nao se confundir com o da nossa requisicao.
 */
const fetchThroughServer = (url: string, accept: string) =>
  withRetry(() =>
    fetchWithTimeout(`${serverProxyPath}?url=${encodeURIComponent(url)}`, SERVER_PROXY_TIMEOUT_MS, {
      "x-promo-accept": accept
    })
  );

/**
 * JSON so chega inteiro pelo acesso direto ou pelo proxy da propria origem. No
 * navegador sem servidor o fetch direto esbarra na politica de origem: a fonte
 * que depende de JSON precisa saber disso antes de enfileirar a consulta, em vez
 * de falhar uma vez por termo.
 */
export const canFetchJson = () => Boolean(serverProxyPath) || !isWeb;

type FetchOptions = {
  /**
   * Alguns endpoints (APIs de loja) so respondem ao acesso direto e devolvem erro
   * atraves do leitor; nesses casos o fallback so atrasaria a falha.
   */
  allowProxy?: boolean;
};

/** Busca o HTML de uma pagina publica. */
export const fetchPageHtml = async (url: string, options: FetchOptions = {}): Promise<string> => {
  const allowProxy = options.allowProxy ?? true;

  // Com servidor proprio a pagina vem de la, inteira e sem restricao de origem.
  if (serverProxyPath) {
    return fetchThroughServer(url, "text/html,application/xhtml+xml");
  }

  if (isWeb) {
    if (!allowProxy) {
      throw new HttpError("Indisponivel no navegador", "blocked");
    }

    return fetchThroughProxy(url);
  }

  try {
    return await fetchDirect(url, "text/html,application/xhtml+xml");
  } catch (error) {
    if (!allowProxy) {
      throw error;
    }

    // Se o leitor de reserva tambem falhar, vale o erro do acesso direto: ele diz
    // o que aconteceu na loja (bloqueio, 404), e o do leitor so diria "falhou".
    return fetchThroughProxy(url).catch(() => {
      throw error;
    });
  }
};

/**
 * Busca um endpoint JSON. O leitor de texto quebraria o corpo da resposta, entao
 * so o acesso direto (ou o proxy da propria origem, que repassa o corpo intacto)
 * serve aqui.
 */
export const fetchJson = async <T>(url: string): Promise<T> => {
  if (!canFetchJson()) {
    throw new HttpError("Indisponivel no navegador sem servidor proprio", "blocked");
  }

  const body = serverProxyPath
    ? await fetchThroughServer(url, "application/json")
    : await fetchDirect(url, "application/json");

  try {
    return JSON.parse(body) as T;
  } catch {
    // Pagina de bloqueio no lugar do JSON e o caso mais comum aqui.
    throw looksLikeBotWall(body)
      ? new HttpError("Fonte pediu verificacao anti-robo (captcha)", "blocked")
      : new HttpError("Resposta JSON invalida", "parse");
  }
};

export const describeError = (error: unknown) => {
  if (error instanceof Error) {
    return error.message;
  }

  return typeof error === "string" ? error : "Falha desconhecida";
};
