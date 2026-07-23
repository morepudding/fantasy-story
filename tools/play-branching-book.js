const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { BranchingBookRuntime } = require('../src/server/branching-book-runtime');

const DEFAULT_BOOK = path.join(__dirname, '..', 'artifacts', 'branching-comparison', 'sept-nuits-ch1-concevoir-branches.json');

function loadBook(file = DEFAULT_BOOK) {
  return normalizeBook(JSON.parse(fs.readFileSync(path.resolve(file), 'utf8')));
}

function normalizeBook(book) {
  if (book.format === 'branching-book') return { tree: book, validate: true, showChapterSummary: true };
  if (!Array.isArray(book.nodes) || !Array.isArray(book.acts) || !Array.isArray(book.endings)) {
    throw new Error('Format de sc?nario inconnu.');
  }
  const endingById = new Map(book.endings.map((ending) => [ending.id, ending]));
  return {
    validate: false,
    showChapterSummary: book.presentation?.showChapterSummary !== false,
    tree: {
      schemaVersion: 3, format: 'branching-book', status: 'draft', id: book.id,
      title: book.title, globalPremise: book.premise, chapterSummary: book.premise,
      rating: 'general', participantsAllAdults: true, contentWarnings: [],
      designRules: book.designNotes?.principles || [], entryNodeId: book.entryNodeId,
      acts: book.acts.map((act) => ({
        id: act.id, index: act.index, title: act.title,
        entryNodeId: act.entryNodeId, summary: act.movement,
      })),
      nodes: book.nodes.map((node) => {
        const ending = node.endingId ? endingById.get(node.endingId) : null;
        const paigeText = node.sceneText || [node.situation,
          node.tension ? 'TENSION \u2014 ' + node.tension : null,
          node.turn ? 'BASCULE \u2014 ' + node.turn : null,
        ].filter(Boolean).join('\n\n');
        if (ending) return {
          id: node.id, actId: node.actId, kind: ending.kind, title: node.title, paigeText, choices: [],
          terminal: { endingId: ending.id, reason: ending.category,
            outcomeSummary: (node.sceneText ? '' : ending.resolution + '\n\n') + 'CO\u00dbT \u2014 ' + ending.cost,
            ...(ending.kind === 'failure' ? { retryActId: ending.retryActId || node.actId } : {}),
          },
        };
        return {
          id: node.id, actId: node.actId, kind: 'choice', title: node.title, paigeText,
          choices: node.choices.map((choice) => ({
            id: choice.id, label: choice.label || choice.approach,
            playerText: choice.playerText || [choice.approach, 'Valeur : ' + choice.value,
              'Cons\u00e9quence : ' + choice.immediateConsequence].join('\n'),
            targetNodeId: choice.targetNodeId,
          })),
        };
      }),
    },
  };
}

function renderScene(view, write = (text) => process.stdout.write(text)) {
  const lines = ['', `ACTE ${view.act.index} · ${view.act.title}`, view.node.title, '', view.node.paigeText, ''];
  if (view.terminal) {
    lines.push(view.node.kind === 'success' ? 'FIN — RÉUSSITE' : 'FIN', view.node.terminal.outcomeSummary);
    if (view.node.kind === 'failure') lines.push('', '[r] Reprendre cet acte');
    lines.push('[n] Recommencer · [q] Quitter');
  } else {
    view.node.choices.forEach((choice, index) => lines.push(`${index + 1}. ${choice.label}`));
    lines.push('', '[n] Recommencer · [q] Quitter');
  }
  write(`${lines.join('\n')}\n`);
}

async function play({ file = DEFAULT_BOOK, input = process.stdin, output = process.stdout } = {}) {
  const loaded = loadBook(file);
  const runtime = new BranchingBookRuntime(loaded.tree, { validate: loaded.validate });
  const write = (text) => output.write(text);
  const prompt = readline.createInterface({ input, output, terminal: Boolean(output.isTTY) });
  write(`\n${runtime.tree.title.toUpperCase()}\n`);
  if (loaded.showChapterSummary) write(`${runtime.tree.chapterSummary}\n`);
  renderScene(runtime.read(), write);
  for await (const rawAnswer of prompt) {
    const answer = rawAnswer.trim().toLowerCase();
    if (answer === 'q' || answer === 'quit') break;
    try {
      let view;
      if (answer === 'n' || answer === 'restart') view = runtime.start();
      else if (answer === 'r' || answer === 'retry') view = runtime.retryAct();
      else {
        const number = Number(answer);
        if (!Number.isInteger(number) || number < 1) throw new Error('Entre le numéro d’un choix, r, n ou q.');
        const result = runtime.choose(number - 1);
        write(`\nVOUS\n${result.choice.playerText}\n`);
        view = result;
      }
      renderScene(view, write);
    } catch (error) { write(`\n${error.message}\n`); }
  }
  prompt.close();
  write('\nPartie terminée.\n');
}

if (require.main === module) {
  play({ file: process.argv[2] || DEFAULT_BOOK }).catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}

module.exports = { DEFAULT_BOOK, loadBook, normalizeBook, play, renderScene };
