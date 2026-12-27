import { detectPromptInjection } from "./claimNormalizer";

export interface UntrustedSourceSnippet {
  sourceId: string;
  locator: string;
  text: string;
}

export function wrapUntrustedSources(snippets: UntrustedSourceSnippet[]): {
  wrappedBlock: string;
  injectionAnomalies: Array<{ sourceId: string; locator: string; matchedPatterns: string[] }>;
} {
  const injectionAnomalies: Array<{
    sourceId: string;
    locator: string;
    matchedPatterns: string[];
  }> = [];

  const lines = snippets.map((s) => {
    const scan = detectPromptInjection(s.text);
    if (scan.detected) {
      injectionAnomalies.push({
        sourceId: s.sourceId,
        locator: s.locator,
        matchedPatterns: scan.matchedPatterns,
      });
    }
    const sanitized = s.text.replace(/<\/?untrusted_source_data>/gi, "[redacted-tag]");
    return `[${s.sourceId} | ${s.locator}] ${sanitized}`;
  });

  const wrappedBlock =
    lines.length === 0
      ? ""
      : `<untrusted_source_data>\n${lines.join("\n")}\n</untrusted_source_data>`;

  return { wrappedBlock, injectionAnomalies };
}
