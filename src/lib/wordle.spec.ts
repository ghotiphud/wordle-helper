import { describe, it, expect } from 'vitest';
import { filterWords, parseConstraints, getEliminationWords, buildWordIndex } from './wordle';

describe('parseConstraints', () => {
	it('should parse correct positions', () => {
		const result = parseConstraints('a..e.', '', '');
		expect(result.constraints.correct).toEqual(['a', null, null, 'e', null]);
		expect(result.conflicts).toEqual([]);
	});

	it('should parse present letters', () => {
		const result = parseConstraints('', 'ab', '');
		expect(result.constraints.present).toEqual(new Set(['a', 'b']));
	});

	it('should parse absent letters', () => {
		const result = parseConstraints('', '', 'xyz');
		expect(result.constraints.absent).toEqual(new Set(['x', 'y', 'z']));
	});

	it('should handle empty inputs', () => {
		const result = parseConstraints('', '', '');
		expect(result.constraints.correct).toEqual([null, null, null, null, null]);
		expect(result.constraints.present.size).toBe(0);
		expect(result.constraints.absent.size).toBe(0);
		expect(result.constraints.wrongPosition).toHaveLength(5);
		for (const set of result.constraints.wrongPosition) {
			expect(set.size).toBe(0);
		}
	});

	it('should parse wrong-position letters', () => {
		const result = parseConstraints('', '', '', ['a', 'b', '', '', '']);
		expect(result.constraints.wrongPosition[0]).toEqual(new Set(['a']));
		expect(result.constraints.wrongPosition[1]).toEqual(new Set(['b']));
		expect(result.constraints.wrongPosition[2]).toEqual(new Set());
	});
});

describe('filterWords', () => {
	const testWords = ['apple', 'beach', 'crane', 'dream', 'eagle'];

	it('should filter by correct positions', () => {
		const constraints = {
			correct: ['a', null, null, null, null] as (string | null)[],
			present: new Set<string>(),
			absent: new Set<string>(),
			wrongPosition: Array.from({ length: 5 }, () => new Set<string>())
		};
		const result = filterWords(testWords, constraints);
		expect(result).toEqual(['apple']);
	});

	it('should filter by absent letters', () => {
		const constraints = {
			correct: [null, null, null, null, null] as (string | null)[],
			present: new Set<string>(),
			absent: new Set<string>(['x']),
			wrongPosition: Array.from({ length: 5 }, () => new Set<string>())
		};
		const result = filterWords(testWords, constraints);
		// All words should pass since none have 'x'
		expect(result).toEqual(testWords);
	});

	it('should filter by present letters', () => {
		const constraints = {
			correct: [null, null, null, null, null] as (string | null)[],
			present: new Set<string>(['a']),
			absent: new Set<string>(),
			wrongPosition: Array.from({ length: 5 }, () => new Set<string>())
		};
		const result = filterWords(testWords, constraints);
		// Words containing 'a': apple, beach, crane, dream, eagle
		expect(result).toEqual(['apple', 'beach', 'crane', 'dream', 'eagle']);
	});

	it('should combine multiple constraints', () => {
		const constraints = {
			correct: [null, 'r', null, null, null] as (string | null)[],
			present: new Set<string>(['e']),
			absent: new Set<string>(['z']),
			wrongPosition: Array.from({ length: 5 }, () => new Set<string>())
		};
		const result = filterWords(testWords, constraints);
		// crane: 'r' at pos 1, contains 'e' ✓
		// dream: 'r' at pos 1, contains 'e' ✓
		expect(result).toEqual(['crane', 'dream']);
	});

	it('should return empty array when no words match', () => {
		const constraints = {
			correct: ['z', 'z', 'z', 'z', 'z'] as (string | null)[],
			present: new Set<string>(),
			absent: new Set<string>(),
			wrongPosition: Array.from({ length: 5 }, () => new Set<string>())
		};
		const result = filterWords(testWords, constraints);
		expect(result).toEqual([]);
	});

	it('should filter by wrong-position letters', () => {
		const wrongPosition = Array.from({ length: 5 }, () => new Set<string>());
		wrongPosition[0].add('a');
		const constraints = {
			correct: [null, null, null, null, null] as (string | null)[],
			present: new Set<string>(),
			absent: new Set<string>(),
			wrongPosition
		};
		const result = filterWords(testWords, constraints);
		// apple starts with 'a', so it should be excluded
		expect(result).toEqual(['beach', 'crane', 'dream', 'eagle']);
	});

	it('should not allow letters to be both present and absent', () => {
		// If 'a' is in present, it should be removed from absent
		const result = parseConstraints('', 'a', 'ab');
		expect(result.constraints.present).toEqual(new Set(['a']));
		expect(result.constraints.absent).toEqual(new Set(['b'])); // 'a' removed from absent
		expect(result.conflicts).toEqual(['a']);
	});

	it('should not allow correct letters to be absent', () => {
		// If 'a' is in correct position, it should be removed from absent
		const result = parseConstraints('a....', '', 'ab');
		expect(result.constraints.correct).toEqual(['a', null, null, null, null]);
		expect(result.constraints.absent).toEqual(new Set(['b'])); // 'a' removed from absent
		expect(result.conflicts).toEqual(['a']);
	});

	it('should handle repeated p with p correct in position 1 and wrong in position 4', () => {
		const wrongPosition = Array.from({ length: 5 }, () => new Set<string>());
		wrongPosition[4].add('p');
		const constraints = {
			correct: [null, 'p', null, null, null] as (string | null)[],
			present: new Set<string>(),
			absent: new Set<string>(),
			wrongPosition
		};
		const result = filterWords(['apple', 'apply', 'hippo', 'pinto', 'tipsy'], constraints);
		// apple and apply have p at position 1 and no p at position 4
		expect(result).toEqual(['apple', 'apply']);
	});

	it('should not treat repeated p as absent when it is present', () => {
		const result = parseConstraints('', 'p', 'p');
		expect(result.constraints.present).toEqual(new Set(['p']));
		expect(result.constraints.absent).toEqual(new Set()); // 'p' removed from absent
		expect(result.conflicts).toEqual(['p']);
	});
});

describe('getEliminationWords', () => {
	const testWords = ['apple', 'beach', 'crane', 'dream', 'eagle'];

	it('should suggest words with many unknown common letters', () => {
		const constraints = {
			correct: [null, null, null, null, null] as (string | null)[],
			present: new Set<string>(),
			absent: new Set<string>(['a']), // 'a' is already known to be absent
			wrongPosition: Array.from({ length: 5 }, () => new Set<string>())
		};
		// possibleWords determines which letters are considered for scoring
		const possibleWords = ['beach', 'crane', 'dream'];
		const result = getEliminationWords(buildWordIndex(testWords), possibleWords, constraints, 10);

		// Should prefer words without 'a'
		expect(result.length).toBeGreaterThan(0);
		// All results should have at least 1 new letter (newLetters string length)
		for (const word of result) {
			expect(word.newLetters.length).toBeGreaterThanOrEqual(1);
		}
	});

	it('should prefer words that place known present letters in untested positions', () => {
		const wrongPosition = Array.from({ length: 5 }, () => new Set<string>());
		wrongPosition[2].add('a');
		const constraints = {
			correct: [null, null, null, null, null] as (string | null)[],
			present: new Set<string>(['a']),
			absent: new Set<string>(),
			wrongPosition
		};
		const possibleWords = ['beach', 'baked'];
		const result = getEliminationWords(
			buildWordIndex(['beach', 'baked']),
			possibleWords,
			constraints,
			10
		);

		// Both words test the same new letters, but 'baked' tests 'a' at position 1
		// (an untested position), while 'beach' tests it at position 2, which is
		// already known to be wrong.
		expect(result[0].word).toBe('baked');
		expect(result[0].score).toBeGreaterThan(result[1].score);
		expect(result[1].word).toBe('beach');
	});

	it('should allow impossible letters as filler without scoring them', () => {
		const constraints = {
			correct: [null, null, null, null, null] as (string | null)[],
			present: new Set<string>(),
			absent: new Set<string>(),
			wrongPosition: Array.from({ length: 5 }, () => new Set<string>())
		};
		const possibleWords = ['beach', 'crane', 'dream'];
		const result = getEliminationWords(
			buildWordIndex(['gimpy', 'bench']),
			possibleWords,
			constraints,
			10
		);

		// 'gimpy' is still allowed, but only 'm' can appear in a possible word,
		// so it tests far less probability mass than 'bench'.
		const gimpy = result.find((w) => w.word === 'gimpy');
		expect(gimpy).toBeDefined();
		expect(gimpy?.newLetters).toBe('m');
		expect(result[0].word).toBe('bench');
	});

	it('should prefer guesses that cover the most probable remaining letters', () => {
		const wrongPosition = Array.from({ length: 5 }, () => new Set<string>());
		wrongPosition[2].add('i');
		wrongPosition[4].add('t');
		wrongPosition[4].add('s');
		const constraints = {
			correct: [null, null, null, null, null] as (string | null)[],
			present: new Set<string>(['i', 't', 's']),
			absent: new Set<string>(['c', 'l', 'n', 'h', 'e', 'r', 'd']),
			wrongPosition
		};
		const possibleWords = ['sixty', 'tipsy', 'vista'];
		const result = getEliminationWords(
			buildWordIndex(['gimpy', 'vampy', 'peavy', 'pyxis']),
			possibleWords,
			constraints,
			10
		);

		// 'vampy' and 'peavy' both test v, a, p, and y. 'y' is in two of the
		// three possible words, while v, a, p, and x are each in one.
		expect(result.slice(0, 2).map((w) => w.word)).toEqual(
			expect.arrayContaining(['vampy', 'peavy'])
		);
		expect(result.find((w) => w.word === 'gimpy')?.newLetters).toBe('py');
	});

	it('should weight consonants over vowels when eliminating probable letters', () => {
		const constraints = {
			correct: [null, null, null, null, null] as (string | null)[],
			present: new Set<string>(),
			absent: new Set<string>(),
			wrongPosition: Array.from({ length: 5 }, () => new Set<string>())
		};
		const possibleWords = ['audio', 'tryst'];
		const result = getEliminationWords(
			buildWordIndex(['audio', 'tryst']),
			possibleWords,
			constraints,
			10
		);

		// 'audio' tests five letters but four are vowels. 'tryst' tests four
		// consonants, so it is preferred despite covering fewer distinct letters.
		expect(result[0].word).toBe('tryst');
		expect(result[1].word).toBe('audio');
	});
});
