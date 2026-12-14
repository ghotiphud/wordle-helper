export interface WordleConstraints {
	correct: (string | null)[]; // 5 positions, null if unknown
	present: Set<string>; // letters that must be in the word (but not necessarily at specific positions)
	absent: Set<string>; // letters not in the word
	wrongPosition: Set<string>[]; // letters known not to occur at each position
}

export interface ParseResult {
	constraints: WordleConstraints;
	conflicts: string[]; // letters that were in both included and excluded
}

export function filterWords(words: string[], constraints: WordleConstraints): string[] {
	return words.filter((word) => {
		// Check correctly positioned letters
		for (let i = 0; i < 5; i++) {
			const correctLetter = constraints.correct[i];
			if (correctLetter && word[i] !== correctLetter) {
				return false;
			}
		}

		// Check wrong-position letters
		for (let i = 0; i < 5; i++) {
			for (const letter of constraints.wrongPosition[i]) {
				if (word[i] === letter) {
					return false;
				}
			}
		}

		// Check absent letters
		for (const letter of constraints.absent) {
			if (word.includes(letter)) {
				return false;
			}
		}

		// Check present letters (must be in word)
		for (const letter of constraints.present) {
			if (!word.includes(letter)) {
				return false;
			}
		}

		return true;
	});
}

export interface LetterFrequency {
	letter: string;
	count: number;
	percentage: number;
}

export interface LetterFrequencies {
	totalWords: number;
	overallFrequencies: LetterFrequency[];
	letterRanking: string;
}

// [word, unique letters in first-seen order]
export type IndexedWord = readonly [word: string, uniqueLetters: string];

const ALPHABET_START = 'a'.charCodeAt(0);

function letterIndex(letter: string): number {
	return letter.charCodeAt(0) - ALPHABET_START;
}

const VOWELS = new Uint8Array(26);
for (const vowel of 'aeiou') {
	VOWELS[letterIndex(vowel)] = 1;
}

export function buildWordIndex(words: string[]): IndexedWord[] {
	return words.map((word) => [word, [...new Set(word)].join('')]);
}

let cachedLetterFrequencies: LetterFrequencies | null = null;
let cachedLetterScores: Map<string, number> | null = null;

function getLetterScores(letterFrequencies: LetterFrequencies): Map<string, number> {
	if (cachedLetterScores === null || cachedLetterFrequencies !== letterFrequencies) {
		cachedLetterFrequencies = letterFrequencies;
		cachedLetterScores = new Map<string, number>();
		for (const freq of letterFrequencies.overallFrequencies) {
			cachedLetterScores.set(freq.letter.toLowerCase(), freq.percentage);
		}
	}
	return cachedLetterScores;
}

export function scoreWordsByFrequency(
	words: string[],
	letterFrequencies: LetterFrequencies
): { word: string; score: number; uniqueLetters: number }[] {
	const letterScores = getLetterScores(letterFrequencies);

	// Score each word
	const scored = words.map((word) => {
		const letters = word.toLowerCase().split('');
		const uniqueLetters = new Set(letters);

		// Score is sum of letter frequencies, with bonus for unique letters
		let score = 0;
		for (const letter of uniqueLetters) {
			score += letterScores.get(letter) || 0;
		}

		return {
			word,
			score: Math.round(score * 10) / 10, // Round to 1 decimal
			uniqueLetters: uniqueLetters.size
		};
	});

	// Sort by score (descending), then by unique letter count (descending)
	return scored.sort((a, b) => {
		if (b.score !== a.score) return b.score - a.score;
		return b.uniqueLetters - a.uniqueLetters;
	});
}

export function getEliminationWords(
	allWords: IndexedWord[],
	possibleWords: string[],
	constraints: WordleConstraints,
	count: number = 10
): { word: string; newLetters: string; score: number }[] {
	// Create a set of all known letters (correct + present + absent)
	// Wrong-position letters are already covered by present/correct, so they are omitted here
	const known = new Uint8Array(26);
	for (const letter of constraints.correct) {
		if (letter) known[letterIndex(letter)] = 1;
	}
	for (const letter of constraints.present) {
		known[letterIndex(letter)] = 1;
	}
	for (const letter of constraints.absent) {
		known[letterIndex(letter)] = 1;
	}

	// Count how many possible words contain each letter, and where each letter
	// occurs. Duplicate letters within a word count once for presence, but each
	// position is tracked separately.
	const possible = new Uint8Array(26);
	const letterWordCounts = new Uint32Array(26);
	const positionCounts = Array.from({ length: 5 }, () => new Uint32Array(26));
	for (const word of possibleWords) {
		const seen = new Uint8Array(26);
		for (let i = 0; i < 5; i++) {
			const index = letterIndex(word[i]);
			if (!seen[index]) {
				seen[index] = 1;
				letterWordCounts[index]++;
				possible[index] = 1;
			}
			positionCounts[i][index]++;
		}
	}

	const total = possibleWords.length;
	const probabilities = new Float64Array(26);
	for (let i = 0; i < 26; i++) {
		probabilities[i] = total > 0 ? letterWordCounts[i] / total : 0;
	}

	// Vowels are often the most probable letters, but testing consonants gives
	// more useful elimination information, so weight them higher.
	const consonantWeight = 2;

	// Rank guesses by how much probability mass their unknown letters cover.
	// Letters that cannot appear in any possible word are allowed as filler but
	// contribute nothing.
	type ScoredWord = {
		word: string;
		newLetters: string;
		score: number;
		positionScore: number;
		newLetterCount: number;
	};

	const compare = (a: ScoredWord, b: ScoredWord) =>
		b.score - a.score || b.newLetterCount - a.newLetterCount || b.positionScore - a.positionScore;

	const top: ScoredWord[] = [];

	if (count <= 0) {
		return [];
	}

	for (const [word, letters] of allWords) {
		// Count useful unknown letters and how likely they are to be present.
		// Consonants contribute twice so vowel-heavy words do not dominate.
		let newLetters = '';
		let score = 0;

		for (const letter of letters) {
			const index = letterIndex(letter);
			if (known[index] || !possible[index]) {
				continue;
			}
			newLetters += letter;
			const isConsonant = !VOWELS[index];
			score += probabilities[index] * (isConsonant ? consonantWeight : 1);
		}

		if (newLetters.length === 0) {
			continue;
		}

		// Bonus for placing known present letters in untested positions, weighted
		// by how uncertain their position is among the possible words. A position
		// every candidate already shares provides no new information. This breaks
		// ties between guesses that cover the same letter probability mass.
		let positionScore = 0;
		for (const letter of constraints.present) {
			const index = letterIndex(letter);
			for (let i = 0; i < 5; i++) {
				if (
					word[i] === letter &&
					!constraints.correct[i] &&
					!constraints.wrongPosition[i].has(letter)
				) {
					const p = total > 0 ? positionCounts[i][index] / total : 0;
					positionScore += p * (1 - p);
				}
			}
		}

		const candidate: ScoredWord = {
			word,
			newLetters,
			score,
			positionScore,
			newLetterCount: newLetters.length
		};

		// Keep only the best `count` words instead of sorting all candidates.
		if (top.length === count && compare(candidate, top[top.length - 1]) >= 0) {
			continue;
		}
		let insertAt = top.length;
		while (insertAt > 0 && compare(candidate, top[insertAt - 1]) < 0) {
			insertAt--;
		}
		top.splice(insertAt, 0, candidate);
		if (top.length > count) {
			top.pop();
		}
	}

	return top.map(({ word, newLetters, score, positionScore }) => ({
		word,
		newLetters,
		score: Math.round((score + positionScore) * 100) / 100
	}));
}

export function parseConstraints(
	correct: string,
	present: string,
	absent: string,
	wrongPosition: string[] = ['', '', '', '', '']
): ParseResult {
	// Parse correct positions (e.g., "a..e." -> ['a', null, null, 'e', null])
	const correctArray: (string | null)[] = [null, null, null, null, null];
	if (correct && correct.length === 5) {
		for (let i = 0; i < 5; i++) {
			const char = correct[i];
			if (char !== '.' && char !== ' ') {
				correctArray[i] = char.toLowerCase();
			}
		}
	}

	// Parse present letters (e.g., "ab" means 'a' and 'b' must be in the word)
	const presentSet = new Set<string>();
	if (present) {
		for (const char of present.toLowerCase()) {
			if (char >= 'a' && char <= 'z') {
				presentSet.add(char);
			}
		}
	}

	// Parse absent letters
	const absentSet = new Set<string>();
	if (absent) {
		for (const char of absent.toLowerCase()) {
			if (char >= 'a' && char <= 'z') {
				absentSet.add(char);
			}
		}
	}

	// Parse wrong-position letters per position
	const wrongPositionSets: Set<string>[] = Array.from({ length: 5 }, () => new Set<string>());
	for (let i = 0; i < 5; i++) {
		const input = wrongPosition[i];
		if (input) {
			for (const char of input.toLowerCase()) {
				if (char >= 'a' && char <= 'z') {
					wrongPositionSets[i].add(char);
				}
			}
		}
	}

	// Find and remove letters that are both present/absent (can't be both)
	// A letter in "correct" or "present" takes precedence over "absent"
	const conflicts: string[] = [];
	for (const letter of presentSet) {
		if (absentSet.has(letter)) {
			conflicts.push(letter);
			absentSet.delete(letter);
		}
	}
	for (let i = 0; i < 5; i++) {
		const letter = correctArray[i];
		if (letter && absentSet.has(letter)) {
			conflicts.push(letter);
			absentSet.delete(letter);
		}
	}

	// Remove letters from wrong-position sets if they are already correct at that position
	for (let i = 0; i < 5; i++) {
		const correctLetter = correctArray[i];
		if (correctLetter && wrongPositionSets[i].has(correctLetter)) {
			wrongPositionSets[i].delete(correctLetter);
		}
	}

	return {
		constraints: {
			correct: correctArray,
			present: presentSet,
			absent: absentSet,
			wrongPosition: wrongPositionSets
		},
		conflicts
	};
}
