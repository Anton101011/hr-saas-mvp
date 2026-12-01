export type ChartNode = { id: string; parentId: string | null; name: string; code: string; type: string; costCenter: string; leaders: string; directCount: number; subtreeCount: number };
export function mountOrganizationChart(container: HTMLElement, nodes: ChartNode[]): () => void;
export function chartLayout(nodes: ChartNode[], horizontal?: boolean, collapsed?: Set<string>): { nodes: (ChartNode & { x: number; y: number; hasChildren: boolean })[]; width: number; height: number; links: unknown[] };
