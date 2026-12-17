import { resolveStoreId } from "../../data/stores";
import { Deal, DealInsight, DealPick } from "../../types";

/**
 * Inteligencia local do radar: entende o termo pedido, separa o produto do
 * acessorio, junta o mesmo produto vendido em lojas diferentes e ordena por
 * preco primeiro, com a reputacao (nota e quantidade de avaliacoes) como
 * desempate e salvaguarda.
 *
 * Roda inteira no aparelho, sem chamada externa: e o que garante a analise
 * mesmo sem a IA generativa configurada, sem rede para ela ou com a fonte dela
 * fora do ar. Quando a IA generativa responde, ela refina este resultado; nunca
 * o substitui por completo.
 */

/** Pesos da nota final. Preco vem primeiro de proposito: e o que foi pedido. */
const WEIGHTS = {
  price: 0.5,
  reviews: 0.25,
  relevance: 0.15,
  trust: 0.1
};

/** Abaixo disso o anuncio nao e o produto pedido. */
export const MIN_FOCUS_RELEVANCE = 0.7;
/** Destaque so para quem e claramente o produto: "mais barato" de outra versao nao serve. */
const MIN_PICK_RELEVANCE = 0.85;
/** Preco abaixo desta fracao da mediana dos similares pede desconfianca. */
const SUSPICIOUS_PRICE_RATIO = 0.35;
/** Media a priori e peso dela na nota bayesiana: poucas avaliacoes puxam para a media. */
const PRIOR_RATING = 3.8;
const PRIOR_WEIGHT = 25;
/** Avaliacoes minimas para "mais bem avaliado" valer como destaque. */
const MIN_REVIEWS_FOR_PICK = 15;
/** Semelhanca de titulos a partir da qual dois anuncios sao o mesmo produto. */
const SAME_PRODUCT_SIMILARITY = 0.62;

const STOPWORDS = new Set([
  "de", "da", "do", "das", "dos", "para", "pra", "com", "sem", "e", "o", "a", "os", "as", "em",
  "no", "na", "um", "uma", "por", "the", "and", "with", "for", "novo", "nova", "original", "oferta",
  "promocao", "frete", "gratis"
]);

/** Palavras que denunciam acessorio quando o pedido era o aparelho. */
const ACCESSORY_WORDS = new Set([
  "capa", "capinha", "case", "pelicula", "pelicule", "protetor", "suporte", "cabo", "adaptador",
  "skin", "adesivo", "bolsa", "mochila", "estojo", "carcaca", "tampa", "botao", "refil",
  "compativel", "base", "dock", "hub", "bracadeira", "dissipador", "gaveta", "enclosure", "pelicula",
  "heatsink", "parafuso", "cartucho", "mousepad"
]);

/**
 * Produtos que tambem sao vendidos como complemento de outro. Quem busca
 * "mouse gamer" quer o mouse; quem busca "notebook" nao quer "mouse para
 * notebook". Contam como acessorio so quando nao sao o proprio pedido.
 */
const PERIPHERAL_WORDS = new Set(["fonte", "carregador", "controle", "teclado", "mouse", "cooler", "fone"]);

const MARKETPLACE_HINT = /\b(usado|seminovo|recondicionado|vitrine|mostruario|replica|similar|paralelo)\b/;

const UNIT_ALIASES: Record<string, string> = {
  polegadas: "pol",
  polegada: "pol",
  pol: "pol",
  '"': "pol",
  tb: "tb",
  gb: "gb",
  mb: "mb",
  w: "w",
  mah: "mah",
  hz: "hz",
  l: "l",
  litros: "l",
  kg: "kg",
  btus: "btu",
  btu: "btu"
};

export const normalizeText = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[”″]/g, '"')
    // "2 TB", "55 polegadas", 55" -> tokens unicos "2tb", "55pol".
    .replace(/(\d+(?:[.,]\d+)?)\s*(polegadas|polegada|pol|"|tb|gb|mb|mah|hz|btus|btu|litros|kg|w|l)\b/g, (_m, num: string, unit: string) =>
      `${num.replace(",", ".")}${UNIT_ALIASES[unit] ?? unit} `
    )
    .replace(/(\d+(?:\.\d+)?)"/g, "$1pol ");

const SPEC_PATTERN = /^(\d+(?:\.\d+)?)(pol|tb|gb|mb|mah|hz|btu|l|kg|w)$/;

const tokenize = (value: string) =>
  normalizeText(value)
    .split(/[^a-z0-9.]+/)
    .map((token) => token.replace(/^\.+|\.+$/g, ""))
    .filter((token) => token.length > 0 && !STOPWORDS.has(token));


export type ParsedQuery = {
  raw: string;
  tokens: string[];
  /** Especificacoes com unidade ("2tb", "55pol"): precisam bater exatamente. */
  specs: { value: number; unit: string; token: string }[];
  /** Quem pede "capa iphone" quer a capa: o filtro de acessorio se desliga. */
  wantsAccessory: boolean;
};

export const parseQuery = (term: string): ParsedQuery => {
  const tokens = [...new Set(tokenize(term))];
  const specs = tokens
    .map((token) => {
      const match = token.match(SPEC_PATTERN);
      return match ? { value: Number(match[1]), unit: match[2] ?? "", token } : undefined;
    })
    .filter((spec): spec is ParsedQuery["specs"][number] => Boolean(spec));

  return {
    raw: term,
    tokens,
    specs,
    wantsAccessory: tokens.some((token) => ACCESSORY_WORDS.has(token))
  };
};

const tokenMatches = (queryToken: string, titleTokens: string[]) => {
  if (/^\d/.test(queryToken)) {
    // Numero e modelo ("15", "rtx4060") nao aceitam prefixo: "15" nao e "150".
    // Mas o numero solto casa com a especificacao: "tv 55" e a TV de 55".
    return titleTokens.some(
      (token) => token === queryToken || (/^\d+(?:\.\d+)?$/.test(queryToken) && token.match(SPEC_PATTERN)?.[1] === queryToken)
    );
  }

  // Plural e variacao simples ("notebooks", "gamer"/"gaming") casam pelo radical.
  const stem = queryToken.length > 4 ? queryToken.slice(0, -1) : queryToken;
  return titleTokens.some((token) => token === queryToken || (stem.length >= 4 && token.startsWith(stem)));
};

/**
 * Quanto o titulo descreve o produto pedido, de 0 a 1.
 *
 * Cobertura das palavras do termo e a base. Especificacao divergente (pediu 2TB,
 * o anuncio e 1TB) derruba a nota, porque e outro produto com o mesmo nome. E o
 * acessorio ("capa para iPhone 15") cai quando o pedido era o aparelho: casa
 * todas as palavras e e justamente o resultado que mais polui a busca.
 */
export const scoreRelevance = (title: string, query: ParsedQuery) => {
  if (query.tokens.length === 0) {
    return 1;
  }

  const titleTokens = tokenize(title);
  const matched = query.tokens.filter((token) => tokenMatches(token, titleTokens)).length;
  let score = matched / query.tokens.length;

  query.specs.forEach((spec) => {
    const conflicting = titleTokens.some((token) => {
      const match = token.match(SPEC_PATTERN);
      return match && match[2] === spec.unit && Number(match[1]) !== spec.value;
    });
    const present = titleTokens.includes(spec.token);

    if (conflicting && !present) {
      score *= 0.35;
    }
  });

  if (!query.wantsAccessory) {
    const normalizedTitle = normalizeText(title);
    // Palavras do termo que sao o proprio pedido (quem busca "mouse" quer o mouse).
    const asked = new Set(query.tokens);
    const accessoryWord = titleTokens.find(
      (token) => (ACCESSORY_WORDS.has(token) || PERIPHERAL_WORDS.has(token)) && !asked.has(token)
    );
    const leadsWithAccessory = accessoryWord !== undefined && titleTokens.indexOf(accessoryWord) <= 2;
    // "Dissipador para SSD", "Capa compativel com Galaxy": o anuncio comeca com
    // outra coisa e so depois cita o produto pedido. O "para" logo no comeco e o
    // sinal, mesmo quando a palavra do acessorio nao esta na lista.
    const leadIn = normalizedTitle.match(/^\s*((?:[a-z0-9.-]+\s+){1,3})(?:para|p\/|compativel com|serve (?:no|na|em))\s/);
    const leadTokens = leadIn ? tokenize(leadIn[1] ?? "") : [];
    const servesOtherProduct = leadIn !== null && leadTokens.length > 0 && !leadTokens.some((token) => asked.has(token));

    if (leadsWithAccessory || servesOtherProduct) {
      score *= 0.3;
    }
  }

  if (MARKETPLACE_HINT.test(normalizeText(title))) {
    score *= 0.8;
  }

  return Math.max(0, Math.min(1, score));
};

/** Nota bayesiana de 0 a 1 e a confianca nela (quantas avaliacoes a sustentam). */
export const scoreReviews = (rating?: number, reviewCount?: number) => {
  if (!rating || rating <= 0) {
    return { score: 0.5, confidence: 0, bayes: undefined as number | undefined };
  }

  const count = Math.max(0, reviewCount ?? 1);
  const bayes = (PRIOR_WEIGHT * PRIOR_RATING + Math.min(rating, 5) * count) / (PRIOR_WEIGHT + count);
  const confidence = count / (count + PRIOR_WEIGHT);
  const normalized = Math.max(0, Math.min(1, (bayes - 1) / 4));

  return { score: 0.5 * (1 - confidence) + normalized * confidence, confidence, bayes };
};

const median = (values: number[]) => {
  if (values.length === 0) {
    return 0;
  }

  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? (sorted[middle] ?? 0) : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
};

/** Tokens que identificam o produto: marca, modelo, especificacao. */
const identityTokens = (title: string) =>
  new Set(tokenize(title).filter((token) => token.length >= 2 && !ACCESSORY_WORDS.has(token)).slice(0, 14));

const similarity = (a: Set<string>, b: Set<string>) => {
  let shared = 0;
  a.forEach((token) => {
    if (b.has(token)) {
      shared += 1;
    }
  });

  const union = a.size + b.size - shared;
  return union === 0 ? 0 : shared / union;
};

const formatBrl = (value: number) =>
  `R$ ${value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export type AnalysisInput = {
  deals: Deal[];
  /** Termo da busca dirigida; sem ele, cada oferta e comparada com a tag que casou. */
  focusTerm?: string;
  keywords?: string[];
};

export type AnalysisResult = {
  deals: Deal[];
  picks: DealPick[];
};

const bestKeywordFor = (deal: Deal, parsedKeywords: ParsedQuery[]) => {
  let best: { query: ParsedQuery; relevance: number } | undefined;

  parsedKeywords.forEach((query) => {
    const relevance = scoreRelevance(deal.title, query);
    if (!best || relevance > best.relevance) {
      best = { query, relevance };
    }
  });

  return best;
};

/**
 * Analisa o lote inteiro: relevancia, grupo de comparacao, preco relativo,
 * reputacao e o destaque de cada oferta. Devolve as ofertas com o `insight`
 * preenchido (sem reordenar) e as escolhas do topo.
 */
export const analyzeDeals = ({ deals, focusTerm, keywords = [] }: AnalysisInput): AnalysisResult => {
  const focus = focusTerm?.trim() ? parseQuery(focusTerm) : undefined;
  const parsedKeywords = keywords.map((keyword) => keyword.trim()).filter(Boolean).map(parseQuery);

  // 1. Relevancia e grupo de comparacao: na busca dirigida e o termo; no feed, a tag que melhor casou.
  const annotated = deals.map((deal) => {
    if (focus) {
      return { deal, group: focus.raw, relevance: scoreRelevance(deal.title, focus) };
    }

    const best = bestKeywordFor(deal, parsedKeywords);
    // Curadoria sem tag correspondente ainda compara com a categoria, para o preco ter referencia.
    return best && best.relevance > 0
      ? { deal, group: best.query.raw, relevance: best.relevance }
      : { deal, group: `cat:${deal.category}`, relevance: 0.6 };
  });

  // 2. Preco relativo dentro de cada grupo, so entre anuncios que sao de fato o produto.
  const groups = new Map<string, typeof annotated>();
  annotated.forEach((entry) => {
    const list = groups.get(entry.group) ?? [];
    list.push(entry);
    groups.set(entry.group, list);
  });

  const priceStats = new Map<string, { sorted: number[]; median: number }>();
  groups.forEach((entries, group) => {
    const prices = entries
      .filter((entry) => entry.deal.price > 0 && entry.relevance >= MIN_FOCUS_RELEVANCE)
      .map((entry) => entry.deal.price)
      .sort((a, b) => a - b);
    priceStats.set(group, { sorted: prices, median: median(prices) });
  });

  // 3. Mesmo produto em lojas diferentes: agrupa por semelhanca de titulo.
  const identities = annotated.map((entry) => identityTokens(entry.deal.title));
  const clusterOf = new Array<number>(annotated.length).fill(-1);
  let clusterCount = 0;
  annotated.forEach((entry, index) => {
    if (clusterOf[index] !== -1 || entry.deal.price <= 0) {
      return;
    }

    clusterOf[index] = clusterCount;
    for (let other = index + 1; other < annotated.length; other += 1) {
      const candidate = annotated[other];
      if (
        clusterOf[other] === -1 &&
        candidate &&
        candidate.deal.price > 0 &&
        candidate.group === entry.group &&
        similarity(identities[index] ?? new Set(), identities[other] ?? new Set()) >= SAME_PRODUCT_SIMILARITY
      ) {
        clusterOf[other] = clusterCount;
      }
    }
    clusterCount += 1;
  });

  const cheapestInCluster = new Map<number, Deal>();
  const clusterSize = new Map<number, number>();
  annotated.forEach((entry, index) => {
    const cluster = clusterOf[index] ?? -1;
    if (cluster < 0) {
      return;
    }

    clusterSize.set(cluster, (clusterSize.get(cluster) ?? 0) + 1);
    const current = cheapestInCluster.get(cluster);
    if (!current || entry.deal.price < current.price) {
      cheapestInCluster.set(cluster, entry.deal);
    }
  });

  // 4. Nota final e motivos.
  const analyzed = annotated.map((entry, index): Deal => {
    const { deal, relevance } = entry;
    const stats = priceStats.get(entry.group);
    const reviews = scoreReviews(deal.rating, deal.reviewCount);
    const reasons: string[] = [];
    let warning: string | undefined;

    let priceScore = 0.5;
    let priceRank: number | undefined;
    if (deal.price > 0 && stats && stats.sorted.length > 0) {
      const below = stats.sorted.filter((price) => price < deal.price).length;
      priceRank = below + 1;
      const percentile = stats.sorted.length > 1 ? 1 - below / (stats.sorted.length - 1) : 1;
      const versusMedian = stats.median > 0 ? (stats.median - deal.price) / stats.median : 0;
      priceScore = Math.max(0, Math.min(1, 0.6 * Math.max(0, Math.min(1, percentile)) + 0.4 * (0.5 + versusMedian)));

      const suspicious =
        stats.sorted.length >= 4 && deal.kind !== "bug" && deal.price < stats.median * SUSPICIOUS_PRICE_RATIO;

      if (stats.sorted.length >= 3 && relevance >= MIN_FOCUS_RELEVANCE && !suspicious) {
        if (priceRank === 1) {
          reasons.push(`Menor preco entre ${stats.sorted.length} anuncios comparaveis`);
        } else if (versusMedian >= 0.1) {
          reasons.push(`${Math.round(versusMedian * 100)}% abaixo da mediana (${formatBrl(stats.median)})`);
        }
      }

      if (suspicious) {
        warning = "Preco muito abaixo dos similares: confira se e o mesmo produto e a reputacao do vendedor.";
      }
    } else if (deal.price <= 0) {
      priceScore = 0.4;
    }

    if (reviews.bayes !== undefined && (deal.reviewCount ?? 0) >= MIN_REVIEWS_FOR_PICK) {
      reasons.push(
        `Nota ${deal.rating?.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} em ${deal.reviewCount?.toLocaleString("pt-BR")} avaliacoes`
      );
    }

    if ((deal.communityVotes ?? 0) >= 20) {
      reasons.push(`${deal.communityVotes} votos da comunidade`);
    }

    const cluster = clusterOf[index] ?? -1;
    const cheapest = cluster >= 0 ? cheapestInCluster.get(cluster) : undefined;
    const sameProductCount = cluster >= 0 ? (clusterSize.get(cluster) ?? 1) : 1;
    const cheaperElsewhere =
      cheapest && cheapest.productKey !== deal.productKey && cheapest.price < deal.price * 0.99
        ? { store: cheapest.store, price: cheapest.price }
        : undefined;

    if (sameProductCount > 1 && !cheaperElsewhere) {
      reasons.push(`Mais barato entre ${sameProductCount} lojas com o mesmo produto`);
    }

    if (relevance < MIN_FOCUS_RELEVANCE && focus) {
      warning = warning ?? "Pode nao ser exatamente o produto pedido (acessorio ou outra versao).";
    }

    const trust = resolveStoreId(deal.store) ? (deal.appOnly ? 0.8 : 1) : 0.6;
    // Preco baixo de algo que nao e bem o pedido nao vale como preco baixo: a
    // relevancia tambem multiplica, para a versao errada mais barata nao liderar.
    const aiScore = Math.round(
      100 *
        (WEIGHTS.price * priceScore +
          WEIGHTS.reviews * reviews.score +
          WEIGHTS.relevance * relevance +
          WEIGHTS.trust * trust) *
        (0.6 + 0.4 * relevance) *
        (warning ? 0.7 : 1)
    );

    const insight: DealInsight = {
      aiScore: Math.max(1, Math.min(99, aiScore)),
      relevance: Math.round(relevance * 100) / 100,
      priceRank,
      comparables: stats?.sorted.length,
      reviewScore: reviews.bayes !== undefined ? Math.round(reviews.bayes * 10) / 10 : undefined,
      sameProductCount,
      cheaperElsewhere,
      reasons: reasons.slice(0, 3),
      warning,
      source: "local"
    };

    return { ...deal, insight };
  });

  return { deals: analyzed, picks: focus ? pickHighlights(analyzed) : [] };
};

/**
 * Tres destaques da busca dirigida: o menor preco confiavel, o melhor custo-
 * beneficio e o mais bem avaliado sem pagar caro demais por isso.
 */
const pickHighlights = (deals: Deal[]): DealPick[] => {
  const eligible = deals.filter(
    (deal) => deal.price > 0 && deal.insight && deal.insight.relevance >= MIN_PICK_RELEVANCE && !deal.insight.warning
  );

  if (eligible.length === 0) {
    return [];
  }

  const picks: DealPick[] = [];
  const used = new Set<string>();
  const add = (deal: Deal | undefined, kind: DealPick["kind"], reason: string) => {
    if (deal && !used.has(deal.productKey)) {
      used.add(deal.productKey);
      picks.push({ productKey: deal.productKey, kind, reason, source: "local" });
    }
  };

  const cheapest = [...eligible].sort((a, b) => a.price - b.price)[0];
  add(cheapest, "best-price", cheapest ? `Menor preco encontrado: ${formatBrl(cheapest.price)} na ${cheapest.store}.` : "");

  // O de maior nota que ainda nao foi destacado: quando o mais barato tambem e o
  // melhor custo-beneficio, o segundo colocado aparece como alternativa.
  const bestValue = [...eligible]
    .filter((deal) => !used.has(deal.productKey))
    .sort((a, b) => (b.insight?.aiScore ?? 0) - (a.insight?.aiScore ?? 0))[0];
  add(
    bestValue,
    "best-value",
    bestValue ? `Melhor equilibrio entre preco e reputacao: ${bestValue.insight?.reasons[0] ?? "preco competitivo"}.` : ""
  );

  const medianPrice = median(eligible.map((deal) => deal.price));
  const bestRated = eligible
    .filter((deal) => !used.has(deal.productKey))
    .filter((deal) => (deal.reviewCount ?? 0) >= MIN_REVIEWS_FOR_PICK && deal.price <= medianPrice * 1.3)
    .sort((a, b) => (b.insight?.reviewScore ?? 0) - (a.insight?.reviewScore ?? 0))[0];
  add(
    bestRated,
    "best-rated",
    bestRated
      ? `Mais bem avaliado sem pagar caro: nota ${bestRated.rating?.toLocaleString("pt-BR")} em ${bestRated.reviewCount?.toLocaleString("pt-BR")} avaliacoes.`
      : ""
  );

  return picks;
};
