/**
 * Lonelog 1.7.0 Card Notation Add-on v1.1.0.
 *
 * Card identity grammar:
 * - Standard deck: Ah, 10d, Js, Jkr, RJkr, BJkr, R, B
 * - Tarot Major Arcana: M0–M21, optionally suffixed with r
 * - Tarot Minor Arcana: ACu, 7Wa, PgSw, KnPe, Q, K, optionally suffixed with r
 */

export type StandardSuit = "h" | "d" | "c" | "s";
export type TarotMinorSuit = "Wa" | "Cu" | "Sw" | "Pe";

export type CardIdentity =
	| {
		kind: "standard";
		code: string;
		rank: string;
		suit: StandardSuit;
		name: string;
	}
	| {
		kind: "joker";
		code: "Jkr" | "RJkr" | "BJkr";
		name: string;
	}
	| {
		kind: "color";
		code: "R" | "B";
		name: string;
	}
	| {
		kind: "tarot-major";
		code: string;
		number: number;
		reversed: boolean;
		name: string;
	}
	| {
		kind: "tarot-minor";
		code: string;
		rank: string;
		suit: TarotMinorSuit;
		reversed: boolean;
		name: string;
	};

export const STANDARD_RANKS: Record<string, string> = {
	A: "Ace",
	"2": "Two",
	"3": "Three",
	"4": "Four",
	"5": "Five",
	"6": "Six",
	"7": "Seven",
	"8": "Eight",
	"9": "Nine",
	"10": "Ten",
	J: "Jack",
	Q: "Queen",
	K: "King",
};

export const STANDARD_SUITS: Record<StandardSuit, string> = {
	h: "Hearts",
	d: "Diamonds",
	c: "Clubs",
	s: "Spades",
};

export const TAROT_MAJOR_NAMES = [
	"The Fool",
	"The Magician",
	"The High Priestess",
	"The Empress",
	"The Emperor",
	"The Hierophant",
	"The Lovers",
	"The Chariot",
	"Strength",
	"The Hermit",
	"Wheel of Fortune",
	"Justice",
	"The Hanged Man",
	"Death",
	"Temperance",
	"The Devil",
	"The Tower",
	"The Star",
	"The Moon",
	"The Sun",
	"Judgement",
	"The World",
] as const;

export const TAROT_MINOR_RANKS: Record<string, string> = {
	...STANDARD_RANKS,
	Pg: "Page",
	Kn: "Knight",
};

export const TAROT_MINOR_SUITS: Record<TarotMinorSuit, string> = {
	Wa: "Wands",
	Cu: "Cups",
	Sw: "Swords",
	Pe: "Pentacles",
};

const STANDARD_RE = /^(10|[A2-9JQK])([hdcs])$/;
const JOKER_NAMES: Record<string, string> = {
	Jkr: "Joker",
	RJkr: "Red Joker",
	BJkr: "Black Joker",
};
const COLOR_NAMES: Record<string, string> = {
	R: "Red card",
	B: "Black card",
};
const MAJOR_RE = /^M(0|[1-9]\d?|21)(r)?$/;
const MINOR_RE = /^(10|[A2-9]|Pg|Kn|Q|K)(Wa|Cu|Sw|Pe)(r)?$/;

/**
 * Parse a card identity using the exact symbols defined by the add-on.
 * Oracle card names are free text and must not be passed to this function.
 */
export function parseCardIdentity(value: string): CardIdentity | null {
	const token = value.trim();
	if (!token) return null;

	const jokerName = JOKER_NAMES[token];
	if (jokerName) {
		return {
			kind: "joker",
			code: token as "Jkr" | "RJkr" | "BJkr",
			name: jokerName,
		};
	}

	const colorName = COLOR_NAMES[token];
	if (colorName) {
		return {
			kind: "color",
			code: token as "R" | "B",
			name: colorName,
		};
	}

	const standard = STANDARD_RE.exec(token);
	if (standard?.[1] && standard[2]) {
		const rank = standard[1];
		const suit = standard[2] as StandardSuit;
		return {
			kind: "standard",
			code: token,
			rank,
			suit,
			name: `${STANDARD_RANKS[rank]} of ${STANDARD_SUITS[suit]}`,
		};
	}

	const major = MAJOR_RE.exec(token);
	if (major?.[1]) {
		const number = parseInt(major[1], 10);
		const reversed = major[2] === "r";
		const cardName = TAROT_MAJOR_NAMES[number];
		if (!cardName) return null;
		return {
			kind: "tarot-major",
			code: token,
			number,
			reversed,
			name: reversed ? `${cardName} reversed` : cardName,
		};
	}

	const minor = MINOR_RE.exec(token);
	if (minor?.[1] && minor[2]) {
		const rank = minor[1];
		const suit = minor[2] as TarotMinorSuit;
		const reversed = minor[3] === "r";
		const rankName = TAROT_MINOR_RANKS[rank];
		if (!rankName) return null;
		const name = `${rankName} of ${TAROT_MINOR_SUITS[suit]}`;
		return {
			kind: "tarot-minor",
			code: token,
			rank,
			suit,
			reversed,
			name: reversed ? `${name} reversed` : name,
		};
	}

	return null;
}

export function isCardIdentity(value: string): boolean {
	return parseCardIdentity(value) !== null;
}

/**
 * Human readable name for an already parsed or serialized card code.
 */
export function describeCard(code: string): string | null {
	return parseCardIdentity(code)?.name ?? null;
}
