import type { ExtensionUIContext, Theme } from '@earendil-works/pi-coding-agent';
import {
  getCapabilities,
  hyperlink,
  replaceControlCharacters,
  truncateToWidth,
  visibleWidth,
  type TUI,
  type TuiMouseEvent,
  type TuiMouseEventResult,
} from '@earendil-works/pi-tui';
import { cardOpenUrl, cardUrls, type DaemonInfo, type Summary, type SummaryItem } from './protocol.ts';

export const WIDGET_KEY = 'pi-ui-hub';
export const MAX_VISIBLE_ITEMS = 6;
const HEADING_ROW = 0;

export interface UiHubOverlayOptions {
  maxVisibleItems?: number;
  supportsHyperlinks?: () => boolean;
}

interface DisplayRow {
  item: SummaryItem;
  readThisTurn: boolean;
}

export function sanitizeTitle(title: string): string {
  return replaceControlCharacters(title).replace(/\s+/g, ' ').trim() || '未命名事项';
}

export function formatStatusSummary(summary: Summary): string {
  const total = summary.pendingDecisions + summary.unreadBriefs;
  if (total === 0) return '暂无待处理事项';
  const parts: string[] = [];
  if (summary.pendingDecisions > 0) parts.push(`${summary.pendingDecisions} 待决策`);
  if (summary.unreadBriefs > 0) parts.push(`${summary.unreadBriefs} 未读简报`);
  return `${total} 条待处理（${parts.join(' · ')}）`;
}

export class UiHubOverlay {
  private uiCtx: ExtensionUIContext | undefined;
  private tui: TUI | undefined;
  private widgetRegistered = false;
  private collapsed = false;
  private summary: Summary | undefined;
  private info: DaemonInfo | undefined;
  private readonly recentlyRead = new Map<string, SummaryItem>();
  private rows?: DisplayRow[];
  private overflowText?: string;
  private readonly maxVisibleItems: number;
  private readonly supportsHyperlinks: () => boolean;

  constructor(uiCtx?: ExtensionUIContext, options: UiHubOverlayOptions = {}) {
    this.uiCtx = uiCtx;
    this.maxVisibleItems = Math.max(1, Math.trunc(options.maxVisibleItems ?? MAX_VISIBLE_ITEMS));
    this.supportsHyperlinks = options.supportsHyperlinks ?? (() => getCapabilities().hyperlinks);
  }

  updateSummary(summary: Summary, info: DaemonInfo): void {
    this.summary = summary;
    this.info = info;
    const activeItems = Array.isArray(summary.items) ? summary.items : [];
    for (const item of activeItems) {
      this.recentlyRead.delete(item.uid);
    }
    this.sync();
  }

  markReadInTurn(item: SummaryItem, info: DaemonInfo): void {
    this.info = info;
    this.recentlyRead.delete(item.uid);
    this.recentlyRead.set(item.uid, item);
    if (this.summary) {
      const remaining = (Array.isArray(this.summary.items) ? this.summary.items : []).filter(
        entry => entry.uid !== item.uid,
      );
      if (remaining.length !== (this.summary.items?.length ?? 0)) {
        const unreadBriefs = remaining.filter(entry => entry.status === 'unread').length;
        const pendingDecisions = remaining.length - unreadBriefs;
        this.summary = {
          pendingDecisions,
          unreadBriefs,
          latest: remaining[0] && { uid: remaining[0].uid, title: remaining[0].title },
          items: remaining,
        };
      }
    }
    this.sync();
  }

  forgetRead(uid: string): void {
    if (!this.recentlyRead.delete(uid)) return;
    this.sync();
  }

  hideReadFromPreviousTurn(): void {
    if (this.recentlyRead.size === 0) return;
    this.recentlyRead.clear();
    this.sync();
  }

  toggleCollapse(): void {
    this.collapsed = !this.collapsed;
    this.tui?.requestRender();
  }

  dispose(): void {
    if (this.uiCtx && this.widgetRegistered) {
      this.uiCtx.setWidget(WIDGET_KEY, undefined);
    }
    this.widgetRegistered = false;
    this.tui = undefined;
    this.uiCtx = undefined;
    this.collapsed = false;
    this.summary = undefined;
    this.info = undefined;
    this.recentlyRead.clear();
    this.rows = undefined;
    this.overflowText = undefined;
  }

  private activeItems(): SummaryItem[] {
    return Array.isArray(this.summary?.items) ? this.summary.items : [];
  }

  private collectRows(): DisplayRow[] {
    const rows: DisplayRow[] = this.activeItems().map(item => ({ item, readThisTurn: false }));
    for (const item of [...this.recentlyRead.values()].reverse()) {
      rows.push({ item, readThisTurn: true });
    }
    return rows;
  }

  private sync(): void {
    // updateSummary and markReadInTurn keep the two collections disjoint.
    // Only cache data, so theme, links, width and tool expansion stay live.
    this.rows = undefined;
    this.overflowText = undefined;
    if (!this.uiCtx) return;
    if ((!this.activeItems().length && !this.recentlyRead.size) || !this.info) {
      this.uiCtx.setWidget(WIDGET_KEY, undefined);
      this.widgetRegistered = false;
      this.tui = undefined;
      return;
    }

    if (!this.widgetRegistered) {
      this.uiCtx.setWidget(
        WIDGET_KEY,
        (tui, factoryTheme) => {
          this.tui = tui;
          return {
            render: (width: number) => this.render(this.uiCtx?.theme ?? factoryTheme, width),
            invalidate: () => {},
            handleMouse: (event: TuiMouseEvent) => this.handleMouse(event),
          };
        },
        { placement: 'aboveEditor' },
      );
      this.widgetRegistered = true;
    } else {
      this.tui?.requestRender();
    }
  }

  private handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    if (event.type !== 'click' || event.button !== 'left') return undefined;
    if (event.shift || event.alt || event.ctrl) return undefined;
    if (event.y !== HEADING_ROW) return undefined;
    this.toggleCollapse();
    return { handled: true };
  }

  render(theme: Theme, width: number): string[] {
    const count = this.activeItems().length + this.recentlyRead.size;
    if (!count || !this.info || width <= 0) return [];
    const info = this.info;
    const summary = this.summary ?? { pendingDecisions: 0, unreadBriefs: 0, items: [] };
    const activeCount = summary.pendingDecisions + summary.unreadBriefs;
    const hasActive = activeCount > 0;

    const headingColor = hasActive ? 'accent' : 'dim';
    const headingIcon = hasActive ? '●' : '○';
    let headingText: string;
    if (hasActive) {
      const parts: string[] = [];
      if (summary.pendingDecisions > 0) parts.push(`${summary.pendingDecisions} 待决策`);
      if (summary.unreadBriefs > 0) parts.push(`${summary.unreadBriefs} 未读简报`);
      headingText = `UI Hub (${activeCount}) · ${parts.join(' · ')}`;
    } else {
      headingText = `UI Hub (0) · 本轮已读 ${count}`;
    }
    const heading = truncateToWidth(
      `${theme.fg(headingColor, headingIcon)} ${theme.fg(headingColor, headingText)}`,
      width,
      '…',
    );

    if (this.collapsed) {
      return [
        heading,
        truncateToWidth(`${theme.fg('dim', '└─')} ${theme.fg('dim', '已折叠 · 点击标题展开')}`, width, '…'),
        '',
      ];
    }

    const rows = this.rows ??= this.collectRows();
    const expanded = this.uiCtx?.getToolsExpanded?.() === true;
    const limit = expanded ? rows.length : Math.min(rows.length, this.maxVisibleItems);

    const lines: string[] = [heading];
    const osc8 = this.supportsHyperlinks();

    for (let i = 0; i < limit; i++) {
      const row = rows[i];
      const isLast = i === rows.length - 1;
      lines.push(this.formatRow(row, info, theme, width, isLast ? '└─' : '├─', osc8));
    }

    if (limit < rows.length) {
      const overflowText = this.overflowText ??= this.formatOverflow(rows.slice(limit));
      lines.push(truncateToWidth(`${theme.fg('dim', '└─')} ${theme.fg('dim', overflowText)}`, width, '…'));
    }

    lines.push('');
    return lines;
  }

  private formatOverflow(hidden: DisplayRow[]): string {
    let decisions = 0, briefs = 0, read = 0;
    for (const row of hidden) {
      if (row.readThisTurn) read++;
      else if (row.item.kind === 'decision') decisions++;
      else briefs++;
    }
    const parts: string[] = [];
    if (decisions) parts.push(`${decisions} 待决策`);
    if (briefs) parts.push(`${briefs} 未读简报`);
    if (read) parts.push(`${read} 已读`);
    return `+${hidden.length} 条未显示（${parts.join('、')}）`;
  }

  private formatRow(
    row: DisplayRow,
    info: DaemonInfo,
    theme: Theme,
    width: number,
    connector: '├─' | '└─',
    osc8: boolean,
  ): string {
    const glyph = row.readThisTurn
      ? theme.fg('success', '✓')
      : row.item.kind === 'decision'
        ? theme.fg('error', '!')
        : theme.fg('dim', '○');
    const prefix = `${theme.fg('dim', connector)} ${glyph} `;
    const url = row.readThisTurn ? cardUrls(info, row.item.uid).url : cardOpenUrl(info, row.item.uid);
    const label = row.readThisTurn ? '已读 ↗' : row.item.kind === 'decision' ? '去决策 ↗' : '查看 ↗';
    const actionTag = osc8
      ? row.readThisTurn
        ? hyperlink(theme.fg('dim', label), url)
        : hyperlink(theme.fg('accent', theme.underline(label)), url)
      : `${theme.fg(row.readThisTurn ? 'dim' : 'accent', label.replace(/ ↗$/, ''))} ${theme.fg('dim', url)}`;

    const cleanTitle = sanitizeTitle(row.item.title);
    const styleTitle = (text: string) => (
      row.readThisTurn
        ? theme.strikethrough(theme.fg('muted', text))
        : theme.fg(row.item.kind === 'decision' ? 'accent' : 'text', text)
    );

    const gap = '  ';
    const prefixWidth = visibleWidth(prefix);
    const tagWidth = visibleWidth(actionTag);
    const titleBudget = width - prefixWidth - visibleWidth(gap) - tagWidth;

    if (titleBudget >= 4) {
      const fitted = visibleWidth(cleanTitle) > titleBudget
        ? truncateToWidth(cleanTitle, titleBudget, '…')
        : cleanTitle;
      return `${prefix}${styleTitle(fitted)}${gap}${actionTag}`;
    }

    if (osc8 && width >= prefixWidth + tagWidth) {
      const tightBudget = width - prefixWidth - 1 - tagWidth;
      if (tightBudget >= 2) {
        const fitted = visibleWidth(cleanTitle) > tightBudget
          ? truncateToWidth(cleanTitle, tightBudget, '…')
          : cleanTitle;
        return `${prefix}${styleTitle(fitted)} ${actionTag}`;
      }
      return `${prefix}${actionTag}`;
    }

    if (!osc8) {
      const bareUrl = theme.fg('dim', url);
      const bareUrlWidth = visibleWidth(bareUrl);
      if (width >= prefixWidth + bareUrlWidth) {
        const compactTitleBudget = width - prefixWidth - 1 - bareUrlWidth;
        if (compactTitleBudget >= 2) {
          const fitted = visibleWidth(cleanTitle) > compactTitleBudget
            ? truncateToWidth(cleanTitle, compactTitleBudget, '…')
            : cleanTitle;
          return `${prefix}${styleTitle(fitted)} ${bareUrl}`;
        }
        return `${prefix}${bareUrl}`;
      }
    }

    return truncateToWidth(`${prefix}${styleTitle(cleanTitle)}`, width, '…');
  }
}
