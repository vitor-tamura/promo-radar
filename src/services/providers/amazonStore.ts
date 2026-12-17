import { MarketOffer, PriceRange } from "../../types";
import { hasPriceRange } from "../priceRange";
import { assertNotBotWall, fetchPageHtml, HttpError } from "../httpClient";
import { readStructuredOffers } from "./structuredData";
import { decodeEntities, parseBrlNumber, sanitizeListPrice, keywordTasks, SearchProvider } from "./types";

const STORE_NAME = "Amazon";
const MAX_RESULTS = 24;
/** Espera antes de repetir a busca que caiu no desafio anti-robo. */
const BLOCK_RETRY_MS = 1500;

/** Cada cartao da busca comeca com o data-asin do produto. */
const CARD_SPLIT = /<div[^>]+data-asin="/g;
const RESULT_MARKER = 'data-component-type="s-search-result"';

const readAsin = (block: string) => block.match(/^([A-Z0-9]{10})"/)?.[1];

const readTitle = (block: string) =>
  block.match(/<h2[^>]*>(?:[\s\S]*?)<span[^>]*>([^<]{10,})<\/span>/)?.[1] ??
  block.match(/<h2[^>]*aria-label="([^"]{10,})"/)?.[1];

const readPrice = (block: string) => {
  const whole = block.match(/a-price-whole">([\d.]+)/)?.[1];
  if (!whole) {
    return undefined;
  }

  const fraction = block.match(/a-price-fraction">(\d+)/)?.[1] ?? "00";
  return parseBrlNumber(`${whole},${fraction}`);
};

/**
 * O markup do preco riscado tambem embala o valor da parcela ("10x de R$ 102,90"),
 * por isso o candidato passa por sanidade antes de virar preco anterior.
 */
const readListPrice = (block: string) => {
  const candidates = [...block.matchAll(/a-text-price[^>]*>\s*<span[^>]*class="a-offscreen">([^<]+)</g)].map(
    (match) => parseBrlNumber(match[1])
  );

  return candidates.filter((value): value is number => Boolean(value)).sort((a, b) => b - a)[0];
};

const toOffer = (block: string): MarketOffer | undefined => {
  const title = readTitle(block);
  const price = readPrice(block);

  if (!title || !price) {
    return undefined;
  }

  const asin = readAsin(block);
  const rating = block.match(/([\d,]+) de 5 estrelas/)?.[1];
  // O total vem no aria-label ("22.032 classificacoes"); o texto visivel abrevia
  // ("22 mil") e o formato antigo trazia o numero entre parenteses.
  const reviews =
    block.match(/aria-label="([\d.]+) (?:classifica|avalia)/)?.[1] ??
    block.match(/s-underline-text">\(?([\d.]+)\)?</)?.[1];

  return {
    productKey: asin ? `amazon:${asin}` : `amazon:${title.toLowerCase().slice(0, 60)}`,
    title: decodeEntities(title.trim()),
    store: STORE_NAME,
    price,
    listPrice: sanitizeListPrice(readListPrice(block), price),
    url: asin ? `https://www.amazon.com.br/dp/${asin}` : "https://www.amazon.com.br",
    imageUrl: block.match(/src="(https:\/\/m\.media-amazon\.com[^"]+)"/)?.[1],
    provider: STORE_NAME,
    rating: parseBrlNumber(rating),
    reviewCount: reviews ? Number(reviews.replace(/\./g, "")) : undefined
  };
};

/**
 * Faixa de preco na propria busca: sem ela a primeira pagina vem cheia de itens
 * fora da faixa, que o recorte final jogaria fora. So o minimo e aproximado na
 * Amazon; o recorte final acerta o resto.
 */
const priceParams = (range: PriceRange | undefined) => {
  if (!hasPriceRange(range)) {
    return "";
  }

  const parts = [
    range.min !== undefined ? `low-price=${Math.floor(range.min)}` : "",
    range.max !== undefined ? `high-price=${Math.ceil(range.max)}` : ""
  ].filter(Boolean);

  return `&${parts.join("&")}`;
};

export const amazonProvider: SearchProvider = {
  key: "amazon",
  name: STORE_NAME,
  kind: "store",
  // Sem cabecalhos CORS na busca; o leitor tambem nao devolve os cartoes completos.
  availableOnWeb: false,
  buildTasks: keywordTasks(STORE_NAME),
  search: async (query, options) => {
    if (!query) {
      return [];
    }

    const url = `https://www.amazon.com.br/s?k=${encodeURIComponent(query)}${priceParams(options?.priceRange)}`;
    // Captcha e desafio chegam com status 200: sem esta checagem a Amazon
    // parecia "sem resultado". O desafio dela e intermitente — medindo, a pagina
    // seguinte costuma vir normal —, entao vale uma segunda tentativa.
    const load = async () => assertNotBotWall(await fetchPageHtml(url, { allowProxy: false }), STORE_NAME);
    const html = await load().catch(async (error: unknown) => {
      if (error instanceof HttpError && error.kind === "blocked") {
        await new Promise((resolve) => setTimeout(resolve, BLOCK_RETRY_MS));
        return load();
      }

      throw error;
    });

    const offers = html
      .split(CARD_SPLIT)
      .filter((block) => block.includes(RESULT_MARKER))
      .map(toOffer)
      .filter((offer): offer is MarketOffer => Boolean(offer))
      .slice(0, MAX_RESULTS);

    return offers.length > 0
      ? offers
      : readStructuredOffers(html, { store: STORE_NAME, provider: STORE_NAME, keyPrefix: "amazon", baseUrl: url }).slice(
          0,
          MAX_RESULTS
        );
  }
};
