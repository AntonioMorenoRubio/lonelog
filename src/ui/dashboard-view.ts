/**
 * Lonelog Dashboard View
 * A unified, premium interface for managing all campaign elements in one place.
 */

import { ItemView, TFile, WorkspaceLeaf, debounce } from "obsidian";
import { NotationParser, ParsedElements, ParsedEntity, ParsedItem, partitionArchivedEntities } from "../utils/parser";
import { t } from "../i18n/i18n";
import LonelogPlugin from "../main";
import { getParserOptions, subscribeToSettingsChange } from "../settings";

export const DASHBOARD_VIEW_TYPE = "lonelog-dashboard";

export class DashboardView extends ItemView {
	private currentFile: TFile | null = null;
	private elements: ParsedElements | null = null;
	private plugin: LonelogPlugin;

	// Debounced refresh to save performance during rapid editing
	private debouncedRefresh = debounce(() => this.refresh(), 500, true);

	constructor(leaf: WorkspaceLeaf, plugin: LonelogPlugin) {
		super(leaf);
		this.plugin = plugin;
	}

	getViewType(): string {
		return DASHBOARD_VIEW_TYPE;
	}

	getDisplayText(): string {
		return t("views.dashboard-title");
	}

	getIcon(): string {
		return "layout-dashboard";
	}

	onOpen(): Promise<void> {
		this.contentEl.empty();
		this.contentEl.addClass("lonelog-dashboard-container");

		// Listen for active file changes
		this.registerEvent(
			this.app.workspace.on("active-leaf-change", () => {
				this.debouncedRefresh();
			})
		);

		// Listen for file modifications
		this.registerEvent(
			this.app.vault.on("modify", (file) => {
				if (file === this.currentFile) {
					this.debouncedRefresh();
				}
			})
		);

		subscribeToSettingsChange(this, this.plugin, () => {
			this.debouncedRefresh();
		});

		this.debouncedRefresh();
		return Promise.resolve();
	}

	async refresh(): Promise<void> {
		const container = this.contentEl;
		container.empty();

		const activeFile = this.app.workspace.getActiveFile();
		if (!activeFile) {
			container.createDiv({
				text: t("views.no-active-file"),
				cls: "lonelog-empty-state",
			});
			return;
		}

		this.currentFile = activeFile;
		const content = await this.app.vault.read(activeFile);
		this.elements = NotationParser.parse(content, getParserOptions(this.plugin.settings));

		// --- HEADER ---
		this.renderHeader(container, activeFile.basename);

		// --- MAIN GRID ---
		const grid = container.createDiv({ cls: "ll-dashboard-grid" });

		// Left Column: Timeline
		const leftCol = grid.createDiv({ cls: "ll-dashboard-col ll-timeline-col" });
		this.renderTimeline(leftCol);

		// Right Column: Elements & Progress
		const rightCol = grid.createDiv({ cls: "ll-dashboard-col ll-data-col" });
		
		// Progress Section
		this.renderProgress(rightCol);

		// Events Section
		this.renderEvents(rightCol);

		// Dungeon Section
		this.renderDungeon(rightCol);

		// Resources Section
		this.renderResources(rightCol);

		// Decks Section
		this.renderDecks(rightCol);
		
		// Entities Section (NPCs, Locations, Threads)
		this.renderEntities(rightCol);
	}

	private renderHeader(container: HTMLElement, filename: string): void {
		const header = container.createDiv({ cls: "ll-dashboard-header" });
		const titleRow = header.createDiv({ cls: "ll-header-title-row" });
		titleRow.createEl("h1", { text: filename });
		
		const stats = header.createDiv({ cls: "ll-header-stats" });
		
		const totalScenes = this.elements?.sessions.reduce((acc, s) => acc + s.scenes.length, 0) || 0;
		const activeNpcCount = this.elements
			? partitionArchivedEntities(this.elements.npcs).active.length
			: 0;
		
		this.createStatCard(stats, "Sessions", (this.elements?.sessions.length || 0).toString());
		this.createStatCard(stats, "Scenes", totalScenes.toString());
		this.createStatCard(stats, "NPCs", activeNpcCount.toString());
		this.createStatCard(stats, "Threads", (this.elements?.threads.size || 0).toString());
		this.createStatCard(stats, "Rooms", (this.elements?.rooms.size || 0).toString());
	}

	private createStatCard(container: HTMLElement, label: string, value: string): void {
		const card = container.createDiv({ cls: "ll-stat-card" });
		card.createSpan({ text: value, cls: "ll-stat-value" });
		card.createSpan({ text: label, cls: "ll-stat-label" });
	}

	private renderTimeline(container: HTMLElement): void {
		const section = container.createDiv({ cls: "ll-dashboard-section" });
		section.createEl("h2", { text: t("views.scene-nav-header") });

		if (!this.elements || this.elements.sessions.length === 0) {
			section.createDiv({ text: t("views.no-sessions"), cls: "ll-empty-hint" });
			return;
		}

		const timeline = section.createDiv({ cls: "ll-timeline-list" });
		
		this.elements.sessions.slice().reverse().forEach(session => {
			const sessionEl = timeline.createDiv({ cls: "ll-timeline-session" });
			const sHeader = sessionEl.createDiv({ cls: "ll-timeline-session-header" });
			const sessionLabel =
				this.plugin.settings.enableCustomSessionSceneRules &&
				session.title &&
				session.title !== session.date
					? session.title
					: `Session ${session.number}`;
			
			sHeader.createSpan({ text: sessionLabel, cls: "ll-session-num" });
			if (session.date) sHeader.createSpan({ text: session.date, cls: "ll-session-date" });
			
			sHeader.addEventListener("click", () => this.jumpToLine(session.line));

			const scenesList = sessionEl.createDiv({ cls: "ll-timeline-scenes" });
			session.scenes.forEach(scene => {
				const sceneEl = scenesList.createDiv({ cls: "ll-timeline-scene-item" });
				sceneEl.createSpan({ text: scene.number, cls: "ll-scene-num-badge" });
				sceneEl.createSpan({ text: scene.context, cls: "ll-scene-context-text" });
				if (scene.date) {
					sceneEl.createSpan({ text: scene.date, cls: "ll-scene-date" });
				}
				
				sceneEl.addEventListener("click", () => this.jumpToLine(scene.line));
			});
		});
	}

	private renderProgress(container: HTMLElement): void {
		const section = container.createDiv({ cls: "ll-dashboard-section" });
		section.createEl("h2", { text: t("views.progress-header") });

		if (!this.elements || this.elements.progress.length === 0) {
			section.createDiv({ text: t("views.no-progress"), cls: "ll-empty-hint" });
			return;
		}

		const grid = section.createDiv({ cls: "ll-progress-grid" });

		this.elements.progress.forEach(item => {
			const card = grid.createDiv({ cls: `ll-progress-card ll-type-${item.type}` });
			card.createDiv({ text: item.name, cls: "ll-progress-name" });
			
			if (item.max) {
				const barContainer = card.createDiv({ cls: "ll-progress-bar-container" });
				const percentage = Math.min(100, (item.current / item.max) * 100);
				barContainer.createDiv({ 
					cls: "ll-progress-bar-fill", 
					attr: { style: `width: ${percentage}%` } 
				});
				card.createDiv({ text: `${item.current} / ${item.max}`, cls: "ll-progress-value" });
			} else {
				card.createDiv({ text: item.current.toString(), cls: "ll-progress-value-large" });
			}
			
			card.addEventListener("click", () => this.jumpToLine(item.line));
		});
	}

	private renderEvents(container: HTMLElement): void {
		const section = container.createDiv({ cls: "ll-dashboard-section" });
		section.createEl("h2", { text: t("views.events-header") });

		if (!this.elements || this.elements.events.length === 0) {
			section.createDiv({ text: t("views.no-events"), cls: "ll-empty-hint" });
			return;
		}

		const list = section.createDiv({ cls: "ll-entity-list" });
		this.elements.events.forEach(event => {
			const item = list.createDiv({ cls: "ll-entity-item" });
			item.createSpan({ text: event.name, cls: "ll-entity-name" });
			if (event.sceneNumber) {
				item.createSpan({ text: event.sceneNumber, cls: "ll-thread-status" });
			}
			item.addEventListener("click", () => this.jumpToLine(event.line));
		});
	}

	private renderDungeon(container: HTMLElement): void {
		if (!this.plugin.settings.enableDungeonAddon) return;
		const section = container.createDiv({ cls: "ll-dashboard-section" });
		section.createEl("h2", { text: t("views.dungeon-header") });

		if (!this.elements || this.elements.rooms.size === 0) {
			section.createDiv({ text: t("views.no-rooms"), cls: "ll-empty-hint" });
			return;
		}

		const list = section.createDiv({ cls: "ll-entity-list" });
		
		this.elements.rooms.forEach(room => {
			const item = list.createDiv({ cls: "ll-entity-item" });
			const nameCol = item.createDiv({ cls: "ll-room-info" });
			nameCol.createSpan({ text: `R${room.id}`, cls: "ll-entity-name" });
			if (room.level) {
				nameCol.createSpan({
					text: `${t("views.room-level")} ${room.level}`,
					cls: "ll-room-desc"
				});
			}
			if (room.description) {
				nameCol.createSpan({ text: room.description, cls: "ll-room-desc" });
			}
			
			const statusTags = item.createDiv({ cls: "ll-room-statuses" });
			room.status.forEach(s => {
				statusTags.createSpan({ 
					text: s, 
					cls: `ll-room-status ll-status-${s.toLowerCase().replace(/\s+/g, "-")}` 
				});
			});
			
			if (room.exits.length > 0) {
				const exitsEl = item.createDiv({ cls: "ll-room-exits" });
				exitsEl.createSpan({ text: `${t("views.exits")}: `, cls: "ll-exits-label" });
				exitsEl.createSpan({ text: room.exits.join(", "), cls: "ll-exits-list" });
			}

			item.addEventListener("click", () => this.jumpToLine(room.lastMention));
		});
	}

	private renderResources(container: HTMLElement): void {
		if (!this.plugin.settings.enableResourceAddon) return;
		if (!this.elements) return;
		
		const hasWealth = this.elements.wealthByOwner.size > 0;
		const hasInv = this.elements.inventory.size > 0;
		
		if (!hasWealth && !hasInv) return;

		const section = container.createDiv({ cls: "ll-dashboard-section" });
		section.createEl("h2", { text: t("views.resources-header") });

		// Render Wealth — one card per owner
		if (hasWealth) {
			const wealthCards = section.createDiv({ cls: "ll-wealth-cards" });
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

		// Render Inventory
		if (hasInv) {
			const grid = section.createDiv({ cls: "ll-resource-grid" });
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

			const renderItemCard = (parent: HTMLElement, item: ParsedItem, isChild = false) => {
				const card = parent.createDiv({
					cls: isChild ? "ll-resource-card ll-resource-child" : "ll-resource-card",
				});
				const main = card.createDiv({ cls: "ll-resource-main" });
				const info = main.createDiv({ cls: "ll-resource-info" });
				info.createDiv({ text: item.name, cls: "ll-resource-name" });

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

				card.addEventListener("click", () => this.jumpToLine(item.lastMention));
			};

			standalone.forEach((item, name) => {
				if (containerNames.has(name)) return;
				renderItemCard(grid, item);
			});

			containerNames.forEach((name) => {
				const containerItem = legacyContainers.get(name) ?? standalone.get(name);
				const children = [
					...(legacyChildren.get(name) ?? []),
					...(whereGroups.get(name) ?? []),
				];
				const details = grid.createEl("details", {
					cls: "ll-slot-section ll-container-section",
					attr: { open: "" },
				});
				const summary = details.createEl("summary", { cls: "ll-slot-header" });
				const nameEl = summary.createSpan({ text: name, cls: "ll-slot-name" });
				if (containerItem) {
					nameEl.classList.add("is-clickable");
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
					children.forEach((child) => renderItemCard(details, child, true));
				}
			});
		}
	}

	private renderDecks(container: HTMLElement): void {
		if (!this.plugin.settings.enableCardAddon) return;
		if (!this.elements || this.elements.decks.size === 0) return;

		const section = container.createDiv({ cls: "ll-dashboard-section" });
		section.createEl("h2", { text: t("views.decks-header") });

		const list = section.createDiv({ cls: "ll-entity-list" });
		this.elements.decks.forEach(deck => {
			const item = list.createDiv({ cls: "ll-entity-item" });
			item.createSpan({ text: deck.name, cls: "ll-entity-name" });
			if (deck.count !== undefined) {
				item.createSpan({ text: `×${deck.count}`, cls: "ll-thread-status" });
			}
			if (deck.out.length > 0) {
				item.createDiv({
					text: `${t("views.deck-out")}: ${deck.out.join(", ")}`,
					cls: "ll-deck-out",
				});
			}
			item.addEventListener("click", () => this.jumpToLine(deck.lastMention));
		});
	}

	private renderEntities(container: HTMLElement): void {
		const section = container.createDiv({ cls: "ll-dashboard-section" });
		section.createEl("h2", { text: t("views.story-header") });

		const tabs = section.createDiv({ cls: "ll-entities-container" });
		
		// Threads
		if (this.elements?.threads.size) {
			const sub = tabs.createDiv({ cls: "ll-entity-group" });
			sub.createEl("h3", { text: t("views.threads") });
			const list = sub.createDiv({ cls: "ll-entity-list" });
			this.elements.threads.forEach(thread => {
				const item = list.createDiv({ cls: "ll-entity-item" });
				item.createSpan({ text: thread.name, cls: "ll-entity-name" });
				item.createSpan({ text: thread.state, cls: `ll-thread-status ll-status-${thread.state.toLowerCase()}` });
				item.addEventListener("click", () => this.jumpToLine(thread.lastMention));
			});
		}

		// NPCs
		if (this.elements?.npcs.size) {
			const { active, archived } = partitionArchivedEntities(this.elements.npcs);
			const hideArchived =
				this.plugin.settings.enableNpcArchiving &&
				this.plugin.settings.npcArchiveDisplayMode === "hide";
			const showArchived = archived.length > 0 && !hideArchived;

			if (active.length > 0 || showArchived) {
				const sub = tabs.createDiv({ cls: "ll-entity-group" });
				sub.createEl("h3", { text: t("views.npcs") });

				if (active.length > 0) {
					const list = sub.createDiv({ cls: "ll-entity-gallery" });
					active.forEach((npc) => this.renderNPCCard(list, npc));
				} else {
					sub.createDiv({ text: t("views.no-active-npcs"), cls: "ll-empty-hint" });
				}

				if (showArchived) {
					const details = sub.createEl("details", { cls: "ll-archived-details" });
					details.createEl("summary", {
						text: `${t("views.archived-npcs")} (${archived.length})`,
						cls: "ll-archived-summary",
					});
					const archivedList = details.createDiv({ cls: "ll-entity-gallery" });
					archived.forEach((npc) => this.renderNPCCard(archivedList, npc, true));
				}
			}
		}
	}

	private renderNPCCard(container: HTMLElement, npc: ParsedEntity, isArchived = false): void {
		const item = container.createDiv({
			cls: isArchived ? "ll-entity-card is-archived" : "ll-entity-card",
		});
		item.createDiv({ text: npc.name, cls: "ll-entity-name-bold" });
		const tags = item.createDiv({ cls: "ll-entity-tags" });
		npc.tags.forEach((tag) => tags.createSpan({ text: tag, cls: "ll-tag-badge" }));
		item.addEventListener("click", () => this.jumpToLine(npc.lastMention));
	}


	private jumpToLine(line: number): void {
		if (!this.currentFile) return;

		const leaf = this.app.workspace.getLeaf(false);
		void leaf.openFile(this.currentFile).then(() => {
			const editor = this.app.workspace.activeEditor?.editor;
			if (editor) {
				editor.setCursor({ line, ch: 0 });
				editor.scrollIntoView(
					{ from: { line, ch: 0 }, to: { line, ch: 0 } },
					true
				);
			}
		});
	}

	async onClose(): Promise<void> {
		// Cleanup if needed
	}
}
