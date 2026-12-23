/** What sellers ask about a supplier first. Light enough to import anywhere; the facts are not. */
export const SELLER_ANSWER_TOPICS = [
  "tax",
  "eu_production",
  "moving_listings",
  "agent_access",
] as const;
export type SellerAnswerTopic = (typeof SELLER_ANSWER_TOPICS)[number];
