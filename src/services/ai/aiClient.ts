import { AlertSettings, Deal, PriceRange } from "../../types";
import { hasPriceRange } from "../priceRange";

/**
 * Ponte com a IA generativa (Claude), que mora no servidor do app publicado.
 *
 * A chave da API nunca vem para o aparelho: o app web chama a propria rota
 * /api/ai, e o aplicativo e a extensao chamam a mesma rota pelo endereco do app
 * publicado, configurado em Alertas. Sem servidor alcancavel a IA generativa
 * simplesmente nao participa, e a analise local segue sozinha.
 */

/** Rota da propria origem, registrada pelo app web ao montar. */
let sameOriginPath: string | undefined;

export const configureAiEndpoint = (path: string | undefined) => {
  sameOriginPath = path?.trim() || undefined;
};

/** True no app web publicado, onde a IA ja vem pela propria origem. */
export const hasSameOriginAi = () => Boolean(sameOriginPath);

const REFINE_TIMEOUT_MS = 9000;
const CURATE_TIMEOUT_MS = 20000;
/** Candidatos mandados para revisao: o topo local, que e onde a escolha acontece. */
export const MAX_CANDIDATES = 24;

const resolveEndpoint = (settings: AlertSettings) => {
  if (sameOriginPath) {
    return sameOriginPath;
  }

  const base = settings.aiServerUrl.trim().replace(/\/+$/, "");
  return /^https?:\/\//i.test(base) ? `${base}/api/ai` : undefined;
};

export const isAiAvailable = (settings: AlertSettings) => settings.aiEnabled && Boolean(resolveEndpoint(settings));

export class AiUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiUnavailableError";
  }
}

const callAi = async <T>(settings: AlertSettings, body: unknown, timeoutMs: number): Promise<T> => {
  const endpoint = resolveEndpoint(settings);
  if (!settings.aiEnabled || !endpoint) {
    throw new AiUnavailableError("IA generativa nao configurada");
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(settings.aiAccessToken.trim() ? { "x-promo-ai-token": settings.aiAccessToken.trim() } : {})
      },
      body: JSON.stringify(body),
      signal: controller.signal
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new AiUnavailableError(`IA respondeu ${response.status}${detail ? `: ${detail.slice(0, 120)}` : ""}`);
    }

    return (await response.json()) as T;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new AiUnavailableError(`IA demorou mais de ${Math.round(timeoutMs / 1000)}s`);
    }

    throw error instanceof AiUnavailableError
      ? error
      : new AiUnavailableError(error instanceof Error ? error.message : "Falha ao chamar a IA");
  } finally {
    clearTimeout(timeoutId);
  }
};

export type RefinedQuery = {
  /** Variacoes de busca que as lojas entendem melhor (sinonimos, nome de modelo). */
  queries: string[];
  /** Palavras que denunciam anuncio errado para este pedido. */
  exclude: string[];
};

/** So manda a faixa quando ha uma: o servidor trata ausencia como "sem limite". */
const budget = (range: PriceRange | undefined) => (hasPriceRange(range) ? { priceRange: range } : {});

export const refineQuery = async (
  settings: AlertSettings,
  term: string,
  priceRange?: PriceRange
): Promise<RefinedQuery> => {
  const result = await callAi<Partial<RefinedQuery>>(
    settings,
    { task: "refine", term, ...budget(priceRange) },
    REFINE_TIMEOUT_MS
  );

  const clean = (values: unknown, max: number) =>
    (Array.isArray(values) ? values : [])
      .filter((value): value is string => typeof value === "string")
      .map((value) => value.trim())
      .filter((value) => value.length > 1 && value.length <= 60)
      .slice(0, max);

  return { queries: clean(result.queries, 3), exclude: clean(result.exclude, 10) };
};

export type CurationCandidate = {
  id: string;
  title: string;
  store: string;
  price: number;
  oldPrice?: number;
  rating?: number;
  reviewCount?: number;
  communityVotes?: number;
  localScore?: number;
  localReasons: string[];
  warning?: string;
};

export type CurationResult = {
  summary?: string;
  picks: { id: string; reason: string }[];
  /** Anuncios que nao sao o produto pedido (acessorio, outra versao, golpe). */
  reject: string[];
};

export const toCandidate = (deal: Deal): CurationCandidate => ({
  id: deal.productKey,
  title: deal.title,
  store: deal.store,
  price: deal.price,
  oldPrice: deal.oldPrice,
  rating: deal.rating,
  reviewCount: deal.reviewCount,
  communityVotes: deal.communityVotes,
  localScore: deal.insight?.aiScore,
  localReasons: deal.insight?.reasons ?? [],
  warning: deal.insight?.warning
});

export const curateDeals = async (
  settings: AlertSettings,
  term: string,
  candidates: CurationCandidate[],
  priceRange?: PriceRange
): Promise<CurationResult> => {
  const known = new Set(candidates.map((candidate) => candidate.id));
  const result = await callAi<Partial<CurationResult>>(
    settings,
    { task: "curate", term, ...budget(priceRange), candidates: candidates.slice(0, MAX_CANDIDATES) },
    CURATE_TIMEOUT_MS
  );

  // So vale o que se refere a candidatos enviados: a resposta nao inventa produto.
  return {
    summary: typeof result.summary === "string" ? result.summary.slice(0, 400) : undefined,
    picks: (Array.isArray(result.picks) ? result.picks : [])
      .filter((pick) => pick && known.has(pick.id) && typeof pick.reason === "string")
      .slice(0, 3)
      .map((pick) => ({ id: pick.id, reason: pick.reason.slice(0, 240) })),
    reject: (Array.isArray(result.reject) ? result.reject : []).filter(
      (id): id is string => typeof id === "string" && known.has(id)
    )
  };
};
