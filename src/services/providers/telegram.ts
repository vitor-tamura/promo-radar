import { normalizeStoreName, storeCatalog } from "../../data/stores";
import { MarketOffer } from "../../types";
import { assertNotBotWall, fetchPageHtml, HttpError } from "../httpClient";
import { DEFAULT_TELEGRAM_CHANNELS } from "./telegramChannels";
import { decodeEntities, parseBrlNumber, sanitizeListPrice, SearchProvider, SearchTaskSpec } from "./types";

/**
 * Canais publicos de promocao no Telegram.
 *
 * Todo canal publico tem uma previa na web (t.me/s/<canal>) com as ultimas
 * mensagens em HTML, sem login e sem chave. E de la que o radar le: cada mensagem
 * desses canais e uma oferta escrita a mao, com produto, preco, cupom e link.
 * A previa tambem aceita busca (?q=termo), que a lupa usa para ir atras de um
 * produto em vez de so ler as ultimas mensagens.
 *
 * O texto e livre, e cada canal escreve de um jeito: o leitor procura o nome do
 * produto, o preco, o cupom e o link por padrao, sem depender de formato fixo.
 */

const PREVIEW_URL = "https://t.me/s";
const PROVIDER_NAME = "Telegram";

/** Teto de canais por varredura, para uma lista colada sem querer nao virar uma rajada. */
const MAX_CHANNELS = 12;
/** No feed, oferta de canal envelhece rapido: depois disso o preco quase nunca vale mais. */
const FEED_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;
/** Na busca vale olhar mais para tras, mas promocao de semanas atras ja acabou. */
const SEARCH_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

export { DEFAULT_TELEGRAM_CHANNELS };

let channels = DEFAULT_TELEGRAM_CHANNELS;

/** Nome de canal como o Telegram aceita: letras, numeros e sublinhado, 4 a 32. */
const CHANNEL_PATTERN = /^[A-Za-z][A-Za-z0-9_]{3,31}$/;

/** Aceita "@canal", "canal" ou o link inteiro (t.me/canal, t.me/s/canal). */
export const normalizeChannel = (value: string) => {
  const name = value
    .trim()
    .replace(/^https?:\/\/(www\.)?t\.me\/(s\/)?/i, "")
    .replace(/^@/, "")
    .split(/[/?#]/)[0] ?? "";

  return CHANNEL_PATTERN.test(name) ? name : undefined;
};

/** Os canais vem das preferencias: a varredura os registra antes de montar a fila. */
export const configureTelegramChannels = (values: string[] | undefined) => {
  const valid = (values ?? DEFAULT_TELEGRAM_CHANNELS)
    .map(normalizeChannel)
    .filter((name): name is string => Boolean(name));

  channels = [...new Set(valid)].slice(0, MAX_CHANNELS);
};

/** Encurtadores e dominios de afiliado que ja dizem a loja. */
const LINK_STORES: [RegExp, string][] = [
  [/(^|\.)meli\.la$|mercadoli[bv]re/, "Mercado Livre"],
  [/(^|\.)amzn\.to$|(^|\.)link\.amazon$|(^|\.)a\.co$|amazon\./, "Amazon"],
  [/shopee/, "Shopee"],
  [/kabum/, "KaBuM!"],
  [/magazineluiza|magalu|divulgador\.magalu/, "Magazine Luiza"],
  [/aliexpress|(^|\.)a\.aliexpress/, "AliExpress"]
];

const SEPARATOR = /class="tgme_widget_message_wrap/;
const TEXT_BLOCK = /class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/;

const stripTags = (value: string) =>
  decodeEntities(
    value
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, "")
  );

/**
 * Tira emoji e simbolo da frente e do fim da linha. Por faixa de codigo, e nao
 * por propriedade Unicode, para valer no motor de JavaScript do aplicativo.
 */
const stripDecoration = (line: string) =>
  line
    .replace(/[\uD800-\uDFFF]|[\u2000-\u2BFF]|[\uFE0E\uFE0F\u200D]/g, " ")
    .replace(/^[\s\-–—•*:>|]+|[\s\-–—•*:>|]+$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();

const uppercaseRatio = (line: string) => {
  const letters = line.replace(/[^A-Za-zÀ-ÿ]/g, "");
  if (letters.length === 0) {
    return 0;
  }

  return letters.replace(/[^A-ZÀ-Þ]/g, "").length / letters.length;
};

/** Linha que nao e o nome do produto: chamada, preco, link, cupom, propaganda do canal. */
const isNoise = (line: string) =>
  line.length < 8 ||
  line.length > 180 ||
  /R\$|https?:\/\/|cupo[mn]|grupos?\b|link\b|acesse|resgate|frete|parcel|pix\b|^por:?\s/i.test(line) ||
  /\?$/.test(line) ||
  /^(quer|olha|corre|aproveit|imperd|baixou|caiu|bora|vem|chegou|pre[cç]o|valor|veja|confira|produto|c[oó]digo)\b/i.test(line) ||
  // Selo de historico que alguns canais poem antes do nome ("Minimo historico: o
  // mais barato em 90 dias", "Menor preco em 30 dias").
  /^(m[ií]nimo\s+hist[oó]rico|menor\s+pre[cç]o)\b/i.test(line) ||
  // Chamada gritada ("TOP PRECO!!", "CUIDADO ..."). Nome de produto em
  // maiusculas quase sempre tem numero de modelo ("ASUS TUF A16 FA607NUQ").
  (uppercaseRatio(line) > 0.85 && (!/\d/.test(line) || /!$/.test(line)));

/**
 * Alguns canais escrevem uma frase no lugar do nome ("O monitor TCL 25" foi
 * pensado para quem..."). Fica a parte que descreve o produto.
 */
const trimSentence = (line: string) => {
  // So frase de verdade, que abre com artigo: nome de produto tem virgula e "e"
  // no meio ("Jogo Marvel's Wolverine, PS5", "Tela de 27 e Resolucao QHD").
  if (!/^(o|a|os|as|um|uma)\s/i.test(line)) {
    return line;
  }

  const cut = line.search(/\s(foi|[eé]|combina|traz|tem|vem|chega|oferece|garante|entrega)\s|,\s/i);
  const head = cut > 8 ? line.slice(0, cut) : line;
  return head.replace(/^(o|a|os|as|um|uma)\s+/i, "").trim();
};

/**
 * Nome do produto. Muitos canais marcam a linha com uma seta; quando nao ha
 * seta, vale a primeira linha que nao e chamada nem preco ("Quer jogar sem
 * gastar muito?" vem antes do nome do notebook).
 */
const readTitle = (rawLines: string[]) => {
  const marked = rawLines.find((line) => /^\s*(➡|👉|▶|🔹|🔸)/.test(line));
  const candidates = (marked ? [marked, ...rawLines] : rawLines).map(stripDecoration).filter((line) => !isNoise(line));

  const title = candidates[0];
  return title ? trimSentence(title).slice(0, 160) : undefined;
};

const PRICE_PATTERN = /R\$\s*([\d.]+(?:,\d{1,2})?)/g;
/** "acima de R$ 999", "limite R$ 150": valor de regra do cupom, nao preco. */
const THRESHOLD_BEFORE = /(acima\s+de|a\s+partir\s+de|limite(\s+de)?|at[eé]|m[ií]nimo(\s+de)?|economi[az]e?|desconto\s+de|cashback\s+de)\s*$/i;
/** "R$ 100 OFF": desconto, nao preco. */
const DISCOUNT_AFTER = /^\s*(off|de\s+desconto|de\s+cashback)\b/i;

/**
 * Preco e preco anterior. "De R$ 999 por R$ 799" traz os dois; sem o "de", o
 * primeiro valor e o preco (os seguintes costumam ser parcela ou frete).
 */
const readPrices = (text: string) => {
  const values = [...text.matchAll(PRICE_PATTERN)]
    .filter((match) => {
      const start = match.index ?? 0;
      const before = text.slice(Math.max(0, start - 24), start);
      const after = text.slice(start + match[0].length, start + match[0].length + 16);
      return !THRESHOLD_BEFORE.test(before) && !DISCOUNT_AFTER.test(after);
    })
    .map((match) => parseBrlNumber(match[1]))
    .filter((value): value is number => Boolean(value));

  if (values.length === 0) {
    return {};
  }

  if (values.length >= 2 && /\bde:?\s*R\$/i.test(text)) {
    const price = Math.min(...values);
    return { price, listPrice: sanitizeListPrice(Math.max(...values), price) };
  }

  return { price: values[0] };
};

/** Codigo do cupom: so vale se tiver cara de codigo (maiusculas e numeros). */
const readCoupon = (text: string) => {
  const candidate = text.match(/cupo[mn]\s*:?\s*([^\s,.;!]+)/i)?.[1];
  return candidate && /^[A-Z0-9][A-Z0-9_-]{3,}$/.test(candidate) ? candidate : undefined;
};

/** Link da oferta: o primeiro que nao e do Telegram nem propaganda de outro grupo. */
const readOfferUrl = (block: string, lines: string[]) => {
  const promoLines = lines.filter((line) => /grupos?|canal|canais/i.test(line)).join(" ");
  const links = [...block.matchAll(/href="(https?:\/\/[^"]+)"/g)]
    .map((match) => decodeEntities(match[1] ?? ""))
    .filter((url) => !/^https?:\/\/(www\.)?(t\.me|telegram\.(me|org))\//i.test(url))
    .filter((url) => !promoLines.includes(url));

  return links[0];
};

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
};

/**
 * Loja da oferta: pelo dominio do link (encurtador de afiliado ja diz a loja) e,
 * sem ele, por um nome do catalogo citado no link ou no texto.
 */
const readStore = (url: string | undefined, text: string) => {
  const host = url ? hostOf(url) : "";
  // O dominio primeiro; depois o link inteiro, porque encurtadores de afiliado
  // costumam pôr a loja no caminho ("ofertou.ai/2tFO-Kabum").
  const byLink =
    LINK_STORES.find(([pattern]) => pattern.test(host))?.[1] ??
    LINK_STORES.find(([pattern]) => pattern.test((url ?? "").toLowerCase()))?.[1];
  if (byLink) {
    return byLink;
  }

  const haystack = normalizeStoreName(`${url ?? ""} ${text}`);
  const byName = storeCatalog.find((store) =>
    [store.name, ...store.aliases].some((alias) => {
      const normalized = normalizeStoreName(alias);
      // Nome curto ("extra", "ponto") casaria com qualquer palavra: so pelo link.
      return normalized.length >= 6 && haystack.includes(normalized);
    })
  );

  return byName?.name;
};

const readImage = (block: string) =>
  block.match(/tgme_widget_message_photo_wrap[^>]*background-image:url\('([^']+)'\)/)?.[1];

const toOffer = (block: string, channel: string, maxAgeMs: number): MarketOffer | undefined => {
  const post = block.match(/data-post="([^"]+)"/)?.[1];
  const textHtml = block.match(TEXT_BLOCK)?.[1];

  if (!post || !textHtml) {
    return undefined;
  }

  const publishedAt = block.match(/<time[^>]+datetime="([^"]+)"/)?.[1];
  const published = publishedAt ? Date.parse(publishedAt) : Number.NaN;
  if (!Number.isNaN(published) && Date.now() - published > maxAgeMs) {
    return undefined;
  }

  const text = stripTags(textHtml);
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
  const title = readTitle(lines);
  const { price, listPrice } = readPrices(text);
  const coupon = readCoupon(text);

  // Sem nome ou sem preco e sem cupom nao ha oferta: e aviso, enquete ou propaganda.
  if (!title || (!price && !coupon)) {
    return undefined;
  }

  const url = readOfferUrl(textHtml, lines) ?? `https://t.me/${post}`;
  const store = readStore(url, text);

  return {
    productKey: `telegram:${post}`,
    title,
    // Loja desconhecida fica com o nome do canal: o filtro de lojas fora da lista decide.
    store: store ?? `Telegram @${channel}`,
    price: price ?? 0,
    listPrice,
    url,
    imageUrl: readImage(block),
    provider: `${PROVIDER_NAME} @${channel}`,
    coupon,
    publishedAt: Number.isNaN(published) ? undefined : new Date(published).toISOString()
    // Sem curated de proposito: canal geral posta de perfume a pneu, e a oferta
    // so entra no feed quando casa com o que voce pediu em Alertas.
  };
};

const SEARCH_PREFIX = "q:";

/** Consulta codificada como "canal" (ultimas mensagens) ou "q:canal:termo" (busca). */
const parseQuery = (query: string) => {
  if (!query.startsWith(SEARCH_PREFIX)) {
    return { channel: query };
  }

  const rest = query.slice(SEARCH_PREFIX.length);
  const separator = rest.indexOf(":");
  return { channel: rest.slice(0, separator), term: rest.slice(separator + 1) };
};

export const parseTelegramPreview = (html: string, channel: string, maxAgeMs = FEED_MAX_AGE_MS) =>
  html
    .split(SEPARATOR)
    .slice(1)
    .map((block) => toOffer(block, channel, maxAgeMs))
    .filter((offer): offer is MarketOffer => Boolean(offer));

export const telegramProvider: SearchProvider = {
  key: "telegram",
  name: PROVIDER_NAME,
  kind: "curator",
  // A previa e HTML publico: vai pelo leitor ou pelo proxy da propria origem.
  availableOnWeb: true,
  // No feed, as ultimas mensagens de cada canal; o filtro de palavras-chave faz o recorte.
  buildTasks: (): SearchTaskSpec[] =>
    channels.map((channel) => ({ query: channel, label: `${PROVIDER_NAME}: @${channel}` })),
  // Na lupa, a busca do proprio canal: acha a oferta mesmo que tenha saido dias atras.
  buildFocusTasks: (term) =>
    channels.map((channel) => ({
      query: `${SEARCH_PREFIX}${channel}:${term}`,
      label: `${PROVIDER_NAME}: @${channel}`
    })),
  search: async (query) => {
    const { channel, term } = parseQuery(query);
    if (!channel) {
      return [];
    }

    const url = term
      ? `${PREVIEW_URL}/${encodeURIComponent(channel)}?q=${encodeURIComponent(term)}`
      : `${PREVIEW_URL}/${encodeURIComponent(channel)}`;
    const html = assertNotBotWall(await fetchPageHtml(url), `${PROVIDER_NAME} @${channel}`);

    // Canal sem previa publica (ou nome errado) cai na pagina de convite, sem
    // mensagens: e erro de configuracao, nao "nenhuma oferta".
    if (!html.includes("tgme_channel_info")) {
      throw new HttpError(`@${channel} nao tem previa publica no Telegram`, "http");
    }

    return parseTelegramPreview(html, channel, term ? SEARCH_MAX_AGE_MS : FEED_MAX_AGE_MS);
  }
};
