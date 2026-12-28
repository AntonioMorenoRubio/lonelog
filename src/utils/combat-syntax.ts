/**
 * Lonelog 1.7.0 Combat Add-on helpers.
 *
 * Combat encounters are delimited by [COMBAT] / [/COMBAT]. Inside an
 * encounter, Rd# markers track rounds and [F:], [PC:] and [N:] tags track
 * combatant state. Combatant values use the shared 1.7.0 tag engine so
 * HP adjustments, categories (pos:/zone:), conditions, replacements, counts
 * and multiline tags behave like every other persistent tag.
 */

import { applyTagOperations, parseTagForReading, TagOperation } from "./tag-syntax";

export type CombatantType = "pc" | "foe" | "ally";

export interface ParsedCombatant {
	name: string;
	type: CombatantType;
	stats: string[];
	line: number;
}

export interface ParsedCombatEncounter {
	id: string;
	startLine: number;
	endLine?: number;
	currentRound: number;
	combatants: Map<string, ParsedCombatant>;
	isClosed: boolean;
}

export interface CombatantTagReading {
	name: string;
	type: CombatantType;
	reference: boolean;
	operations: TagOperation[];
}

export interface CombatRoundReading {
	round: number;
	isRoster: boolean;
}

interface CombatScanState {
	raw: string;
	startLine: number;
}

function combatantTypeFromPrefix(prefix: string): CombatantType {
	const upper = prefix.toUpperCase();
	if (upper === "PC") return "pc";
	if (upper === "N") return "ally";
	return "foe";
}

function isCombatantTagStart(text: string): boolean {
	return /^\[(#?(?:PC|N|F)):/i.test(text);
}

/**
 * Parse a single [F:], [PC:] or [N:] tag using the canonical/legacy reader.
 * Returns null for malformed tags or tags that are not combatant tags.
 */
export function parseCombatantTag(rawTag: string): CombatantTagReading | null {
	try {
		const expression = parseTagForReading(rawTag);
		const type = expression.type.toUpperCase();
		if (type !== "PC" && type !== "N" && type !== "F") return null;
		if (!expression.name) return null;

		return {
			name: expression.name,
			type: combatantTypeFromPrefix(type),
			reference: expression.reference,
			operations: expression.operations,
		};
	} catch {
		return null;
	}
}

/**
 * Apply a combatant tag to its accumulated state. References never mutate.
 */
export function applyCombatantTag(
	existingStats: string[],
	reading: CombatantTagReading
): string[] {
	if (reading.reference) return existingStats;
	return applyTagOperations(existingStats, reading.operations);
}

export function isCombatStartLine(line: string): boolean {
	return /\[(?!\/)COMBAT\]/i.test(line);
}

export function isCombatEndLine(line: string): boolean {
	return /\[\/COMBAT\]/i.test(line);
}

/**
 * Read an Rd# marker. `Rd3 Roster:` is recognized as a roster line; its
 * combatant tags are processed as absolute/relative updates like any other
 * combatant tags.
 */
export function parseCombatRoundLine(line: string): CombatRoundReading | null {
	const match = /^\s*Rd(\d+)\b/i.exec(line);
	if (!match?.[1]) return null;

	const round = parseInt(match[1], 10);
	if (!Number.isFinite(round)) return null;

	return {
		round,
		isRoster: /\bRoster\s*:/i.test(line),
	};
}

/**
 * Scan the combatant tags that start on a line. Handles tags nested in
 * action/consequence lines and starts a multiline tag when the closing ]
 * is missing. Returns only completed tags; the caller feeds subsequent
 * lines through `scanNextCombatTagLine` until the tag closes.
 */
export function scanCombatTagLine(
	line: string,
	state: CombatScanState | null,
	lineIndex: number
): { tags: Array<{ raw: string; line: number }>; state: CombatScanState | null } {
	const tags: Array<{ raw: string; line: number }> = [];
	let textToScan = line;
	let scanLine = lineIndex;

	if (state) {
		const trimmed = line.trimStart();
		const isContinuation = trimmed.startsWith("|") || trimmed.startsWith("]");
		if (isContinuation) {
			const closingIndex = line.indexOf("]");
			if (closingIndex === -1) {
				return { tags, state: { raw: `${state.raw}\n${line}`, startLine: state.startLine } };
			}

			const completed = `${state.raw}\n${line.slice(0, closingIndex + 1)}`;
			tags.push({ raw: completed, line: state.startLine });
			textToScan = line.slice(closingIndex + 1);
		}
		state = null;
	}

	let position = 0;
	while (position < textToScan.length) {
		const bracketIndex = textToScan.indexOf("[", position);
		if (bracketIndex === -1) break;

		const remainder = textToScan.slice(bracketIndex);
		if (!isCombatantTagStart(remainder)) {
			position = bracketIndex + 1;
			continue;
		}

		const closingIndex = textToScan.indexOf("]", bracketIndex);
		if (closingIndex === -1) {
			state = { raw: remainder, startLine: scanLine };
			break;
		}

		tags.push({
			raw: textToScan.slice(bracketIndex, closingIndex + 1),
			line: scanLine,
		});
		position = closingIndex + 1;
	}

	return { tags, state };
}

/**
 * Parse all combat encounters in a document. Blocks are explicit, but for
 * legacy 1.6 compatibility an unclosed block is also closed by the next
 * heading, a new [COMBAT] marker or the end of the document.
 */
export function parseCombatContent(content: string): ParsedCombatEncounter[] {
	const lines = content.split("\n");
	const encounters: ParsedCombatEncounter[] = [];
	let currentEncounter: ParsedCombatEncounter | null = null;
	let multilineTag: CombatScanState | null = null;

	const closeCurrent = (endLine: number) => {
		if (!currentEncounter) return;
		currentEncounter.endLine = endLine;
		currentEncounter.isClosed = true;
		encounters.push(currentEncounter);
		currentEncounter = null;
		multilineTag = null;
	};

	const applyTags = (tags: Array<{ raw: string; line: number }>) => {
		if (!currentEncounter) return;

		for (const { raw, line } of tags) {
			const reading = parseCombatantTag(raw);
			if (!reading || reading.reference) continue;

			const existing = currentEncounter.combatants.get(reading.name);
			const nextStats = applyCombatantTag(existing?.stats ?? [], reading);
			currentEncounter.combatants.set(reading.name, {
				name: reading.name,
				type: reading.type,
				stats: nextStats,
				line,
			});
		}
	};

	lines.forEach((line, index) => {
		if (multilineTag) {
			const trimmed = line.trimStart();
			if (trimmed.startsWith("|") || trimmed.startsWith("]")) {
				const scan = scanCombatTagLine(line, multilineTag, index);
				applyTags(scan.tags);
				multilineTag = scan.state;
				return;
			}
			multilineTag = null;
		}

		if (isCombatStartLine(line)) {
			if (currentEncounter) {
				closeCurrent(index - 1);
			}

			currentEncounter = {
				id: `combat-${index}`,
				startLine: index,
				currentRound: 1,
				combatants: new Map<string, ParsedCombatant>(),
				isClosed: false,
			};
			return;
		}

		if (isCombatEndLine(line) && currentEncounter) {
			closeCurrent(index);
			return;
		}

		if (!currentEncounter) return;

		if (/^#{2,3}\s+/.test(line) && currentEncounter.startLine !== index) {
			closeCurrent(index - 1);
			return;
		}

		const round = parseCombatRoundLine(line);
		if (round) {
			currentEncounter.currentRound = round.round;
		}

		const scan = scanCombatTagLine(line, null, index);
		applyTags(scan.tags);
		multilineTag = scan.state;
	});

	if (currentEncounter) {
		encounters.push(currentEncounter);
	}

	return encounters;
}
