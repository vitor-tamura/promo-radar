import { MarketOffer } from "../../types";
import { assertNotBotWall, fetchPageHtml } from "../httpClient";
import { readStructuredOffers } from "./structuredData";
import { decodeEntities, readNextData, SearchProvider, SearchTaskSpec } from "./types";

/**
 * Buscape e Zoom sao do mesmo grupo e publicam o resultado da busca em um JSON
 * embutido na pagina. Cada item ja vem com a loja que oferece o melhor preco,
 * o que da cobertura das lojas que bloqueiam acesso direto (Magalu, Casas Bahia,
 * Ponto, Extra, Fast Shop) sem precisar de um parser por loja.
 */
type AggregatorSite = {
  key: string;
  name: string;
  buildSearchUrl: (query: string) => string;
  dealsUrl: string;
};

const sites: AggregatorSite[] = [
  {
    key: "buscape",
    name: "Buscape",
    buildSearchUrl: (query) => `https://www.buscape.com.br/search?q=${encodeURIComponent(query)}`,
    dealsUrl: "https://www.buscape.com.br/ofertas"
  },
  {
    key: "zoom",
    name: "Zoom",
    buildSearchUrl: (query) => `https://www.zoom.com.br/search?q=${encodeURIComponent(query)}`,
    dealsUrl: "https://www.zoom.com.br/ofertas"
  }
];

type AggregatorHit = {
  objectId?: string;
  sourceId?: string;
  name?: string;
  shortName?: string;
  price?: number;
  image?: string;
  url?: string;
  categoryName?: string;
  storeCount?: number;
  rating?: number;
  countOfComments?: number;
  competitivenessIndex?: number;
  loweringPercentage?: number;
  bestOffer?: { merchantName?: string };
  cashback?: { cashbackValue?: number | null; formula?: { cashbackRate?: number } | null };
};

const looksLikeHit = (value: unknown) =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as AggregatorHit).price === "number" &&
  typeof ((value as AggregatorHit).name ?? (value as AggregatorHit).shortName) === "string";

/**
 * Procura a lista de resultados em qualquer ponto do JSON. O caminho conhecido
 * ja mudou de lugar mais de uma vez com reformas do site; em vez de a fonte
 * inteira cair a cada mudanca, a busca acha o primeiro array que tem cara de
 * resultado (objetos com nome e preco).
 */
const findHitsDeep = (value: unknown, depth = 0): AggregatorHit[] | undefined => {
  if (depth > 8 || value == null || typeof value !== "object") {
    return undefined;
  }

  if (Array.isArray(value)) {
    if (value.length > 0 && value.filter(looksLikeHit).length >= Math.ceil(value.length / 2)) {
      return value as AggregatorHit[];
    }

    for (const item of value) {
      const found = findHitsDeep(item, depth + 1);
      if (found) {
        return found;
      }
    }

    return undefined;
  }

  for (const child of Object.values(value as Record<string, unknown>)) {
    const found = findHitsDeep(child, depth + 1);
    if (found) {
      return found;
    }
  }

  return undefined;
};

const readHits = (payload: unknown): AggregatorHit[] => {
  const hits = (payload as any)?.props?.initialReduxState?.hits?.hits;
  if (Array.isArray(hits) && hits.length > 0) {
    return hits as AggregatorHit[];
  }

  return findHitsDeep((payload as any)?.props) ?? [];
};

const toOffer = (hit: AggregatorHit, site: AggregatorSite, baseUrl: string): MarketOffer | undefined => {
  const title = decodeEntities((hit.name ?? hit.shortName ?? "").trim());
  const price = typeof hit.price === "number" ? hit.price : 0;
  const store = hit.bestOffer?.merchantName?.trim();

  if (!title || price <= 0 || !store) {
    return undefined;
  }

  return {
    productKey: hit.objectId ?? hit.sourceId ?? `${site.key}:${title.toLowerCase()}`,
    title,
    store,
    price,
    url: hit.url ? new URL(hit.url, baseUrl).toString() : baseUrl,
    imageUrl: hit.image,
    provider: site.name,
    category: hit.categoryName,
    storeCount: hit.storeCount,
    rating: hit.rating,
    reviewCount: hit.countOfComments,
    competitiveness: hit.competitivenessIndex,
    loweringPercent: hit.loweringPercentage,
    cashbackValue: hit.cashback?.cashbackValue ?? undefined,
    cashbackRate: hit.cashback?.formula?.cashbackRate ?? undefined
  };
};

const toProvider = (site: AggregatorSite): SearchProvider => ({
  key: site.key,
  name: site.name,
  kind: "aggregator",
  availableOnWeb: true,
  buildTasks: (keywords): SearchTaskSpec[] =>
    keywords.length > 0
      ? keywords.map((keyword) => ({ query: keyword, label: `${site.name}: ${keyword}` }))
      : [{ query: "", label: `${site.name}: ofertas do dia` }],
  search: async (query) => {
    const url = query ? site.buildSearchUrl(query) : site.dealsUrl;
    const html = assertNotBotWall(await fetchPageHtml(url), site.name);

    const offers = readHits(readNextData(html))
      .map((hit) => toOffer(hit, site, url))
      .filter((offer): offer is MarketOffer => Boolean(offer));

    if (offers.length > 0) {
      return offers;
    }

    // Sem a lista interna, o JSON-LD da pagina ainda descreve os produtos.
    return readStructuredOffers(html, {
      store: site.name,
      provider: site.name,
      keyPrefix: site.key,
      baseUrl: url
    });
  }
});

export const aggregatorProviders: SearchProvider[] = sites.map(toProvider);
