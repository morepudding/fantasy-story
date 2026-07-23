const { validateNarrativeTree } = require('./narrative-tree');

class BranchingBookRuntime {
  constructor(tree, { validate = true } = {}) {
    if (validate) {
      const report = validateNarrativeTree(tree);
      if (!report.accepted) throw new Error(`Arbre narratif invalide : ${report.errors.map((error) => error.message).join(' ')}`);
    }
    this.tree = structuredClone(tree);
    this.nodes = new Map(this.tree.nodes.map((node) => [node.id, node]));
    this.acts = new Map(this.tree.acts.map((act) => [act.id, act]));
    this.start();
  }

  start() {
    this.activeNodeId = this.tree.entryNodeId;
    this.history = [];
    return this.read();
  }

  read() {
    const node = this.nodes.get(this.activeNodeId);
    return structuredClone({ title: this.tree.title, chapterSummary: this.tree.chapterSummary, node, act: this.acts.get(node.actId), terminal: node.kind !== 'choice', historyLength: this.history.length });
  }

  choose(choiceReference) {
    const node = this.nodes.get(this.activeNodeId);
    if (node.kind !== 'choice') throw new Error('Cette route est terminée.');
    const choice = Number.isInteger(choiceReference) ? node.choices[choiceReference] : node.choices.find((item) => item.id === choiceReference);
    if (!choice) throw new Error('Ce choix n’est pas disponible.');
    this.history.push({ nodeId: node.id, choiceId: choice.id, playerText: choice.playerText, targetNodeId: choice.targetNodeId });
    this.activeNodeId = choice.targetNodeId;
    return { choice: structuredClone(choice), ...this.read() };
  }

  retryAct() {
    const node = this.nodes.get(this.activeNodeId);
    if (node.kind !== 'failure') throw new Error('La reprise est disponible uniquement après une fin d’échec.');
    const retryActId = node.terminal.retryActId;
    const act = this.acts.get(retryActId);
    if (!act) throw new Error('Le point de reprise de cet acte est introuvable.');
    const firstChoiceInAct = this.history.findIndex((entry) => this.nodes.get(entry.nodeId)?.actId === retryActId);
    this.history = firstChoiceInAct === -1 ? [] : this.history.slice(0, firstChoiceInAct);
    this.activeNodeId = act.entryNodeId;
    return this.read();
  }
}

module.exports = { BranchingBookRuntime };
