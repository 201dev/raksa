import { z } from "zod";
export const rupiah = z.int().nonnegative();
export const terms = z
  .object({
    price: rupiah.positive(),
    deposit: rupiah,
    minimumBps: z.int().min(0).max(10000),
  })
  .refine((t) => t.deposit <= t.price);
