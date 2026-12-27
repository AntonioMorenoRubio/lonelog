/**
 * Lonelog Resource Status View
 * A dedicated sidebar view for tracking items, supplies, and wealth.
 */

import { ItemView, WorkspaceLeaf, TFile } from "obsidian";
import { NotationParser, ParsedElements, ParsedItem } from "../utils/parser";
import { t } from "../i18n/i18n";
import { getParserOptions, subscribeToSettingsChange } from "../settings";
import type LonelogPlugin from "../main";

export const RESOURCE_VIEW_TYPE = "lonelog-resource-view";

export class ResourceStatusView extends ItemView {
	private elements: ParsedElements | null = null;
	private currentFile: TFile | null = null;
	private plugin?: LonelogPlugin;
	private lastRefreshId: number = 0;

	constructor(leaf: WorkspaceLeaf, plugin?: LonelogPlugin) {
		super(leaf);
		this.plugin = plugin;
	}

	getViewType(): string {
		return RESOURCE_VIEW_TYPE;
	}

	getDisplayText(): string {
		return t("views.resources-header");
	}

	getIcon(): string {
		return "coins";
	}

	async onOpen(): Promise<void> {
		this.registerEvent(this.app.workspace.on("active-leaf-change", () => void this.refresh()));
		this.registerEvent(this.app.vault.on("modify", (file) => {
			if (file === this.currentFile) void this.refresh();
		}));
		subscribeToSettingsChange(this, this.plugin, () => {
			void this.refresh();
		});

		await this.refresh();
	}

	async refresh(): Promise<void> {
		const refreshId = ++this.lastRefreshId;
		const container = this.contentEl;
		container.addClass("lonelog-dashboard-container");

		const activeFile = this.app.workspace.getActiveFile();
		if (!activeFile) {
			container.empty();
			container.createDiv({
				text: t("views.no-active-file"),
				cls: "lonelog-empty-state",
			});
			return;
		}

		this.currentFile = activeFile;
		const content = await this.app.vault.read(activeFile);
		if (refreshId !== this.lastRefreshId) return;

		container.empty();
		const options = this.plugin ? getParserOptions(this.plugin.settings) : undefined;
		this.elements = NotationParser.parse(content, options);

		const header = container.createDiv({ cls: "ll-dashboard-header", attr: { style: "padding: 0 10px;" } });
		header.createEl("h3", { text: t("views.resources-header") });

		if (!this.elements || (this.elements.inventory.size === 0 && this.elements.wealthByOwner.size === 0)) {
			container.createDiv({
				text: t("views.no-resources"),
				cls: "lonelog-empty-state",
			});
			return;
		}

		// Wealth Summary — one card per owner
		if (this.elements.wealthByOwner.size > 0) {
			const wealthCards = container.createDiv({ cls: "ll-wealth-cards", attr: { style: "padding: 0 10px;" } });
			this.elements.wealthByOwner.forEach((currencies, owner) => {
				const card = wealthCards.createDiv({ cls: "ll-wealth-card" });
				card.createDiv({ text: owner || t("views.wealth-unowned"), cls: "ll-wealth-owner" });
				const items = card.createDiv({ cls: "ll-wealth-items" });
				currencies.forEach((value, currency) => {
					const item = items.createDiv({ cls: "ll-wealth-item" });
					item.createSpan({ text: currency, cls: "ll-wealth-label" });
					item.createSpan({ text: value, cls: "ll-wealth-value" });
				});
			});
		}

		const grid = container.createDiv({ cls: "ll-resource-grid", attr: { style: "padding: 0 10px;" } });

		const legacyContainers = new Map<string, ParsedItem>();
		const legacyChildren = new Map<string, ParsedItem[]>();
		const whereGroups = new Map<string, ParsedItem[]>();
		const standalone = new Map<string, ParsedItem>();

		this.elements.inventory.forEach(item => {
			if (item.isContainer) {
				legacyContainers.set(item.name, item);
			} else if (item.slotParent) {
				const list = legacyChildren.get(item.slotParent) ?? [];
				list.push(item);
				legacyChildren.set(item.slotParent, list);
			} else if (item.where) {
				const list = whereGroups.get(item.where) ?? [];
				list.push(item);
				whereGroups.set(item.where, list);
			} else {
				standalone.set(item.name, item);
			}
		});

		const containerNames = new Set<string>([
			...legacyContainers.keys(),
			...whereGroups.keys(),
			...legacyChildren.keys(),
		]);

		standalone.forEach((item, name) => {
			if (containerNames.has(name)) return;
			this.renderItemCard(grid, item);
		});

		containerNames.forEach((name) => {
			const containerItem = legacyContainers.get(name) ?? standalone.get(name);
			const children = [
				...(legacyChildren.get(name) ?? []),
				...(whereGroups.get(name) ?? []),
			];
			this.renderContainer(grid, name, containerItem, children);
		});
	}

	private renderContainer(
		container: HTMLElement,
		name: string,
		containerItem: ParsedItem | undefined,
		children: ParsedItem[]
	): void {
		const details = container.createEl("details", {
			cls: "ll-slot-section ll-container-section",
			attr: { open: "" },
		});
		const summary = details.createEl("summary", { cls: "ll-slot-header" });
		const nameEl = summary.createSpan({ text: name, cls: "ll-slot-name" });
		if (containerItem) {
			nameEl.addClass("is-clickable");
			nameEl.addEventListener("click", (event) => {
				event.preventDefault();
				event.stopPropagation();
				this.jumpToLine(containerItem.lastMention);
			});
			if (containerItem.quantity) {
				const qtyEl = summary.createSpan({
					text: /^\d+$/.test(containerItem.quantity) ? `×${containerItem.quantity}` : containerItem.quantity,
					cls: "ll-resource-qty",
				});
				nameEl.after(qtyEl);
			}
		}

		if (children.length === 0) {
			const emptyLabel = containerItem?.slotState === "occupied"
				? t("views.slot-occupied")
				: containerItem?.slotState === "empty"
					? t("views.slot-empty")
					: "—";
			details.createDiv({ text: emptyLabel, cls: "ll-slot-empty" });
		} else {
			children.forEach((child) => this.renderItemCard(details, child, true));
		}
	}

	private renderItemCard(container: HTMLElement, item: ParsedItem, isChild = false): void {
		const card = container.createDiv({
			cls: isChild ? "ll-resource-card ll-resource-child" : "ll-resource-card"
		});
		const main = card.createDiv({ cls: "ll-resource-main" });
		const info = main.createDiv({ cls: "ll-resource-info" });
		const nameBtn = info.createDiv({ text: item.name, cls: "ll-resource-name" });
		nameBtn.addClass("is-clickable");
		nameBtn.addEventListener("click", () => this.jumpToLine(item.lastMention));
		const visibleProperties = item.properties.filter(
			(property) => !/^where\s*:/i.test(property.trim())
		);
		if (visibleProperties.length > 0) {
			const propsEl = info.createDiv({ cls: "ll-resource-props" });
			visibleProperties.forEach(p => propsEl.createSpan({ text: p }));
		}
		if (item.quantity) {
			const qtyEl = main.createDiv({ cls: "ll-resource-qty" });
			qtyEl.setText(/^\d+$/.test(item.quantity) ? `×${item.quantity}` : item.quantity);
		}
	}

	private jumpToLine(line: number): void {
		if (!this.currentFile) return;

		const leaf = this.app.workspace.getLeaf(false);
		void leaf.openFile(this.currentFile).then(() => {
			const editor = this.app.workspace.activeEditor?.editor;
			if (editor) {
				editor.setCursor({ line, ch: 0 });
				editor.scrollIntoView({ from: { line, ch: 0 }, to: { line, ch: 0 } }, true);
			}
		});
	}
}
