import type { ReactNode } from "react";

/** Links show as text: an address an agent wrote is not one to follow on a click. */
export function inline(text: string): ReactNode[] {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/).map((part, i) => {
    if (part.length > 2 && part.startsWith("`") && part.endsWith("`")) return <code key={i}>{part.slice(1, -1)}</code>;
    if (part.length > 4 && part.startsWith("**") && part.endsWith("**")) return <b key={i}>{inline(part.slice(2, -2))}</b>;
    const link = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    return link ? <u key={i} title={link[2]}>{link[1]}</u> : part;
  });
}

const FENCE = /^\s*```/;
const ROW = /^\s*\|/;
const RULE = /^\s*\|[\s:|-]+\|?\s*$/;
const BULLET = /^(\s*)([-*•]|\d+[.)])\s+(\[[ xX]\]\s+)?/;

const cells = (row: string) => row.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());

/** The little markdown agents write, as React text nodes: no HTML an agent wrote is ever parsed. */
export function AgentText({ text }: { text: string }) {
  const lines = text.split("\n");
  const blocks: ReactNode[] = [];
  for (let i = 0; i < lines.length; ) {
    const start = i;
    const line = lines[i++]!;
    if (FENCE.test(line)) {
      while (i < lines.length && !FENCE.test(lines[i]!)) i++;
      blocks.push(<pre key={start}>{lines.slice(start + 1, i).join("\n")}</pre>);
      i++;
    } else if (ROW.test(line)) {
      while (i < lines.length && ROW.test(lines[i]!)) i++;
      const [head, ...rows] = lines.slice(start, i).filter((row) => !RULE.test(row)).map(cells);
      blocks.push(
        <table key={start}>
          <thead>
            <tr>{head?.map((cell, x) => <th key={x}>{inline(cell)}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((row, y) => (
              <tr key={y}>{row.map((cell, x) => <td key={x}>{inline(cell)}</td>)}</tr>
            ))}
          </tbody>
        </table>,
      );
    } else if (/^#+\s/.test(line)) {
      blocks.push(<h4 key={start}>{inline(line.replace(/^#+\s+/, ""))}</h4>);
    } else if (BULLET.test(line)) {
      const [mark, indent, bullet, box] = line.match(BULLET)!;
      const sign = box ? (/x/i.test(box) ? "☑" : "☐") : /\d/.test(bullet!) ? bullet : "•";
      blocks.push(
        <p key={start} className="talk-item" style={{ marginLeft: Math.min(indent!.length, 8) * 6 }}>
          <span>{sign}</span>
          <span>{inline(line.slice(mark.length))}</span>
        </p>,
      );
    } else if (line.trim() !== "") {
      blocks.push(<p key={start}>{inline(line)}</p>);
    }
  }
  return <div className="talk-text">{blocks}</div>;
}
