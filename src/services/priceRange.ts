import { PriceRange } from "../types";

export const hasPriceRange = (range: PriceRange | undefined): range is PriceRange =>
  Boolean(range) && (range?.min !== undefined || range?.max !== undefined);

/**
 * Oferta sem preco proprio — cupom e cashback, que valem no carrinho — nao esta
 * em intervalo nenhum: pedir "de R$ 100 a R$ 300" e pedir coisas que custam
 * isso. Sem faixa definida, tudo passa.
 */
export const isInPriceRange = (price: number, range: PriceRange | undefined) => {
  if (!hasPriceRange(range)) {
    return true;
  }

  if (price <= 0) {
    return false;
  }

  return (range.min === undefined || price >= range.min) && (range.max === undefined || price <= range.max);
};

/** Mesma faixa? Usado para saber se o resultado na tela ainda vale para a faixa escolhida. */
export const samePriceRange = (a: PriceRange | undefined, b: PriceRange | undefined) =>
  (a?.min ?? undefined) === (b?.min ?? undefined) && (a?.max ?? undefined) === (b?.max ?? undefined);
