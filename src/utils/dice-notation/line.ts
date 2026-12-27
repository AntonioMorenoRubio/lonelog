/**
 * Lonelog line parsing and formatting for the Dice Notation Add-on v1.1.0.
 */

import type { DiceFormatOptions, RollDisplayPart, RollGroupResult, RollResult } from "../dice-roller";
import type { DiceNotationOptions, DiceRandom } from "./types";
import { evaluateExpression } from "./evaluator";
import { parseDiceExpression } from "./parser";
import {
	findExpressionStart,
	nodeContainsDice,
	nodeIsSimple,
	stripContextBrackets,
	stripDescriptions,
	validateExpressionNode,
} from "./validation";

/**
 * Parse, validate and roll a single dice expression (with optional label,
 * context and descriptions). Returns null when the input is not a dice
 * expression instead of throwing, matching the existing DiceRoller contract.
 */
export function rollDiceExpression(
	input: string,
	random: DiceRandom = Math.random,
	options: DiceNotationOptions = {}
): RollResult | null {
	try {
		if (/^\s*-\s*\d*\s*d/i.test(input)) return null;
		if (options.simpleOnly && /[dD][fF]\.\d/.test(input)) return null;
		const cleaned = stripDescriptions(stripContextBrackets(input)).trim();
		if (!cleaned) return null;
		const start = findExpressionStart(cleaned);
		if (start < 0) return null;
		const expression = cleaned.slice(start).trim();
		if (!expression) return null;
		const parsed = parseDiceExpression(expression);
		if (!nodeContainsDice(parsed.root)) return null;
		validateExpressionNode(parsed.root);
		if (options.simpleOnly && !nodeIsSimple(parsed.root)) return null;
		const evaluated = evaluateExpression(parsed.root, { random });
		return {
			notation: input,
			total: evaluated.total,
			rolls: evaluated.rolls,
			modifier: evaluated.modifier,
			sides: evaluated.sides,
			parts: evaluated.parts,
			groups: evaluated.groups,
			hasComparePoint: evaluated.hasComparePoint,
			isPool: evaluated.isPool,
		};
	} catch {
		return null;
	}
}

/**
 * Validate a dice expression without consuming random values. Used by
 * highlighters to decide whether to show a roll button.
 */
export function isValidDiceExpression(
	input: string,
	options: DiceNotationOptions = {}
): boolean {
	try {
		if (/^\s*-\s*\d*\s*d/i.test(input)) return false;
		if (options.simpleOnly && /[dD][fF]\.\d/.test(input)) return false;
		const cleaned = stripDescriptions(stripContextBrackets(input)).trim();
		if (!cleaned) return false;
		const start = findExpressionStart(cleaned);
		if (start < 0) return false;
		const expression = cleaned.slice(start).trim();
		if (!expression) return false;
		const parsed = parseDiceExpression(expression);
		if (!nodeContainsDice(parsed.root)) return false;
		validateExpressionNode(parsed.root);
		if (options.simpleOnly && !nodeIsSimple(parsed.root)) return false;
		return true;
	} catch {
		return false;
	}
}

export function isValidSimpleDiceExpression(input: string): boolean {
	return isValidDiceExpression(input, { simpleOnly: true });
}

function formatParts(parts: RollDisplayPart[]): string {
	return `[${parts.map((part) => part.label).join(", ")}]`;
}

function formatGroups(groups: RollGroupResult[]): string {
	return `{[${groups.map((group) => group.parts.map((part) => part.label).join(", ")).join("], [")}]}`;
}

function formatResultDetails(result: RollResult): string {
	if (result.groups && result.groups.length > 0) {
		return formatGroups(result.groups);
	}
	if (result.parts && result.parts.length > 0) {
		return formatParts(result.parts);
	}
	if (result.rolls.length > 0) {
		const parts: RollDisplayPart[] = result.rolls.map((value) => ({
			value,
			label: result.sides === "f"
				? (value > 0 ? "+" : value < 0 ? "-" : "0")
				: String(value),
		}));
		return formatParts(parts);
	}
	return "";
}

function formatTotal(result: RollResult): string {
	return String(result.total);
}

interface ParsedLineSegment {
	prefix: string;
	expression: string;
	description: string;
	result?: string;
	target: string;
}

interface ParsedRollLine {
	prefix: string;
	segments: ParsedLineSegment[];
	outcome: string;
}

function findOutcomeIndex(line: string): number {
	let inBlock = false;
	for (let index = 0; index < line.length - 1; index++) {
		if (line.startsWith("/*", index)) {
			inBlock = true;
			index++;
			continue;
		}
		if (inBlock && line.startsWith("*/", index)) {
			inBlock = false;
			index++;
			continue;
		}
		if (!inBlock && line.startsWith("//", index)) {
			const newline = line.indexOf("\n", index);
			if (newline === -1) break;
			index = newline;
			continue;
		}
		if (!inBlock && line.startsWith("->", index)) return index;
	}
	return -1;
}

function splitTopLevelSegments(content: string): string[] {
	const segments: string[] = [];
	let current = "";
	let depth = 0;
	let inBracket = false;
	let inBlockComment = false;
	let inLineComment = false;

	for (let index = 0; index < content.length; index++) {
		const char = content[index] ?? "";
		const next = content[index + 1] ?? "";
		if (inBlockComment) {
			current += char;
			if (char === "*" && next === "/") {
				current += next;
				index++;
				inBlockComment = false;
			}
			continue;
		}
		if (inLineComment) {
			if (char === ",") {
				const rest = content.slice(index + 1).trimStart();
				if (/^(?:\{|\(|\d+\s*d|[dD](?:\d|%|[fF]))/i.test(rest)) {
					segments.push(current);
					current = "";
					inLineComment = false;
					continue;
				}
			}
			current += char;
			continue;
		}
		if (char === "/" && next === "*") {
			current += char + next;
			index++;
			inBlockComment = true;
			continue;
		}
		if (char === "/" && next === "/") {
			current += char + next;
			index++;
			inLineComment = true;
			continue;
		}
		if (inBracket) {
			current += char;
			if (char === "]") inBracket = false;
			continue;
		}
		if (char === "[") {
			inBracket = true;
			current += char;
			continue;
		}
		if (char === "{" || char === "(") depth++;
		if (char === "}" || char === ")") depth = Math.max(0, depth - 1);
		if (char === "," && depth === 0) {
			const rest = content.slice(index + 1).trimStart();
			if (/^(?:\{|\(|\d+\s*d|[dD](?:\d|%|[fF]))/i.test(rest)) {
				segments.push(current);
				current = "";
				continue;
			}
		}
		current += char;
	}
	segments.push(current);
	return segments;
}

function findResultSeparator(core: string): { index: number; length: number } | null {
	for (let index = 0; index < core.length; index++) {
		const char = core[index];
		if (char !== "=") continue;
		const prev = core[index - 1] ?? "";
		const next = core[index + 1] ?? "";
		if (prev === "<" || prev === ">" || prev === "!" || prev === "=") continue;
		if (next === "=") continue;
		return { index, length: 1 };
	}
	return null;
}

function parseSegment(segment: string): ParsedLineSegment {
	let description = "";
	let core = segment;
	const blockIndex = segment.indexOf("/*");
	const lineIndex = segment.indexOf("//");
	const descCandidates = [blockIndex, lineIndex].filter((value) => value >= 0);
	const descIndex = descCandidates.length > 0 ? Math.min(...descCandidates) : -1;
	if (descIndex >= 0) {
		core = segment.slice(0, descIndex);
		description = segment.slice(descIndex);
	}

	let result: string | undefined;
	let target = "";
	// Older plugin versions wrote detail results as "=dice  (High=...) (Low=...)".
	const legacyDetail = /^(.+?)(?:\[[^\]]*\])?=\s*[\d,]+\s+\([^)]*=[^)]*\)/i.exec(core);
	if (legacyDetail?.[1]) {
		core = legacyDetail[1].trimEnd();
	}
	const spacedResult = /\s+=\s*([-+]?\d+(?:\.\d+)?)/.exec(core);
	let expressionCore = core;
	if (spacedResult && spacedResult.index !== undefined) {
		expressionCore = core.slice(0, spacedResult.index);
		result = spacedResult[1];
		const afterResult = core.slice(spacedResult.index + spacedResult[0].length);
		const targetMatch = /^\s*(vs\b.*|[≥≤<>].*)$/i.exec(afterResult);
		if (targetMatch?.[1]) target = targetMatch[1].trim();
	} else {
		const separator = findResultSeparator(core);
		if (separator) {
			expressionCore = core.slice(0, separator.index);
			const afterSeparator = core.slice(separator.index + 1);
			const numberMatch = /^\s*([-+]?\d+(?:\.\d+)?)/.exec(afterSeparator);
			if (numberMatch?.[1]) {
				result = numberMatch[1];
				const afterResult = afterSeparator.slice(numberMatch[0].length);
				const targetMatch = /^\s*(vs\b.*|[≥≤<>].*)$/i.exec(afterResult);
				if (targetMatch?.[1]) target = targetMatch[1].trim();
			}
		}
	}

	expressionCore = expressionCore.replace(/\s*\[[^\]]*\]\s*$/, "");
	const bracketMatch = /\s*(\[[^\]]*\])\s*$/.exec(expressionCore);
	if (bracketMatch) {
		expressionCore = expressionCore.slice(0, bracketMatch.index);
	}

	const expressionStart = findExpressionStart(expressionCore);
	if (expressionStart < 0) {
		return { prefix: expressionCore, expression: "", description, result, target };
	}
	const prefix = expressionCore.slice(0, expressionStart);
	const expression = expressionCore.slice(expressionStart).trim();
	return { prefix, expression, description, result, target };
}

function parseRollLine(line: string): ParsedRollLine | null {
	let prefix = "";
	let content = line;
	const dMatch = /^\s*(d(?:\([^)]+\))?:|\?|tbl:|gen:)\s*/i.exec(line);
	if (dMatch?.[0]) {
		prefix = dMatch[0];
		content = line.slice(prefix.length);
	} else {
		const labelMatch = /^(\s*[^:([]+:\s*)/.exec(line);
		if (labelMatch?.[0]) {
			prefix = labelMatch[0];
			content = line.slice(prefix.length);
		}
	}

	const outcomeIndex = findOutcomeIndex(content);
	const outcome = outcomeIndex >= 0 ? content.slice(outcomeIndex) : "";
	const beforeOutcome = outcomeIndex >= 0 ? content.slice(0, outcomeIndex).trimEnd() : content;
	const segments = splitTopLevelSegments(beforeOutcome).map((segment, index) =>
		parseSegment(index === 0 ? segment : segment.trimStart())
	);
	if (segments.every((segment) => !segment.expression)) return null;
	return { prefix, segments, outcome };
}

export function extractDiceNotationFromLine(line: string): string | null {
	const parsed = parseRollLine(line);
	if (!parsed) {
		const direct = findExpressionStart(line);
		if (direct < 0) return null;
		const expression = line.slice(direct).trim();
		return expression.replace(/\s*\[[^\]]*\]\s*$/, "").trim() || null;
	}
	const expressions = parsed.segments.map((segment) => segment.expression).filter(Boolean);
	if (expressions.length === 0) return null;
	return expressions.join(", ");
}

export function formatDiceRollLine(
	line: string,
	result: RollResult | null,
	options: DiceFormatOptions & { tableOutcome?: string } = {}
): string {
	const parsed = parseRollLine(line);
	if (!parsed) return line;

	const detailMode = Boolean(options.detailMode);
	const roller = options.roller ?? ((notation: string) => rollDiceExpression(notation));
	const formattedSegments = parsed.segments.map((segment, index) => {
		const resultForSegment = parsed.segments.length === 1 && result
			? result
			: roller(segment.expression);
		if (!resultForSegment) {
			return `${segment.prefix}${segment.expression}${segment.description ? ` ${segment.description}` : ""}`;
		}
		const spacer = resultForSegment.hasComparePoint ? " " : "";
		const details = detailMode ? formatResultDetails(resultForSegment) : "";
		const target = segment.target ? ` ${segment.target}` : "";
		const description = segment.description ? ` ${segment.description}` : "";
		return `${segment.prefix}${segment.expression}${details}${spacer}=${formatTotal(resultForSegment)}${target}${description}`;
	});

	let finalLine = `${parsed.prefix}${formattedSegments.join(", ")}`;
	if (options.tableOutcome) {
		finalLine += ` -> ${options.tableOutcome}`;
	} else if (parsed.outcome) {
		finalLine += ` ${parsed.outcome}`;
	}
	return finalLine;
}
