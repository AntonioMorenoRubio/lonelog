import {
	TagSyntaxError,
	applyTagOperations,
	applyThreadOperations,
	normalizeLegacyTag,
	parseCanonicalTag,
	parseTagForReading,
	serializeTagExpression,
} from '../src/utils/tag-syntax';

describe('tag syntax', () => {
	test('parses a canonical tag with accumulated values', () => {
		const tag = parseCanonicalTag('[N:Jonah|friendly|injured]');
		expect(tag).toEqual({
			type: 'N',
			name: 'Jonah',
			reference: false,
			operations: [
				{ kind: 'add', value: 'friendly' },
				{ kind: 'add', value: 'injured' },
			],
		});
	});

	test('parses references without operations', () => {
		const tag = parseCanonicalTag('[#N:Jonah|closed]');
		expect(tag.reference).toBe(true);
		expect(tag.operations).toEqual([]);
	});

	test('parses multi-line tags', () => {
		const tag = parseCanonicalTag(`[PC:Jonah
			| trait: friendly, curious
			| HP 8
		]`);
		expect(tag.type).toBe('PC');
		expect(tag.name).toBe('Jonah');
		expect(tag.operations).toEqual([
			{ kind: 'category-set', category: 'trait', values: ['friendly', 'curious'] },
			{ kind: 'number-set', name: 'HP', value: 8 },
		]);
	});

	test('rejects canonical tags that use -> as a tag arrow', () => {
		expect(() => parseCanonicalTag('[N:Guard|alert->unconscious]')).toThrow(TagSyntaxError);
	});

	test('rejects counts embedded in canonical names', () => {
		expect(() => parseCanonicalTag('[N:Bandits×6]')).toThrow(TagSyntaxError);
		expect(() => parseCanonicalTag('[N:Banditsx6]')).toThrow(TagSyntaxError);
		expect(() => parseCanonicalTag('[N:Bandits|×6]')).not.toThrow();
	});

	test('accepts x and × for counts in canonical values', () => {
		expect(parseCanonicalTag('[N:Bandits|x12]').operations).toEqual([
			{ kind: 'count-set', value: 12 },
		]);
		expect(parseCanonicalTag('[N:Bandits|x+2]').operations).toEqual([
			{ kind: 'count-adjust', delta: 2 },
		]);
		expect(parseCanonicalTag('[N:Bandits|×12]').operations).toEqual([
			{ kind: 'count-set', value: 12 },
		]);
	});

	test('normalizes legacy counts in the name into canonical values', () => {
		const tag = parseTagForReading('[N:Bandits×6]');
		expect(tag.name).toBe('Bandits');
		expect(tag.operations).toEqual([{ kind: 'count-set', value: 6 }]);
		expect(serializeTagExpression(tag)).toBe('[N:Bandits|×6]');

		expect(normalizeLegacyTag('[N:Banditsx4]')).toBe('[N:Bandits|×4]');
		expect(normalizeLegacyTag('[N:Bandits×+2]')).toBe('[N:Bandits|×+2]');
		expect(normalizeLegacyTag('[N:Bandits×6|friendly]')).toBe('[N:Bandits|×6|friendly]');
	});

	test('reads the documented legacy tag arrow and serializes it canonically', () => {
		const legacy = '[N:Guard|alert->unconscious]';
		expect(normalizeLegacyTag(legacy)).toBe('[N:Guard|alert>unconscious]');

		const tag = parseTagForReading(legacy);
		expect(tag.operations).toEqual([
			{ kind: 'replace', from: 'alert', to: 'unconscious' },
		]);
		expect(serializeTagExpression(tag)).toBe('[N:Guard|alert>unconscious]');
	});

	test('serializes all operations without emitting ->', () => {
		const tag = parseCanonicalTag('[PC:Jonah|trait:+reckless|status:wounded|-injured|HP+3|×-1|open>closed]');
		expect(serializeTagExpression(tag)).toBe(
			'[PC:Jonah|trait:+reckless|status:wounded|-injured|HP+3|×-1|open>closed]'
		);
	});

	test('accumulates, removes and replaces values', () => {
		const tags = applyTagOperations(
			['friendly', 'injured'],
			[
				{ kind: 'add', value: 'captured' },
				{ kind: 'remove', value: 'injured' },
				{ kind: 'replace', from: 'friendly', to: 'hostile' },
			]
		);
		expect(tags).toEqual(['hostile', 'captured']);
	});

	test('category values replace the previous category content', () => {
		const tags = applyTagOperations(
			['status:alert, wounded', 'trait:brave'],
			[
				{ kind: 'category-set', category: 'status', values: ['unconscious'] },
			]
		);
		expect(tags).toEqual(['status:unconscious', 'trait:brave']);
	});

	test('category + and - update individual entries', () => {
		const initial = ['trait:friendly, curious'];
		const added = applyTagOperations(initial, [
			{ kind: 'category-add', category: 'trait', values: ['reckless'] },
		]);
		expect(added).toEqual(['trait:friendly, curious, reckless']);

		const removed = applyTagOperations(added, [
			{ kind: 'category-remove', category: 'trait', values: ['curious'] },
		]);
		expect(removed).toEqual(['trait:friendly, reckless']);
	});

	test('sets and adjusts numbers by name', () => {
		const tags = applyTagOperations(['HIT 3', 'GRIT 5'], [
			{ kind: 'number-set', name: 'HIT', value: 0 },
			{ kind: 'number-adjust', name: 'GRIT', delta: -2 },
		]);
		expect(tags).toEqual(['HIT 0', 'GRIT 3']);
	});

	test('sets and adjusts counts without going below zero', () => {
		const tags = applyTagOperations(['friendly'], [{ kind: 'count-set', value: 6 }]);
		expect(tags).toEqual(['friendly', '×6']);

		const adjusted = applyTagOperations(tags, [
			{ kind: 'count-adjust', delta: -2 },
			{ kind: 'count-adjust', delta: -10 },
		]);
		expect(adjusted).toEqual(['friendly', '×0']);
	});

	test('threads keep a single state and legacy restatement replaces it', () => {
		const replaced = applyThreadOperations('Open', [
			{ kind: 'replace', from: 'Open', to: 'Closed' },
		]);
		expect(replaced).toBe('Closed');

		const legacyRestatement = applyThreadOperations('Open', [
			{ kind: 'add', value: 'Closed' },
		]);
		expect(legacyRestatement).toBe('Closed');
	});

	test('a reference has no operations to apply', () => {
		const tag = parseTagForReading('[#Thread:Escape]');
		expect(tag.reference).toBe(true);
		expect(tag.operations).toEqual([]);
	});
});
