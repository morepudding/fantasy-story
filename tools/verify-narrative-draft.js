const fs = require('fs');
const path = require('path');
const { validateNarrativeTree } = require('../src/server/narrative-tree');

const file = path.join(__dirname, '..', 'content', 'drafts', 'sept-jours-paige.json');
const tree = JSON.parse(fs.readFileSync(file, 'utf8'));
const report = validateNarrativeTree(tree);
const summary = {
  accepted: report.accepted,
  errors: report.errors,
  warnings: report.warnings,
  metrics: { ...report.metrics, paths: undefined },
};

console.log(JSON.stringify(summary, null, 2));
if (!report.accepted) process.exitCode = 1;
