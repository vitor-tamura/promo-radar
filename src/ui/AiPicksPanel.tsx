import { Pressable, Text, View } from "react-native";
import { openOffer } from "../services/openOffer";
import { AiReport, Deal, DealPick, DealPickKind } from "../types";
import { createThemedStyles, currency } from "./theme";

type Props = {
  picks: DealPick[];
  deals: Deal[];
  ai?: AiReport;
};

const PICK_LABELS: Record<DealPickKind, string> = {
  "best-price": "MENOR PRECO",
  "best-value": "CUSTO-BENEFICIO",
  "best-rated": "MAIS BEM AVALIADO",
  "ai-choice": "ESCOLHA DA IA"
};

/**
 * Destaques da busca dirigida, no topo da lista: o menor preco confiavel vem
 * primeiro, porque preco e a prioridade do radar, seguido do que a IA considerou
 * a melhor compra. Cada um diz por que foi escolhido.
 */
export function AiPicksPanel({ picks, deals, ai }: Props) {
  const styles = useStyles();
  const byKey = new Map(deals.map((deal) => [deal.productKey, deal]));
  const entries = picks
    .map((pick) => ({ pick, deal: byKey.get(pick.productKey) }))
    .filter((entry): entry is { pick: DealPick; deal: Deal } => Boolean(entry.deal));

  if (entries.length === 0 && !ai?.summary) {
    return null;
  }

  return (
    <View style={styles.panel}>
      <View style={styles.header}>
        <Text style={styles.title}>Escolhas da IA</Text>
        <Text style={styles.engine}>
          {ai?.engine === "claude" ? "revisado pela IA" : "analise local"}
        </Text>
      </View>

      {ai?.summary ? (
        <Text style={styles.summary} numberOfLines={3}>
          {ai.summary}
        </Text>
      ) : null}

      {entries.map(({ pick, deal }) => (
        <Pressable
          key={pick.productKey}
          onPress={() => openOffer(deal.url)}
          style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
          accessibilityRole="link"
          accessibilityLabel={`${PICK_LABELS[pick.kind]}: ${deal.title}`}
        >
          <View style={styles.rowHeader}>
            <Text style={styles.label}>{PICK_LABELS[pick.kind]}</Text>
            <Text style={styles.price}>{currency.format(deal.price)}</Text>
          </View>
          <Text style={styles.dealTitle} numberOfLines={1}>
            {deal.title}
          </Text>
          <Text style={styles.reason} numberOfLines={2}>
            {deal.store} · {pick.reason}
          </Text>
        </Pressable>
      ))}

      {ai?.refinedQueries && ai.refinedQueries.length > 0 ? (
        <Text style={styles.footnote} numberOfLines={2}>
          Tambem busquei: {ai.refinedQueries.join(", ")}
        </Text>
      ) : null}

      {ai?.error ? (
        <Text style={styles.footnote} numberOfLines={2}>
          IA generativa fora desta busca ({ai.error}); valeu a analise local.
        </Text>
      ) : null}
    </View>
  );
}

const useStyles = createThemedStyles((palette) => ({
  panel: {
    // Mora no cabecalho da lista, que ja tem o recuo lateral.
    marginBottom: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    padding: 12,
    gap: 8
  },
  header: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 8
  },
  title: {
    fontSize: 14,
    fontWeight: "900",
    color: palette.ink
  },
  engine: {
    fontSize: 11,
    fontWeight: "700",
    color: palette.info
  },
  summary: {
    fontSize: 12,
    lineHeight: 17,
    color: palette.inkSoft
  },
  row: {
    borderRadius: 8,
    backgroundColor: palette.background,
    padding: 10,
    gap: 3
  },
  rowPressed: {
    opacity: 0.7
  },
  rowHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8
  },
  label: {
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 0.4,
    color: palette.accentDeep,
    backgroundColor: palette.accentSoft,
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 1,
    overflow: "hidden"
  },
  price: {
    fontSize: 15,
    fontWeight: "900",
    color: palette.price,
    fontVariant: ["tabular-nums"]
  },
  dealTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: palette.ink
  },
  reason: {
    fontSize: 12,
    lineHeight: 17,
    color: palette.inkFaint
  },
  footnote: {
    fontSize: 11,
    color: palette.muted
  }
}));
