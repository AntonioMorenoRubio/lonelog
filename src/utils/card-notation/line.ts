/**
 * Line helpers for the Card Notation Add-on v1.1.0.
 *
 * Card draws use `tbl:` for content and `d:` for a verdict. The card result
 * follows `=`, the interpreted outcome follows `->` and consequences use `=>`.
 * The legacy `gen:` prefix is read as `tbl:` and never emitted.
 */

import { parseCardIdentity, type CardIdentity } from "./identity";
import { drawStandardCard, drawTarotCard, type CardRandom } from "./roller";

export type CardDrawFormat = "standard" | "tarot";

export interface CardDrawRequest {
	original: string;
	isTarot: boolean;
	prefix: string;
	/** Position label before `=`, or "draw" for an unlabeled request. */
	key: string;
	/** Zero-based position among the comma-separated entries of the line. */
	segmentIndex: number;
}

export interface CardIdentitySpan {
	start: number;
	end: number;
	value: string;
	identity: CardIdentity;
}

interface CardLinePrefix {
	indent: string;
	canonical: "tbl" | "d";
	colonSpacing: string;
	length: number;
}

const CARD_PREFIX_RE = /^(\s*)(tbl|d|gen):(\s*)/i;
const PLACEHOLDER_KEYWORDS = new Set(["draw", "deck", "card", "cards", "tarot"]);

function cardFormatForPlaceholder(value: string): CardDrawFormat | null {
	const lower = value.trim().toLowerCase();
	if (lower === "tarot") return "tarot";
	if (lower === "draw" || lower === "deck" || lower === "card" || lower === "cards") {
		return "standard";
	}
	return null;
}

function parseLinePrefix(line: string): CardLinePrefix | null {
	const match = CARD_PREFIX_RE.exec(line);
	const keyword = match?.[2]?.toLowerCase();
	if (!match || !keyword) return null;

	const canonical = keyword === "d" ? "d" : "tbl";
	return {
		indent: match[1] ?? "",
		canonical,
		colonSpacing: match[3] && match[3].length > 0 ? match[3] : " ",
		length: match[0].length,
	};
}

function splitOutcome(line: string, contentStart: number): { content: string; outcome: string } {
	const arrowIndex = line.indexOf("->", contentStart);
	if (arrowIndex === -1) {
		return { content: line.slice(contentStart).trim(), outcome: "" };
	}
	return {
		content: line.slice(contentStart, arrowIndex).trim(),
		outcome: line.slice(arrowIndex),
	};
}

function splitSegments(content: string): string[] {
	return content
		.split(/,\s*/)
		.map((segment) => segment.trim())
		.filter((segment) => segment.length > 0);
}

/**
 * Extract unresolved placeholder card requests from a line.
 *
 * Resolved cards (`draw=Qs`), oracle results (`draw // Deck=Card`) and literal
 * spreads are not requests and must never be redrawn.
 */
export function extractCardRequests(line: string): CardDrawRequest[] {
	const prefix = parseLinePrefix(line);
	if (!prefix) return [];

	const { content } = splitOutcome(line, prefix.length);
	const segments = splitSegments(content);
	const requests: CardDrawRequest[] = [];

	segments.forEach((segment, segmentIndex) => {
		const commentIndex = segment.indexOf("//");
		const notation = commentIndex === -1 ? segment : segment.slice(0, commentIndex).trim();
		const comment = commentIndex === -1 ? "" : segment.slice(commentIndex);

		// Oracle results place `=Card` after the `// Deck` description:
		// `tbl: draw // Crow's Eye=The Lantern`. They are already resolved.
		if (comment.includes("=")) return;

		const eqIndex = notation.indexOf("=");
		if (eqIndex !== -1) {
			const key = notation.slice(0, eqIndex).trim();
			const value = notation.slice(eqIndex + 1).trim();
			const format = cardFormatForPlaceholder(value);
			if (!key || !format) return;
			requests.push({
				original: segment,
				isTarot: format === "tarot",
				prefix: key,
				key,
				segmentIndex,
			});
			return;
		}

		// A bare keyword is a placeholder only when there is no `//` comment.
		// `tbl: draw // Crow's Eye` names an oracle deck, not a standard draw.
		if (!comment) {
			const format = cardFormatForPlaceholder(notation);
			if (format) {
				requests.push({
					original: segment,
					isTarot: format === "tarot",
					prefix: "draw",
					key: "draw",
					segmentIndex,
				});
			}
		}
	});

	return requests;
}

/**
 * Replace unresolved card placeholders with random cards. Returns null when
 * the line has no card request so callers can use their other helpers.
 */
export function processCardLine(
	line: string,
	includeDescription = true,
	random: CardRandom = Math.random
): string | null {
	const prefix = parseLinePrefix(line);
	if (!prefix) return null;

	const requests = extractCardRequests(line);
	if (requests.length === 0) return null;

	const { content, outcome } = splitOutcome(line, prefix.length);
	const segments = splitSegments(content);
	const isSpread = segments.length > 1;
	const allowDescriptions = includeDescription && !isSpread;

	for (const request of requests) {
		const drawn = request.isTarot
			? drawTarotCard(allowDescriptions, random)
			: drawStandardCard(allowDescriptions, random);
		const replacement = `${request.key}=${drawn}`;

		const originalSegment = segments[request.segmentIndex];
		if (originalSegment === undefined) continue;
		const commentIndex = originalSegment.indexOf("//");
		const comment = commentIndex === -1 ? "" : originalSegment.slice(commentIndex).trim();
		segments[request.segmentIndex] = comment && !allowDescriptions
			? `${replacement} ${comment}`
			: replacement;
	}

	const rendered = `${prefix.indent}${prefix.canonical}:${prefix.colonSpacing}${segments.join(", ")}`;
	return outcome ? `${rendered} ${outcome}` : rendered;
}

/**
 * Find card identities written in a draw line so the highlighter can recognize
 * them. Only lines with `tbl:`, `gen:` or `d:` prefixes are considered. The
 * value after `=` is validated strictly and oracle free text is ignored.
 */
export function findCardIdentitySpans(line: string): CardIdentitySpan[] {
	const prefix = CARD_PREFIX_RE.exec(line);
	if (!prefix) return [];

	const arrowIndex = line.indexOf("->", prefix[0].length);
	const scanEnd = arrowIndex === -1 ? line.length : arrowIndex;
	const spans: CardIdentitySpan[] = [];
	const valueRe = /=\s*([A-Za-z0-9]+)/g;
	const scanText = line.slice(0, scanEnd);
	valueRe.lastIndex = prefix[0].length;

	let match: RegExpExecArray | null;
	while ((match = valueRe.exec(scanText)) !== null) {
		const token = match[1];
		if (!token) continue;
		const identity = parseCardIdentity(token);
		if (!identity) continue;
		const start = match.index + match[0].lastIndexOf(token);
		spans.push({
			start,
			end: start + token.length,
			value: token,
			identity,
		});
	}

	return spans;
}
