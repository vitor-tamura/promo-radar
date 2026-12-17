import { demoDeals } from "../data/demoDeals";
import { enabledStoreTargets, resolveStoreId } from "../data/stores";
import { resolveCategory } from "./categories";
import { matchesDiscountTiers } from "./discountTiers";
import { CRITICAL_DISCOUNT_PERCENT } from "./notificationService";
import { getUsdRate } from "./exchangeRate";
import { estimateImportTax, isImportedOffer } from "./importTax";
import {
  AlertSettings,
  AiReport,
  BaselineKind,
  Deal,
  DealPick,
  DealKind,
  MarketOffer,
  PriceRange,
  ScanOutcome,
  ScanProgress,
  StorePreference
} from "../types";
import { searchMarket } from "./marketSearch";
import { hasPriceRange, isInPriceRange } from "./priceRange";
import { configureTelegramChannels } from "./providers/telegram";
import { curateDeals, isAiAvailable, MAX_CANDIDATES, refineQuery, RefinedQuery, toCandidate } from "./ai/aiClient";
import { analyzeDeals, MIN_FOCUS_RELEVANCE, parseQuery, scoreRelevance } from "./ai/productIntelligence";
import { getBaselines, recordOffers, PriceBaseline } from "./priceHistory";

/** Amostras necessarias para confiar no historico como referencia de preco. */
const MIN_SAMPLES_FOR_HISTORY = 2;
/** Amostras necessarias para chamar uma queda de "anuncio bugado". */
const MIN_SAMPLES_FOR_BUG = 3;
/** Queda a partir da qual o preco deixa de parecer promocao e vira suspeita de erro. */
const BUG_DROP_RATIO = 0.5;
/** Piso para o cashback virar alerta proprio, e nao so uma nota da oferta. */
const MIN_NOTABLE_CASHBACK_PERCENT = 3;
export const MAX_FEED_SIZE = 240;

const normalize = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

const formatBrl = (value: number) =>
  `R$ ${value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Busca dirigida casa por todas as palavras do termo, em qualquer ordem. Quem
 * digita "ssd nvme 2tb" quer os tres juntos, e a frase inteira quase nunca
 * aparece literalmente no titulo do anuncio.
 */
const matchesFocus = (offer: MarketOffer, term: string, refined?: RefinedQuery) => {
  const words = normalize(term).split(/\s+/).filter(Boolean);

  if (words.length === 0) {
    return true;
  }

  // Casamento literal de todas as palavras continua valendo, como antes.
  const searchable = normalize(`${offer.title} ${offer.store} ${offer.category ?? ""}`);
  if (words.every((word) => searchable.includes(word))) {
    return true;
  }

  // A IA local entende "2 TB" como "2tb", plural e acento: o anuncio escrito de
  // outro jeito entra se for claramente o mesmo produto.
  if (scoreRelevance(offer.title, parseQuery(term)) >= MIN_FOCUS_RELEVANCE) {
    return true;
  }

  // Variacao sugerida pela IA generativa (nome do modelo, sinonimo da loja).
  return (refined?.queries ?? []).some((query) => scoreRelevance(offer.title, parseQuery(query)) >= 0.85);
};

const matchesKeyword = (offer: MarketOffer, keywords: string[]) => {
  if (keywords.length === 0) {
    return true;
  }

  const searchable = normalize(`${offer.title} ${offer.store} ${offer.category ?? ""}`);
  return keywords.some((keyword) => searchable.includes(normalize(keyword)));
};

const hasBlockedTerm = (offer: MarketOffer, blockedTerms: string[]) => {
  const searchable = normalize(`${offer.title} ${offer.store}`);
  return blockedTerms.some((term) => term.trim() && searchable.includes(normalize(term)));
};

const isStoreAllowed = (offer: MarketOffer, stores: StorePreference[], includeUnlisted: boolean) => {
  const storeId = resolveStoreId(offer.store);

  if (!storeId) {
    return includeUnlisted;
  }

  return stores.find((store) => store.id === storeId)?.enabled ?? includeUnlisted;
};

type Classification = {
  kind: DealKind;
  discountPercent: number;
  oldPrice?: number;
  baseline: BaselineKind;
  notes?: string;
};

/**
 * Ordem de confianca do desconto: primeiro o historico deste aparelho (unico
 * capaz de apontar queda anomala), depois o preco cheio da propria loja, e por
 * fim os sinais do agregador. Sem nenhum deles nao inventamos percentual: a
 * oferta entra como monitorada ate haver um preco anterior real para comparar.
 */
const classifyOffer = (offer: MarketOffer, baseline: PriceBaseline | undefined): Classification => {
  const cashbackPercent = offer.cashbackRate ? Math.round(offer.cashbackRate * 1000) / 10 : 0;

  // Cupom nao tem preco proprio: o desconto so existe no carrinho da loja.
  if (offer.price <= 0 && offer.coupon) {
    return {
      kind: "coupon",
      discountPercent: 0,
      baseline: "market",
      notes: `Use o codigo ${offer.coupon} no carrinho da ${offer.store}.`
    };
  }

  // A comunidade marcou o anuncio como erro de preco: e o sinal mais direto que existe.
  if (offer.priceError) {
    const discountPercent = offer.listPrice
      ? Math.round(((offer.listPrice - offer.price) / offer.listPrice) * 100)
      : 0;

    return {
      kind: "bug",
      discountPercent,
      oldPrice: offer.listPrice,
      baseline: offer.listPrice ? "store" : "market",
      notes: "Anuncio sinalizado como erro de preco. Costuma ser corrigido rapido."
    };
  }

  if (baseline && baseline.sampleCount >= MIN_SAMPLES_FOR_HISTORY && baseline.reference > offer.price) {
    const discountPercent = Math.round(((baseline.reference - offer.price) / baseline.reference) * 100);
    const isAnomalous =
      baseline.sampleCount >= MIN_SAMPLES_FOR_BUG && offer.price <= baseline.reference * BUG_DROP_RATIO;

    return {
      kind: isAnomalous ? "bug" : "promo",
      discountPercent,
      oldPrice: baseline.reference,
      baseline: "history",
      notes: isAnomalous
        ? `Queda de ${discountPercent}% sobre ${baseline.sampleCount} leituras. Preco pode ser erro do anuncio e sumir rapido.`
        : `Menor preco ja visto: ${formatBrl(baseline.lowest)}.`
    };
  }

  // Sem historico ainda, o valor cheio da propria loja ja permite medir o desconto.
  if (offer.listPrice && offer.listPrice > offer.price) {
    const discountPercent = Math.round(((offer.listPrice - offer.price) / offer.listPrice) * 100);

    if (discountPercent > 0) {
      return {
        kind: "promo",
        discountPercent,
        oldPrice: offer.listPrice,
        baseline: "store",
        notes: `${offer.store} anuncia ${formatBrl(offer.listPrice)} como preco cheio.${
          offer.freeShipping ? " Frete gratis." : ""
        }`
      };
    }
  }

  // Cupom que acompanha um produto ja precificado.
  if (offer.coupon) {
    return {
      kind: "coupon",
      discountPercent: 0,
      oldPrice: offer.listPrice,
      baseline: offer.listPrice ? "store" : "market",
      notes: `Cupom ${offer.coupon} na ${offer.store}.`
    };
  }

  // Quase toda oferta traz um cashback simbolico; so vale alerta proprio acima do piso.
  if (cashbackPercent >= MIN_NOTABLE_CASHBACK_PERCENT) {
    return {
      kind: "coupon",
      discountPercent: cashbackPercent,
      baseline: "market",
      notes: `Cashback de ${cashbackPercent}% na compra por esta loja.`
    };
  }

  if (offer.loweringPercent && offer.loweringPercent > 0) {
    return {
      kind: "promo",
      discountPercent: Math.round(offer.loweringPercent),
      baseline: "market",
      notes: "Queda de preco sinalizada pelo agregador."
    };
  }

  const competitiveness = offer.competitiveness ?? 0;
  const cashbackNote = cashbackPercent > 0 ? ` Cashback de ${cashbackPercent}%.` : "";

  return {
    kind: "promo",
    discountPercent: 0,
    // Ter historico nao basta: sem queda apurada nao existe desconto para comparar
    // com o corte minimo, entao a oferta segue em observacao em vez de ser barrada.
    baseline: "none",
    notes:
      (competitiveness >= 0.8
        ? `Preco entre os mais competitivos da categoria${offer.storeCount ? ` (${offer.storeCount} lojas comparadas)` : ""}.`
        : "Sem base de comparacao ainda. O preco entra no historico para as proximas varreduras.") + cashbackNote
  };
};

/**
 * Melhor valor cheio conhecido para o produto, mesmo quando ele nao gerou
 * desconto: o preco anunciado pela loja tem prioridade sobre a mediana local.
 */
const referencePrice = (offer: MarketOffer, baseline: PriceBaseline | undefined) => {
  if (offer.listPrice && offer.listPrice > offer.price) {
    return offer.listPrice;
  }

  return baseline && baseline.reference > offer.price ? baseline.reference : undefined;
};

const scoreDeal = (offer: MarketOffer, classification: Classification) => {
  let score = 35;

  const hasMeasuredDiscount = classification.baseline === "history" || classification.baseline === "store";
  score += Math.min(classification.discountPercent, 70) * (hasMeasuredDiscount ? 0.9 : 0.5);
  score += (offer.competitiveness ?? 0) * 20;
  score += Math.min(offer.rating ?? 0, 5) * 2;
  score += Math.min((offer.reviewCount ?? 0) / 200, 5);

  if (classification.kind === "bug") {
    score += 20;
  }

  // Voto da comunidade que confirmou a oferta vale como validacao externa.
  score += Math.min((offer.communityVotes ?? 0) / 10, 10);

  if (classification.baseline === "none") {
    score -= 12;
  }

  return Math.max(1, Math.min(99, Math.round(score)));
};

export const shouldAlertDeal = (deal: Deal, settings: AlertSettings, focused = false) => {
  // Numa busca dirigida quem escolheu o produto foi voce: as faixas de desconto
  // existem para filtrar o feed automatico, nao para esconder o que voce pediu.
  if (focused) {
    return true;
  }

  if (deal.kind === "coupon") {
    return settings.notifyCoupons;
  }

  if (deal.kind === "bug") {
    return settings.notifyBuggedAds;
  }

  // Queda extrema sempre alerta, mesmo fora das faixas escolhidas: e o caso que
  // some do ar em minutos e nao pode depender do recorte do filtro.
  if (deal.discountPercent >= CRITICAL_DISCOUNT_PERCENT) {
    return true;
  }

  // Onde o desconto foi medido as faixas valem; sem medida a oferta fica em observacao.
  if (deal.baseline === "history" || deal.baseline === "store") {
    return matchesDiscountTiers(deal.discountPercent, settings.discountTiers);
  }

  return true;
};

const toDeal = (
  offer: MarketOffer,
  classification: Classification,
  baseline: PriceBaseline | undefined,
  knownProductKeys: Set<string>,
  index: number,
  now: number,
  taxContext: TaxContext
): Deal => ({
  id: `${offer.productKey}-${now}-${index}`,
  productKey: offer.productKey,
  title: offer.title,
  store: offer.store,
  kind: classification.kind,
  price: offer.price,
  // Mesmo sem desconto apurado mostramos o valor cheio conhecido, para que a
  // oferta sempre tenha uma referencia visivel de quanto o produto custa.
  oldPrice: classification.oldPrice ?? referencePrice(offer, baseline),
  discountPercent: classification.discountPercent,
  category: resolveCategory(offer),
  coupon: offer.coupon,
  couponLabel: offer.couponLabel,
  sourceName: offer.provider,
  url: offer.url,
  imageUrl: offer.imageUrl,
  score: scoreDeal(offer, classification),
  foundAt: new Date(now).toISOString(),
  baseline: classification.baseline,
  isNew: !knownProductKeys.has(offer.productKey),
  notes: classification.notes,
  publishedAt: offer.publishedAt,
  priceSince: baseline?.currentPriceSince ? new Date(baseline.currentPriceSince).toISOString() : undefined,
  appOnly: offer.appOnly,
  rating: offer.rating,
  reviewCount: offer.reviewCount,
  communityVotes: offer.communityVotes,
  freeShipping: offer.freeShipping,
  ...describeImport(offer, taxContext)
});

type TaxContext = {
  brlPerUsd: number;
  liveRate: boolean;
  icmsPercent: number;
};

/** Marca a origem do produto e, se vier de fora, estima o custo ja tributado. */
const describeImport = (offer: MarketOffer, { brlPerUsd, liveRate, icmsPercent }: TaxContext) => {
  if (!isImportedOffer(offer)) {
    return {};
  }

  return {
    imported: true,
    importTax: estimateImportTax(offer.price, brlPerUsd, icmsPercent, liveRate)
  };
};

export type ScanRequest = {
  onProgress?: (progress: ScanProgress) => void;
  /**
   * Varredura dirigida a um produto: todas as fontes procuram so por este termo
   * e nada entra no resultado sem casar com ele, nem mesmo a curadoria.
   */
  focusTerm?: string;
  /**
   * Faixa de preco da busca dirigida: vai para as lojas que filtram na propria
   * consulta, para a IA e, no fim, recorta o resultado — as escolhas e a
   * comparacao de preco ficam so entre o que cabe nela.
   */
  priceRange?: PriceRange;
};

export const scanDeals = async (
  stores: StorePreference[],
  settings: AlertSettings,
  knownProductKeys: Set<string> = new Set(),
  { onProgress, focusTerm, priceRange: requestedRange }: ScanRequest = {}
): Promise<ScanOutcome> => {
  const startedAt = Date.now();
  const focus = focusTerm?.trim();
  // A faixa so vale na busca dirigida; o feed do radar continua amplo.
  const priceRange = focus && hasPriceRange(requestedRange) ? requestedRange : undefined;
  const ai: AiReport = { engine: "local" };

  /**
   * Antes de buscar, a IA generativa traduz o pedido para o jeito que as lojas
   * escrevem e aponta o que denuncia anuncio errado. Se ela nao responder, a
   * busca segue com o termo digitado: nada aqui e pre-requisito.
   */
  let refined: RefinedQuery | undefined;
  if (focus && isAiAvailable(settings)) {
    onProgress?.({ current: 0, total: 1, label: "IA: refinando a busca" });
    try {
      refined = await refineQuery(settings, focus, priceRange);
      ai.engine = "claude";
      ai.refinedQueries = refined.queries;
    } catch (error) {
      ai.error = error instanceof Error ? error.message : "IA indisponivel";
    }
  }

  // Palavras de exclusao da IA so valem se voce nao as pediu de proposito.
  const focusWords = new Set(normalize(focus ?? "").split(/\s+/));
  const blockedTerms = [
    ...settings.blockedTerms,
    ...(refined?.exclude ?? []).filter((term) => !focusWords.has(normalize(term)))
  ];

  // Os canais vem das preferencias; registrados antes de a fila ser montada.
  configureTelegramChannels(settings.telegramChannels);

  const { offers, providers } = await searchMarket({
    keywords: settings.keywords,
    focusTerm: focus,
    extraFocusTerms: refined?.queries,
    // So as lojas ligadas: pedir a pagina de uma loja que o filtro vai descartar
    // logo depois seria uma requisicao jogada fora.
    stores: enabledStoreTargets(stores),
    priceRange,
    onProgress
  });

  // A busca dirigida nao cai no catalogo de demonstracao: ele nao tem relacao
  // nenhuma com o produto pedido, e uma lista vazia e a resposta honesta.
  const usedFallback = offers.length === 0 && !focus;
  const effectiveOffers = usedFallback ? demoDeals : offers;

  if (!usedFallback) {
    await recordOffers(effectiveOffers);
  }

  const relevantOffers = effectiveOffers.filter(
    (offer) =>
      !hasBlockedTerm(offer, blockedTerms) &&
      (focus
        ? matchesFocus(offer, focus, refined)
        : // Oferta de curadoria ja e uma promocao garimpada: nao passa pelo filtro
          // de palavras-chave, que existe para direcionar a busca por produto.
          offer.curated || matchesKeyword(offer, settings.keywords)) &&
      isStoreAllowed(offer, stores, settings.includeUnlistedStores) &&
      isInPriceRange(offer.price, priceRange)
  );

  const baselines = await getBaselines(relevantOffers);
  const usdRate = await getUsdRate();
  const taxContext: TaxContext = {
    brlPerUsd: usdRate.brlPerUsd,
    liveRate: usdRate.live,
    icmsPercent: settings.icmsPercent
  };
  const now = Date.now();

  const classified = relevantOffers
    .map((offer, index) =>
      toDeal(
        offer,
        classifyOffer(offer, baselines.get(offer.productKey)),
        baselines.get(offer.productKey),
        knownProductKeys,
        index,
        now,
        taxContext
      )
    )
    .filter((deal) => shouldAlertDeal(deal, settings, Boolean(focus)));

  // Analise local: relevancia, preco relativo, reputacao, mesmo produto em outra loja.
  const analysis = analyzeDeals({ deals: classified, focusTerm: focus, keywords: settings.keywords });
  let picks = analysis.picks;

  let deals = analysis.deals
    .map((deal) =>
      focus
        ? // Na busca dirigida a ordem e a da IA: preco primeiro, com reputacao e relevancia.
          { ...deal, score: deal.insight?.aiScore ?? deal.score }
        : // No feed o tamanho do desconto continua importando; a IA entra como segunda opiniao.
          { ...deal, score: Math.round(0.65 * deal.score + 0.35 * (deal.insight?.aiScore ?? deal.score)) }
    )
    .sort((a, b) => b.score - a.score);

  if (focus && deals.length > 0 && isAiAvailable(settings)) {
    onProgress?.({ current: 1, total: 1, label: "IA: comparando as melhores opcoes" });
    const reviewed = await reviewWithClaude(settings, focus, deals, picks, priceRange).catch((error: unknown) => {
      ai.error = error instanceof Error ? error.message : "IA indisponivel";
      return undefined;
    });

    if (reviewed) {
      deals = reviewed.deals;
      picks = reviewed.picks;
      ai.engine = "claude";
      ai.summary = reviewed.summary;
      ai.error = undefined;
    }
  }

  deals = deals.slice(0, MAX_FEED_SIZE);

  return {
    deals,
    newCount: deals.filter((deal) => deal.isNew).length,
    collected: effectiveOffers.length,
    durationMs: Date.now() - startedAt,
    providers,
    usedFallback,
    focusTerm: focus,
    picks: focus ? picks : undefined,
    ai: focus ? ai : undefined,
    priceRange
  };
};

/**
 * Revisao da IA generativa sobre o topo da analise local.
 *
 * Ela ve os melhores candidatos com preco, nota, avaliacoes e os motivos da
 * analise local, e devolve: o que nao e o produto pedido, ate tres escolhas com
 * o porque, e um parecer curto. O menor preco local continua no destaque, porque
 * preco e a prioridade; a escolha da IA entra ao lado, nao no lugar.
 */
const reviewWithClaude = async (
  settings: AlertSettings,
  term: string,
  deals: Deal[],
  localPicks: DealPick[],
  priceRange?: PriceRange
) => {
  const candidates = deals.filter((deal) => deal.price > 0).slice(0, MAX_CANDIDATES);
  if (candidates.length === 0) {
    return undefined;
  }

  const result = await curateDeals(settings, term, candidates.map(toCandidate), priceRange);
  const rejected = new Set(result.reject);
  const reviewedKeys = new Set(candidates.map((deal) => deal.productKey));

  const reviewedDeals = deals
    .map((deal): Deal => {
      if (!deal.insight || !reviewedKeys.has(deal.productKey)) {
        return deal;
      }

      if (rejected.has(deal.productKey)) {
        // Rebaixa em vez de esconder: a IA pode errar, e a oferta continua a um rolar de distancia.
        const aiScore = Math.max(1, Math.round(deal.insight.aiScore * 0.4));
        return {
          ...deal,
          score: aiScore,
          insight: {
            ...deal.insight,
            aiScore,
            source: "claude",
            warning: deal.insight.warning ?? "A IA avaliou que este anuncio nao e o produto pedido."
          }
        };
      }

      return { ...deal, insight: { ...deal.insight, source: "claude" } };
    })
    .sort((a, b) => b.score - a.score);

  const claudePicks: DealPick[] = result.picks.map((pick) => ({
    productKey: pick.id,
    kind: "ai-choice",
    reason: pick.reason,
    source: "claude"
  }));

  // Menor preco local primeiro (prioridade do radar), depois as escolhas da IA, sem repetir.
  const bestPrice = localPicks.find((pick) => pick.kind === "best-price" && !rejected.has(pick.productKey));
  const merged: DealPick[] = [];
  [bestPrice, ...claudePicks, ...localPicks].forEach((pick) => {
    if (pick && !rejected.has(pick.productKey) && !merged.some((item) => item.productKey === pick.productKey)) {
      merged.push(pick);
    }
  });

  return { deals: reviewedDeals, picks: merged.slice(0, 3), summary: result.summary };
};
