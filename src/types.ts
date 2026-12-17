export type DealKind = "promo" | "coupon" | "bug";

export type ThemeName = "light" | "dark";
/**
 * Tema escolhido pelo usuario. Mora aqui, e nao na camada de interface, porque e
 * preferencia guardada junto com as outras: o service worker da extensao le e
 * grava esse mesmo objeto sem nunca tocar em componente.
 */
export type ThemePreference = ThemeName | "system";

export type ScreenKey = "feed" | "aliexpress" | "stores" | "settings";

export type ScanIntervalMinutes = 5 | 10 | 15 | 30 | 60;

/**
 * De onde saiu o desconto do anuncio: do historico de precos deste aparelho,
 * do valor cheio anunciado pela loja, de um sinal do agregador, ou de lugar nenhum.
 */
export type BaselineKind = "history" | "store" | "market" | "none";

export type Deal = {
  id: string;
  /** Identidade estavel do produto entre varreduras, usada para historico e deduplicacao. */
  productKey: string;
  title: string;
  store: string;
  kind: DealKind;
  price: number;
  /** Preco cheio de referencia, exibido mesmo quando nao ha desconto apurado. */
  oldPrice?: number;
  discountPercent: number;
  coupon?: string;
  couponLabel?: string;
  /** Categoria usada para agrupar o feed. */
  category: string;
  /** Fonte que encontrou a oferta (Buscape, Zoom, Amazon, KaBuM, Promobit). */
  sourceName: string;
  url: string;
  imageUrl?: string;
  score: number;
  foundAt: string;
  baseline: BaselineKind;
  isNew?: boolean;
  notes?: string;
  /** Quando a promocao foi publicada pela fonte (ISO). */
  publishedAt?: string;
  /** Desde quando o produto esta neste mesmo preco (ISO). */
  priceSince?: string;
  /** Produto que sai do exterior e entra tributado. */
  imported?: boolean;
  /** Estimativa de custo final para produto importado. */
  importTax?: ImportTaxEstimate;
  /**
   * Preco (ou cupom) que so vale comprando pelo aplicativo da loja. Aberto no
   * navegador, o valor anunciado pode nao aparecer.
   */
  appOnly?: boolean;
  /** Nota media dos compradores (0-5), quando a fonte informa. */
  rating?: number;
  /** Quantas avaliacoes sustentam a nota. */
  reviewCount?: number;
  /** Votos da comunidade que validou a oferta. */
  communityVotes?: number;
  freeShipping?: boolean;
  /** Analise da IA: relevancia, preco relativo, reputacao e motivos. */
  insight?: DealInsight;
};

/** O que a IA concluiu sobre uma oferta, comparada com as demais do mesmo lote. */
export type DealInsight = {
  /** Nota 1-99: preco primeiro, depois reputacao, relevancia e confianca na loja. */
  aiScore: number;
  /** 0-1: quanto o anuncio e de fato o produto pedido. */
  relevance: number;
  /** Posicao do preco entre os anuncios comparaveis (1 = mais barato). */
  priceRank?: number;
  /** Quantos anuncios comparaveis entraram na conta do preco. */
  comparables?: number;
  /** Nota bayesiana (1-5): poucas avaliacoes puxam para a media. */
  reviewScore?: number;
  /** Quantas lojas vendem o mesmo produto neste lote. */
  sameProductCount: number;
  /** O mesmo produto sai mais barato em outra loja. */
  cheaperElsewhere?: { store: string; price: number };
  reasons: string[];
  warning?: string;
  /** "claude" quando a IA generativa revisou a analise local. */
  source: "local" | "claude";
};

export type DealPickKind = "best-price" | "best-value" | "best-rated" | "ai-choice";

/** Destaque da busca dirigida, com o motivo da escolha. */
export type DealPick = {
  productKey: string;
  kind: DealPickKind;
  reason: string;
  source: "local" | "claude";
};

/** Resumo do que a IA fez na varredura. */
export type AiReport = {
  engine: "local" | "claude";
  /** Parecer curto da IA generativa sobre o resultado. */
  summary?: string;
  /** Termos extras que a IA mandou buscar alem do digitado. */
  refinedQueries?: string[];
  /** Por que a IA generativa nao participou, quando era esperada. */
  error?: string;
};

export type ImportTaxEstimate = {
  importDuty: number;
  icms: number;
  total: number;
  priceUsd: number;
  icmsPercent: number;
  aboveSimplifiedLimit: boolean;
  liveRate: boolean;
};

/** Oferta crua devolvida por um agregador, antes da classificacao. */
export type MarketOffer = {
  productKey: string;
  title: string;
  store: string;
  price: number;
  /** Preco anterior anunciado pela loja, quando ela expoe o valor cheio. */
  listPrice?: number;
  url: string;
  imageUrl?: string;
  provider: string;
  category?: string;
  freeShipping?: boolean;
  storeCount?: number;
  rating?: number;
  reviewCount?: number;
  /** Indice 0-1 do agregador: quao competitivo o preco esta frente ao mercado. */
  competitiveness?: number;
  /** Queda de preco ja detectada pelo agregador, em pontos percentuais. */
  loweringPercent?: number;
  cashbackValue?: number;
  cashbackRate?: number;
  /** Codigo do cupom, quando a oferta depende de um. */
  coupon?: string;
  /** Desconto do cupom como a fonte descreve ("15% OFF", "Frete gratis"). */
  couponLabel?: string;
  /** Votos da comunidade que validou a oferta. */
  communityVotes?: number;
  /** A fonte sinaliza suspeita de erro de preco. */
  priceError?: boolean;
  /** Oferta cujo desconto ou cupom so vale dentro do aplicativo da loja. */
  appOnly?: boolean;
  /** Quando a fonte publicou a promocao (ISO). */
  publishedAt?: string;
  /**
   * Oferta garimpada por curadoria: ja e uma promocao por definicao, entao nao
   * passa pelo filtro de palavras-chave, que serve para busca dirigida.
   */
  curated?: boolean;
};

/** Loja nacional usada como filtro sobre o resultado agregado. */
export type StorePreference = {
  id: string;
  name: string;
  enabled: boolean;
};

export type AlertSettings = {
  /** Faixas de desconto aceitas. Lista vazia significa qualquer desconto. */
  discountTiers: number[];
  notifyCoupons: boolean;
  notifyBuggedAds: boolean;
  autoScanEnabled: boolean;
  autoScanIntervalMinutes: ScanIntervalMinutes;
  keywords: string[];
  blockedTerms: string[];
  /** Mostra tambem lojas fora do catalogo conhecido. */
  includeUnlistedStores: boolean;
  /** Aliquota de ICMS do seu estado, usada na estimativa de importacao. */
  icmsPercent: number;
  /** Tema da interface: "system" acompanha o aparelho. */
  theme: ThemePreference;
  /**
   * Usa a IA generativa (Claude) para refinar a busca dirigida e revisar as
   * escolhas. A analise local roda sempre; isto so liga a camada extra.
   */
  aiEnabled: boolean;
  /**
   * Endereco do app publicado (ex.: https://meu-radar.vercel.app). E por ele que
   * o aplicativo e a extensao chegam a IA: a chave fica no servidor, nunca aqui.
   * No proprio app web e desnecessario.
   */
  aiServerUrl: string;
  /** Senha opcional da rota de IA, se o servidor exigir uma (AI_ACCESS_TOKEN). */
  aiAccessToken: string;
  /** Canais publicos do Telegram lidos na varredura (sem @). */
  telegramChannels: string[];
};

/** skipped: a fonte ja tinha sido bloqueada nesta varredura e a consulta nem saiu. */
export type ProviderStatus = "ok" | "empty" | "failed" | "skipped";

export type ProviderResult = {
  provider: string;
  query: string;
  status: ProviderStatus;
  offers: number;
  durationMs: number;
  error?: string;
  /** Tipo da falha, para o painel explicar em vez de so dizer "falhou". */
  errorKind?: string;
};

export type ScanProgress = {
  current: number;
  total: number;
  label: string;
};

/** Intervalo aberto dos dois lados: sem minimo, sem maximo, ou so um deles. */
export type PriceRange = {
  min?: number;
  max?: number;
};

export type ScanOutcome = {
  deals: Deal[];
  /** Ofertas que passaram pelos filtros e ainda nao estavam no feed. */
  newCount: number;
  /** Total de ofertas coletadas antes dos filtros. */
  collected: number;
  durationMs: number;
  providers: ProviderResult[];
  /** True quando nenhuma fonte respondeu e o app caiu no catalogo de demonstracao. */
  usedFallback: boolean;
  /** Produto pesquisado, quando a varredura foi dirigida pela lupa. */
  focusTerm?: string;
  /** Destaques escolhidos pela IA na busca dirigida. */
  picks?: DealPick[];
  ai?: AiReport;
  /** Faixa de preco aplicada na busca dirigida, quando havia uma. */
  priceRange?: PriceRange;
};
