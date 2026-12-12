// qotd.js
const fs = require("fs");
const path = require("path");

const QUESTIONS_PATH = path.join(__dirname, "data", "questions.json");
const STATE_PATH     = path.join(__dirname, "data", "qotd-state.json");

const questions = JSON.parse(fs.readFileSync(QUESTIONS_PATH, "utf8"));

if (questions.length !== 250) {
  console.warn(`⚠️ Expected 250 questions, found ${questions.length}.`);
}

function shuffledIndices(n) {
  const arr = Array.from({ length: n }, (_, i) => i);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function loadState() {
  try {
    const state = JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
    if (
      !Array.isArray(state.order) ||
      state.order.length !== questions.length ||
      typeof state.index !== "number"
    ) {
      throw new Error("Invalid state shape");
    }
    return state;
  } catch {
    const fresh = {
      order: shuffledIndices(questions.length),
      index: 0,
      cycle: 0,
      lastPostedAt: null,
    };
    saveState(fresh);
    return fresh;
  }
}

function saveState(state) {
  const tmp = STATE_PATH + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, STATE_PATH);
}

function getNextQuestion() {
  const state = loadState();

  if (state.index >= state.order.length) {
    state.order = shuffledIndices(questions.length);
    state.index = 0;
    state.cycle = (state.cycle || 0) + 1;
  }

  const questionIndex = state.order[state.index];
  const question = questions[questionIndex];

  state.index += 1;
  state.lastPostedAt = new Date().toISOString();
  saveState(state);

  return { question, questionIndex, positionInCycle: state.index, cycle: state.cycle };
}

function wasPostedToday(timeZone) {
  try {
    const state = JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
    if (!state.lastPostedAt) return false;
    const fmt = (d) =>
      new Intl.DateTimeFormat("en-CA", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(d);
    return fmt(new Date(state.lastPostedAt)) === fmt(new Date());
  } catch {
    return false;
  }
}

module.exports = { getNextQuestion, wasPostedToday };