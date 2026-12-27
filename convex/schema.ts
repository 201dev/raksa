import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

const vAvailabilityStatus = v.union(
  v.literal("LISTED"),
  v.literal("CONFIRMED"),
  v.literal("HELD"),
  v.literal("EXPIRED"),
  v.literal("UNAVAILABLE"),
);

const vRecoveryState = v.union(
  v.literal("INVESTIGATING"),
  v.literal("WAIT_OWNER"),
  v.literal("LINK_READY"),
  v.literal("WAIT_REPLY"),
  v.literal("READY"),
  v.literal("ISSUED"),
  v.literal("ESCALATED"),
);

const vPoStatus = v.union(
  v.literal("DRAFT"),
  v.literal("DISCARDED"),
  v.literal("ISSUED"),
  v.literal("SENT"),
  v.literal("ACKNOWLEDGED"),
  v.literal("CANCEL_PENDING"),
  v.literal("CANCELLED"),
  v.literal("UNKNOWN"),
);

const vSourceKind = v.union(
  v.literal("XLSX"),
  v.literal("PDF"),
  v.literal("CHAT"),
  v.literal("INVOICE"),
  v.literal("MANUAL"),
);

const vClaimStatus = v.union(
  v.literal("ACTIVE"),
  v.literal("SUPERSEDED"),
  v.literal("CONFLICT"),
  v.literal("NEEDS_REVIEW"),
);

const vRequestRole = v.union(v.literal("DEALER"), v.literal("BUYER"));

const vRequestStatus = v.union(
  v.literal("DRAFT"),
  v.literal("LINK_READY"),
  v.literal("WAIT_REPLY"),
  v.literal("RESPONDED"),
  v.literal("REVOKED"),
  v.literal("EXPIRED"),
);

const vDecisionAction = v.union(
  v.literal("APPROVE_MESSAGE"),
  v.literal("APPROVE_HOLD_REQUEST"),
  v.literal("APPROVE_CANCELLATION_REQUEST"),
  v.literal("APPROVE_PO"),
  v.literal("BUYER_CONSENT"),
  v.literal("REJECT"),
);

const vDecisionOutcome = v.union(v.literal("APPROVED"), v.literal("REJECTED"));

const vRequirements = v.object({
  productName: v.string(),
  minRamGb: v.number(),
  minSsdGb: v.optional(v.number()),
  condition: v.optional(v.string()),
  officeLicense: v.string(),
  warrantyType: v.string(),
  color: v.string(),
  skuHint: v.optional(v.string()),
  notes: v.optional(v.string()),
});

export default defineSchema({
  stores: defineTable({
    name: v.string(),
    slug: v.string(),
    demo: v.optional(v.boolean()),
    timezone: v.string(),
    defaultMinimumBps: v.optional(v.number()),
    createdAt: v.number(),
  }).index("by_slug", ["slug"]),

  users: defineTable({
    storeId: v.id("stores"),
    email: v.string(),
    name: v.string(),
    role: v.literal("OWNER"),
    passwordHash: v.string(),
    createdAt: v.number(),
  })
    .index("by_email", ["email"])
    .index("by_store", ["storeId"]),

  sessions: defineTable({
    storeId: v.id("stores"),
    userId: v.id("users"),
    tokenDigest: v.string(),
    expiresAt: v.number(),
    revokedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_token_digest", ["tokenDigest"])
    .index("by_store_user", ["storeId", "userId"]),

  dealers: defineTable({
    storeId: v.id("stores"),
    code: v.string(),
    name: v.string(),
    contactLabel: v.optional(v.string()),
    notes: v.optional(v.string()),
    synthetic: v.optional(v.boolean()),
    createdAt: v.number(),
  })
    .index("by_store", ["storeId"])
    .index("by_store_code", ["storeId", "code"]),

  orders: defineTable({
    storeId: v.id("stores"),
    displayNumber: v.string(),
    customerLabel: v.string(),
    activeRevisionId: v.optional(v.id("orderRevisions")),
    activeCaseId: v.optional(v.id("recoveryCases")),
    activePoId: v.optional(v.id("purchaseOrders")),
    rowVersion: v.number(),
    deadlineExclusive: v.number(),
    synthetic: v.optional(v.boolean()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_store", ["storeId"])
    .index("by_store_display_number", ["storeId", "displayNumber"])
    .index("by_store_deadline", ["storeId", "deadlineExclusive"]),

  orderRevisions: defineTable({
    storeId: v.id("stores"),
    orderId: v.id("orders"),
    version: v.number(),
    previousRevisionId: v.optional(v.id("orderRevisions")),
    price: v.number(),
    currency: v.literal("IDR"),
    minimumBps: v.number(),
    deadlineExclusive: v.number(),
    requirements: vRequirements,
    negotiableWithConsent: v.array(v.string()),
    selectedDealerId: v.optional(v.id("dealers")),
    selectedSku: v.optional(v.string()),
    changeReason: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_store_order_revision", ["storeId", "orderId", "version"]),

  payments: defineTable({
    storeId: v.id("stores"),
    orderId: v.id("orders"),
    reference: v.string(),
    amount: v.number(),
    confirmedBy: v.id("users"),
    evidenceId: v.optional(v.id("sources")),
    evidenceNote: v.optional(v.string()),
    confirmedAt: v.number(),
    synthetic: v.optional(v.boolean()),
  })
    .index("by_store_payment_ref", ["storeId", "reference"])
    .index("by_store_order", ["storeId", "orderId"]),

  sources: defineTable({
    storeId: v.id("stores"),
    dealerId: v.optional(v.id("dealers")),
    kind: vSourceKind,
    title: v.string(),
    storageId: v.optional(v.id("_storage")),
    rawText: v.optional(v.string()),
    digest: v.string(),
    sourceTime: v.number(),
    importedAt: v.number(),
    status: v.union(v.literal("PENDING"), v.literal("PARSED"), v.literal("NEEDS_REVIEW")),
    synthetic: v.optional(v.boolean()),
  })
    .index("by_store_dealer_time", ["storeId", "dealerId", "importedAt"])
    .index("by_storage", ["storageId"])
    .index("by_store_dealer_digest", ["storeId", "dealerId", "digest"])
    .searchIndex("search_text", {
      searchField: "rawText",
      filterFields: ["storeId", "dealerId"],
    }),

  claims: defineTable({
    storeId: v.id("stores"),
    sourceId: v.id("sources"),
    dealerId: v.optional(v.id("dealers")),
    locator: v.string(),
    skuScope: v.string(),
    field: v.string(),
    value: v.string(),
    validUntil: v.optional(v.number()),
    status: vClaimStatus,
    supersedesId: v.optional(v.id("claims")),
    searchText: v.string(),
    createdAt: v.number(),
  })
    .index("by_store_sku", ["storeId", "skuScope"])
    .index("by_store_source", ["storeId", "sourceId"])
    .index("by_store_dealer_time", ["storeId", "dealerId", "createdAt"])
    .searchIndex("search_text", {
      searchField: "searchText",
      filterFields: ["storeId", "dealerId"],
    }),

  offers: defineTable({
    storeId: v.id("stores"),
    dealerId: v.id("dealers"),
    sku: v.string(),
    productName: v.string(),
    condition: v.string(),
    quantity: v.number(),
    availabilityStatus: vAvailabilityStatus,
    costUnit: v.union(v.number(), v.null()),
    costShipping: v.union(v.number(), v.null()),
    costLicense: v.union(v.number(), v.null()),
    costOther: v.union(v.number(), v.null()),
    ramGb: v.optional(v.number()),
    ssdGb: v.optional(v.number()),
    officeLicense: v.optional(v.string()),
    warrantyType: v.optional(v.string()),
    color: v.optional(v.string()),
    readyAt: v.union(v.number(), v.null()),
    priceExpiresAt: v.union(v.number(), v.null()),
    claimIds: v.array(v.id("claims")),
    version: v.number(),
    pendingIngestion: v.optional(v.boolean()),
    updatedAt: v.number(),
    synthetic: v.optional(v.boolean()),
  })
    .index("by_store_sku", ["storeId", "sku"])
    .index("by_store_dealer_time", ["storeId", "dealerId", "updatedAt"])
    .searchIndex("search_product", { searchField: "productName", filterFields: ["storeId", "dealerId"] }),

  holds: defineTable({
    storeId: v.id("stores"),
    dealerId: v.id("dealers"),
    offerId: v.optional(v.id("offers")),
    orderId: v.id("orders"),
    sku: v.string(),
    ref: v.string(),
    quantity: v.number(),
    expiresAt: v.number(),
    sourceClaimId: v.optional(v.id("claims")),
    status: v.union(v.literal("ACTIVE"), v.literal("CONSUMED"), v.literal("EXPIRED"), v.literal("RELEASED")),
    consumedByPoId: v.optional(v.id("purchaseOrders")),
    createdAt: v.number(),
  })
    .index("by_store_dealer_hold_ref", ["storeId", "dealerId", "ref"])
    .index("by_store_order", ["storeId", "orderId"]),

  recoveryCases: defineTable({
    storeId: v.id("stores"),
    orderId: v.id("orders"),
    baseRevisionId: v.id("orderRevisions"),
    goal: v.string(),
    state: vRecoveryState,
    reason: v.optional(v.string()),
    workflowId: v.optional(v.string()),
    checkpoint: v.optional(v.string()),
    pendingPlanId: v.optional(v.id("plans")),
    pendingRequestId: v.optional(v.id("requests")),
    waitEventId: v.optional(v.string()),
    stepsUsed: v.number(),
    stepBudget: v.number(),
    nextActor: v.optional(
      v.union(v.literal("OWNER"), v.literal("DEALER"), v.literal("BUYER"), v.literal("REZA")),
    ),
    remindAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_store_order", ["storeId", "orderId"])
    .index("by_store_state", ["storeId", "state"]),

  agentRuns: defineTable({
    storeId: v.id("stores"),
    caseId: v.id("recoveryCases"),
    correlationId: v.optional(v.string()),
    modelId: v.string(),
    promptVersion: v.string(),
    decisionType: v.string(),
    summary: v.string(),
    evidenceIds: v.array(v.string()),
    inputTokens: v.optional(v.number()),
    outputTokens: v.optional(v.number()),
    totalTokens: v.optional(v.number()),
    estimatedCostIdr: v.optional(v.union(v.number(), v.null())),
    latencyMs: v.number(),
    status: v.union(v.literal("OK"), v.literal("RETRY_SCHEMA"), v.literal("ERROR")),
    errorCode: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_store_case", ["storeId", "caseId"]),

  ariloLocks: defineTable({
    accountKey: v.string(),
    holderId: v.string(),
    caseId: v.optional(v.id("recoveryCases")),
    acquiredAt: v.number(),
    expiresAt: v.number(),
  }).index("by_account_key", ["accountKey"]),

  plans: defineTable({
    storeId: v.id("stores"),
    caseId: v.id("recoveryCases"),
    orderId: v.id("orders"),
    baseRevisionId: v.id("orderRevisions"),
    version: v.number(),
    offerId: v.id("offers"),
    offerVersion: v.number(),
    holdId: v.optional(v.id("holds")),
    diff: v.array(
      v.object({
        field: v.string(),
        before: v.string(),
        after: v.string(),
        requiresBuyerConsent: v.boolean(),
      }),
    ),
    claimIds: v.array(v.id("claims")),
    snapshot: v.string(),
    status: v.union(
      v.literal("DRAFT"),
      v.literal("PROPOSED"),
      v.literal("APPROVED"),
      v.literal("STALE"),
      v.literal("CONSUMED"),
    ),
    createdAt: v.number(),
  })
    .index("by_store_case", ["storeId", "caseId"])
    .index("by_store_order", ["storeId", "orderId"]),

  decisions: defineTable({
    storeId: v.id("stores"),
    caseId: v.id("recoveryCases"),
    orderId: v.id("orders"),
    planId: v.optional(v.id("plans")),
    requestId: v.optional(v.id("requests")),
    actor: v.union(v.literal("OWNER"), v.literal("BUYER")),
    actorId: v.optional(v.id("users")),
    action: vDecisionAction,
    recipient: v.optional(v.string()),
    targetVersion: v.number(),
    payloadDigest: v.string(),
    outcome: vDecisionOutcome,
    note: v.optional(v.string()),
    expiresAt: v.number(),
    consumedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_store_case", ["storeId", "caseId"])
    .index("by_store_plan", ["storeId", "planId"]),

  requests: defineTable({
    storeId: v.id("stores"),
    caseId: v.id("recoveryCases"),
    orderId: v.id("orders"),
    role: vRequestRole,
    offerId: v.optional(v.id("offers")),
    offerVersion: v.optional(v.number()),
    subject: v.string(),
    recipient: v.string(),
    requestVersion: v.number(),
    body: v.string(),
    planId: v.optional(v.id("plans")),
    diffSnapshot: v.optional(v.string()),
    tokenDigest: v.optional(v.string()),
    status: vRequestStatus,
    waitEventId: v.optional(v.string()),
    expiresAt: v.number(),
    revokedAt: v.optional(v.number()),
    consumedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_token_digest", ["tokenDigest"])
    .index("by_store_case", ["storeId", "caseId"]),

  responses: defineTable({
    storeId: v.id("stores"),
    requestId: v.id("requests"),
    caseId: v.id("recoveryCases"),
    orderId: v.id("orders"),
    role: vRequestRole,
    requestVersion: v.number(),
    payload: v.string(),
    payloadDigest: v.string(),
    evidenceId: v.optional(v.id("claims")),
    createdAt: v.number(),
  })
    .index("by_store_request", ["storeId", "requestId"])
    .index("by_store_case", ["storeId", "caseId"]),

  purchaseOrders: defineTable({
    storeId: v.id("stores"),
    orderId: v.id("orders"),
    revisionId: v.id("orderRevisions"),
    replacesId: v.optional(v.id("purchaseOrders")),
    replaceReason: v.optional(v.string()),
    planId: v.id("plans"),
    offerId: v.id("offers"),
    holdId: v.optional(v.id("holds")),
    number: v.string(),
    status: vPoStatus,
    snapshot: v.string(),
    artifactStorageId: v.optional(v.id("_storage")),
    cancellationEvidenceId: v.optional(v.id("claims")),
    issuedAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_store_plan", ["storeId", "planId"])
    .index("by_store_po_number", ["storeId", "number"])
    .index("by_store_order", ["storeId", "orderId"]),

  auditEvents: defineTable({
    storeId: v.id("stores"),
    caseId: v.optional(v.id("recoveryCases")),
    orderId: v.optional(v.id("orders")),
    sequence: v.number(),
    type: v.string(),
    actor: v.string(),
    actorId: v.optional(v.string()),
    at: v.number(),
    evidenceIds: v.array(v.string()),
    outcome: v.string(),
    payloadDigest: v.optional(v.string()),
    resultId: v.optional(v.string()),
    meta: v.optional(v.string()),
  })
    .index("by_store_case_sequence", ["storeId", "caseId", "sequence"])
    .index("by_store_order_sequence", ["storeId", "orderId", "sequence"]),

  idempotencyKeys: defineTable({
    storeId: v.id("stores"),
    actor: v.string(),
    operation: v.string(),
    key: v.string(),
    payloadDigest: v.string(),
    resultId: v.optional(v.string()),
    resultJson: v.string(),
    createdAt: v.number(),
  }).index("by_store_actor_operation_key", ["storeId", "actor", "operation", "key"]),
});
