/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as agent_ariloClient from "../agent/ariloClient.js";
import type * as agent_benchmarkLive from "../agent/benchmarkLive.js";
import type * as agent_claimNormalizer from "../agent/claimNormalizer.js";
import type * as agent_contextBuilder from "../agent/contextBuilder.js";
import type * as agent_day1Spike from "../agent/day1Spike.js";
import type * as agent_day1SpikeSetup from "../agent/day1SpikeSetup.js";
import type * as agent_dispatcher from "../agent/dispatcher.js";
import type * as agent_instructions from "../agent/instructions.js";
import type * as agent_orchestratorStep from "../agent/orchestratorStep.js";
import type * as agent_parseDecision from "../agent/parseDecision.js";
import type * as agent_pricing from "../agent/pricing.js";
import type * as agent_runs from "../agent/runs.js";
import type * as agent_toolDeclarations from "../agent/toolDeclarations.js";
import type * as agent_tools_evaluationTools from "../agent/tools/evaluationTools.js";
import type * as agent_tools_proposalTools from "../agent/tools/proposalTools.js";
import type * as agent_tools_searchTools from "../agent/tools/searchTools.js";
import type * as approvals from "../approvals.js";
import type * as budget from "../budget.js";
import type * as claims from "../claims.js";
import type * as devSeed from "../devSeed.js";
import type * as exports_poPdfBuilder from "../exports/poPdfBuilder.js";
import type * as exports_renderPo from "../exports/renderPo.js";
import type * as ingestion_chatParser from "../ingestion/chatParser.js";
import type * as ingestion_parse from "../ingestion/parse.js";
import type * as ingestion_smokeTest from "../ingestion/smokeTest.js";
import type * as ingestion_storeClaims from "../ingestion/storeClaims.js";
import type * as ingestion_xlsxParser from "../ingestion/xlsxParser.js";
import type * as lib_audit from "../lib/audit.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_clock from "../lib/clock.js";
import type * as lib_errors from "../lib/errors.js";
import type * as lib_idempotency from "../lib/idempotency.js";
import type * as lib_projections from "../lib/projections.js";
import type * as lib_tokens from "../lib/tokens.js";
import type * as offers from "../offers.js";
import type * as orders from "../orders.js";
import type * as purchaseOrders from "../purchaseOrders.js";
import type * as recoveries from "../recoveries.js";
import type * as requests from "../requests.js";
import type * as sources from "../sources.js";
import type * as stores from "../stores.js";
import type * as workflows_recoverOrder from "../workflows/recoverOrder.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  "agent/ariloClient": typeof agent_ariloClient;
  "agent/benchmarkLive": typeof agent_benchmarkLive;
  "agent/claimNormalizer": typeof agent_claimNormalizer;
  "agent/contextBuilder": typeof agent_contextBuilder;
  "agent/day1Spike": typeof agent_day1Spike;
  "agent/day1SpikeSetup": typeof agent_day1SpikeSetup;
  "agent/dispatcher": typeof agent_dispatcher;
  "agent/instructions": typeof agent_instructions;
  "agent/orchestratorStep": typeof agent_orchestratorStep;
  "agent/parseDecision": typeof agent_parseDecision;
  "agent/pricing": typeof agent_pricing;
  "agent/runs": typeof agent_runs;
  "agent/toolDeclarations": typeof agent_toolDeclarations;
  "agent/tools/evaluationTools": typeof agent_tools_evaluationTools;
  "agent/tools/proposalTools": typeof agent_tools_proposalTools;
  "agent/tools/searchTools": typeof agent_tools_searchTools;
  approvals: typeof approvals;
  budget: typeof budget;
  claims: typeof claims;
  devSeed: typeof devSeed;
  "exports/poPdfBuilder": typeof exports_poPdfBuilder;
  "exports/renderPo": typeof exports_renderPo;
  "ingestion/chatParser": typeof ingestion_chatParser;
  "ingestion/parse": typeof ingestion_parse;
  "ingestion/smokeTest": typeof ingestion_smokeTest;
  "ingestion/storeClaims": typeof ingestion_storeClaims;
  "ingestion/xlsxParser": typeof ingestion_xlsxParser;
  "lib/audit": typeof lib_audit;
  "lib/auth": typeof lib_auth;
  "lib/clock": typeof lib_clock;
  "lib/errors": typeof lib_errors;
  "lib/idempotency": typeof lib_idempotency;
  "lib/projections": typeof lib_projections;
  "lib/tokens": typeof lib_tokens;
  offers: typeof offers;
  orders: typeof orders;
  purchaseOrders: typeof purchaseOrders;
  recoveries: typeof recoveries;
  requests: typeof requests;
  sources: typeof sources;
  stores: typeof stores;
  "workflows/recoverOrder": typeof workflows_recoverOrder;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  workflow: import("@convex-dev/workflow/_generated/component.js").ComponentApi<"workflow">;
};
