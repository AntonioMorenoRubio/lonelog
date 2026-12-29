import { NotationParser } from '../src/utils/parser';

describe('Resource Tracking 1.7.0 — wealth', () => {
	beforeEach(() => {
		NotationParser.clearCache();
	});

	test('keeps wealth per owner and reads legacy ownerless wealth', () => {
		const result = NotationParser.parse(`
			[Wealth:Kael|Gold 45|Silver 10]
			[Wealth:Kael|Gold+15|Silver-2]
			[Wealth:Mira|Gold 7]
			[Wealth:Owner2|Copper 3]
			[Wealth:Gold 99]
			[#Wealth:Kael|Gold 999]
		`);

		expect(result.wealthByOwner.get('Kael')?.get('Gold')).toBe('60');
		expect(result.wealthByOwner.get('Kael')?.get('Silver')).toBe('8');
		expect(result.wealthByOwner.get('Mira')?.get('Gold')).toBe('7');
		expect(result.wealthByOwner.get('Owner2')?.get('Copper')).toBe('3');
		expect(result.wealthByOwner.get('')?.get('Gold')).toBe('99');
		expect(result.wealth.get('Gold')).toBe('99');
	});

	test('preserves currency unit suffixes such as gc in absolute values and deltas', () => {
		const result = NotationParser.parse(`
			[Wealth:Reiklanders|Gold 50gc]
			[Wealth:Reiklanders|Gold+35gc]
			[Wealth:Reiklanders|Gold-8gc]
			[Wealth:Warband|Gold 50gc|Silver 5sp]
			[Wealth:Warband|Gold 50gc→60gc]
		`);

		expect(result.wealthByOwner.get('Reiklanders')?.get('Gold')).toBe('77gc');
		expect(result.wealthByOwner.get('Warband')?.get('Gold')).toBe('60gc');
		expect(result.wealthByOwner.get('Warband')?.get('Silver')).toBe('5sp');
	});
});
