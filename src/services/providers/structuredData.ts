import { MarketOffer } from "../../types";
import { decodeEntities, sanitizeListPrice } from "./types";

/**
 * Leitura de dados estruturados (schema.org em JSON-LD).
 *
 * E a rede de seguranca dos parsers por loja. Os sites trocam classe CSS e
 * formato do JSON interno sem aviso, e cada troca derrubava a fonte inteira ate
 * alguem reescrever o parser. O JSON-LD existe para o Google indexar o produto,
 * entao as lojas o mantem estavel: quando o parser proprio nao acha nada, este
 * aqui ainda costuma achar nome, preco, imagem e nota.
 */

const LD_JSON_BLOCK = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;

type LdNode = Record<string, unknown>;

const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : value == null ? [] : [value]);

const typeOf = (node: LdNode) =>
  asArray(node["@type"]).map((type) => String(type).toLowerCase());

const toNumber = (value: unknown): number | undefined => {
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0 ? value : undefined;
  }

  if (typeof value === "string") {
    // JSON-LD usa ponto decimal ("1499.90"); alguns sites escrevem no formato brasileiro.
    const normalized = /,\d{1,2}$/.test(value.trim())
      ? value.replace(/[^\d,]/g, "").replace(",", ".")
      : value.replace(/[^\d.]/g, "");
    const parsed = Number(normalized);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
  }

  return undefined;
};

const readJsonBlocks = (html: string): unknown[] => {
  const blocks: unknown[] = [];

  for (const match of html.matchAll(LD_JSON_BLOCK)) {
    try {
      blocks.push(JSON.parse(match[1]?.trim() ?? ""));
    } catch {
      // Bloco malformado e comum (comentario HTML, virgula sobrando): ignora so ele.
    }
  }

  return blocks;
};

/** Achata @graph, ItemList e arrays em uma lista de nos. */
const collectNodes = (value: unknown, depth = 0, out: LdNode[] = []): LdNode[] => {
  if (depth > 6 || value == null) {
    return out;
  }

  if (Array.isArray(value)) {
    value.forEach((item) => collectNodes(item, depth + 1, out));
    return out;
  }

  if (typeof value !== "object") {
    return out;
  }

  const node = value as LdNode;
  out.push(node);
  collectNodes(node["@graph"], depth + 1, out);
  collectNodes(node.itemListElement, depth + 1, out);
  collectNodes(node.item, depth + 1, out);

  return out;
};

const readOffer = (node: LdNode) => {
  const offers = asArray(node.offers).filter((item): item is LdNode => typeof item === "object" && item !== null);

  let price: number | undefined;
  let listPrice: number | undefined;
  let seller: string | undefined;
  let url: string | undefined;
  let available = true;

  offers.forEach((offer) => {
    const candidate = toNumber(offer.price) ?? toNumber(offer.lowPrice);
    if (candidate && (!price || candidate < price)) {
      price = candidate;
      const sellerNode = offer.seller as LdNode | undefined;
      seller = typeof sellerNode?.name === "string" ? sellerNode.name : seller;
      url = typeof offer.url === "string" ? offer.url : url;
      available = !/OutOfStock|Discontinued/i.test(String(offer.availability ?? ""));
    }

    const high = toNumber(offer.highPrice);
    if (high && (!listPrice || high > listPrice)) {
      listPrice = high;
    }
  });

  return { price, listPrice, seller, url, available };
};

export type StructuredDataOptions = {
  /** Loja a assumir quando o JSON-LD nao traz o vendedor. */
  store: string;
  provider: string;
  /** Prefixo da chave de produto, para nao colidir com a de outra fonte. */
  keyPrefix: string;
  baseUrl: string;
};

/** Produtos descritos em JSON-LD na pagina, prontos para virar oferta. */
export const readStructuredOffers = (html: string, options: StructuredDataOptions): MarketOffer[] => {
  const seen = new Set<string>();
  const offers: MarketOffer[] = [];

  collectNodes(readJsonBlocks(html)).forEach((node) => {
    if (!typeOf(node).includes("product")) {
      return;
    }

    const title = typeof node.name === "string" ? decodeEntities(node.name.trim()) : "";
    const { price, listPrice, seller, url, available } = readOffer(node);

    if (!title || !price || !available) {
      return;
    }

    const rawUrl = (typeof node.url === "string" ? node.url : undefined) ?? url;
    let absoluteUrl = options.baseUrl;
    try {
      absoluteUrl = rawUrl ? new URL(rawUrl, options.baseUrl).toString() : options.baseUrl;
    } catch {
      // URL ruim nao invalida o produto: cai na pagina de busca.
    }

    const id = (typeof node.sku === "string" && node.sku) || (typeof node.productID === "string" && node.productID) || absoluteUrl;
    const productKey = `${options.keyPrefix}:${id === options.baseUrl ? title.toLowerCase().slice(0, 60) : id}`;

    if (seen.has(productKey)) {
      return;
    }
    seen.add(productKey);

    const rating = node.aggregateRating as LdNode | undefined;
    const image = asArray(node.image)[0];

    offers.push({
      productKey,
      title,
      store: seller?.trim() || options.store,
      price,
      listPrice: sanitizeListPrice(listPrice, price),
      url: absoluteUrl,
      imageUrl: typeof image === "string" ? image : typeof (image as LdNode)?.url === "string" ? String((image as LdNode).url) : undefined,
      provider: options.provider,
      rating: toNumber(rating?.ratingValue),
      reviewCount: toNumber(rating?.reviewCount) ?? toNumber(rating?.ratingCount)
    });
  });

  return offers;
};
