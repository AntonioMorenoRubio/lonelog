/**
 * Lonelog 1.7.0 Solo Wargaming Add-on v1.1.0 helpers.
 *
 * Persistent tags: [Unit:], [Force:], [Scenario:].
 * Structure: [BATTLE]/[/BATTLE], [CAMPAIGN]/[/CAMPAIGN], Tn# turn markers.
 * Everything is built on core symbols and the shared tag engine.
 */

import { applyTagOperations, parseTagForReading, TagOperation } from "./tag-syntax";

export interface ParsedUnit {
	name: string;
	count?: number;
	size?: string;
	tags: string[];
	armor?: string;
	heat?: string;
	position?: string;
	formation?: string;
	status?: string;
	destroyed?: boolean;
	mentions: number[];
	firstMention: number;
	lastMention: number;
}

export interface ParsedForce {
	name: string;
	leader?: string;
	strength?: string;
	goal?: string;
	status?: string;
	tags: string[];
	mentions: number[];
	firstMention: number;
	lastMention: number;
}

export interface ParsedScenario {
	name: string;
	goal?: string;
	turns?: string;
	rules: string[];
	tags: string[];
	line: number;
}

export interface ParsedBattle {
	id: string;
	startLine: number;
	endLine?: number;
	currentTurn: number;
	turnEnd?: number;
	phase?: string;
	scenario?: ParsedScenario;
	forces: Map<string, ParsedForce>;
	units: Map<string, ParsedUnit>;
	isClosed: boolean;
}

export interface ParsedCampaignBlock {
	id: string;
	startLine: number;
	endLine?: number;
	forces: Map<string, ParsedForce>;
	units: Map<string, ParsedUnit>;
	isClosed: boolean;
}

export interface ParsedWargamingDocument {
	units: Map<string, ParsedUnit>;
	forces: Map<string, ParsedForce>;
	battles: ParsedBattle[];
	campaigns: ParsedCampaignBlock[];
}

export type WargamingTagKind = "Unit" | "Force" | "Scenario";

interface WargamingTagReading {
	kind: WargamingTagKind;
	name: string;
	reference: boolean;
	fields: string[];
}

interface WargamingTagScanState {
	raw: string;
	startLine: number;
}

interface TurnMarker {
	turn: number;
	endTurn?: number;
	phase?: string;
}

const WARGAMING_TAG_RE = /^\[(#?)(Unit|Force|Scenario):([\s\S]*)\]$/i;

function collapseWhitespace(value: string): string {
	return value.replace(/\s+/g, " ").trim();
}

export function isBattleStartLine(line: string): boolean {
	return /\[(?!\/)BATTLE\]/i.test(line);
}

export function isBattleEndLine(line: string): boolean {
	return /\[\/BATTLE\]/i.test(line);
}

export function isCampaignStartLine(line: string): boolean {
	return /\[(?!\/)CAMPAIGN\]/i.test(line);
}

export function isCampaignEndLine(line: string): boolean {
	return /\[\/CAMPAIGN\]/i.test(line);
}

export function parseTurnMarker(line: string): TurnMarker | null {
	const match = /^\s*Tn(\d+)(?:\s*[-–]\s*(\d+))?\b(?:\s+([A-Za-z][\w-]*)\s*:)?/i.exec(line);
	if (!match?.[1]) return null;

	const turn = parseInt(match[1], 10);
	if (!Number.isFinite(turn)) return null;

	const endTurn = match[2] !== undefined ? parseInt(match[2], 10) : undefined;
	return {
		turn,
		...(endTurn !== undefined && Number.isFinite(endTurn) ? { endTurn } : {}),
		...(match[3] ? { phase: match[3] } : {}),
	};
}

function parseRawWargamingTag(rawTag: string): WargamingTagReading | null {
	const match = WARGAMING_TAG_RE.exec(rawTag.trim());
	if (!match) return null;

	const kindRaw = match[2]?.toLowerCase();
	const kind: WargamingTagKind | null =
		kindRaw === "unit" ? "Unit"
			: kindRaw === "force" ? "Force"
				: kindRaw === "scenario" ? "Scenario"
					: null;
	if (!kind) return null;

	const payload = match[3] ?? "";
	const firstPipe = payload.indexOf("|");
	const name = collapseWhitespace(firstPipe === -1 ? payload : payload.slice(0, firstPipe));
	if (!name) return null;

	const fields = firstPipe === -1
		? []
		: payload
			.slice(firstPipe + 1)
			.split("|")
			.map(collapseWhitespace)
			.filter(Boolean);

	return {
		kind,
		name,
		reference: match[1] === "#",
		fields,
	};
}

function normalizeArmorField(field: string): string {
	if (!/^armor\b/i.test(field)) return field;

	const body = field.replace(/^armor\b\s*/i, "").trim();
	if (!/[>→]|->/.test(body)) return field;

	const normalizedSegments = body
		.replace(/→/g, ">")
		.replace(/->/g, ">")
		.split("/")
		.map((segment) => {
			const value = segment.trim();
			const locationTransition = /^([A-Za-z]+)\s*\d+\s*>\s*(\d+)$/.exec(value);
			if (locationTransition?.[1] && locationTransition[2]) {
				return `${locationTransition[1]}${locationTransition[2]}`;
			}
			const scalarTransition = /^\d+\s*>\s*(\d+)$/.exec(value);
			if (scalarTransition?.[1]) {
				return scalarTransition[1];
			}
			return value;
		});

	return `Armor ${normalizedSegments.join("/")}`;
}

function normalizeCategoryTransitionField(field: string): string {
	const match = /^([A-Za-z][\w-]*):\s*([^>→]+?)\s*(?:->|→|>)\s*(.+)$/.exec(field);
	if (!match?.[1] || !match[3]) return field;

	const category = match[1];
	if (!/^(?:size|pos|status|formation|damage|pilot|leader|goal)$/i.test(category)) {
		return field;
	}
	return `${category}:${match[3].trim()}`;
}

function normalizeUnitField(field: string): string {
	return normalizeCategoryTransitionField(normalizeArmorField(field));
}

function parseWargamingOperations(
	kind: WargamingTagKind,
	name: string,
	fields: string[]
): TagOperation[] {
	const normalizedFields = kind === "Unit"
		? fields.map(normalizeUnitField)
		: fields;
	const raw = `[${kind}:${name}${normalizedFields.length > 0 ? `|${normalizedFields.join("|")}` : ""}]`;
	try {
		return parseTagForReading(raw).operations;
	} catch {
		return [];
	}
}

function dedupeArmorTags(tags: string[]): string[] {
	const armorIndices: number[] = [];
	tags.forEach((tag, index) => {
		if (/^armor\b/i.test(tag.trim())) armorIndices.push(index);
	});
	if (armorIndices.length <= 1) return tags;

	const latestIndex = armorIndices[armorIndices.length - 1];
	const latest = latestIndex !== undefined ? tags[latestIndex] : undefined;
	if (!latest) return tags;

	return tags.filter((_, index) => !armorIndices.includes(index) || index === latestIndex);
}

function applyUnitOperations(existingTags: string[], operations: TagOperation[]): string[] {
	const nextTags = applyTagOperations(existingTags, operations);
	return dedupeArmorTags(nextTags);
}

function deriveUnitFields(tags: string[]): Pick<
	ParsedUnit,
	"count" | "size" | "armor" | "heat" | "position" | "formation" | "status" | "destroyed"
> {
	let count: number | undefined;
	let size: string | undefined;
	let armor: string | undefined;
	let heat: string | undefined;
	let position: string | undefined;
	let formation: string | undefined;
	let status: string | undefined;
	let destroyed = false;

	for (const tag of tags) {
		const trimmed = tag.trim();
		const countMatch = /^(?:×|x)([+-]?\d+)$/i.exec(trimmed);
		if (countMatch?.[1] !== undefined) {
			count = Math.max(0, parseInt(countMatch[1], 10));
			continue;
		}
		if (/^size:/i.test(trimmed)) {
			size = trimmed.slice(trimmed.indexOf(":") + 1).trim();
			continue;
		}
		if (/^armor\b/i.test(trimmed)) {
			armor = trimmed;
			continue;
		}
		if (/^heat\b/i.test(trimmed)) {
			heat = trimmed;
			continue;
		}
		if (/^pos:/i.test(trimmed)) {
			position = trimmed.slice(trimmed.indexOf(":") + 1).trim();
			continue;
		}
		if (/^formation:/i.test(trimmed)) {
			formation = trimmed.slice(trimmed.indexOf(":") + 1).trim();
			continue;
		}
		if (/^status:/i.test(trimmed)) {
			status = trimmed.slice(trimmed.indexOf(":") + 1).trim();
			continue;
		}
		if (/\b(?:destroyed|routed)\b/i.test(trimmed)) {
			destroyed = true;
		}
	}

	return {
		...(count !== undefined ? { count } : {}),
		...(size !== undefined ? { size } : {}),
		...(armor !== undefined ? { armor } : {}),
		...(heat !== undefined ? { heat } : {}),
		...(position !== undefined ? { position } : {}),
		...(formation !== undefined ? { formation } : {}),
		...(status !== undefined ? { status } : {}),
		...(destroyed ? { destroyed: true } : {}),
	};
}

function deriveForceFields(tags: string[]): Pick<ParsedForce, "leader" | "strength" | "goal" | "status"> {
	let leader: string | undefined;
	let strength: string | undefined;
	let goal: string | undefined;
	let status: string | undefined;

	for (const tag of tags) {
		const trimmed = tag.trim();
		if (/^leader:/i.test(trimmed)) {
			leader = trimmed.slice(trimmed.indexOf(":") + 1).trim();
		} else if (/^goal:/i.test(trimmed)) {
			goal = trimmed.slice(trimmed.indexOf(":") + 1).trim();
		} else if (/^status:/i.test(trimmed)) {
			status = trimmed.slice(trimmed.indexOf(":") + 1).trim();
		} else if (/^(?:units|mechs|figures|models)\b/i.test(trimmed)) {
			strength = trimmed;
		}
	}

	return {
		...(leader !== undefined ? { leader } : {}),
		...(strength !== undefined ? { strength } : {}),
		...(goal !== undefined ? { goal } : {}),
		...(status !== undefined ? { status } : {}),
	};
}

function upsertUnit(
	map: Map<string, ParsedUnit>,
	reading: WargamingTagReading,
	line: number
): void {
	const existing = map.get(reading.name);
	const operations = parseWargamingOperations("Unit", reading.name, reading.fields);
	const tags = applyUnitOperations(existing?.tags ?? [], operations);
	const derived = deriveUnitFields(tags);

	map.set(reading.name, {
		name: reading.name,
		tags,
		...derived,
		mentions: existing ? [...existing.mentions, line] : [line],
		firstMention: existing?.firstMention ?? line,
		lastMention: line,
	});
}

function upsertForce(
	map: Map<string, ParsedForce>,
	reading: WargamingTagReading,
	line: number
): void {
	const existing = map.get(reading.name);
	const operations = parseWargamingOperations("Force", reading.name, reading.fields);
	const tags = applyTagOperations(existing?.tags ?? [], operations);
	const derived = deriveForceFields(tags);

	map.set(reading.name, {
		name: reading.name,
		tags,
		...derived,
		mentions: existing ? [...existing.mentions, line] : [line],
		firstMention: existing?.firstMention ?? line,
		lastMention: line,
	});
}

function parseScenario(reading: WargamingTagReading, line: number): ParsedScenario {
	let goal: string | undefined;
	let turns: string | undefined;
	const rules: string[] = [];

	for (const field of reading.fields) {
		const goalMatch = /^goal:(.*)$/i.exec(field);
		if (goalMatch?.[1]) {
			goal = goalMatch[1].trim();
			continue;
		}
		const turnsMatch = /^turns\s+(.+)$/i.exec(field);
		if (turnsMatch?.[1]) {
			turns = turnsMatch[1].trim();
			continue;
		}
		const ruleMatch = /^rule:(.*)$/i.exec(field);
		if (ruleMatch?.[1]) {
			const rule = ruleMatch[1].trim();
			if (rule) rules.push(rule);
		}
	}

	return {
		name: reading.name,
		...(goal !== undefined ? { goal } : {}),
		...(turns !== undefined ? { turns } : {}),
		rules,
		tags: reading.fields,
		line,
	};
}

function scanWargamingTagLine(
	lineText: string,
	state: WargamingTagScanState | null,
	lineIndex: number
): { tags: Array<{ raw: string; line: number }>; state: WargamingTagScanState | null } {
	const tags: Array<{ raw: string; line: number }> = [];
	let textToScan = lineText;
	let currentState = state;

	if (currentState) {
		const closingIndex = textToScan.indexOf("]");
		if (closingIndex === -1) {
			return {
				tags,
				state: { raw: `${currentState.raw}\n${lineText}`, startLine: currentState.startLine },
			};
		}

		tags.push({
			raw: `${currentState.raw}\n${textToScan.slice(0, closingIndex + 1)}`,
			line: currentState.startLine,
		});
		textToScan = textToScan.slice(closingIndex + 1);
		currentState = null;
	}

	let position = 0;
	while (position < textToScan.length) {
		const bracketIndex = textToScan.indexOf("[", position);
		if (bracketIndex === -1) break;

		const remainder = textToScan.slice(bracketIndex);
		if (!/^\[#?(?:Unit|Force|Scenario):/i.test(remainder)) {
			position = bracketIndex + 1;
			continue;
		}

		const closingIndex = textToScan.indexOf("]", bracketIndex);
		if (closingIndex === -1) {
			currentState = { raw: remainder, startLine: lineIndex };
			break;
		}

		tags.push({
			raw: textToScan.slice(bracketIndex, closingIndex + 1),
			line: lineIndex,
		});
		position = closingIndex + 1;
	}

	return { tags, state: currentState };
}

export function parseWargamingContent(content: string): ParsedWargamingDocument {
	const lines = content.split("\n");
	const units = new Map<string, ParsedUnit>();
	const forces = new Map<string, ParsedForce>();
	const battles: ParsedBattle[] = [];
	const campaigns: ParsedCampaignBlock[] = [];

	let currentBattle: ParsedBattle | null = null;
	let currentCampaign: ParsedCampaignBlock | null = null;
	let tagState: WargamingTagScanState | null = null;

	const closeBattle = (endLine: number) => {
		if (!currentBattle) return;
		currentBattle.endLine = endLine;
		currentBattle.isClosed = true;
		battles.push(currentBattle);
		currentBattle = null;
	};

	const closeCampaign = (endLine: number) => {
		if (!currentCampaign) return;
		currentCampaign.endLine = endLine;
		currentCampaign.isClosed = true;
		campaigns.push(currentCampaign);
		currentCampaign = null;
	};

	const processTags = (tags: Array<{ raw: string; line: number }>) => {
		for (const { raw, line } of tags) {
			const reading = parseRawWargamingTag(raw);
			if (!reading || reading.reference) continue;

			if (reading.kind === "Scenario") {
				if (currentBattle) {
					currentBattle.scenario = parseScenario(reading, line);
				}
				continue;
			}

			if (reading.kind === "Force") {
				upsertForce(forces, reading, line);
				if (currentBattle) upsertForce(currentBattle.forces, reading, line);
				if (currentCampaign) upsertForce(currentCampaign.forces, reading, line);
				continue;
			}

			upsertUnit(units, reading, line);
			if (currentBattle) upsertUnit(currentBattle.units, reading, line);
			if (currentCampaign) upsertUnit(currentCampaign.units, reading, line);
		}
	};

	lines.forEach((line, index) => {
		if (tagState) {
			const scan = scanWargamingTagLine(line, tagState, index);
			processTags(scan.tags);
			tagState = scan.state;
			return;
		}

		if (currentBattle && /^#{2,3}\s+/.test(line)) {
			closeBattle(index - 1);
		}

		if (isBattleStartLine(line)) {
			if (currentBattle) closeBattle(index - 1);
			currentBattle = {
				id: `battle-${index}`,
				startLine: index,
				currentTurn: 1,
				forces: new Map<string, ParsedForce>(),
				units: new Map<string, ParsedUnit>(),
				isClosed: false,
			};
		}

		if (isBattleEndLine(line) && currentBattle) {
			closeBattle(index);
		}

		if (isCampaignStartLine(line)) {
			if (currentCampaign) closeCampaign(index - 1);
			currentCampaign = {
				id: `campaign-${index}`,
				startLine: index,
				forces: new Map<string, ParsedForce>(),
				units: new Map<string, ParsedUnit>(),
				isClosed: false,
			};
		}

		if (isCampaignEndLine(line) && currentCampaign) {
			closeCampaign(index);
		}

		if (currentBattle) {
			const turn = parseTurnMarker(line);
			if (turn) {
				currentBattle.currentTurn = turn.turn;
				if (turn.endTurn !== undefined) {
					currentBattle.turnEnd = turn.endTurn;
				} else {
					delete currentBattle.turnEnd;
				}
				if (turn.phase) {
					currentBattle.phase = turn.phase;
				} else {
					delete currentBattle.phase;
				}
			}
		}

		const scan = scanWargamingTagLine(line, null, index);
		processTags(scan.tags);
		tagState = scan.state;
	});

	if (currentBattle) {
		battles.push(currentBattle);
	}
	if (currentCampaign) {
		campaigns.push(currentCampaign);
	}

	return { units, forces, battles, campaigns };
}
