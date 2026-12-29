jest.mock(
	"obsidian",
	() => ({
		EditorSuggest: class {
			app: unknown;
			constructor(app: unknown) {
				this.app = app;
			}
		},
		PluginSettingTab: class {},
		Setting: class {},
	}),
	{ virtual: true }
);

import type { Editor, EditorSuggestContext } from "obsidian";
import { LonelogAutoComplete } from "../src/utils/autocomplete";
import { NotationParser } from "../src/utils/parser";
import { DEFAULT_SETTINGS, type LonelogSettings } from "../src/settings";
import type LonelogPlugin from "../src/main";

function createEditor(content: string): Editor {
	const lines = content.split("\n");
	return {
		getValue: () => content,
		getLine: (line: number) => lines[line] ?? "",
	} as unknown as Editor;
}

function createPlugin(overrides: Partial<LonelogSettings> = {}): LonelogPlugin {
	return {
		settings: {
			...DEFAULT_SETTINGS,
			enableGlobalNotation: true,
			...overrides,
		},
	} as unknown as LonelogPlugin;
}

function getSuggestionResults(
	autoComplete: LonelogAutoComplete,
	content: string,
	line: number
) {
	const editor = createEditor(content);
	const lineText = editor.getLine(line);
	const mockFile = { path: "campaign.md" } as never;
	const trigger = autoComplete.onTrigger(
		{ line, ch: lineText.length },
		editor,
		mockFile
	);
	expect(trigger).not.toBeNull();
	if (!trigger) {
		throw new Error("Expected trigger info");
	}
	const context = {
		...trigger,
		editor,
		file: mockFile,
	} as EditorSuggestContext;
	return autoComplete.getSuggestions(context);
}

describe("LonelogAutoComplete combat foe isolation", () => {
	beforeEach(() => {
		NotationParser.clearCache();
	});

	const sampleCampaign = [
		"[COMBAT]",
		"[F:Goblin 1|HP 6|AC 12]",
		"[F:Goblin 1|HP 0|dead]",
		"[F:Orc 1|HP 12]",
		"[/COMBAT]",
		"",
		"### S2 *New Ambush*",
		"[COMBAT]",
		"[F:Goblin 1|HP 8]",
		"[F:Gob",
		"[/COMBAT]",
		"",
		"[F:Gob",
	].join("\n");

	test("includes foes from previous encounters when isolateCombatFoes is false", () => {
		const autoComplete = new LonelogAutoComplete(
			{} as never,
			createPlugin({ isolateCombatFoes: false })
		);

		const results = getSuggestionResults(autoComplete, sampleCampaign, 9);
		expect(Array.isArray(results)).toBe(true);
		const suggestions = results as Array<{ name: string; tags?: string[] }>;

		expect(suggestions).toHaveLength(1);
		expect(suggestions[0]?.name).toBe("Goblin 1");
		expect(suggestions[0]?.tags).toEqual(["HP 0", "AC 12", "dead"]);
	});

	test("restricts foe suggestions to the active combat block when isolateCombatFoes is true", () => {
		const autoComplete = new LonelogAutoComplete(
			{} as never,
			createPlugin({ isolateCombatFoes: true })
		);

		const results = getSuggestionResults(autoComplete, sampleCampaign, 9);
		expect(Array.isArray(results)).toBe(true);
		const suggestions = results as Array<{ name: string; tags?: string[] }>;

		expect(suggestions).toHaveLength(1);
		expect(suggestions[0]?.name).toBe("Goblin 1");
		expect(suggestions[0]?.tags).toEqual(["HP 8"]);
	});

	test("returns no foes inside a fresh empty combat block when isolateCombatFoes is true", () => {
		const freshCombat = [
			"[COMBAT]",
			"[F:Goblin 1|HP 0|dead]",
			"[/COMBAT]",
			"",
			"[COMBAT]",
			"[F:",
		].join("\n");

		const autoComplete = new LonelogAutoComplete(
			{} as never,
			createPlugin({ isolateCombatFoes: true })
		);

		const results = getSuggestionResults(autoComplete, freshCombat, 5);
		expect(results).toEqual([]);
	});

	test("returns no foes outside any combat block when isolateCombatFoes is true", () => {
		const autoComplete = new LonelogAutoComplete(
			{} as never,
			createPlugin({ isolateCombatFoes: true })
		);

		const results = getSuggestionResults(autoComplete, sampleCampaign, 12);
		expect(results).toEqual([]);
	});

	test("suggests canonical room tags and inserts only the room id", () => {
		const content = [
			"[R:3|status:cleared, looted|library|exits:N R2]",
			"",
			"[R:",
		].join("\n");
		const replaceRange = jest.fn();
		const setCursor = jest.fn();
		const editor = {
			getValue: () => content,
			getLine: (line: number) => content.split("\n")[line] ?? "",
			replaceRange,
			setCursor,
		} as unknown as Editor;
		const autoComplete = new LonelogAutoComplete(
			{} as never,
			createPlugin({ enableDungeonAddon: true })
		);
		const mockFile = { path: "campaign.md" } as never;
		const trigger = autoComplete.onTrigger({ line: 2, ch: 3 }, editor, mockFile);
		expect(trigger).not.toBeNull();
		if (!trigger) return;

		const context = { ...trigger, editor, file: mockFile } as EditorSuggestContext;
		const results = autoComplete.getSuggestions(context);
		expect(Array.isArray(results)).toBe(true);
		const suggestions = results as Array<{ name: string; type: string; displayText: string }>;
		expect(suggestions).toHaveLength(1);
		expect(suggestions[0]).toEqual(expect.objectContaining({
			name: "3",
			type: "room",
			displayText: "R3 (library) [cleared, looted]",
		}));

		(autoComplete as unknown as { context: EditorSuggestContext }).context = context;
		autoComplete.selectSuggestion(suggestions[0] as never, {} as never);
		expect(replaceRange).toHaveBeenCalledWith(
			"3]",
			{ line: 2, ch: 3 },
			{ line: 2, ch: 3 }
		);
		expect(setCursor).toHaveBeenCalledWith({ line: 2, ch: 4 });
	});

	test("does not duplicate the closing bracket when completing a room tag", () => {
		const content = [
			"[R:3|status:cleared, looted|library|exits:N R2]",
			"",
			"[R:]",
		].join("\n");
		const replaceRange = jest.fn();
		const setCursor = jest.fn();
		const editor = {
			getValue: () => content,
			getLine: (line: number) => content.split("\n")[line] ?? "",
			replaceRange,
			setCursor,
		} as unknown as Editor;
		const autoComplete = new LonelogAutoComplete(
			{} as never,
			createPlugin({ enableDungeonAddon: true })
		);
		const mockFile = { path: "campaign.md" } as never;
		const trigger = autoComplete.onTrigger({ line: 2, ch: 3 }, editor, mockFile);
		expect(trigger).not.toBeNull();
		if (!trigger) return;

		const context = { ...trigger, editor, file: mockFile } as EditorSuggestContext;
		const results = autoComplete.getSuggestions(context);
		const suggestions = results as Array<{ name: string; type: string }>;
		expect(suggestions).toHaveLength(1);

		(autoComplete as unknown as { context: EditorSuggestContext }).context = context;
		autoComplete.selectSuggestion(suggestions[0] as never, {} as never);
		expect(replaceRange).toHaveBeenCalledWith(
			"3",
			{ line: 2, ch: 3 },
			{ line: 2, ch: 3 }
		);
		expect(setCursor).toHaveBeenCalledWith({ line: 2, ch: 4 });
	});

	test("suggests deck tags with their current count", () => {
		const content = [
			"[Deck:Main|×51|out:Qs]",
			"[Deck:Fate|×22]",
			"[Deck:",
		].join("\n");
		const autoComplete = new LonelogAutoComplete(
			{} as never,
			createPlugin({ enableCardAddon: true })
		);
		const results = getSuggestionResults(autoComplete, content, 2);
		expect(Array.isArray(results)).toBe(true);
		const suggestions = results as Array<{ name: string; type: string; displayText: string }>;
		expect(suggestions).toHaveLength(2);
		expect(suggestions[0]).toMatchObject({
			name: "Fate",
			type: "deck",
			displayText: "Fate [×22]",
		});
		expect(suggestions[1]).toMatchObject({
			name: "Main",
			type: "deck",
			displayText: "Main [×51] (out: Qs)",
		});
	});

	test("suggests wargaming units, forces and scenarios", () => {
		const content = [
			"[Force:Reiklanders|leader:Captain Streng|units 3]",
			"[BATTLE]",
			"[Scenario:Raid on the Mill|goal:Hold|turns 7]",
			"[Unit:Rifles|×10|status:Steady]",
			"[Unit:",
		].join("\n");
		const unitAutocomplete = new LonelogAutoComplete(
			{} as never,
			createPlugin({ enableWargamingAddon: true })
		);
		const units = getSuggestionResults(unitAutocomplete, content, 4) as Array<{ name: string; type: string; displayText: string }>;
		expect(units).toHaveLength(1);
		expect(units[0]).toMatchObject({
			name: "Rifles",
			type: "unit",
			displayText: "Rifles [×10] (Steady)",
		});

		const forceContent = content.replace(/\[Unit:$/m, "[Force:");
		const forceAutocomplete = new LonelogAutoComplete(
			{} as never,
			createPlugin({ enableWargamingAddon: true })
		);
		const forces = getSuggestionResults(forceAutocomplete, forceContent, 4) as Array<{ name: string; type: string; displayText: string }>;
		expect(forces).toHaveLength(1);
		expect(forces[0]).toMatchObject({
			name: "Reiklanders",
			type: "force",
			displayText: "Reiklanders (units 3)",
		});

		const scenarioContent = content.replace(/\[Unit:$/m, "[Scenario:");
		const scenarioAutocomplete = new LonelogAutoComplete(
			{} as never,
			createPlugin({ enableWargamingAddon: true })
		);
		const scenarios = getSuggestionResults(scenarioAutocomplete, scenarioContent, 4) as Array<{ name: string; type: string; displayText: string }>;
		expect(scenarios).toHaveLength(1);
		expect(scenarios[0]).toMatchObject({
			name: "Raid on the Mill",
			type: "scenario",
			displayText: "Raid on the Mill [7]",
		});
	});

	test("renders room suggestions with prefix, description and statuses", () => {
		const content = [
			"[R:3|status:cleared, looted|library|exits:N R2]",
			"[R:",
		].join("\n");
		const autoComplete = new LonelogAutoComplete(
			{} as never,
			createPlugin({ enableDungeonAddon: true })
		);
		const results = getSuggestionResults(autoComplete, content, 1);
		expect(Array.isArray(results)).toBe(true);
		const suggestion = (results as Array<{ name: string; type: string; displayText: string }>)[0];
		expect(suggestion).toBeDefined();
		if (!suggestion) return;

		interface MockElement {
			cls?: string;
			text: string;
			children: MockElement[];
			setText: (value: string) => void;
			createDiv: (options?: { cls?: string }) => MockElement;
		}
		const createMockElement = (): MockElement => {
			const element: MockElement = {
				text: "",
				children: [],
				setText(value: string) {
					element.text = value;
				},
				createDiv(options?: { cls?: string }) {
					const child = createMockElement();
					child.cls = options?.cls;
					element.children.push(child);
					return child;
				},
			};
			return element;
		};

		const root = createMockElement();
		autoComplete.renderSuggestion(
			suggestion as never,
			root as unknown as HTMLElement
		);
		const container = root.children[0];
		expect(container?.cls).toBe("lonelog-suggestion");
		const nameEl = container?.children.find((child) => child.cls === "lonelog-suggestion-name");
		const typeEl = container?.children.find((child) => child.cls === "lonelog-suggestion-type");
		expect(nameEl?.text).toBe("R3 (library) [cleared, looted]");
		expect(typeEl?.text).toBe("ROOM");
	});

	test("excludes archived NPCs from autocomplete when enableNpcArchiving is true", () => {
		const npcCampaign = [
			"[N:Alden|retainer|dead]",
			"[N:Bram|retainer|alive]",
			"[N:Cora|merchant|retired]",
			"[N:",
		].join("\n");

		const archivedAutoComplete = new LonelogAutoComplete(
			{} as never,
			createPlugin({ enableNpcArchiving: true, npcArchiveTags: "dead, archived, retired" })
		);
		const archivedResults = getSuggestionResults(archivedAutoComplete, npcCampaign, 3);
		const archivedSuggestions = archivedResults as Array<{ name: string; archived?: boolean }>;
		expect(archivedSuggestions.map((item) => item.name)).toEqual(["Bram"]);

		const standardAutoComplete = new LonelogAutoComplete(
			{} as never,
			createPlugin({ enableNpcArchiving: false })
		);
		const standardResults = getSuggestionResults(standardAutoComplete, npcCampaign, 3);
		const standardSuggestions = standardResults as Array<{ name: string; archived?: boolean }>;
		expect(standardSuggestions.map((item) => item.name)).toEqual(["Alden", "Bram", "Cora"]);
	});
});
