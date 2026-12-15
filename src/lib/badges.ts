export const badgeClass = (status: string) => "badge " + (["active", "approved", "verified", "confirmed", "closed", "won", "completed", "posted", "checked-in", "live", "delivered"].includes(status)
  ? "success" : ["lost", "cancelled", "rejected", "failed", "delivery-uncertain"].includes(status) ? "danger" : status.includes("pending") || status === "under-review" ? "warning" : "");

