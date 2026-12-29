/**
 * Lonelog Solo Wargaming View
 * Displays battles, turns, scenarios, forces and units from the active note.
 */

import { ItemView, WorkspaceLeaf, TFile } from "obsidian";
import {
	NotationParser,
	ParsedElements,
	ParsedBattle,
	ParsedCampaignBlock,
	ParsedForce,
	ParsedUnit,
} from "../utils/parser";
import { t } from "../i18n/i18n";
import { getParserOptions, subscribeToSettingsChange } from "../settings";
import type LonelogPlugin from "../main";

export const WARGAMING_VIEW_TYPE = "lonelog-wargaming-view";

export class WargamingView extends ItemView {
	private elements: ParsedElements | null = null;
	private currentFile: TFile | null = null;
	private plugin?: LonelogPlugin;
	private lastRefreshId: number = 0;

	constructor(leaf: WorkspaceLeaf, plugin?: LonelogPlugin) {
		super(leaf);
		this.plugin = plugin;
	}

	getViewType(): string {
		return WARGAMING_VIEW_TYPE;
	}

	getDisplayText(): string {
		return t("views.wargaming-title");
	}

	getIcon(): string {
		return "shield";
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
		header.createEl("h4", { text: t("views.wargaming-header") });

		if (!this.elements) {
			container.createDiv({ text: t("views.no-wargaming"), cls: "lonelog-empty-state" });
			return;
		}

		const { battles, campaigns, units, forces } = this.elements;
		const hasData = battles.length > 0 || campaigns.length > 0 || units.size > 0 || forces.size > 0;
		if (!hasData) {
			container.createDiv({ text: t("views.no-wargaming"), cls: "lonelog-empty-state" });
			return;
		}

		const list = container.createDiv({ cls: "lonelog-thread-list ll-wg-list" });

		battles.forEach((battle) => this.renderBattle(list, battle));
		campaigns.forEach((campaign) => this.renderCampaign(list, campaign));

		if (battles.length === 0 && campaigns.length === 0) {
			if (forces.size > 0) {
				this.renderForceList(list, t("views.forces-label"), Array.from(forces.values()));
			}
			if (units.size > 0) {
				this.renderUnitList(list, t("views.units-label"), Array.from(units.values()));
			}
		}
	}

	private renderBattle(container: HTMLElement, battle: ParsedBattle): void {
		const item = container.createDiv({ cls: "lonelog-thread-item ll-wg-block" });

		const nameRow = item.createDiv({ cls: "lonelog-thread-item-name-row" });
		const title = nameRow.createEl("button", {
			text: t("views.battle-label"),
			cls: "lonelog-thread-item-name",
		});
		title.addEventListener("click", () => this.jumpToLine(battle.startLine));

		nameRow.createSpan({
			text: this.formatTurn(battle),
			cls: "ll-wg-turn-badge",
		});

		if (battle.isClosed) {
			nameRow.createSpan({
				text: t("views.battle-finished"),
				cls: "ll-wg-status",
			});
		}

		if (battle.scenario) {
			const scenario = battle.scenario;
			const scenarioEl = item.createDiv({ cls: "ll-wg-scenario" });
			scenarioEl.createDiv({ text: scenario.name, cls: "ll-wg-scenario-name" });
			if (scenario.goal) {
				scenarioEl.createDiv({
					text: `${t("views.goal-label")}: ${scenario.goal}`,
					cls: "ll-wg-meta",
				});
			}
			if (scenario.turns) {
				scenarioEl.createDiv({
					text: `${t("views.turns-limit-label")}: ${scenario.turns}`,
					cls: "ll-wg-meta",
				});
			}
			scenario.rules.forEach((rule) => {
				scenarioEl.createDiv({
					text: `${t("views.rules-label")}: ${rule}`,
					cls: "ll-wg-meta",
				});
			});
		}

		if (battle.forces.size > 0) {
			this.renderForceList(item, t("views.forces-label"), Array.from(battle.forces.values()));
		}
		if (battle.units.size > 0) {
			this.renderUnitList(item, t("views.units-label"), Array.from(battle.units.values()));
		}
	}

	private renderCampaign(container: HTMLElement, campaign: ParsedCampaignBlock): void {
		const item = container.createDiv({ cls: "lonelog-thread-item ll-wg-block" });
		const nameRow = item.createDiv({ cls: "lonelog-thread-item-name-row" });
		const title = nameRow.createEl("button", {
			text: t("views.campaign-label"),
			cls: "lonelog-thread-item-name",
		});
		title.addEventListener("click", () => this.jumpToLine(campaign.startLine));

		if (campaign.forces.size > 0) {
			this.renderForceList(item, t("views.forces-label"), Array.from(campaign.forces.values()));
		}
		if (campaign.units.size > 0) {
			this.renderUnitList(item, t("views.units-label"), Array.from(campaign.units.values()));
		}
	}

	private renderForceList(container: HTMLElement, title: string, forces: ParsedForce[]): void {
		const section = container.createDiv({ cls: "ll-wg-section" });
		section.createEl("h5", { text: title });
		const list = section.createDiv({ cls: "ll-wg-cards" });

		forces.forEach((force) => {
			const card = list.createDiv({ cls: "ll-wg-card" });
			const nameRow = card.createDiv({ cls: "ll-wg-card-name-row" });
			const nameBtn = nameRow.createEl("button", {
				text: force.name,
				cls: "ll-wg-name",
			});
			nameBtn.addEventListener("click", () => this.jumpToLine(force.lastMention));
			if (force.strength) {
				nameRow.createSpan({ text: force.strength, cls: "ll-wg-chip" });
			}

			force.tags
				.filter((tag) => !/^leader:/i.test(tag) && !/^goal:/i.test(tag) && !/^status:/i.test(tag))
				.forEach((tag) => {
					// Strength is already shown on the name row.
					if (/^(?:units|mechs|figures|models)\b/i.test(tag)) return;
					card.createSpan({ text: tag, cls: "ll-wg-chip" });
				});

			if (force.leader) {
				card.createDiv({ text: `${t("views.leader-label")}: ${force.leader}`, cls: "ll-wg-meta" });
			}
			if (force.goal) {
				card.createDiv({ text: `${t("views.goal-label")}: ${force.goal}`, cls: "ll-wg-meta" });
			}
			if (force.status) {
				card.createDiv({ text: `${t("views.status-label")}: ${force.status}`, cls: "ll-wg-meta" });
			}
		});
	}

	private renderUnitList(container: HTMLElement, title: string, units: ParsedUnit[]): void {
		const section = container.createDiv({ cls: "ll-wg-section" });
		section.createEl("h5", { text: title });
		const list = section.createDiv({ cls: "ll-wg-cards" });

		units.forEach((unit) => {
			const card = list.createDiv({
				cls: unit.destroyed || unit.count === 0 ? "ll-wg-card is-out" : "ll-wg-card",
			});
			const nameRow = card.createDiv({ cls: "ll-wg-card-name-row" });
			const nameBtn = nameRow.createEl("button", {
				text: unit.name,
				cls: "ll-wg-name",
			});
			nameBtn.addEventListener("click", () => this.jumpToLine(unit.lastMention));

			if (unit.count !== undefined) {
				nameRow.createSpan({ text: `×${unit.count}`, cls: "ll-wg-chip ll-wg-count" });
			}

			const shownTags = unit.tags.filter((tag) => !/^(?:×|x)\d+$/i.test(tag));
			shownTags.forEach((tag) => {
				card.createSpan({ text: tag, cls: "ll-wg-chip" });
			});
		});
	}

	private formatTurn(battle: ParsedBattle): string {
		const range = battle.turnEnd !== undefined ? `${battle.currentTurn}-${battle.turnEnd}` : `${battle.currentTurn}`;
		const phase = battle.phase ? ` ${battle.phase}` : "";
		return `${t("views.turn-label")} Tn${range}${phase}`;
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
