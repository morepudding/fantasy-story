const fs = require('fs');
const path = require('path');
const { validateNarrativeGraph } = require('../src/server/narrative-graph');

const file = path.join(__dirname, '..', 'content', 'chapters', 'sept-nuits-ch1.json');
const graph = JSON.parse(fs.readFileSync(file, 'utf8'));
const report = validateNarrativeGraph(graph, { publish: true });
const summary = {
  accepted: report.accepted, errors: report.errors, warnings: report.warnings,
  metrics: { ...report.metrics, paths: undefined },
};
console.log(JSON.stringify(summary, null, 2));
if (!report.accepted) process.exitCode = 1;
