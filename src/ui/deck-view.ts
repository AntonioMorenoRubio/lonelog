/**
 * Lonelog Deck View
 * A dedicated sidebar view for deck state and out-of-play cards.
 */

import { ItemView, WorkspaceLeaf, TFile } from "obsidian";
import { NotationParser, ParsedElements } from "../utils/parser";
import { describeCard } from "../utils/card-notation";
import { t } from "../i18n/i18n";
import { getParserOptions, subscribeToSettingsChange } from "../settings";
import type LonelogPlugin from "../main";

export const DECK_VIEW_TYPE = "lonelog-deck-view";

export class DeckView extends ItemView {
	private elements: ParsedElements | null = null;
	private currentFile: TFile | null = null;
	private plugin?: LonelogPlugin;
	private lastRefreshId: number = 0;

	constructor(leaf: WorkspaceLeaf, plugin?: LonelogPlugin) {
		super(leaf);
		this.plugin = plugin;
	}

	getViewType(): string {
		return DECK_VIEW_TYPE;
	}

	getDisplayText(): string {
		return t("views.decks-title");
	}

	getIcon(): string {
		return "layers";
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
		container.addClass("lonelog-thread-container");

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

		const header = container.createDiv({ cls: "lonelog-thread-header" });
		header.createEl("h4", { text: t("views.decks-header") });

		if (this.plugin && !this.plugin.settings.enableCardAddon) {
			container.createDiv({
				text: t("views.card-addon-disabled"),
				cls: "lonelog-empty-state",
			});
			return;
		}

		if (!this.elements || this.elements.decks.size === 0) {
			container.createDiv({
				text: t("views.no-decks"),
				cls: "lonelog-empty-state",
			});
			return;
		}

		const list = container.createDiv({ cls: "lonelog-thread-list ll-deck-list" });
		this.elements.decks.forEach((deck) => {
			const item = list.createDiv({ cls: "lonelog-thread-item ll-deck-view-item" });

			const nameRow = item.createDiv({ cls: "lonelog-thread-item-name-row" });
			const nameBtn = nameRow.createEl("button", {
				text: deck.name,
				cls: "lonelog-thread-item-name",
			});
			nameBtn.addEventListener("click", () => this.jumpToLine(deck.lastMention));

			const countEl = nameRow.createSpan({
				text: deck.count !== undefined ? `×${deck.count}` : "—",
				cls: "ll-deck-count-badge",
				attr: {
					title: deck.count !== undefined
						? `${t("views.deck-remaining")}: ${deck.count}`
						: t("views.deck-remaining"),
				},
			});
			countEl.addEventListener("click", () => this.jumpToLine(deck.lastMention));

			const outHeader = item.createDiv({ cls: "ll-deck-out-header" });
			outHeader.createSpan({
				text: `${t("views.deck-out")} (${deck.out.length})`,
				cls: "ll-deck-out-label",
			});

			if (deck.out.length === 0) {
				item.createDiv({
					text: t("views.deck-empty-out"),
					cls: "ll-deck-empty-out",
				});
				return;
			}

			const cardList = item.createDiv({ cls: "ll-deck-card-list" });
			deck.out.forEach((card) => {
				const name = describeCard(card);
				const chip = cardList.createDiv({
					cls: "ll-deck-card-chip",
					attr: { title: name ? `${card} — ${name}` : card },
				});
				chip.createSpan({ text: card, cls: "ll-deck-card-code" });
				if (name) {
					chip.createSpan({ text: name, cls: "ll-deck-card-name" });
				}
				chip.addEventListener("click", () => this.jumpToLine(deck.lastMention));
			});
		});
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
