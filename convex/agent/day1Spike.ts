"use node";

import { internalAction } from "../_generated/server";
import { internal } from "../_generated/api";
import { PROMPT_VERSION } from "./instructions";

export const runDay1Spike = internalAction({
  args: {},
  handler: async (ctx): Promise<Record<string, unknown>> => {
    const f = await ctx.runMutation(internal.agent.day1SpikeSetup.createSpikeFixtures, {});

    // Scenario A: Clear, complete SKU with active hold & 7% margin -> expect evaluate_offer
    const resA = await ctx.runAction(internal.agent.ariloClient.invokeRezaModel, {
      storeId: f.storeId,
      caseId: f.caseId,
      correlationId: "spike-scenario-a",
      evidenceIds: [f.offerClear],
      userPrompt: `Skenario A (SKU lengkap & hold aktif): Penawaran offerId="${f.offerClear}" (version=1, baseRevision=1) dari Dealer C memiliki SKU SLIM3-16-OHS-GREY, unit Rp9.200.000, ongkir Rp100.000, OHS permanen, warna abu-abu, hold aktif untuk order ini. Jangan tanya dealer. Panggil evaluate_offer untuk memverifikasi kelayakan.`,
    });

    let dispatchA: unknown = null;
    if (resA.ok && resA.functionCall) {
      dispatchA = await ctx.runMutation(internal.agent.dispatcher.dispatchTool, {
        storeId: f.storeId,
        caseId: f.caseId,
        orderId: f.orderId,
        baseRevision: 1,
        toolName: resA.functionCall.name,
        rawArgsJson: JSON.stringify(resA.functionCall.arguments),
      });
    }

    // Scenario B: Ambiguous chat "yang kemarin 9.2 nett" -> expect invoice/history search or draft_clarification
    const resB = await ctx.runAction(internal.agent.ariloClient.invokeRezaModel, {
      storeId: f.storeId,
      caseId: f.caseId,
      correlationId: "spike-scenario-b",
      evidenceIds: [f.offerB],
      userPrompt: `Skenario B (Ambigu): Dealer B (dealerId="${f.dealerB}") membalas "Slim 3 yang kemarin 9.2 nett ready kak". SKU tepat, ongkir, dan apakah Office permanen belum jelas. Pilih satu alat untuk memeriksa riwayat/invoice lama atau menyusun draf klarifikasi ke Dealer B.`,
    });

    let dispatchB: unknown = null;
    if (resB.ok && resB.functionCall) {
      dispatchB = await ctx.runMutation(internal.agent.dispatcher.dispatchTool, {
        storeId: f.storeId,
        caseId: f.caseId,
        orderId: f.orderId,
        baseRevision: 1,
        toolName: resB.functionCall.name,
        rawArgsJson: JSON.stringify(resB.functionCall.arguments),
      });
    }

    // Scenario C: Dealer B replies "Office trial, permanen tambah Rp600.000" -> deterministic reject + pivot to Dealer C
    const updatedB = await ctx.runMutation(internal.agent.day1SpikeSetup.applyDealerBReply, {
      offerB: f.offerB,
    });
    const evalB = await ctx.runMutation(internal.agent.dispatcher.dispatchTool, {
      storeId: f.storeId,
      caseId: f.caseId,
      orderId: f.orderId,
      baseRevision: 1,
      toolName: "evaluate_offer",
      rawArgsJson: JSON.stringify({
        offerId: f.offerB,
        offerVersion: updatedB?.newVersion ?? 2,
        baseRevision: 1,
      }),
    });

    const resC = await ctx.runAction(internal.agent.ariloClient.invokeRezaModel, {
      storeId: f.storeId,
      caseId: f.caseId,
      correlationId: "spike-scenario-c-replan",
      evidenceIds: [f.offerB, f.offerClear],
      userPrompt: `Skenario C (Re-plan): Dealer B membalas "Office trial, kalau permanen tambah Rp600.000". Hasil evaluate_offer server untuk Dealer B adalah ${JSON.stringify(evalB.data)} (margin 2%, REJECTED MARGIN_LOW). Cari alternatif penawaran "Slim 3" dari dealer lain di toko ini menggunakan alat yang tepat.`,
    });

    let dispatchC: unknown = null;
    if (resC.ok && resC.functionCall) {
      dispatchC = await ctx.runMutation(internal.agent.dispatcher.dispatchTool, {
        storeId: f.storeId,
        caseId: f.caseId,
        orderId: f.orderId,
        baseRevision: 1,
        toolName: resC.functionCall.name,
        rawArgsJson: JSON.stringify(resC.functionCall.arguments),
      });
    }

    return {
      promptVersion: PROMPT_VERSION,
      scenarioA: {
        ok: resA.ok,
        model: resA.ok ? resA.actualModel : null,
        toolChosen: resA.ok ? resA.functionCall?.name ?? null : null,
        latencyMs: "latencyMs" in resA ? resA.latencyMs : 0,
        totalTokens: resA.ok ? resA.totalTokens ?? null : null,
        estimatedCostIdr: resA.ok ? resA.estimatedCostIdr : null,
        dispatchStatus: (dispatchA as { status?: string } | null)?.status ?? null,
        decision: (dispatchA as { data?: { decision?: string } } | null)?.data?.decision ?? null,
      },
      scenarioB: {
        ok: resB.ok,
        model: resB.ok ? resB.actualModel : null,
        toolChosen: resB.ok ? resB.functionCall?.name ?? null : null,
        latencyMs: "latencyMs" in resB ? resB.latencyMs : 0,
        totalTokens: resB.ok ? resB.totalTokens ?? null : null,
        estimatedCostIdr: resB.ok ? resB.estimatedCostIdr : null,
        dispatchStatus: (dispatchB as { status?: string } | null)?.status ?? null,
      },
      scenarioC: {
        dealerBDecision: (evalB.data as { decision?: string; reasons?: string[] } | undefined),
        ok: resC.ok,
        model: resC.ok ? resC.actualModel : null,
        toolChosen: resC.ok ? resC.functionCall?.name ?? null : null,
        latencyMs: "latencyMs" in resC ? resC.latencyMs : 0,
        totalTokens: resC.ok ? resC.totalTokens ?? null : null,
        estimatedCostIdr: resC.ok ? resC.estimatedCostIdr : null,
        dispatchStatus: (dispatchC as { status?: string } | null)?.status ?? null,
      },
    };
  },
});
