/**
 * Card drawing generation for the Card Notation Add-on v1.1.0.
 */

import {
	STANDARD_RANKS,
	STANDARD_SUITS,
	TAROT_MAJOR_NAMES,
	TAROT_MINOR_RANKS,
	TAROT_MINOR_SUITS,
	type StandardSuit,
	type TarotMinorSuit,
} from "./identity";

export type CardRandom = () => number;

const STANDARD_RANK_KEYS = [
	"A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K",
];
const STANDARD_SUIT_KEYS = Object.keys(STANDARD_SUITS) as StandardSuit[];
const TAROT_MINOR_RANK_KEYS = [
	"A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "Pg", "Kn", "Q", "K",
];
const TAROT_MINOR_SUIT_KEYS = Object.keys(TAROT_MINOR_SUITS) as TarotMinorSuit[];
const TAROT_MINOR_RANKS_PER_SUIT = TAROT_MINOR_RANK_KEYS.length;

function randomIndex(length: number, random: CardRandom): number {
	const value = Math.floor(random() * length);
	return Math.min(Math.max(value, 0), length - 1);
}

/**
 * Draw one card from a 54-card standard deck (52 cards + red and black jokers).
 * The optional generic Jkr symbol is a log convention, not a third joker.
 */
export function drawStandardCard(
	includeDescription = true,
	random: CardRandom = Math.random
): string {
	// 0–51 are the 52 standard cards; 52 is the red joker, 53 the black joker.
	const cardIndex = randomIndex(54, random);

	if (cardIndex === 52) {
		return includeDescription ? "RJkr // Red Joker" : "RJkr";
	}
	if (cardIndex === 53) {
		return includeDescription ? "BJkr // Black Joker" : "BJkr";
	}

	const suitIndex = cardIndex % STANDARD_SUIT_KEYS.length;
	const rankIndex = Math.floor(cardIndex / STANDARD_SUIT_KEYS.length);
	const suit = STANDARD_SUIT_KEYS[suitIndex];
	const rank = STANDARD_RANK_KEYS[rankIndex];
	if (!suit || !rank) {
		return includeDescription ? "Jkr // Joker" : "Jkr";
	}

	const code = `${rank}${suit}`;
	return includeDescription
		? `${code} // ${STANDARD_RANKS[rank]} of ${STANDARD_SUITS[suit]}`
		: code;
}

/**
 * Draw one card from a 78-card tarot deck (22 Major Arcana + 56 Minor Arcana).
 */
export function drawTarotCard(
	includeDescription = true,
	random: CardRandom = Math.random
): string {
	const isMajor = randomIndex(78, random) < TAROT_MAJOR_NAMES.length;
	let code: string;
	let name: string;

	if (isMajor) {
		const number = randomIndex(TAROT_MAJOR_NAMES.length, random);
		code = `M${number}`;
		name = TAROT_MAJOR_NAMES[number] ?? "";
	} else {
		const minorIndex = randomIndex(TAROT_MINOR_SUIT_KEYS.length * TAROT_MINOR_RANKS_PER_SUIT, random);
		const suit = TAROT_MINOR_SUIT_KEYS[Math.floor(minorIndex / TAROT_MINOR_RANKS_PER_SUIT)];
		const rank = TAROT_MINOR_RANK_KEYS[minorIndex % TAROT_MINOR_RANKS_PER_SUIT];
		if (!suit || !rank) {
			code = "M0";
			name = TAROT_MAJOR_NAMES[0];
		} else {
			code = `${rank}${suit}`;
			name = `${TAROT_MINOR_RANKS[rank]} of ${TAROT_MINOR_SUITS[suit]}`;
		}
	}

	// 30% chance reversed, matching the existing add-on helper behavior.
	if (random() < 0.3) {
		code += "r";
		name += " reversed";
	}

	return includeDescription && name ? `${code} // ${name}` : code;
}
