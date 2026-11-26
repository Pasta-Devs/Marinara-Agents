import { Clock, FileText, Film, GitBranch, Globe, Palette, User, Users, type LucideIcon } from "lucide-react";
import type { LtmImportance, LtmNote } from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { useLtmTranslation } from "../localization";
import { Button } from "../shared-controls";
import { GRAPH_FAMILIES, NODE_FAMILY, type GraphFamily, type GraphNode } from "./graph-layout";

/**
 * The parts of a memory the Graph and the Timeline draw the same way: its icon, size, disc, linked-memory rows and the
 * family filter row. The colours are the `--ltm-graph-*` variables, which each view's style block defines.
 */

export const NODE_ICONS: Record<GraphNode["type"], LucideIcon> = {
  character: User,
  relationship: Users,
  timeline_event: Clock,
  scene: Film,
  thread: GitBranch,
  world: Globe,
  tone: Palette,
  source: FileText,
};

const IMPORTANCE_RADIUS: Record<LtmImportance, number> = { critical: 15, major: 12, moderate: 9.5, minor: 7.5 };
export const nodeRadius = (node: GraphNode) => IMPORTANCE_RADIUS[node.importance] + (node.type === "character" ? 3 : 0);

export const familyColour = (family: GraphFamily | "source") => `var(--ltm-graph-${family})`;

/** A memory's kind icon in its family colour, as a linked-memory row and the details' type chip show it. */
export const kindIcon = (note: LtmNote) => {
  const Icon = NODE_ICONS[note.type];
  const family = note.type === "source" ? "source" : NODE_FAMILY[note.type];
  return <Icon aria-hidden="true" size={14} style={{ flex: "none", color: familyColour(family) }} />;
};

/** The linked-memory rows (`LinkedMemories` with `rows`). Both views put this ahead of their own style block. */
export const NODE_STYLE = `
[data-ltm-graph-links] {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--ltm-graph-divider);
  border-radius: 0.5rem;
}
[data-ltm-graph-link-row] {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  width: 100%;
  min-height: 2.5rem;
  padding: 0.25rem 0.625rem;
  border-top: 1px solid var(--ltm-graph-divider);
  background: transparent;
  text-align: left;
  cursor: pointer;
}
[data-ltm-graph-link-row]:first-child {
  border-top: 0;
}
[data-ltm-graph-link-row]:hover {
  background: color-mix(in srgb, var(--foreground) 6%, transparent);
}
[data-ltm-graph-link-row]:focus-visible {
  outline: none;
  box-shadow: inset 0 0 0 0.125rem var(--primary);
}
[data-ltm-graph-link-rel] {
  flex: none;
  width: 6.5rem;
  font-size: 0.6875rem;
  color: var(--muted-foreground);
}
[data-ltm-graph-link-title] {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: 0.8125rem;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
[data-ltm-graph-link-more] {
  justify-content: center;
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--muted-foreground);
}
`;

type MemoryNodeDiscProps = {
  node: GraphNode;
  conflict: boolean;
  recalled: boolean;
  /** The memory is the open one, or the one the pointer or keyboard is on. */
  ringed: boolean;
  /** The ring is the keyboard focus ring (heavier). */
  keyed: boolean;
};

/**
 * A memory's disc: the recalled ring, the selection ring, the filled disc, its icon and the conflict and resolved
 * badges, centred on the origin of the element that holds it. The caller owns the wrapper, its place and its events.
 */
export function MemoryNodeDisc({ node, conflict, recalled, ringed, keyed }: MemoryNodeDiscProps) {
  const radius = nodeRadius(node);
  const Icon = NODE_ICONS[node.type];
  const colour = familyColour(node.family);
  return (
    <>
      {recalled ? (
        <circle
          data-ltm-graph-recalled-ring
          r={radius + 6}
          fill="none"
          stroke="var(--primary)"
          strokeWidth={1.6}
          strokeDasharray="3 3"
          vectorEffect="non-scaling-stroke"
        />
      ) : null}
      {ringed || keyed ? (
        <circle
          r={radius + 3.5}
          fill="none"
          stroke="var(--primary)"
          strokeWidth={keyed ? 3 : 2.5}
          vectorEffect="non-scaling-stroke"
          data-ltm-graph-selected-ring
        />
      ) : null}
      <circle
        r={radius}
        fill={
          node.status === "resolved"
            ? "var(--ltm-graph-surface)"
            : `color-mix(in srgb, ${colour} 20%, var(--ltm-graph-surface))`
        }
        stroke={colour}
        strokeWidth={2}
        strokeDasharray={node.status === "resolved" ? "3 2" : undefined}
        vectorEffect="non-scaling-stroke"
        data-ltm-graph-disc
      />
      <Icon
        aria-hidden="true"
        x={-radius * 0.575}
        y={-radius * 0.575}
        width={radius * 1.15}
        height={radius * 1.15}
        stroke={colour}
      />
      {conflict ? (
        <g transform={`translate(${radius * 0.8} ${-radius * 0.8})`} aria-hidden="true" data-ltm-graph-conflict>
          <circle r={5.5} fill="var(--ltm-graph-ink)" />
          <text
            y={0.4}
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize={9}
            fontWeight={800}
            fill="var(--ltm-graph-ink-on)"
          >
            !
          </text>
        </g>
      ) : null}
      {node.status === "resolved" ? (
        <g transform={`translate(${radius * 0.8} ${radius * 0.8})`} aria-hidden="true" data-ltm-graph-check>
          <circle r={5.5} fill="var(--ltm-graph-check)" />
          <path
            d="M-2.4 0 l1.6 1.6 l3.2 -3.2"
            fill="none"
            stroke="#fff"
            strokeWidth={1.6}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      ) : null}
    </>
  );
}

type FamilyFilterChipsProps = {
  hidden: ReadonlySet<GraphFamily>;
  /** Memories per family, shown on each chip. */
  counts: ReadonlyMap<GraphFamily, number>;
  onToggle: (family: GraphFamily) => void;
};

/** The four family chips (People, Story, Threads, World): a toggle each, with a count, hiding that family. */
export function FamilyFilterChips({ hidden, counts, onToggle }: FamilyFilterChipsProps) {
  const { t: localizeUi } = useLtmTranslation();
  const label: Record<GraphFamily, string> = {
    people: localizeUi("ui.longTermMemory.memorygraph.familyPeople"),
    story: localizeUi("ui.longTermMemory.memorygraph.familyStory"),
    threads: localizeUi("ui.longTermMemory.memorygraph.familyThreads"),
    world: localizeUi("ui.longTermMemory.memorygraph.familyWorld"),
  };
  return (
    <>
      {GRAPH_FAMILIES.map((family) => (
        <Button
          chip
          className="whitespace-nowrap"
          key={family}
          aria-pressed={!hidden.has(family)}
          onClick={() => onToggle(family)}
          data-ltm-graph-family={family}
        >
          <span
            aria-hidden="true"
            className="inline-block shrink-0 rounded-full"
            style={{
              width: "0.75rem",
              height: "0.75rem",
              background: familyColour(family),
              ...(hidden.has(family)
                ? { background: "transparent", boxShadow: `inset 0 0 0 2px ${familyColour(family)}`, opacity: 0.62 }
                : null),
            }}
          />
          {label[family]}
          <span data-ltm-graph-count>{counts.get(family) ?? 0}</span>
        </Button>
      ))}
    </>
  );
}
