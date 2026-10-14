"use client";

import { useEffect, useState } from "react";
import { emissionModeTag, type EmissionModeTag as Tag } from "@/mappers/emissionModeState";
import { credentialsConfigSchema } from "@/mappers/credentials";
import { apiRequest } from "@/services/apiClient";

const TAG_CLASS: Record<Tag["kind"], string> = {
  production: "border-status-accepted-border bg-status-accepted-bg text-status-accepted-text",
  sandbox: "border-status-draft-border bg-status-draft-bg text-status-draft-text",
  unknown: "border-status-rejected-border bg-status-rejected-bg text-status-rejected-text",
};

/**
 * Header tag with the emission mode the SERVER reports. Replaces the literal
 * "Sandbox" the nav bar and the mapping page printed whatever the mode was.
 * Renders nothing until the request settles, so it never flashes a guess.
 */
export function EmissionModeTag() {
  const [tag, setTag] = useState<Tag | null>(null);
  useEffect(() => {
    let active = true;
    apiRequest("/api/emission-mode", { cache: "no-store" })
      .then(({ ok, data }) => {
        const parsed = ok ? credentialsConfigSchema.safeParse(data) : null;
        return emissionModeTag(parsed?.success ? parsed.data.mode : null);
      })
      .catch(() => emissionModeTag(null))
      .then((next) => { if (active) setTag(next); });
    return () => { active = false; };
  }, []);
  if (!tag) return null;
  return (
    <span className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${TAG_CLASS[tag.kind]}`} data-mode={tag.kind}>
      {tag.label}
    </span>
  );
}
