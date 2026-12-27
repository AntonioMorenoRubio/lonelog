/**
 * Dice expression evaluator for the Lonelog Dice Notation Add-on v1.1.0.
 */

import { DiceNotationError, MAX_DICE_QUANTITY, MAX_MODIFIER_ITERATIONS } from "./types";
import type {
	ComparePoint,
	DiceModifier,
	DiceRandom,
	DiceSidesNode,
	EvaluationContext,
	EvaluationResult,
	ExpressionNode,
	InternalDie,
	InternalPart,
	ResolvedSides,
} from "./types";
import type { RollDisplayPart, RollGroupResult } from "../dice-roller";

export function evaluateExpression(root: ExpressionNode, context: EvaluationContext): EvaluationResult {
	return evaluateNode(root, context);
}

function evaluateNode(node: ExpressionNode, context: EvaluationContext): EvaluationResult {
	switch (node.type) {
		case "number":
			return {
				total: node.value,
				parts: [],
				rolls: [],
				modifier: node.value,
				sides: 6,
				hasComparePoint: false,
			};
		case "unary": {
			const operand = evaluateNode(node.operand, context);
			return {
				total: node.operator === "-" ? -operand.total : operand.total,
				parts: operand.parts,
				groups: operand.groups,
				rolls: operand.rolls,
				modifier: node.operator === "-" ? -operand.modifier : operand.modifier,
				sides: operand.sides,
				hasComparePoint: operand.hasComparePoint,
				isPool: operand.isPool,
				isFate: operand.isFate,
			};
		}
		case "binary": {
			const left = evaluateNode(node.left, context);
			const right = evaluateNode(node.right, context);
			let total: number;
			switch (node.operator) {
				case "+":
					total = left.total + right.total;
					break;
				case "-":
					total = left.total - right.total;
					break;
				case "*":
					total = left.total * right.total;
					break;
				case "/":
					if (right.total === 0) throw new DiceNotationError("Division by zero");
					total = left.total / right.total;
					break;
				case "%":
					if (right.total === 0) throw new DiceNotationError("Modulo by zero");
					total = left.total % right.total;
					break;
				case "^":
					total = Math.pow(left.total, right.total);
					break;
			}
			return {
				total,
				parts: [...left.parts, ...right.parts],
				groups: left.groups ?? right.groups,
				rolls: [...left.rolls, ...right.rolls],
				modifier:
					node.operator === "+" || node.operator === "-"
						? left.modifier + (node.operator === "-" ? -right.modifier : right.modifier)
						: 0,
				sides: left.sides ?? right.sides,
				hasComparePoint: left.hasComparePoint || right.hasComparePoint,
				isPool: left.isPool || right.isPool,
				isFate: left.isFate || right.isFate,
			};
		}
		case "dice":
			return evaluateDiceNode(node, context);
		case "group":
			return evaluateGroupNode(node, context);
	}
}

export function evaluateConstant(node: ExpressionNode): number {
	const result = evaluateNode(node, { random: () => 0 });
	if (result.parts.length > 0 || result.groups) {
		throw new DiceNotationError("Expected a constant expression");
	}
	return result.total;
}

export function resolveSides(node: DiceSidesNode): ResolvedSides {
	if (node.kind === "percent") {
		return { kind: "percent", sides: 100, minFace: 1, maxFace: 100 };
	}
	if (node.kind === "fate") {
		return {
			kind: "fate",
			sides: "f",
			minFace: -1,
			maxFace: 1,
			variant: node.variant,
		};
	}
	const value = node.kind === "number" ? node.value : evaluateConstant(node.expression);
	if (!Number.isInteger(value) || value <= 0) {
		throw new DiceNotationError("Dice sides must be a positive integer");
	}
	return { kind: "standard", sides: value, minFace: 1, maxFace: value };
}

function rollDie(sides: ResolvedSides, random: DiceRandom): number {
	if (sides.kind === "fate") {
		if (sides.variant === 1) {
			const face = Math.floor(random() * 6);
			if (face === 0) return -1;
			if (face === 1) return 1;
			return 0;
		}
		return Math.floor(random() * 3) - 1;
	}
	return Math.floor(random() * (sides.sides as number)) + 1;
}

function compareValues(value: number, compare: ComparePoint): boolean {
	switch (compare.operator) {
		case "=":
			return value === compare.value;
		case "!=":
		case "<>":
			return value !== compare.value;
		case "<":
			return value < compare.value;
		case ">":
			return value > compare.value;
		case "<=":
			return value <= compare.value;
		case ">=":
			return value >= compare.value;
	}
}

function applyMinMax(part: InternalPart, sides: ResolvedSides, modifiers: DiceModifier[]): void {
	for (const modifier of modifiers) {
		if (modifier.kind === "min" && part.value < modifier.value) {
			part.value = modifier.value;
			part.flags.add("min");
		}
	}
	for (const modifier of modifiers) {
		if (modifier.kind === "max" && part.value > modifier.value) {
			part.value = modifier.value;
			part.flags.add("max");
		}
	}
}

function defaultExplodeMatches(value: number, sides: ResolvedSides, compare?: ComparePoint): boolean {
	if (compare) return compareValues(value, compare);
	return value === sides.maxFace;
}

function defaultRerollMatches(value: number, sides: ResolvedSides, compare?: ComparePoint): boolean {
	if (compare) return compareValues(value, compare);
	return value === sides.minFace;
}

function getModifier<T extends DiceModifier["kind"]>(
	modifiers: DiceModifier[],
	kind: T
): Extract<DiceModifier, { kind: T }> | undefined {
	return modifiers.find((modifier): modifier is Extract<DiceModifier, { kind: T }> => modifier.kind === kind);
}

function evaluateDiceNode(node: Extract<ExpressionNode, { type: "dice" }>, context: EvaluationContext): EvaluationResult {
	const countValue = evaluateConstant(node.count);
	if (!Number.isInteger(countValue) || countValue < 1 || countValue > MAX_DICE_QUANTITY) {
		throw new DiceNotationError(`Dice quantity must be between 1 and ${MAX_DICE_QUANTITY}`);
	}
	const count = countValue;
	const sides = resolveSides(node.sides);
	const modifiers = node.modifiers;
	const rolls: number[] = [];
	const instances: InternalDie[] = [];

	for (let index = 0; index < count; index++) {
		const raw = rollDie(sides, context.random);
		rolls.push(raw);
		const part: InternalPart = { value: raw, flags: new Set() };
		applyMinMax(part, sides, modifiers);
		instances.push({
			parts: [part],
			total: part.value,
			dropped: false,
			success: false,
			failure: false,
			criticalSuccess: false,
			criticalFailure: false,
		});
	}

	// Order 3: exploding, compounding and penetrating.
	const explodeModifier = getModifier(modifiers, "explode");
	if (explodeModifier) {
		for (const instance of instances) {
			if (explodeModifier.compound) {
				let combined = 0;
				let current = instance.parts[0] ?? { value: 0, flags: new Set<string>() };
				let triggerValue = current.value;
				combined += current.value;
				let iterations = 0;
				let exploded = false;
				let penetrating = false;
				while (
					defaultExplodeMatches(triggerValue, sides, explodeModifier.compare) &&
					iterations < MAX_MODIFIER_ITERATIONS
				) {
					iterations++;
					exploded = true;
					penetrating = explodeModifier.penetrating;
					const nextRaw = rollDie(sides, context.random);
					rolls.push(nextRaw);
					const adjusted = explodeModifier.penetrating ? nextRaw - 1 : nextRaw;
					const nextPart: InternalPart = { value: adjusted, flags: new Set() };
					applyMinMax(nextPart, sides, modifiers);
					combined += nextPart.value;
					current = nextPart;
					triggerValue = nextRaw;
				}
				const combinedFlags = new Set<string>();
				if (exploded) combinedFlags.add("compounded");
				if (penetrating) combinedFlags.add("penetrating");
				instance.parts = [{ value: combined, flags: combinedFlags }];
				instance.total = combined;
			} else {
				const parts: InternalPart[] = [];
				let current = instance.parts[0] ?? { value: 0, flags: new Set<string>() };
				let triggerValue = current.value;
				parts.push(current);
				let iterations = 0;
				while (
					defaultExplodeMatches(triggerValue, sides, explodeModifier.compare) &&
					iterations < MAX_MODIFIER_ITERATIONS
				) {
					iterations++;
					current.flags.add("exploded");
					if (explodeModifier.penetrating) current.flags.add("penetrating");
					const nextRaw = rollDie(sides, context.random);
					rolls.push(nextRaw);
					const adjusted = explodeModifier.penetrating ? nextRaw - 1 : nextRaw;
					const nextPart: InternalPart = { value: adjusted, flags: new Set() };
					applyMinMax(nextPart, sides, modifiers);
					parts.push(nextPart);
					current = nextPart;
					triggerValue = nextRaw;
				}
				instance.parts = parts;
				instance.total = parts.reduce((sum, part) => sum + part.value, 0);
			}
		}
	}

	// Order 4: re-roll.
	const rerollModifier = getModifier(modifiers, "reroll");
	if (rerollModifier) {
		for (const instance of instances) {
			let iterations = 0;
			while (
				defaultRerollMatches(instance.total, sides, rerollModifier.compare) &&
				(iterations === 0 || !rerollModifier.once) &&
				iterations < MAX_MODIFIER_ITERATIONS
			) {
				iterations++;
				const raw = rollDie(sides, context.random);
				rolls.push(raw);
				const part: InternalPart = { value: raw, flags: new Set() };
				applyMinMax(part, sides, modifiers);
				instance.parts = [part];
				instance.total = part.value;
			}
		}
	}

	// Order 5: unique.
	const uniqueModifier = getModifier(modifiers, "unique");
	if (uniqueModifier) {
		const seen = new Set<number>();
		for (const instance of instances) {
			const duplicate = seen.has(instance.total);
			const matches = !uniqueModifier.compare || compareValues(instance.total, uniqueModifier.compare);
			if (duplicate && matches) {
				let iterations = 0;
				do {
					iterations++;
					const raw = rollDie(sides, context.random);
					rolls.push(raw);
					const part: InternalPart = { value: raw, flags: new Set() };
					applyMinMax(part, sides, modifiers);
					instance.parts = [part];
					instance.total = part.value;
				} while (
					seen.has(instance.total) &&
					!uniqueModifier.once &&
					iterations < MAX_MODIFIER_ITERATIONS
				);
			}
			seen.add(instance.total);
		}
	}

	// Order 6: keep.
	const keepModifier = getModifier(modifiers, "keep");
	if (keepModifier) {
		const sorted = [...instances].sort((a, b) => b.total - a.total);
		const ordered = keepModifier.mode === "l" ? [...sorted].reverse() : sorted;
		const kept = new Set(ordered.slice(0, Math.max(0, keepModifier.count)));
		for (const instance of instances) {
			if (!kept.has(instance)) instance.dropped = true;
		}
	}

	// Order 7: drop.
	const dropModifier = getModifier(modifiers, "drop");
	if (dropModifier) {
		const sorted = [...instances].sort((a, b) => b.total - a.total);
		const ordered = dropModifier.mode === "h" ? sorted : [...sorted].reverse();
		for (const instance of ordered.slice(0, Math.max(0, dropModifier.count))) {
			instance.dropped = true;
		}
	}

	// Order 8: target success/failure.
	const targetSuccess = getModifier(modifiers, "targetSuccess");
	const targetFailure = getModifier(modifiers, "targetFailure");
	let poolTotal: number | undefined;
	if (targetSuccess || targetFailure) {
		let successes = 0;
		let failures = 0;
		for (const instance of instances) {
			if (instance.dropped) continue;
			if (targetSuccess && compareValues(instance.total, targetSuccess.compare)) {
				instance.success = true;
				successes++;
			}
			if (targetFailure && compareValues(instance.total, targetFailure.compare)) {
				instance.failure = true;
				failures++;
			}
		}
		poolTotal = successes - failures;
	}

	// Order 9: critical success.
	const criticalSuccess = getModifier(modifiers, "criticalSuccess");
	if (criticalSuccess) {
		for (const instance of instances) {
			const matches = criticalSuccess.compare
				? compareValues(instance.total, criticalSuccess.compare)
				: instance.total === sides.maxFace;
			if (matches) instance.criticalSuccess = true;
		}
	}

	// Order 10: critical failure.
	const criticalFailure = getModifier(modifiers, "criticalFailure");
	if (criticalFailure) {
		for (const instance of instances) {
			const matches = criticalFailure.compare
				? compareValues(instance.total, criticalFailure.compare)
				: instance.total === sides.minFace;
			if (matches) instance.criticalFailure = true;
		}
	}

	// Order 11: sort.
	const sortModifier = getModifier(modifiers, "sort");
	if (sortModifier) {
		instances.sort((a, b) => sortModifier.direction === "d" ? b.total - a.total : a.total - b.total);
	}

	for (const instance of instances) {
		for (const part of instance.parts) {
			if (instance.dropped) part.flags.add("dropped");
			if (instance.success) part.flags.add("success");
			if (instance.failure) part.flags.add("failure");
			if (instance.criticalSuccess) part.flags.add("criticalSuccess");
			if (instance.criticalFailure) part.flags.add("criticalFailure");
		}
	}

	const total = poolTotal ?? instances.reduce((sum, instance) => sum + (instance.dropped ? 0 : instance.total), 0);
	const parts = formatInstanceParts(instances, sides);
	const hasComparePoint = modifiers.some((modifier) =>
		modifier.kind === "explode" ||
		modifier.kind === "reroll" ||
		modifier.kind === "unique" ||
		modifier.kind === "targetSuccess" ||
		modifier.kind === "targetFailure" ||
		modifier.kind === "criticalSuccess" ||
		modifier.kind === "criticalFailure"
	);

	return {
		total,
		parts,
		rolls,
		modifier: 0,
		sides: sides.sides,
		hasComparePoint,
		isPool: Boolean(targetSuccess || targetFailure),
		isFate: sides.kind === "fate",
	};
}

function formatInstanceParts(instances: InternalDie[], sides: ResolvedSides): RollDisplayPart[] {
	const parts: RollDisplayPart[] = [];
	for (const instance of instances) {
		for (const part of instance.parts) {
			parts.push({
				value: part.value,
				label: formatDieLabel(part, sides),
				flags: Array.from(part.flags),
			});
		}
	}
	return parts;
}

function formatDieLabel(part: InternalPart, sides: ResolvedSides): string {
	const flags = part.flags;
	let base: string;
	if (sides.kind === "fate") {
		base = part.value > 0 ? "+" : part.value < 0 ? "-" : "0";
	} else {
		base = String(part.value);
	}

	let suffix = "";
	if (flags.has("exploded") || flags.has("compounded") || flags.has("penetrating")) {
		suffix += flags.has("compounded") ? "!!" : "!";
		if (flags.has("penetrating")) suffix += "p";
	}
	if (flags.has("dropped")) suffix += "d";
	if (flags.has("criticalSuccess")) suffix += "**";
	else if (flags.has("success")) suffix += "*";
	if (flags.has("criticalFailure")) suffix += "__";
	else if (flags.has("failure")) suffix += "_";
	if (flags.has("min")) suffix += "^";
	if (flags.has("max")) suffix += "v";
	return `${base}${suffix}`;
}

function evaluateGroupNode(node: Extract<ExpressionNode, { type: "group" }>, context: EvaluationContext): EvaluationResult {
	const childResults = node.parts.map((part) => evaluateNode(part, context));
	const groups: RollGroupResult[] = childResults.map((child) => ({
		total: child.total,
		parts: child.parts,
	}));

	const modifiers = node.modifiers;
	const keepModifier = getModifier(modifiers, "keep");
	if (keepModifier && groups.length > 1) {
		const sorted = [...groups].sort((a, b) => b.total - a.total);
		const ordered = keepModifier.mode === "l" ? [...sorted].reverse() : sorted;
		const kept = new Set(ordered.slice(0, Math.max(0, keepModifier.count)));
		for (const group of groups) {
			if (!kept.has(group)) group.dropped = true;
		}
	}

	const dropModifier = getModifier(modifiers, "drop");
	if (dropModifier && groups.length > 1) {
		const sorted = [...groups].sort((a, b) => b.total - a.total);
		const ordered = dropModifier.mode === "h" ? sorted : [...sorted].reverse();
		for (const group of ordered.slice(0, Math.max(0, dropModifier.count))) {
			group.dropped = true;
		}
	}

	const targetSuccess = getModifier(modifiers, "targetSuccess");
	const targetFailure = getModifier(modifiers, "targetFailure");
	let poolTotal: number | undefined;
	if (targetSuccess || targetFailure) {
		let successes = 0;
		let failures = 0;
		for (const group of groups) {
			if (group.dropped) continue;
			if (targetSuccess && compareValues(group.total, targetSuccess.compare)) {
				group.success = true;
				successes++;
			}
			if (targetFailure && compareValues(group.total, targetFailure.compare)) {
				group.failure = true;
				failures++;
			}
		}
		poolTotal = successes - failures;
	}

	const sortModifier = getModifier(modifiers, "sort");
	if (sortModifier) {
		groups.sort((a, b) => sortModifier.direction === "d" ? b.total - a.total : a.total - b.total);
		for (const group of groups) {
			group.parts = [...group.parts].sort((a, b) =>
				sortModifier.direction === "d" ? b.value - a.value : a.value - b.value
			);
		}
	}

	const total = poolTotal ?? groups.reduce((sum, group) => sum + (group.dropped ? 0 : group.total), 0);
	const parts = groups.flatMap((group) => group.parts);
	const hasComparePoint = modifiers.some((modifier) =>
		modifier.kind === "targetSuccess" ||
		modifier.kind === "targetFailure" ||
		modifier.kind === "criticalSuccess" ||
		modifier.kind === "criticalFailure"
	) || childResults.some((child) => child.hasComparePoint);

	return {
		total,
		parts,
		groups,
		rolls: childResults.flatMap((child) => child.rolls),
		modifier: 0,
		sides: childResults[0]?.sides ?? 6,
		hasComparePoint,
		isPool: Boolean(targetSuccess || targetFailure),
		isFate: childResults.some((child) => child.isFate),
	};
}
