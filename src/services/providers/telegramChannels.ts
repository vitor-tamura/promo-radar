/**
 * Canais do Telegram que vem ligados. Os nomes sao os verdadeiros, lidos do
 * proprio canal: alguns enderecos de t.me sao apelidos e mostram o canal de
 * outro dono (t.me/s/promobit, por exemplo, nao e do Promobit).
 *
 * Mora num arquivo proprio para as preferencias padrao poderem importar a lista
 * sem puxar o leitor, que depende do cliente HTTP.
 */
export const DEFAULT_TELEGRAM_CHANNELS = ["ofertasdecomputador", "nerdofertas", "promotop", "CanaltechOfertas"];
