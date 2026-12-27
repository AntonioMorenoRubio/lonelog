/**
 * Dice expression parser for the Lonelog Dice Notation Add-on v1.1.0.
 */

import { DiceNotationError } from "./types";
import type {
	CompareOperator,
	ComparePoint,
	DiceModifier,
	DiceSidesNode,
	ExpressionNode,
	ParsedExpression,
} from "./types";

class DiceExpressionParser {
	private pos = 0;

	constructor(private readonly source: string) {}

	parse(): ParsedExpression {
		this.skipSpaces();
		const root = this.parseAdditive();
		this.skipSpaces();
		if (!this.eof()) {
			throw new DiceNotationError(`Unexpected token at position ${this.pos}: ${this.remaining()}`);
		}
		return { root };
	}

	private eof(): boolean {
		return this.pos >= this.source.length;
	}

	private remaining(): string {
		return this.source.slice(this.pos);
	}

	private peek(): string {
		return this.source[this.pos] ?? "";
	}

	private startsWith(text: string): boolean {
		return this.source.slice(this.pos, this.pos + text.length).toLowerCase() === text.toLowerCase();
	}

	private skipSpaces(): void {
		while (!this.eof() && /\s/.test(this.peek())) this.pos++;
	}

	private expect(char: string): void {
		this.skipSpaces();
		if (this.peek() !== char) {
			throw new DiceNotationError(`Expected '${char}' at position ${this.pos}`);
		}
		this.pos++;
	}

	private parseAdditive(): ExpressionNode {
		let left = this.parseMultiplicative();
		while (true) {
			this.skipSpaces();
			const op = this.peek();
			if (op !== "+" && op !== "-") break;
			this.pos++;
			const right = this.parseMultiplicative();
			left = { type: "binary", operator: op, left, right };
		}
		return left;
	}

	private parseMultiplicative(): ExpressionNode {
		let left = this.parseUnary();
		while (true) {
			this.skipSpaces();
			const char = this.peek();
			if (char !== "*" && char !== "/" && char !== "%") break;
			if (char === "*" && this.source[this.pos + 1] === "*") break;
			this.pos++;
			const right = this.parseUnary();
			left = { type: "binary", operator: char, left, right };
		}
		return left;
	}

	private parseUnary(): ExpressionNode {
		this.skipSpaces();
		const char = this.peek();
		if (char === "+" || char === "-") {
			this.pos++;
			const operand = this.parseUnary();
			if (char === "-" && operand.type === "dice") {
				throw new DiceNotationError("Dice quantities cannot be negative");
			}
			return { type: "unary", operator: char, operand };
		}
		return this.parsePower();
	}

	private parsePower(): ExpressionNode {
		const base = this.parsePrimary();
		this.skipSpaces();
		if (this.startsWith("**")) {
			this.pos += 2;
			const exponent = this.parseUnary();
			return { type: "binary", operator: "^", left: base, right: exponent };
		}
		if (this.peek() === "^") {
			this.pos++;
			const exponent = this.parseUnary();
			return { type: "binary", operator: "^", left: base, right: exponent };
		}
		return base;
	}

	private parsePrimary(): ExpressionNode {
		this.skipSpaces();
		if (this.eof()) throw new DiceNotationError("Unexpected end of dice expression");

		const char = this.peek();
		if (char === "{") return this.parseGroup();

		if (char === "d" || char === "D") {
			this.pos++;
			const sides = this.parseSides();
			const modifiers = this.parseModifiers();
			return { type: "dice", count: { type: "number", value: 1 }, sides, modifiers };
		}

		if (char === "(") {
			this.pos++;
			const grouped = this.parseAdditive();
			this.expect(")");
			this.skipSpaces();
			if (this.peek() === "d" || this.peek() === "D") {
				this.pos++;
				const sides = this.parseSides();
				const modifiers = this.parseModifiers();
				return { type: "dice", count: grouped, sides, modifiers };
			}
			return grouped;
		}

		if (/[0-9]/.test(char)) {
			const number = this.parseNumber();
			this.skipSpaces();
			if (this.peek() === "d" || this.peek() === "D") {
				this.pos++;
				const sides = this.parseSides();
				const modifiers = this.parseModifiers();
				return {
					type: "dice",
					count: { type: "number", value: number },
					sides,
					modifiers,
				};
			}
			return { type: "number", value: number };
		}

		throw new DiceNotationError(`Unexpected token '${char}' at position ${this.pos}`);
	}

	private parseNumber(): number {
		const match = /^\d+(?:\.\d+)?/.exec(this.source.slice(this.pos));
		if (!match?.[0]) throw new DiceNotationError(`Expected a number at position ${this.pos}`);
		this.pos += match[0].length;
		return Number(match[0]);
	}

	private parseSides(): DiceSidesNode {
		if (this.eof()) throw new DiceNotationError("Expected a die type after 'd'");
		const char = this.peek();

		if (char === "%") {
			this.pos++;
			return { kind: "percent" };
		}

		if (char === "F" || char === "f") {
			this.pos++;
			if (this.peek() === ".") {
				this.pos++;
				const digit = this.peek();
				if (digit === "1") {
					this.pos++;
					return { kind: "fate", variant: 1 };
				}
				if (digit === "2") {
					this.pos++;
					return { kind: "fate", variant: 2 };
				}
				throw new DiceNotationError("Fudge variant must be dF.1 or dF.2");
			}
			return { kind: "fate", variant: 2 };
		}

		if (char === "(") {
			this.pos++;
			const expression = this.parseAdditive();
			this.expect(")");
			return { kind: "expression", expression };
		}

		if (/[0-9]/.test(char)) {
			const value = this.parseNumber();
			if (!Number.isInteger(value) || value <= 0) {
				throw new DiceNotationError("Dice sides must be a positive integer");
			}
			return { kind: "number", value };
		}

		throw new DiceNotationError(`Expected die sides at position ${this.pos}`);
	}

	private parseGroup(): ExpressionNode {
		this.expect("{");
		const parts: ExpressionNode[] = [];

		while (true) {
			this.skipSpaces();
			if (this.peek() === "}") {
				this.pos++;
				break;
			}
			parts.push(this.parseAdditive());
			this.skipSpaces();
			if (this.peek() === ",") {
				this.pos++;
				continue;
			}
			if (this.peek() === "}") {
				this.pos++;
				break;
			}
			throw new DiceNotationError(`Expected ',' or '}' at position ${this.pos}`);
		}

		if (parts.length === 0) throw new DiceNotationError("Group roll cannot be empty");
		const modifiers = this.parseModifiers();
		return { type: "group", parts, modifiers };
	}

	private parseModifiers(): DiceModifier[] {
		const modifiers: DiceModifier[] = [];

		while (true) {
			const saved = this.pos;
			this.skipSpaces();
			if (this.eof()) break;

			const minMatch = /^min(\d+)/i.exec(this.remaining());
			if (minMatch?.[1]) {
				this.pos += minMatch[0].length;
				modifiers.push({ kind: "min", value: parseInt(minMatch[1], 10) });
				continue;
			}

			const maxMatch = /^max(\d+)/i.exec(this.remaining());
			if (maxMatch?.[1]) {
				this.pos += maxMatch[0].length;
				modifiers.push({ kind: "max", value: parseInt(maxMatch[1], 10) });
				continue;
			}

			if (this.peek() === "!") {
				this.pos++;
				let compound = false;
				let penetrating = false;
				if (this.peek() === "!") {
					compound = true;
					this.pos++;
				}
				if (this.peek().toLowerCase() === "p") {
					penetrating = true;
					this.pos++;
				}
				const compare = this.parseOptionalComparePoint();
				modifiers.push({ kind: "explode", compound, penetrating, compare });
				continue;
			}

			if (this.peek().toLowerCase() === "r") {
				const rerollMatch = /^ro?/i.exec(this.remaining());
				if (rerollMatch?.[0]) {
					const once = rerollMatch[0].toLowerCase().endsWith("o");
					this.pos += rerollMatch[0].length;
					const compare = this.parseOptionalComparePoint();
					modifiers.push({ kind: "reroll", once, compare });
					continue;
				}
			}

			if (this.peek().toLowerCase() === "u") {
				const uniqueMatch = /^uo?/i.exec(this.remaining());
				if (uniqueMatch?.[0]) {
					const once = uniqueMatch[0].toLowerCase().endsWith("o");
					this.pos += uniqueMatch[0].length;
					const compare = this.parseOptionalComparePoint();
					modifiers.push({ kind: "unique", once, compare });
					continue;
				}
			}

			if (this.peek().toLowerCase() === "k") {
				const keepMatch = /^k([hl])?(\d*)/i.exec(this.remaining());
				if (keepMatch?.[0]) {
					this.pos += keepMatch[0].length;
					const mode = keepMatch[1]?.toLowerCase() === "l" ? "l" : "h";
					const count = keepMatch[2] ? parseInt(keepMatch[2], 10) : 1;
					modifiers.push({ kind: "keep", mode, count });
					continue;
				}
			}

			if (this.peek().toLowerCase() === "d") {
				const dropMatch = /^d([hl])?(\d*)/i.exec(this.remaining());
				if (dropMatch?.[0]) {
					this.pos += dropMatch[0].length;
					const mode = dropMatch[1]?.toLowerCase() === "h" ? "h" : "l";
					const count = dropMatch[2] ? parseInt(dropMatch[2], 10) : 1;
					modifiers.push({ kind: "drop", mode, count });
					continue;
				}
			}

			if (this.startsWith("cs")) {
				this.pos += 2;
				const compare = this.parseOptionalComparePoint();
				modifiers.push({ kind: "criticalSuccess", compare });
				continue;
			}

			if (this.startsWith("cf")) {
				this.pos += 2;
				const compare = this.parseOptionalComparePoint();
				modifiers.push({ kind: "criticalFailure", compare });
				continue;
			}

			if (this.peek().toLowerCase() === "f" && this.hasComparePointAhead(1)) {
				this.pos++;
				const compare = this.parseRequiredComparePoint();
				modifiers.push({ kind: "targetFailure", compare });
				continue;
			}

			if (this.peek().toLowerCase() === "s") {
				const sortMatch = /^s(a|d)?/i.exec(this.remaining());
				if (sortMatch?.[0]) {
					this.pos += sortMatch[0].length;
					const direction = sortMatch[1]?.toLowerCase() === "d" ? "d" : "a";
					modifiers.push({ kind: "sort", direction });
					continue;
				}
			}

			if (this.hasComparePointAhead(0)) {
				const compare = this.parseRequiredComparePoint();
				modifiers.push({ kind: "targetSuccess", compare });
				continue;
			}

			this.pos = saved;
			break;
		}

		return modifiers;
	}

	private hasComparePointAhead(offset: number): boolean {
		const remainder = this.source.slice(this.pos + offset);
		return /^(?:<=|>=|<>|!=|<|>|=)/.test(remainder);
	}

	private parseOptionalComparePoint(): ComparePoint | undefined {
		const saved = this.pos;
		this.skipSpaces();
		if (!this.hasComparePointAhead(0)) {
			this.pos = saved;
			return undefined;
		}
		return this.parseRequiredComparePoint();
	}

	private parseRequiredComparePoint(): ComparePoint {
		this.skipSpaces();
		const remainder = this.remaining();
		const operatorMatch = /^(<=|>=|<>|!=|<|>|=)/.exec(remainder);
		if (!operatorMatch?.[1]) {
			throw new DiceNotationError(`Expected a compare point at position ${this.pos}`);
		}
		const operator = operatorMatch[1] as CompareOperator;
		this.pos += operatorMatch[1].length;
		this.skipSpaces();
		const numberMatch = /^([+-]?\d+(?:\.\d+)?)/.exec(this.remaining());
		if (!numberMatch?.[1]) {
			throw new DiceNotationError(`Expected a compare value at position ${this.pos}`);
		}
		this.pos += numberMatch[1].length;
		return { operator, value: Number(numberMatch[1]) };
	}
}

export function parseDiceExpression(source: string): ParsedExpression {
	return new DiceExpressionParser(source).parse();
}
