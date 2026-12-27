import type { EvalMethodRunner } from "../runner";

export interface EvalModelInvocation {
  ok: boolean;
  attemptCount?: number;
  actualModel: string;
  text?: string;
  inputTokens: number;
  outputTokens: number;
  costIdr: number;
  latencyMs: number;
}

export type EvalModelCaller = (params: {
  caseId: string;
  stepTag: string;
  prompt: string;
}) => Promise<EvalModelInvocation>;

import { runStrategy } from "./strategy";

export function createMethodBRunner(callModel: EvalModelCaller): EvalMethodRunner {
  return (env) => runStrategy(env, "B", callModel);
}
