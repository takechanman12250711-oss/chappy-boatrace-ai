"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");

const html = fs.readFileSync("index.html", "utf8");
const loader = fs.readFileSync("js/prediction-runtime-loader.js", "utf8");
const home = fs.readFileSync("js/home-dashboard-v2.js", "utf8");
const selection = fs.readFileSync("js/auto-selection.js", "utf8");

assert.doesNotMatch(html, /autoSelectionSection|autoSelectionArea|autoSelectionBadge|autoSelectionRefreshBtn/);
assert.doesNotMatch(home, /autoSelectionSection/);
assert.doesNotMatch(selection, /DOMContentLoaded|loadAutoSelection|autoSelectionArea/);
assert.equal(typeof require("../js/auto-selection").loadDateData, "function");

assert.doesNotMatch(html + loader, /js\/scenario-ai-v6-display\.js/);
assert.equal(fs.existsSync("js/scenario-ai-v6-display.js"), false);
assert.match(loader, /js\/scenario-ai-v6-shadow\.js/);
assert.match(loader, /js\/skip-ai-display\.js/);

console.log("旧自動選定欄・展開AI v6表示の撤去を確認");
