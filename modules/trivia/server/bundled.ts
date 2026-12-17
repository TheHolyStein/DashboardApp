// Offline fallback questions, picked by date when Open Trivia DB cannot be reached.
import type { Difficulty } from '../manifest.js';

export interface Bundled {
  category: string;
  difficulty: Difficulty;
  question: string;
  correct: string;
  wrong: [string, string, string];
}

export const BUNDLED: readonly Bundled[] = [
  { category: "Geography", difficulty: "easy", question: "What is the capital of Australia?", correct: "Canberra", wrong: ["Sydney", "Melbourne", "Perth"] },
  { category: "Science", difficulty: "easy", question: "Which planet is known as the Red Planet?", correct: "Mars", wrong: ["Venus", "Jupiter", "Mercury"] },
  { category: "Science", difficulty: "easy", question: "What is the chemical symbol for gold?", correct: "Au", wrong: ["Ag", "Gd", "Go"] },
  { category: "Geography", difficulty: "easy", question: "Which is the largest ocean on Earth?", correct: "Pacific Ocean", wrong: ["Atlantic Ocean", "Indian Ocean", "Arctic Ocean"] },
  { category: "Art", difficulty: "medium", question: "Who painted the Mona Lisa?", correct: "Leonardo da Vinci", wrong: ["Michelangelo", "Raphael", "Sandro Botticelli"] },
  { category: "Science", difficulty: "easy", question: "How many legs does a spider have?", correct: "Eight", wrong: ["Six", "Ten", "Twelve"] },
  { category: "History", difficulty: "medium", question: "In which year did the Berlin Wall fall?", correct: "1989", wrong: ["1985", "1991", "1987"] },
  { category: "Geography", difficulty: "medium", question: "Which river flows through Cairo?", correct: "Nile", wrong: ["Tigris", "Niger", "Congo"] },
  { category: "Science", difficulty: "medium", question: "What is the hardest natural substance?", correct: "Diamond", wrong: ["Quartz", "Granite", "Topaz"] },
  { category: "Music", difficulty: "easy", question: "How many strings does a standard violin have?", correct: "Four", wrong: ["Five", "Six", "Three"] },
  { category: "Mathematics", difficulty: "easy", question: "What is the square root of 144?", correct: "12", wrong: ["14", "10", "16"] },
  { category: "Literature", difficulty: "medium", question: "Who wrote the play Romeo and Juliet?", correct: "William Shakespeare", wrong: ["Christopher Marlowe", "Charles Dickens", "Oscar Wilde"] },
  { category: "Science", difficulty: "medium", question: "Which gas do plants absorb from the air for photosynthesis?", correct: "Carbon dioxide", wrong: ["Oxygen", "Nitrogen", "Hydrogen"] },
  { category: "Geography", difficulty: "medium", question: "Which country has the most time zones, including its overseas territories?", correct: "France", wrong: ["Russia", "United States", "China"] },
  { category: "Food", difficulty: "easy", question: "Which fruit is the main ingredient of guacamole?", correct: "Avocado", wrong: ["Mango", "Banana", "Papaya"] },
];
