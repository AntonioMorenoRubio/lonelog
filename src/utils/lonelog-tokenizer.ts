/**
 * Provides unified token detection logic for Lonelog notation.
 * Both rendering modes use this same tokenizer to ensure consistent highlighting.
 */

import {
	parseSceneHeaderLine,
	parseSessionHeaderLine,
	type ParserOptions,
} from "./parser";
import { findCardIdentitySpans } from "./card-notation";

// ---------------------------------------------------------------------------
// Token types and patterns
// ---------------------------------------------------------------------------

export type TokenType =
	| "action"      // @ at line start
	| "world-event" // ! at line start
	| "question"    // ? at line start
	| "dice"        // d: at line start
	| "consequence" // => at line start
	| "result"      // -> anywhere
	| "tag"         // [N:...] etc.
	| "table"       // tbl: at line start
	| "generator"   // gen: at line start
	| "meta"        // (note: at line start
	| "dialogue"    // Speaker: "..." at line start
	| "scene"       // S1, T1-S1, ### S1 etc.
	| "header"      // === Session === etc.
	| "narrative"   // \--- or ---\ at line start
	| "round"       // Rd# at line start
	| "turn"        // Tn# at line start
	| "combat-block" // [COMBAT] at line start
	| "battle-block" // [BATTLE] at line start
	| "campaign-block" // [CAMPAIGN] at line start
	| "dungeon-block" // [DUNGEON STATUS] at line start
	| "foe"         // [F:...] tag
	| "unit"        // [Unit:...] tag
	| "force"       // [Force:...] tag
	| "scenario"    // [Scenario:...] tag
	| "room"        // [R:...] tag
	| "resources-block" // [RESOURCES] at line start
	| "inventory"   // [Inv:...] tag
	| "wealth"      // [Wealth:...] tag
	| "deck"        // [Deck:...] tag
	| "card"        // card identity after = (Qs, M16r, ACu)
	| "text";       // plain text

export interface Token {
	type: TokenType;
	start: number;  // relative to line start
	end: number;    // relative to line start
	text: string;
}

interface InlineTokenMatch {
	start: number;
	end: number;
	type: TokenType;
}

interface MultilineTagState {
	type: TokenType;
}

/** Line-start token patterns (checked in order) */
const LINE_START_PATTERNS: Array<{ pattern: RegExp; type: Exclude<TokenType, "result" | "tag" | "text"> }> = [
	{ pattern: /^@(?:\([^)]+\))?/, type: "action" },
	{ pattern: /^!/, type: "world-event" },
	{ pattern: /^\?/, type: "question" },
	{ pattern: /^d(?:\([^)]+\))?:/, type: "dice" },
	{ pattern: /^=>/, type: "consequence" },
	{ pattern: /^tbl:/i, type: "table" },
	{ pattern: /^gen:/i, type: "generator" },
	{ pattern: /^\(/, type: "meta" },
	{ pattern: /^(\\---?|---\\|-{3,})/, type: "narrative" },
	{ pattern: /^(?:###\s*(?:Scene|Escena)\b|(?:###\s*)?T?\d*-?S\d+(?:\.\d+|[a-z])?\b)/i, type: "scene" },
	{ pattern: /^(?:={3,}.+?={3,}|##\s+Sesi[óo]n\b|##\s+Session\b)/i, type: "header" },
	{ pattern: /^Rd\d+\b/i, type: "round" },
	{ pattern: /^Tn\d+(?:-\d+)?\b(?:\s+[A-Za-z]+:)?/i, type: "turn" },
	{ pattern: /^\[\/?COMBAT\]/i, type: "combat-block" },
	{ pattern: /^\[\/?BATTLE\]/i, type: "battle-block" },
	{ pattern: /^\[\/?CAMPAIGN\]/i, type: "campaign-block" },
	{ pattern: /^\[\/?DUNGEON STATUS\]/i, type: "dungeon-block" },
	{ pattern: /^\[\/?RESOURCES\]/i, type: "resources-block" },
	{ pattern: /^(?:PC|N|[^:]+?)\s?(?:\([^)]+\))?:\s*".*?"/i, type: "dialogue" },
];

/** Result arrow pattern */
const RESULT_ARROW_RE = /->/g;

/** Bracket tag pattern — supports multi-line and inline update suffix like [Clock:Name 0/6 ->2/6] or [Track:Name 1.5/10] */
const BRACKET_TAG_RE = /\[(?:#?(?:N|L|PC|Thread|E|Clock|Track|Timer|F|R|Inv|Wealth|Deck|Unit|Force|Scenario|Party|Faction|Goal|Quest|Loot|Advance|OOC)):[^\]]*(?:->\s*[\d./]+)?\]/g;
const MULTILINE_TAG_START_RE = /\[(#?(?:N|L|PC|Thread|E|Clock|Track|Timer|F|R|Inv|Wealth|Deck|Unit|Force|Scenario|Party|Faction|Goal|Quest|Loot|Advance|OOC)):/i;

function getTagTokenType(tagText: string): TokenType {
	if (tagText.startsWith("[F:") || tagText.startsWith("[#F:")) return "foe";
	if (tagText.startsWith("[R:") || tagText.startsWith("[#R:")) return "room";
	if (tagText.startsWith("[Inv:") || tagText.startsWith("[#Inv:")) return "inventory";
	if (tagText.startsWith("[Wealth:") || tagText.startsWith("[#Wealth:")) return "wealth";
	if (tagText.startsWith("[Deck:") || tagText.startsWith("[#Deck:")) return "deck";
	if (/^\[#?Unit:/i.test(tagText)) return "unit";
	if (/^\[#?Force:/i.test(tagText)) return "force";
	if (/^\[#?Scenario:/i.test(tagText)) return "scenario";
	return "tag";
}

const COMBAT_BLOCK_RE = /\[\/?(?:COMBAT|BATTLE|CAMPAIGN)\]/gi;

function buildInlineTagTokens(lineText: string): InlineTokenMatch[] {
	const inlineTokens: InlineTokenMatch[] = [];
	BRACKET_TAG_RE.lastIndex = 0;
	let match: RegExpExecArray | null;

	while ((match = BRACKET_TAG_RE.exec(lineText)) !== null) {
		const tagText = match[0];
		inlineTokens.push({
			start: match.index,
			end: match.index + tagText.length,
			type: getTagTokenType(tagText),
		});
	}

	COMBAT_BLOCK_RE.lastIndex = 0;
	while ((match = COMBAT_BLOCK_RE.exec(lineText)) !== null) {
		const blockText = match[0].toUpperCase();
		const type: TokenType = blockText.includes("BATTLE")
			? "battle-block"
			: blockText.includes("CAMPAIGN")
				? "campaign-block"
				: "combat-block";
		inlineTokens.push({
			start: match.index,
			end: match.index + match[0].length,
			type,
		});
	}

	return inlineTokens;
}

interface BaseSegment {
	start: number;
	end: number;
	type: TokenType;
}

interface CompactElement {
	start: number;
	end: number;
	type: TokenType;
}

function buildBaseSegments(lineText: string, lineType: TokenType | null, compact: CompactElement[]): BaseSegment[] {
	if (compact.length === 0) {
		return [{ start: 0, end: lineText.length, type: lineType ?? "text" }];
	}

	const segments: BaseSegment[] = [];
	const first = compact[0];
	if (first && first.start > 0) {
		segments.push({
			start: 0,
			end: first.start,
			type: lineType ?? "text",
		});
	}

	compact.forEach((element, index) => {
		const next = compact[index + 1];
		segments.push({
			start: element.start,
			end: next ? next.start : lineText.length,
			type: element.type,
		});
	});

	return segments;
}

const COMPACT_SYMBOL_RE = /(^|\s)(@(?:\([^)]+\))?|!|\?|d(?:\([^)]+\))?:|tbl:|gen:|=>)/gi;

function findCompactElements(
	lineText: string,
	tagTokens: InlineTokenMatch[]
): CompactElement[] {
	const elements: CompactElement[] = [];
	let match: RegExpExecArray | null;

	COMPACT_SYMBOL_RE.lastIndex = 0;
	while ((match = COMPACT_SYMBOL_RE.exec(lineText)) !== null) {
		const tokenText = match[2];
		if (!tokenText) continue;

		const start = match.index + (match[1]?.length ?? 0);
		const end = start + tokenText.length;
		if (tagTokens.some((tag) => start >= tag.start && start < tag.end)) continue;

		const lower = tokenText.toLowerCase();
		let type: TokenType | null = null;
		if (tokenText.startsWith("@")) type = "action";
		else if (tokenText === "!") type = "world-event";
		else if (tokenText === "?") type = "question";
		else if (lower.startsWith("d")) type = "dice";
		else if (lower === "tbl:") type = "table";
		else if (lower === "gen:") type = "generator";
		else if (tokenText === "=>") type = "consequence";

		if (type) elements.push({ start, end, type });
	}

	return elements;
}

function isInsideTag(index: number, tags: InlineTokenMatch[]): boolean {
	return tags.some((tag) => index >= tag.start && index < tag.end);
}

function buildCardIdentityTokens(lineText: string, tagTokens: InlineTokenMatch[]): InlineTokenMatch[] {
	const tokens: InlineTokenMatch[] = [];
	for (const span of findCardIdentitySpans(lineText)) {
		if (isInsideTag(span.start, tagTokens)) continue;
		tokens.push({
			start: span.start,
			end: span.end,
			type: "card",
		});
	}
	return tokens;
}

function buildResultArrowTokens(
	lineText: string,
	lineType: TokenType | null,
	segments: BaseSegment[],
	tagTokens: InlineTokenMatch[]
): InlineTokenMatch[] {
	const result: InlineTokenMatch[] = [];
	if (lineType === "consequence") return result;

	RESULT_ARROW_RE.lastIndex = 0;
	let match: RegExpExecArray | null;
	while ((match = RESULT_ARROW_RE.exec(lineText)) !== null) {
		if (match.index > 0 && lineText[match.index - 1] === "=") continue;
		if (isInsideTag(match.index, tagTokens)) continue;

		const before = lineText.slice(0, match.index);
		const segment = segments.find(
			(item) => match!.index >= item.start && match!.index < item.end
		);
		const contextual =
			before.trim() === "" ||
			(lineType !== null && ["dice", "table", "generator", "question"].includes(lineType)) ||
			(segment !== undefined && ["dice", "table", "generator", "question"].includes(segment.type)) ||
			/\d*d(?:\d+|%|f)/i.test(before);

		if (!contextual) continue;
		result.push({ start: match.index, end: match.index + 2, type: "result" });
	}

	return result;
}

function buildLineTokens(lineText: string, segments: BaseSegment[], inlineTokens: InlineTokenMatch[]): Token[] {
	const tokens: Token[] = [];
	const sortedInline = [...inlineTokens].sort((a, b) => a.start - b.start);

	for (const segment of segments) {
		let pos = segment.start;
		for (const inline of sortedInline) {
			if (inline.start < segment.start || inline.start >= segment.end) continue;
			if (inline.start > pos) {
				tokens.push({
					type: segment.type,
					start: pos,
					end: inline.start,
					text: lineText.slice(pos, inline.start),
				});
			}
			tokens.push({
				type: inline.type,
				start: inline.start,
				end: Math.min(inline.end, segment.end),
				text: lineText.slice(inline.start, Math.min(inline.end, segment.end)),
			});
			pos = Math.min(inline.end, segment.end);
		}

		if (pos < segment.end) {
			tokens.push({
				type: segment.type,
				start: pos,
				end: segment.end,
				text: lineText.slice(pos, segment.end),
			});
		}
	}

	return tokens;
}

function tokenizeStandaloneLine(lineText: string, options?: ParserOptions): Token[] {
	const trimmed = String(lineText).trimStart();
	let lineType: TokenType | null = null;

	for (const { pattern, type } of LINE_START_PATTERNS) {
		const match: RegExpMatchArray | null = trimmed.match(pattern);
		if (match) {
			lineType = type;
			break;
		}
	}

	if (!lineType && options?.enableCustomSessionSceneRules) {
		if (parseSessionHeaderLine(trimmed, options)) {
			lineType = "header";
		} else if (parseSceneHeaderLine(trimmed, options)) {
			lineType = "scene";
		}
	}

	const tagTokens = buildInlineTagTokens(lineText);
	const compactAllowed =
		lineType === null ||
		["action", "question", "dice", "table", "generator", "scene"].includes(lineType);
	const compactTokens = compactAllowed
		? findCompactElements(lineText, tagTokens)
		: [];
	const segments = buildBaseSegments(lineText, lineType, compactTokens);
	const inlineTokens = [
		...tagTokens,
		...buildCardIdentityTokens(lineText, tagTokens),
		...buildResultArrowTokens(lineText, lineType, segments, tagTokens),
	];

	return buildLineTokens(lineText, segments, inlineTokens);
}

/**
 * Whether a line opens a fenced code block recognized by the plugin.
 * Only exact lonelog/partylog languages are accepted.
 */
export function isLonelogFenceLine(lineText: string): boolean {
	return /^`{3,}(?:lonelog|partylog)(?:\s|$)/.test(lineText.trimStart());
}

// ---------------------------------------------------------------------------
// Tokenizer
// ---------------------------------------------------------------------------

/**
 * Tokenize a single line of Lonelog notation.
 * Returns an array of tokens with their positions and types.
 * 
 * Token precedence:
 * 1. Line-start tokens (@, ?, d:, =>) - applied to whole line except...
 * 2. Inline tokens (-> and [...]) - override line color
 */
export function tokenizeLine(lineText: string, options?: ParserOptions): Token[] {
	return tokenizeStandaloneLine(lineText, options);
}

export function tokenizeLines(lines: string[], options?: ParserOptions): Token[][] {
	const tokenLines: Token[][] = [];
	let multilineState: MultilineTagState | null = null;

	for (const lineText of lines) {
		if (multilineState) {
			const closingIndex = lineText.indexOf("]");
			if (closingIndex === -1) {
				tokenLines.push(lineText.length > 0 ? [{
					type: multilineState.type,
					start: 0,
					end: lineText.length,
					text: lineText,
				}] : []);
				continue;
			}

			const tokens: Token[] = [];
			if (closingIndex > 0) {
				tokens.push({
					type: multilineState.type,
					start: 0,
					end: closingIndex,
					text: lineText.slice(0, closingIndex),
				});
			}
			tokens.push({
				type: multilineState.type,
				start: closingIndex,
				end: closingIndex + 1,
				text: "]",
			});

			const remainder = lineText.slice(closingIndex + 1);
			if (remainder.length > 0) {
				tokens.push(
					...tokenizeStandaloneLine(remainder, options).map((token) => ({
						...token,
						start: token.start + closingIndex + 1,
						end: token.end + closingIndex + 1,
					}))
				);
			}

			tokenLines.push(tokens);
			multilineState = null;
			continue;
		}

		const startMatch = MULTILINE_TAG_START_RE.exec(lineText);
		const openingIndex = startMatch?.index ?? -1;
		const closingIndex = openingIndex >= 0 ? lineText.indexOf("]", openingIndex) : -1;

		if (openingIndex >= 0 && closingIndex === -1) {
			const tokens: Token[] = [];
			if (openingIndex > 0) {
				tokens.push(...tokenizeStandaloneLine(lineText.slice(0, openingIndex), options));
			}

			const tagType = getTagTokenType(lineText.slice(openingIndex));
			tokens.push({
				type: tagType,
				start: openingIndex,
				end: lineText.length,
				text: lineText.slice(openingIndex),
			});
			tokenLines.push(tokens);
			multilineState = { type: tagType };
			continue;
		}

		tokenLines.push(tokenizeStandaloneLine(lineText, options));
	}

	return tokenLines;
}

/**
 * Get CSS class name for a token type.
 * Prefix determines reading mode (ll-) vs editor mode (ll-ed-).
 */
export function getTokenClass(type: TokenType, prefix: "ll" | "ll-ed"): string {
	if (type === "text") return "";
	return `${prefix}-${type}`;
}
