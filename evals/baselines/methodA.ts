import type { EvalMethodRunner } from "../runner";
import { runStrategy } from "./strategy";

export const runMethodA: EvalMethodRunner = (env) => runStrategy(env, "A");
