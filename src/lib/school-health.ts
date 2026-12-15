export function schoolAssessment(record: { dueAt: string | null }, info: Record<string, string | number | boolean | null>, relationships: { kind: string; status: string }[], now: number) {
    const day = 86_400_000;
    const recency = typeof info.lastInteraction === "string" ? now - new Date(info.lastInteraction).getTime() : Infinity;
    const factors = [
      { label: "Recent interaction (30 days)", value: recency <= 30 * day ? 35 : 0 },
      { label: "Follow-up within schedule", value: record.dueAt && new Date(record.dueAt).getTime() >= now ? 20 : 0 },
      { label: "Event completed", value: relationships.some(item => item.kind === "events" && ["completed", "closed", "reporting-pending", "financial-settlement-pending"].includes(item.status)) ? 20 : 0 },
      { label: "Active institutional partnership", value: relationships.some(item => item.kind === "partnerships" && item.status === "active") ? 20 : 0 },
      { label: "School feedback recorded", value: info.feedback ? 5 : 0 },
    ];
    return { score: factors.reduce((sum, factor) => sum + factor.value, 0), factors };
}
