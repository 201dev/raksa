import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";
export function Button({
  className,
  type = "button",
  ...props
}: ComponentProps<"button">) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl px-3 text-sm font-bold hover:bg-black/5",
        className,
      )}
      {...props}
    />
  );
}
