import { defineWorkflow, type EventId } from "@convex-dev/workflow";
import { components, internal } from "../_generated/api";
import { v } from "convex/values";
import { decideDeterministicPreStep } from "../agent/orchestratorStep";
import { wrapUntrustedSources } from "../agent/contextBuilder";
import { parseAriloDecision } from "../agent/parseDecision";
import type { Id } from "../_generated/dataModel";

export const recoverOrder = defineWorkflow(components.workflow, {
  args: {
    storeId: v.id("stores"),
    caseId: v.id("recoveryCases"),
    orderId: v.id("orders"),
  },
  returns: v.object({
    finalState: v.string(),
    stepsUsed: v.number(),
  }),
}).handler(async (step, args) => {
  const observations: string[] = [];
  const knownEvidenceIds = new Set<string>();
  const stop = async (reason: string) => {
    await step.runMutation(internal.recoveries.updateCaseState, {
      storeId: args.storeId,
      caseId: args.caseId,
      state: "ESCALATED",
      stepsUsed,
      reason,
      nextActor: "OWNER",
    });
    return { finalState: "ESCALATED", stepsUsed };
  };
  let stepsUsed = 0;
  let stagnantSteps = 0;
  let lastObsSignature = "";

  while (true) {
    const context = await step.runQuery(internal.recoveries.loadCaseContext, {
      storeId: args.storeId,
      caseId: args.caseId,
      orderId: args.orderId,
    });

    if (!context || !context.revision || !context.requirements) {
      return { finalState: "ESCALATED", stepsUsed };
    }

    if (context.recovery.state === "ISSUED") {
      return { finalState: "ISSUED", stepsUsed };
    }

    const { recovery } = context;
    if (recovery.state === "ESCALATED") return { finalState: "ESCALATED", stepsUsed };
    if (recovery.state === "READY" && recovery.pendingPlanId && context.decisionId) {
      const result = await step.runMutation(internal.purchaseOrders.issue, {
        storeId: args.storeId,
        caseId: args.caseId,
        planId: recovery.pendingPlanId,
        decisionId: context.decisionId,
        expectedVersion: context.order.rowVersion,
        idempotencyKey: "issue-" + context.decisionId,
      });
      if (result.ok) return { finalState: "ISSUED", stepsUsed };
      return stop("Penerbitan ditahan. Periksa kembali bukti dan minta otorisasi baru. " + result.code);
    }
    if (recovery.waitEventId) {
      await step.awaitEvent<string>({ id: recovery.waitEventId as EventId });
      continue;
    }
    if (recovery.pendingPlanId && recovery.state === "INVESTIGATING") {
      const id = await step.runMutation(internal.recoveries.openWaitGate, {
        ...args,
        workflowId: step.workflowId,
        gateName: "owner_review_plan",
        planId: recovery.pendingPlanId,
        state: "WAIT_OWNER",
        nextActor: "OWNER",
        reason: "Periksa biaya dan otorisasi PO.",
        checkpoint: "buyer_approved",
      });
      await step.awaitEvent<string>({ id: id as EventId });
      continue;
    }
    if (stepsUsed >= recovery.stepBudget)
      return stop("Batas langkah investigasi tercapai tanpa opsi siap PO.");

    // Deterministic pre-step: shortcut complete ELIGIBLE options (E01) or escalate safely (E08/E12).
    const preDecision = decideDeterministicPreStep({
      requirements: context.requirements,
      candidates: context.candidates,
      rejectedColorValues: context.rejectedColorValues,
      serverNowMs: context.nowMs,
      stagnantSteps,
    });

    if (preDecision.action === "ESCALATE") return stop(preDecision.reason);

    if (preDecision.action === "SHORTCUT_PROPOSE" && preDecision.candidateId) {
      stepsUsed++;
      const propOut = await step.runMutation(internal.agent.dispatcher.dispatchTool, {
        storeId: args.storeId,
        caseId: args.caseId,
        orderId: args.orderId,
        baseRevision: context.revision.version,
        expectedOffers: context.offers.map((o) => ({ id: o._id, version: o.version })),
        toolName: "propose_recovery",
        rawArgsJson: JSON.stringify({
          candidateId: preDecision.candidateId,
          evidenceIds: [preDecision.candidateId],
          diff: [],
        }),
      });
      if (propOut.status === "OK") {
        const eventId = await step.runMutation(internal.recoveries.openWaitGate, {
          storeId: args.storeId,
          caseId: args.caseId,
          orderId: args.orderId,
          workflowId: step.workflowId,
          gateName: "owner_review_plan",
          state: "WAIT_OWNER",
          nextActor: "OWNER",
          reason: preDecision.reason,
          planId: (propOut.data as { planId: Id<"plans"> }).planId,
          checkpoint: "shortcut:propose_recovery",
        });
        const signalPayload = await step.awaitEvent<string>({ id: eventId as EventId });
        observations.push(`[human_signal] ${String(signalPayload).slice(0, 400)}`);
        continue;
      }
      return stop(propOut.errorMessage ?? "Rencana perlu ditinjau ulang.");
    }

    for (const r of context.replies) knownEvidenceIds.add(r.sourceId);
    const prompt = [
      wrapUntrustedSources(context.replies).wrappedBlock,
      `Pesanan ${context.order.displayNumber} (revisi v${context.revision.version})`,
      `Tujuan: ${context.recovery.goal}`,
      `Syarat: harga jual Rp${context.revision.price}, margin min ${context.revision.minimumBps} bps, RAM >= ${context.revision.requirements.minRamGb}GB, Office ${context.revision.requirements.officeLicense}, garansi ${context.revision.requirements.warrantyType}, warna ${context.revision.requirements.color} (negosiasi izin pembeli: ${context.revision.negotiableWithConsent.join(", ") || "tidak ada"}).`,
      `Dealer di toko: ${JSON.stringify(context.dealers)}`,
      `Penawaran saat ini: ${JSON.stringify(context.offers)}`,
      `Kasus ${args.caseId}, syarat ${JSON.stringify(context.requirements)}, warna ditolak ${JSON.stringify(context.rejectedColorValues)}`,
      observations.length > 0 ? `Hasil langkah sebelumnya:\n${observations.slice(-4).join("\n")}` : "",
      "Pilih satu alat yang paling tepat untuk langkah berikutnya, atau kembalikan keputusan JSON terstruktur (ASK_OWNER / WAIT / PROPOSE / ESCALATE).",
    ]
      .filter(Boolean)
      .join("\n");

    stepsUsed += 1;
    const modelRes = await step.runAction(internal.agent.ariloClient.invokeRezaModel, {
      storeId: args.storeId,
      caseId: args.caseId,
      correlationId: `wf-step-${stepsUsed}`,
      userPrompt: prompt,
      evidenceIds: context.offers.map((o: { _id: string }) => o._id),
      includeTools: true,
    });

    if (!modelRes.ok) return stop(modelRes.message);

    for (const offer of context.offers)
      for (const id of [offer._id, ...offer.claimIds]) knownEvidenceIds.add(id);
    const { decision } = await parseAriloDecision({
      caseId: args.caseId,
      baseRevision: context.revision.version,
      knownEvidenceIds,
      rawOutput: modelRes,
    });
    if (decision.kind === "ESCALATE")
      return stop([decision.blocker, ...decision.missingEvidence, ...decision.ownerOptions].join(" "));
    if (decision.kind === "WAIT") return stop(decision.reason + " " + decision.trigger);
    if (decision.kind === "ASK_OWNER") return stop([decision.question, ...decision.options].join(" "));
    const call =
      decision.kind === "CALL_TOOL"
        ? { name: decision.tool, arguments: decision.args }
        : {
            name: "propose_recovery",
            arguments: {
              candidateId: decision.candidateId,
              evidenceIds: decision.evidenceIds,
              diff: decision.diffs,
            },
          };
    const toolOut = await step.runMutation(internal.agent.dispatcher.dispatchTool, {
      storeId: args.storeId,
      caseId: args.caseId,
      orderId: args.orderId,
      baseRevision: context.revision.version,
      expectedOffers: context.offers.map((o) => ({ id: o._id, version: o.version })),
      toolName: call.name,
      rawArgsJson: JSON.stringify(call.arguments),
    });

    for (const id of toolOut.evidenceRefs) knownEvidenceIds.add(id);
    const obsLine = wrapUntrustedSources([
      {
        sourceId: call.name,
        locator: toolOut.status,
        text: JSON.stringify(toolOut.data ?? toolOut.errorMessage ?? null).slice(0, 1500),
      },
    ]).wrappedBlock;
    stagnantSteps = obsLine === lastObsSignature ? stagnantSteps + 1 : 0;
    lastObsSignature = obsLine;
    observations.push(obsLine);

    await step.runMutation(internal.recoveries.updateCaseState, {
      storeId: args.storeId,
      caseId: args.caseId,
      state: "INVESTIGATING",
      stepsUsed,
      checkpoint: `tool:${call.name}:${toolOut.status}`,
      nextActor: "REZA",
    });

    if (
      toolOut.status === "OK" &&
      (call.name === "draft_clarification" || call.name === "propose_recovery")
    ) {
      const eventId = await step.runMutation(internal.recoveries.openWaitGate, {
        storeId: args.storeId,
        caseId: args.caseId,
        orderId: args.orderId,
        workflowId: step.workflowId,
        gateName: call.name === "draft_clarification" ? "owner_approve_draft" : "owner_review_plan",
        state: "WAIT_OWNER",
        nextActor: "OWNER",
        reason:
          call.name === "draft_clarification"
            ? "Draf klarifikasi dealer siap ditinjau pemilik."
            : "Rencana pemulihan siap ditinjau pemilik.",
        requestId: (toolOut.data as { requestId?: Id<"requests"> }).requestId,
        planId: (toolOut.data as { planId?: Id<"plans"> }).planId,
        checkpoint: `await:${call.name}`,
      });

      const signalPayload = await step.awaitEvent<string>({ id: eventId as EventId });
      observations.push(`[human_signal] ${String(signalPayload).slice(0, 400)}`);
    }
  }
});
