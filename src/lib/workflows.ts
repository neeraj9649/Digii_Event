import type { Module, StageOption } from "./modules";

const financialSequence = ["draft", "submitted", "approved", "posted"];
const stoppedEvents = ["postponed", "cancelled", "rescheduled"];

export function transitionChoices(module: Module, status: string, options: StageOption[]) {
  if (module.kind === "finance") {
    const next = financialSequence[financialSequence.indexOf(status) + 1];
    return options.filter(stage => stage.key !== status && (stage.key === next || status === "submitted" && stage.key === "rejected"));
  }
  if (module.kind === "attendance") {
    const next = status === "checked-in" ? ["checked-out"] : ["checked-out", "corrected", "rejected"].includes(status)
      ? ["correction-requested"] : status === "correction-requested" ? ["corrected"] : [];
    return options.filter(stage => next.includes(stage.key));
  }
  if (module.kind === "leave") {
    return options.filter(stage => status === "requested" ? ["approved", "cancelled"].includes(stage.key) : status === "approved" && stage.key === "cancelled");
  }
  if (module.kind === "communications") return options.filter(stage => (
    (status === "logged" && stage.key === "draft") || (status === "draft" && stage.key === "approved")
  ));
  if (!module.strict) return options.filter(stage => stage.key !== status);
  if (status === "closed" || status === "cancelled") return [];
  if (status === "postponed") return options.filter(stage => ["cancelled", "rescheduled"].includes(stage.key));
  if (status === "rescheduled") return options.filter(stage => ["planning", "cancelled"].includes(stage.key));
  const standard = module.stages.filter(stage => !stoppedEvents.includes(stage.key));
  const next = standard[standard.findIndex(stage => stage.key === status) + 1]?.key;
  return options.filter(stage => stage.key === next || (["cancelled", "postponed"].includes(stage.key) && standard.findIndex(stage => stage.key === status) < 10));
}

