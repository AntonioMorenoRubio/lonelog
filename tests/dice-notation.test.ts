import { AdvancedDiceRoller } from '../src/utils/advanced-dice-roller';
import { DiceRoller, RollResult } from '../src/utils/dice-roller';
import { isValidDiceExpression, isValidSimpleDiceExpression } from '../src/utils/dice-notation';
import { RollManager } from '../src/utils/roll-manager';

const randomForFaces = (faces: number[], sides = 6): (() => number) => {
	let index = 0;
	return () => {
		const face = faces[index++] ?? 1;
		return (face - 1) / sides + 0.000001;
	};
};

const randomForValues = (values: number[]): (() => number) => {
	let index = 0;
	return () => values[index++] ?? 0;
};

describe('Dice Notation Add-on', () => {
	test('rolls standard dice, percentile dice and Fate dice', () => {
		const d6 = AdvancedDiceRoller.roll('d6', randomForFaces([4]));
		expect(d6?.total).toBe(4);
		expect(d6?.parts?.[0]?.label).toBe('4');

		const percentile = AdvancedDiceRoller.roll('d%', () => 0.9999);
		expect(percentile?.total).toBe(100);
		expect(percentile?.sides).toBe(100);

		const fate = AdvancedDiceRoller.roll('4dF', randomForValues([0, 1 / 3, 2 / 3, 0]));
		expect(fate?.total).toBe(-1);
		expect(fate?.parts?.map((part) => part.label)).toEqual(['-', '0', '+', '-']);
	});

	test('dF.1 rolls a variant Fate die and never becomes a flat +1 modifier', () => {
		expect(AdvancedDiceRoller.roll('dF.1', randomForValues([0]))?.total).toBe(-1);
		expect(AdvancedDiceRoller.roll('dF.1', randomForValues([1 / 6]))?.total).toBe(1);
		expect(AdvancedDiceRoller.roll('dF.1', randomForValues([2 / 6]))?.total).toBe(0);

		const two = AdvancedDiceRoller.roll('2dF.1', randomForValues([1 / 6, 1 / 6]));
		expect(two?.total).toBe(2);
		expect(two?.parts?.map((part) => part.label)).toEqual(['+', '+']);
	});

	test('supports keep, drop, reroll, unique, min/max and sorting', () => {
		const dropLowest = AdvancedDiceRoller.roll('4d6dl1', randomForFaces([6, 5, 4, 2]));
		expect(dropLowest?.total).toBe(15);
		expect(dropLowest?.parts?.map((part) => part.label)).toEqual(['6', '5', '4', '2d']);

		const keepHighest = AdvancedDiceRoller.roll('4d6kh3', randomForFaces([6, 5, 4, 2]));
		expect(keepHighest?.total).toBe(15);

		const dropShort = AdvancedDiceRoller.roll('4d6d1', randomForFaces([6, 5, 4, 2]));
		expect(dropShort?.total).toBe(15);

		const dropHighest = AdvancedDiceRoller.roll('4d6dh1', randomForFaces([6, 5, 4, 2]));
		expect(dropHighest?.total).toBe(11);

		const keepLowest = AdvancedDiceRoller.roll('2d20kl1', randomForFaces([20, 10], 20));
		expect(keepLowest?.total).toBe(10);

		const rerolled = AdvancedDiceRoller.roll('2d6r', randomForFaces([1, 4, 3]));
		expect(rerolled?.total).toBe(7);
		expect(rerolled?.parts?.map((part) => part.label)).toEqual(['3', '4']);

		const minRoll = AdvancedDiceRoller.roll('4d6min3', randomForFaces([1, 2, 3, 4]));
		expect(minRoll?.total).toBe(13);
		expect(minRoll?.parts?.map((part) => part.label)).toEqual(['3^', '3^', '3', '4']);

		const maxRoll = AdvancedDiceRoller.roll('4d6max3', randomForFaces([6, 5, 3, 2]));
		expect(maxRoll?.total).toBe(11);
		expect(maxRoll?.parts?.map((part) => part.label)).toEqual(['3v', '3v', '3', '2']);

		const sorted = AdvancedDiceRoller.roll('4d6s', randomForFaces([4, 1, 5, 2]));
		expect(sorted?.total).toBe(12);
		expect(sorted?.parts?.map((part) => part.label)).toEqual(['1', '2', '4', '5']);

		const sortedDesc = AdvancedDiceRoller.roll('4d6sd', randomForFaces([4, 1, 5, 2]));
		expect(sortedDesc?.parts?.map((part) => part.label)).toEqual(['5', '4', '2', '1']);

		const unique = AdvancedDiceRoller.roll('2d10u', randomForValues([
			(5 - 1) / 10 + 0.0000001,
			(5 - 1) / 10 + 0.0000001,
			(7 - 1) / 10 + 0.0000001,
		]));
		expect(unique?.total).toBe(12);
	});

	test('supports exploding, compounding and penetrating dice with compare triggers', () => {
		const exploding = AdvancedDiceRoller.roll('2d6!', randomForFaces([6, 6, 2, 4]));
		expect(exploding?.total).toBe(18);
		expect(exploding?.parts?.map((part) => part.label)).toEqual(['6!', '2', '6!', '4']);

		const compound = AdvancedDiceRoller.roll('2d6!!', randomForFaces([6, 6, 2, 4]));
		expect(compound?.total).toBe(18);
		expect(compound?.parts?.map((part) => part.label)).toEqual(['8!!', '10!!']);

		const penetrating = AdvancedDiceRoller.roll('2d6!p', randomForFaces([6, 6, 6, 4, 1]));
		expect(penetrating?.total).toBe(20);
		expect(penetrating?.parts?.map((part) => part.label)).toEqual(['6!p', '5!p', '3', '6!p', '0']);

		const triggered = AdvancedDiceRoller.roll('2d6!>4', randomForFaces([5, 2]));
		expect(triggered?.total).toBe(8);
		expect(triggered?.parts?.map((part) => part.label)).toEqual(['5!', '1', '2']);
	});

	test('supports target-success pools, failures and critical markers', () => {
		const pool = AdvancedDiceRoller.roll('5d6>=5', randomForFaces([1, 5, 6, 2, 4]));
		expect(pool?.total).toBe(2);
		expect(pool?.parts?.map((part) => part.label)).toEqual(['1', '5*', '6*', '2', '4']);

		const failures = AdvancedDiceRoller.roll('4d6>4f<3', randomForFaces([2, 5, 4, 5]));
		expect(failures?.total).toBe(1);

		const criticalSuccess = AdvancedDiceRoller.roll('2d20cs', randomForFaces([4, 20], 20));
		expect(criticalSuccess?.total).toBe(24);
		expect(criticalSuccess?.parts?.map((part) => part.label)).toEqual(['4', '20**']);

		const criticalFailure = AdvancedDiceRoller.roll('2d20cf', randomForFaces([4, 1], 20));
		expect(criticalFailure?.total).toBe(5);
		expect(criticalFailure?.parts?.map((part) => part.label)).toEqual(['4', '1__']);
	});

	test('supports groups and arithmetic', () => {
		const group = AdvancedDiceRoller.roll('{4d6, 2d10, d4}', randomForValues([
			0, 1 / 6, 2 / 6, 3 / 6,
			4 / 10, 5 / 10,
			2 / 4,
		]));
		expect(group?.total).toBe(10 + 11 + 3);
		expect(group?.groups).toHaveLength(3);

		const keptGroup = AdvancedDiceRoller.roll('{4d10, 5d6, 2d10}k2', randomForValues([
			9 / 10, 9 / 10, 9 / 10, 9 / 10,
			0, 0, 0, 0, 0,
			7 / 10, 7 / 10,
		]));
		expect(keptGroup?.total).toBe(40 + 16);

		const targetGroup = AdvancedDiceRoller.roll('{3d20+5}>40', randomForValues([9 / 20, 19 / 20, 19 / 20]));
		expect(targetGroup?.total).toBe(1);

		expect(AdvancedDiceRoller.roll('3d(2*6)', randomForFaces([6, 6, 6], 12))?.total).toBe(18);
		expect(AdvancedDiceRoller.roll('(4-2)d10', randomForFaces([4, 6], 10))?.total).toBe(10);
		expect(AdvancedDiceRoller.roll('1d6+2*3', randomForFaces([4]))?.total).toBe(10);
		expect(AdvancedDiceRoller.roll('(1d6+2)*3', randomForFaces([4]))?.total).toBe(18);
		expect(AdvancedDiceRoller.roll('2d6/2', randomForFaces([4, 6]))?.total).toBe(5);
	});

	test('ignores descriptions and roll context while rolling', () => {
		const withContext = AdvancedDiceRoller.roll(
			'Strike +[flanking] -[wounded] 2d6+2',
			randomForFaces([4, 3])
		);
		expect(withContext?.total).toBe(9);

		const withDescription = AdvancedDiceRoller.roll(
			'4d6 // Ice damage 5d10+7',
			randomForFaces([1, 2, 3, 4])
		);
		expect(withDescription?.total).toBe(10);
	});

	test('rejects invalid dice expressions and limits iterations', () => {
		expect(AdvancedDiceRoller.roll('0d10')).toBeNull();
		expect(AdvancedDiceRoller.roll('1000d6')).toBeNull();
		expect(AdvancedDiceRoller.roll('-1d20')).toBeNull();
		expect(AdvancedDiceRoller.roll('d0')).toBeNull();

		const exploding = AdvancedDiceRoller.roll('1d10!>0', () => 0.5);
		expect(exploding).not.toBeNull();
		expect(exploding?.rolls.length).toBeLessThanOrEqual(1001);
	});
});

describe('Dice notation line formatting', () => {
	const settings = {
		enableDiceNotationAddon: true,
		diceDetailMode: true,
		diceHighLabel: 'High',
		showDiceHigh: true,
		diceLowLabel: 'Low',
		showDiceLow: true,
	} as never;

	test('formats individual results in brackets before the total and omits old High/Low annotations', () => {
		const result: RollResult = {
			notation: '4d6',
			total: 15,
			rolls: [6, 5, 4, 2],
			modifier: 0,
			sides: 6,
			parts: [
				{ value: 6, label: '6' },
				{ value: 5, label: '5' },
				{ value: 4, label: '4' },
				{ value: 2, label: '2d' },
			],
		};
		const formatted = AdvancedDiceRoller.roll('4d6dl1', randomForFaces([6, 5, 4, 2]));
		expect(formatted).not.toBeNull();
		if (formatted) {
			expect(DiceRoller.formatResult('d: 4d6dl1', {
				...result,
				parts: formatted.parts,
				hasComparePoint: false,
			}, { detailMode: true })).toBe('d: 4d6dl1[6, 5, 4, 2d]=15');
		}
	});

	test('uses a space before the result when the expression has a compare point', () => {
		const originalRandom = Math.random;
		const values = [0.84, 0.1, 0.1, 0.1, 0.1];
		let index = 0;
		Math.random = () => values[index++] ?? 0;

		try {
			const line = 'd: Attack 5d6>=5 =2 -> Hit';
			const result = RollManager.processLine(line, settings, new Map());
			expect(result).toContain('5d6>=5');
			expect(result).toContain(' =');
			expect(result).toContain('-> Hit');
		} finally {
			Math.random = originalRandom;
		}
	});

	test('rolls d% and dF.1 through RollManager', () => {
		const originalRandom = Math.random;
		let index = 0;
		const values = [0.9999, 1 / 6];
		Math.random = () => values[index++] ?? 0;

		try {
			expect(RollManager.processLine('d: d%', settings, new Map())).toContain('d%');
			expect(RollManager.processLine('d: dF.1', settings, new Map())).toContain('dF.1');
		} finally {
			Math.random = originalRandom;
		}
	});
});

describe('Dice notation Lonelog line integration', () => {
	const addonSettings = {
		enableDiceNotationAddon: true,
		diceDetailMode: true,
		diceHighLabel: 'High',
		showDiceHigh: true,
		diceLowLabel: 'Low',
		showDiceLow: true,
	} as never;
	const baseSettings = {
		enableDiceNotationAddon: false,
		diceDetailMode: true,
		diceHighLabel: 'High',
		showDiceHigh: true,
		diceLowLabel: 'Low',
		showDiceLow: true,
	} as never;

	const withRandom = <T>(values: number[], callback: () => T): T => {
		const original = Math.random;
		let index = 0;
		Math.random = () => values[index++] ?? 0;
		try {
			return callback();
		} finally {
			Math.random = original;
		}
	};

	test('keeps labels, context, target and outcome while formatting canonically', () => {
		const result = withRandom([0.84, 0.67, 0.34, 0.17], () =>
			RollManager.processLine(
				'd: Strike +[flanking] -[wounded] 2d6+2=9 -> Hit',
				addonSettings,
				new Map()
			)
		);
		expect(result).toMatch(/^d: Strike \+\[flanking\] -\[wounded\] 2d6\+2\[.*\]=13 -> Hit$/);
	});

	test('rolls multiple expressions with descriptions on one line', () => {
		const result = withRandom([0.84, 0.67, 0.34, 0.17, 0.84, 0.67, 0.34, 0.17], () =>
			RollManager.processLine(
				'd: 4d6dl1 // STR=15, 4d6dl1 // DEX=12',
				addonSettings,
				new Map()
			)
		);
		expect(result).toContain('// STR=15');
		expect(result).toContain('// DEX=12');
		expect(result.match(/\[.*?\]=/g)?.length).toBe(2);
	});

	test('does not roll dice written inside a description block', () => {
		const result = withRandom([0.5], () =>
			RollManager.processLine('d: 4d6 /* Ice damage 5d10+7 */', addonSettings, new Map())
		);
		expect(result).toContain('4d6');
		expect(result).toContain('/* Ice damage 5d10+7 */');
		expect(result).not.toContain('5d10+7=');
	});

	test('supports compare-point results with the required space', () => {
		const result = withRandom([0.9, 0.1, 0.1, 0.1, 0.1], () =>
			RollManager.processLine('d: Attack 5d6>=5 =2 -> Hit', addonSettings, new Map())
		);
		expect(result).toContain('5d6>=5');
		expect(result).toContain(' =');
		expect(result).toContain('-> Hit');

		const pool = withRandom([0.9, 0.9, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1], () =>
			RollManager.processLine('d: Sixes 10d6=6 =2 -> Two hits', addonSettings, new Map())
		);
		expect(pool).toContain('10d6=6');
		expect(pool).toContain(' =');
	});

	test('supports d(Damage): lines', () => {
		const notation = DiceRoller.extractNotation('d(Damage):2d6+1');
		expect(notation).toBe('2d6+1');
		const result = withRandom([0.5, 0.5], () =>
			RollManager.processLine('d(Damage):2d6+1', addonSettings, new Map())
		);
		expect(result).toMatch(/^d\(Damage\):2d6\+1\[.*\]=9$/);
	});

	test('keeps advanced expressions disabled when the add-on is off', () => {
		const advancedLines = [
			'd: 3d(2*6)=11',
			'd: (4-2)d10[8]=10',
			'd: (1d6+2)*3[1]=6',
			'd: 4d6/2[4, 6, 4, 5]=21',
			'd: 4d6dl1[6, 6, 4, 3d]=16 -> STR 15',
			'd: Advantage 2d20kh1',
			'd: 5d6>=5',
			'd: 2d6!',
			'd: d%',
			'd: dF.1',
			'd: 10d6=6 =2',
			'd: 0d10=0',
			'd: 1000d6=10',
			'd: -1d20[9]=9',
			'd: d0=1',
		];
		for (const line of advancedLines) {
			expect(RollManager.processLine(line, baseSettings, new Map())).toBe(line);
		}
		expect(DiceRoller.roll('4d6/2')).toBeNull();
		expect(DiceRoller.roll('1000d6')).toBeNull();
		expect(DiceRoller.roll('-1d20')).toBeNull();
	});

	test('keeps core simple dice and legacy line formats working when the add-on is off', () => {
		const originalRandom = Math.random;
		Math.random = () => 0.5;
		try {
			expect(RollManager.processLine('d: d6', baseSettings, new Map())).toBe('d: d6[4]=4');
			expect(RollManager.processLine('d: 2d6+3', baseSettings, new Map())).toBe('d: 2d6+3[4, 4]=11');
			expect(RollManager.processLine('d: Stealth d6=5 vs TN 4 -> Success', baseSettings, new Map()))
				.toBe('d: Stealth d6[4]=4 vs TN 4 -> Success');
			expect(RollManager.processLine('d: d20=8 ≤ 12 -> Success', baseSettings, new Map()))
				.toBe('d: d20[11]=11 ≤ 12 -> Success');
			expect(RollManager.processLine('tbl: Loot d100=42 -> A broken sword', baseSettings, new Map()))
				.toBe('tbl: Loot d100[51]=51 -> A broken sword');
			expect(RollManager.processLine('d(Damage):2d6+1', baseSettings, new Map()))
				.toBe('d(Damage):2d6+1[4, 4]=9');
			expect(RollManager.processLine('d: Stealth d6 [cover] -1 -> Success', baseSettings, new Map()))
				.toBe('d: Stealth d6 [cover] -1[4]=3 -> Success');
		} finally {
			Math.random = originalRandom;
		}
	});

	test('distinguishes full, simple and invalid dice expressions', () => {
		expect(isValidDiceExpression('4d6/2')).toBe(true);
		expect(isValidSimpleDiceExpression('4d6/2')).toBe(false);
		expect(isValidSimpleDiceExpression('2d6+3')).toBe(true);
		expect(isValidSimpleDiceExpression('4dF')).toBe(true);
		expect(isValidSimpleDiceExpression('dF.1')).toBe(false);
		expect(isValidSimpleDiceExpression('dF.2')).toBe(false);
		expect(isValidSimpleDiceExpression('d%')).toBe(false);
		expect(isValidDiceExpression('0d10')).toBe(false);
		expect(isValidDiceExpression('1000d6')).toBe(false);
		expect(isValidDiceExpression('-1d20')).toBe(false);
		expect(isValidDiceExpression('d0')).toBe(false);
	});

	test('does not treat oracle likelihoods or tables as dice expressions', () => {
		expect(DiceRoller.extractNotation('? Is the gate guarded? (50/50)')).toBeNull();
		expect(DiceRoller.extractNotation('tbl: Loot d100=42 -> A broken sword')).toBe('d100');
	});

	test('normalizes old detail results when rolling again', () => {
		const legacy = 'd: 2d6=5,2  (High=5) (Low=2) = 7';
		const result = withRandom([0.84, 0.67], () =>
			RollManager.processLine(legacy, addonSettings, new Map())
		);
		expect(result).toBe('d: 2d6[6, 5]=11');
	});
});
