import { internalQuery } from "./_generated/server";
import { v } from "convex/values";
import { budget } from "../shared/domain/margin";
export const calculate = internalQuery({
  args: { price: v.number(), deposit: v.number(), minimumBps: v.number() },
  returns: v.object({ balance: v.number(), maxCost: v.number() }),
  handler: (_, args) => budget(args),
});
