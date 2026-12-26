/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as budget from "../budget.js";
import type * as devSeed from "../devSeed.js";
import type * as ingestion_smokeTest from "../ingestion/smokeTest.js";
import type * as lib_audit from "../lib/audit.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_clock from "../lib/clock.js";
import type * as lib_errors from "../lib/errors.js";
import type * as lib_idempotency from "../lib/idempotency.js";
import type * as offers from "../offers.js";
import type * as orders from "../orders.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  budget: typeof budget;
  devSeed: typeof devSeed;
  "ingestion/smokeTest": typeof ingestion_smokeTest;
  "lib/audit": typeof lib_audit;
  "lib/auth": typeof lib_auth;
  "lib/clock": typeof lib_clock;
  "lib/errors": typeof lib_errors;
  "lib/idempotency": typeof lib_idempotency;
  offers: typeof offers;
  orders: typeof orders;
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
