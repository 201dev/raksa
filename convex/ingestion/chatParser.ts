export interface ParsedChatMessage {
  index: number;
  locator: string;
  text: string;
  timestampHint?: string;
}

export function splitChatMessages(rawChat: string): ParsedChatMessage[] {
  const lines = rawChat
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  return lines.map((line, i) => {
    const timeMatch = line.match(/^\[?(\d{1,2}[:.]\d{2}(?:\s*WIB)?)\]?\s*[-:]?\s*(.*)$/i);
    return {
      index: i + 1,
      locator: `pesan ${i + 1}`,
      text: line,
      timestampHint: timeMatch?.[1],
    };
  });
}
