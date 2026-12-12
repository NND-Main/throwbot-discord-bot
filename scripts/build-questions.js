// scripts/build-questions.js
// Run once: node scripts/build-questions.js
// Converts the raw numbered .txt into data/questions.json

const fs = require("fs");
const path = require("path");

const INPUT  = path.join(__dirname, "..", "questions.txt");
const OUTPUT = path.join(__dirname, "..", "data", "questions.json");

const raw = fs.readFileSync(INPUT, "utf8");

const questions = raw
  .split("\n")
  .map((line) => line.trim())
  .filter((line) => /^\d+\.\s/.test(line))          // only "12. ..." lines
  .map((line) => line.replace(/^\d+\.\s*/, "").trim()); // strip the number

if (questions.length !== 250) {
  console.warn(`⚠️ Expected 250 questions, found ${questions.length}.`);
}

fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });
fs.writeFileSync(OUTPUT, JSON.stringify(questions, null, 2));

console.log(`✅ Wrote ${questions.length} questions to ${OUTPUT}`);