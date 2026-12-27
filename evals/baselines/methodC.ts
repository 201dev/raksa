import type { EvalMethodRunner } from "../runner";
import type { EvalModelCaller } from "./methodB";
import { runStrategy } from "./strategy";

export function createMethodCRunner(callModel: EvalModelCaller): EvalMethodRunner {
  return (env) => runStrategy(env, "C", callModel);
}
