import { NotationParser } from '../src/utils/parser';

describe('Resource Tracking slots', () => {
	beforeEach(() => {
		NotationParser.clearCache();
	});

	test('supports freeform localized slot names and parses their content as a normal object', () => {
		const result = NotationParser.parse(`
			[Inv:Hueco 1|Short Sword]
			[Inv:Ranura 2|Shield|cracked]
			[Inv:Caja Fuerte 3|Torch×3]
		`);

		const slot1 = result.inventory.get('Hueco 1');
		const sword = result.inventory.get('Short Sword');
		expect(slot1?.isContainer).toBe(true);
		expect(slot1?.slotNumber).toBe(1);
		expect(slot1?.slotState).toBe('item');
		expect(sword?.quantity).toBe('1');
		expect(sword?.slotParent).toBe('Hueco 1');
		expect(sword?.where).toBe('Hueco 1');
		expect(sword?.properties).toContain('where:Hueco 1');

		const shield = result.inventory.get('Shield');
		expect(result.inventory.get('Ranura 2')?.isContainer).toBe(true);
		expect(shield?.properties).toEqual(['cracked', 'where:Ranura 2']);
		expect(shield?.where).toBe('Ranura 2');

		const torch = result.inventory.get('Torch');
		expect(result.inventory.get('Caja Fuerte 3')?.isContainer).toBe(true);
		expect(torch?.quantity).toBe('3');
		expect(torch?.where).toBe('Caja Fuerte 3');
	});

	test('parses explicit quantities and properties after the slot content separator', () => {
		const result = NotationParser.parse(`
			[Inv:Hueco 1|Potion|×2|d4|great]
			[Inv:Hueco 2|Rope|50 ft]
			[Inv:Hueco 3|Rope 50ft]
		`);

		const potion = result.inventory.get('Potion');
		expect(potion?.quantity).toBe('2');
		expect(potion?.properties).toEqual(['d4', 'great', 'where:Hueco 1']);

		const rope = result.inventory.get('Rope');
		expect(rope?.quantity).toBe('1');
		expect(rope?.properties).toEqual(['50 ft', 'where:Hueco 2']);

		const namedRope = result.inventory.get('Rope 50ft');
		expect(namedRope?.quantity).toBe('1');
		expect(namedRope?.properties).toEqual(['where:Hueco 3']);
	});

	test('marks empty and occupied slots without creating fake items', () => {
		const result = NotationParser.parse(`
			[Inv:Vacío 4|empty]
			[Inv:Ocupado 5|occupied]
		`);

		expect(result.inventory.get('Vacío 4')?.isContainer).toBe(true);
		expect(result.inventory.get('Vacío 4')?.slotState).toBe('empty');
		expect(result.inventory.get('Ocupado 5')?.isContainer).toBe(true);
		expect(result.inventory.get('Ocupado 5')?.slotState).toBe('occupied');
		expect(result.inventory.has('empty')).toBe(false);
		expect(result.inventory.has('occupied')).toBe(false);
	});

	test('expands empty slot ranges into individual slots with the same prefix', () => {
		const result = NotationParser.parse(`
			[Inv:Hueco 6-10|empty]
			[Inv:Ranura 11-13|empty]
		`);

		expect(result.inventory.has('Hueco 6-10')).toBe(false);
		for (const n of [6, 7, 8, 9, 10]) {
			const slot = result.inventory.get(`Hueco ${n}`);
			expect(slot?.isContainer).toBe(true);
			expect(slot?.slotState).toBe('empty');
			expect(slot?.slotNumber).toBe(n);
		}
		for (const n of [11, 12, 13]) {
			const slot = result.inventory.get(`Ranura ${n}`);
			expect(slot?.slotState).toBe('empty');
		}
	});

	test('records explicit occupancy without inferring it from occupies N slots', () => {
		const result = NotationParser.parse(`
			[Inv:Hueco 6|Golden Idol|heavy|occupies 2 slots]
			[Inv:Hueco 7|occupied]
			[Inv:Hueco 8|Golden Idol 2|occupies 2 slots]
		`);

		const idol = result.inventory.get('Golden Idol');
		expect(idol?.quantity).toBe('1');
		expect(idol?.where).toBe('Hueco 6');
		expect(idol?.properties).toEqual(['heavy', 'occupies 2 slots', 'where:Hueco 6']);
		expect(result.inventory.get('Hueco 6')?.slotState).toBe('item');
		expect(result.inventory.get('Hueco 7')?.slotState).toBe('occupied');
		expect(result.inventory.get('Hueco 8')?.slotState).toBe('item');
		expect(result.inventory.has('Hueco 9')).toBe(false);
	});

	test('distinguishes count-bearing containers from count-less slots', () => {
		const result = NotationParser.parse(`
			[Inv:Backpack 1|×1]
			[Inv:Hueco 1|Sword]
		`);

		const backpack = result.inventory.get('Backpack 1');
		expect(backpack?.quantity).toBe('1');
		expect(backpack?.isContainer).toBe(false);
		expect(result.inventory.get('Hueco 1')?.isContainer).toBe(true);
		expect(result.inventory.get('Sword')?.where).toBe('Hueco 1');
	});

	test('moves a repeated slot content item to its last declared slot', () => {
		const result = NotationParser.parse(`
			[Inv:Hueco 1|Sword]
			[Inv:Hueco 2|Sword]
		`);

		const sword = result.inventory.get('Sword');
		expect(sword?.where).toBe('Hueco 2');
		expect(sword?.slotParent).toBe('Hueco 2');
		expect(sword?.properties).toContain('where:Hueco 2');
		expect(sword?.properties).not.toContain('where:Hueco 1');
	});

	test('moves an item out of a slot to carried without leaving it attached to the slot', () => {
		const result = NotationParser.parse(`
			[Inv:Hueco 1|Rope]
			[Inv:Rope|where:carried]
		`);

		const rope = result.inventory.get('Rope');
		expect(rope?.where).toBe('carried');
		expect(rope?.slotParent).toBeUndefined();
		expect(rope?.properties).toEqual(['where:carried']);
		expect(result.inventory.get('Hueco 1')?.slotState).toBe('empty');
	});

	test('moves an inline slot item into a count-bearing container', () => {
		const result = NotationParser.parse(`
			[Inv:Backpack 1|×1]
			[Inv:Hueco 1|Rope]
			[Inv:Rope|where:Backpack 1]
		`);

		const rope = result.inventory.get('Rope');
		const backpack = result.inventory.get('Backpack 1');
		expect(backpack?.quantity).toBe('1');
		expect(backpack?.isContainer).toBe(false);
		expect(rope?.where).toBe('Backpack 1');
		expect(rope?.slotParent).toBeUndefined();
		expect(rope?.properties).toEqual(['where:Backpack 1']);
		expect(result.inventory.get('Hueco 1')?.slotState).toBe('empty');
	});

	test('removes where with category removal and leaves the item loose', () => {
		const result = NotationParser.parse(`
			[Inv:Hueco 1|Knife]
			[Inv:Knife|where:-Hueco 1]
		`);

		const knife = result.inventory.get('Knife');
		expect(knife?.where).toBeUndefined();
		expect(knife?.slotParent).toBeUndefined();
		expect(knife?.properties).toEqual([]);
		expect(result.inventory.get('Hueco 1')?.slotState).toBe('empty');
	});
});
