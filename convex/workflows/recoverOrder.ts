import { defineWorkflow, type EventId } from "@convex-dev/workflow";
import { components, internal } from "../_generated/api";
import { v } from "convex/values";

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
  let stepsUsed = 0;

  while (true) {
    const context = await step.runQuery(internal.recoveries.loadCaseContext, {
      storeId: args.storeId,
      caseId: args.caseId,
      orderId: args.orderId,
    });

    if (!context || !context.revision) {
      return { finalState: "ESCALATED", stepsUsed };
    }

    if (context.recovery.state === "ISSUED") {
      return { finalState: "ISSUED", stepsUsed };
    }

    if (stepsUsed >= context.recovery.stepBudget) {
      await step.runMutation(internal.recoveries.updateCaseState, {
        storeId: args.storeId,
        caseId: args.caseId,
        state: "ESCALATED",
        stepsUsed,
        reason: "Batas langkah investigasi tercapai tanpa opsi siap PO.",
        nextActor: "OWNER",
      });
      return { finalState: "ESCALATED", stepsUsed };
    }

    const prompt = [
      `Pesanan ${context.order.displayNumber} (revisi v${context.revision.version})`,
      `Tujuan: ${context.recovery.goal}`,
      `Syarat: harga jual Rp${context.revision.price}, margin min ${context.revision.minimumBps} bps, RAM >= ${context.revision.requirements.minRamGb}GB, Office ${context.revision.requirements.officeLicense}, garansi ${context.revision.requirements.warrantyType}, warna ${context.revision.requirements.color} (negosiasi izin pembeli: ${context.revision.negotiableWithConsent.join(", ") || "tidak ada"}).`,
      `Dealer di toko: ${JSON.stringify(context.dealers)}`,
      `Penawaran saat ini: ${JSON.stringify(context.offers)}`,
      `Hold aktif: ${JSON.stringify(context.holds)}`,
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

    if (!modelRes.ok) {
      await step.runMutation(internal.recoveries.updateCaseState, {
        storeId: args.storeId,
        caseId: args.caseId,
        state: "ESCALATED",
        stepsUsed,
        reason: modelRes.message,
        nextActor: "OWNER",
      });
      return { finalState: "ESCALATED", stepsUsed };
    }

    if (modelRes.functionCall) {
      const toolOut = await step.runMutation(internal.agent.dispatcher.dispatchTool, {
        storeId: args.storeId,
        caseId: args.caseId,
        orderId: args.orderId,
        baseRevision: context.revision.version,
        toolName: modelRes.functionCall.name,
        rawArgsJson: JSON.stringify(modelRes.functionCall.arguments),
      });

      observations.push(
        `[${modelRes.functionCall.name}] status=${toolOut.status} data=${JSON.stringify(toolOut.data ?? toolOut.errorMessage ?? null).slice(0, 500)}`,
      );

      await step.runMutation(internal.recoveries.updateCaseState, {
        storeId: args.storeId,
        caseId: args.caseId,
        state: "INVESTIGATING",
        stepsUsed,
        checkpoint: `tool:${modelRes.functionCall.name}:${toolOut.status}`,
        nextActor: "REZA",
      });

      if (
        toolOut.status === "OK" &&
        (modelRes.functionCall.name === "draft_clarification" ||
          modelRes.functionCall.name === "propose_recovery")
      ) {
        const eventId = await step.runMutation(internal.recoveries.openWaitGate, {
          storeId: args.storeId,
          caseId: args.caseId,
          orderId: args.orderId,
          workflowId: step.workflowId,
          gateName:
            modelRes.functionCall.name === "draft_clarification"
              ? "owner_approve_draft"
              : "owner_review_plan",
          state: "WAIT_OWNER",
          nextActor: "OWNER",
          reason:
            modelRes.functionCall.name === "draft_clarification"
              ? "Draf klarifikasi dealer siap ditinjau pemilik."
              : "Rencana pemulihan siap ditinjau pemilik.",
          checkpoint: `await:${modelRes.functionCall.name}`,
        });

        const signalPayload = await step.awaitEvent<string>({ id: eventId as EventId });
        observations.push(`[human_signal] ${String(signalPayload).slice(0, 400)}`);
      }
      continue;
    }

    // No tool call: pause for owner review with the model's summary so workflow never loops blindly.
    const eventId = await step.runMutation(internal.recoveries.openWaitGate, {
      storeId: args.storeId,
      caseId: args.caseId,
      orderId: args.orderId,
      workflowId: step.workflowId,
      gateName: "owner_review_text",
      state: "WAIT_OWNER",
      nextActor: "OWNER",
      reason: (modelRes.text ?? "Menunggu arahan pemilik.").slice(0, 240),
      checkpoint: `await:text:step-${stepsUsed}`,
    });

    const signalPayload = await step.awaitEvent<string>({ id: eventId as EventId });
    observations.push(`[owner_reply] ${String(signalPayload).slice(0, 400)}`);
  }
});
