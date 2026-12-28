/**
 * Lonelog 1.7.0 Card Notation Add-on deck state helpers.
 *
 * Canonical form: `[Deck:Name|×N|out:Card, Card]`.
 * `out:none` clears the out-of-play list. References `[#Deck:Name]` never
 * create or modify deck state.
 */

import { applyTagOperations, parseTagForReading, TagOperation } from "./tag-syntax";

export interface ParsedDeck {
	name: string;
	count?: number;
	out: string[];
	tags: string[];
	mentions: number[];
	firstMention: number;
	lastMention: number;
}

export interface ParsedDeckTag {
	name: string;
	reference: boolean;
	operations: TagOperation[];
}

export interface LonelogDeckTagInput {
	name: string;
	count?: number;
	out?: string[];
}

function normalizeDeckOperations(operations: TagOperation[]): TagOperation[] {
	return operations.map((operation) => {
		if (
			operation.kind === "category-set"
			&& operation.category.toLowerCase() === "out"
			&& operation.values.length === 1
			&& operation.values[0]?.toLowerCase() === "none"
		) {
			return { ...operation, values: [] };
		}
		return operation;
	});
}

function readDeckCount(tags: string[]): number | undefined {
	for (const tag of tags) {
		const match = /^(?:×|x)([+-]?\d+)$/i.exec(tag.trim());
		if (match?.[1] !== undefined) {
			return parseInt(match[1], 10);
		}
	}
	return undefined;
}

function readDeckOut(tags: string[]): string[] {
	for (const tag of tags) {
		const colonIndex = tag.indexOf(":");
		if (colonIndex === -1) continue;
		if (tag.slice(0, colonIndex).trim().toLowerCase() !== "out") continue;
		return tag
			.slice(colonIndex + 1)
			.split(",")
			.map((value) => value.trim())
			.filter(Boolean);
	}
	return [];
}

export function parseDeckTag(rawTag: string): ParsedDeckTag | null {
	const match = /^\[(#?)Deck:([\s\S]*)\]$/i.exec(rawTag.trim());
	if (!match) return null;

	let expression;
	try {
		expression = parseTagForReading(rawTag);
	} catch {
		return null;
	}
	if (expression.type.toLowerCase() !== "deck" || !expression.name) return null;

	return {
		name: expression.name,
		reference: expression.reference || match[1] === "#",
		operations: expression.operations,
	};
}

export function parseDeckTags(content: string): Map<string, ParsedDeck> {
	const deckRegex = /\[#?Deck:[^\]]*\]/g;
	const decks = new Map<string, ParsedDeck>();

	let match: RegExpExecArray | null;
	while ((match = deckRegex.exec(content)) !== null) {
		const reading = parseDeckTag(match[0]);
		if (!reading || reading.reference) continue;

		const line = content.slice(0, match.index).split("\n").length - 1;
		const existing = decks.get(reading.name);
		const tags = applyTagOperations(
			existing?.tags ?? [],
			normalizeDeckOperations(reading.operations)
		);

		const count = readDeckCount(tags);
		const out = readDeckOut(tags);
		const mentions = existing ? [...existing.mentions, line] : [line];

		decks.set(reading.name, {
			name: reading.name,
			count,
			out,
			tags,
			mentions,
			firstMention: existing?.firstMention ?? line,
			lastMention: line,
		});
	}

	// Current deck tags are single-line; line numbers still come from the full
	// content so they stay aligned with the document parser.
	return decks;
}

export function serializeDeckTag(input: LonelogDeckTagInput): string {
	const name = input.name.trim();
	const parts: string[] = [];
	if (input.count !== undefined) parts.push(`×${input.count}`);
	if (input.out !== undefined) {
		const values = input.out.map((value) => value.trim()).filter(Boolean);
		parts.push(values.length > 0 ? `out:${values.join(", ")}` : "out:none");
	}
	const suffix = parts.length > 0 ? `|${parts.join("|")}` : "";
	return `[Deck:${name}${suffix}]`;
}
