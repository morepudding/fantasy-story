# Règles de conception pour Candy

## Boucle de jeu

Candy est volontairement un jeu où le joueur cherche les bonnes réponses parmi de mauvaises réponses, observe leurs effets puis relance rapidement une partie. Il n'est pas nécessaire de rendre toutes les options équivalentes ni de cacher artificiellement leur qualité.

Éliminer en revanche les leurres bâclés, les conséquences arbitraires et les motifs de position mécaniques. Une mauvaise réponse doit être aussi bien écrite qu'une bonne, même si elle est moins intelligente, trop risquée ou mal adaptée à Paige.

## Principes

- Distinguer attirance, confiance, curiosité, irritation et consentement sans les réduire à un score unique.
- Ne jamais faire de Paige l'examinatrice de Romain ni lui faire confirmer une « bonne réponse ».
- Donner à Paige ses propres objectifs, informations, erreurs, coûts et initiatives.
- Laisser Romain exprimer des réactions humaines plausibles, y compris des erreurs, de la maladresse, un mauvais timing ou une mauvaise lecture de Paige.
- Faire naître les échecs d'une réponse, d'un pari, d'une incompatibilité ou d'une priorité identifiable, pas d'une punition morale arbitraire.
- Concevoir plusieurs trajectoires intéressantes : rapprochement, distance choisie, alliance pratique, désaccord durable, occasion manquée ou autre issue cohérente.
- La réussite unique peut être un rapprochement romantique si le contrat du chapitre le demande, mais elle doit résulter d'une cohérence de parcours et non d'une supériorité morale évidente à chaque choix.
- Mélanger la position des options après la conception ; la position ne doit porter aucune information de qualité.

## Qualité des réponses et rejouabilité

- Accorder le même soin de formulation, de voix et de crédibilité à toutes les réponses, sans leur donner la même valeur stratégique.
- Autoriser une bonne réponse à sembler prometteuse et une mauvaise réponse à sembler risquée. Ne pas brouiller leur intention uniquement pour augmenter artificiellement la difficulté.
- Faire de la relance un moyen d'apprendre Paige : ses limites, ses préférences, ses contradictions et ce qu'elle interprète différemment selon l'histoire de la partie.
- Une réponse raisonnable ne doit jamais provoquer une fin sans lien causal. Une réponse réellement mauvaise peut mener rapidement à l'échec si elle ferme clairement la relation.
- Ne pas imposer une durée minimale aux routes perdantes. Certaines erreurs peuvent échouer tôt ; d'autres ne révèlent leur coût que plus tard.
- Sur une route qui progresse, ne jamais sauter directement d'un bon choix au dilemme intime suivant. Montrer au moins une conséquence vécue qui explique pourquoi Paige reste, pose une nouvelle question ou accepte davantage de proximité.

## Introduction jouable

- Ouvrir par une scène d'installation vécue avant le conflit principal : arrivée de Romain, raison de sa présence, lieu, conditions immédiates et découverte progressive de Paige.
- Poser un choix d'ancrage `role: anchoring` avant le premier choix stratégique.
- Rendre ses deux ou trois options volontairement sans effet sur l'intrigue ; une micro-action corporelle ou perceptive suffit.
- Faire pointer toutes les options vers le même nœud, sans état, coût, avantage, risque ou trace différée.
- Ne jamais compter ces options comme des routes différentes lors de l'audit de victoire.
- Interdire tout autre choix d'ancrage dans le chapitre sauf demande explicite.

## Contrat de victoire Candy

- Construire exactement cinq actes.
- Produire une seule fin gagnante.
- Rendre cette fin accessible par exactement deux parcours complets distincts.
- Produire de nombreuses fins d'échec distinctes, éventuellement atteintes par plusieurs routes.
- Laisser certaines routes non gagnantes progresser avant que leur incompatibilité ne produise un échec.
- Faire différer les deux routes gagnantes par des décisions significatives, pas par un détour cosmétique.
- Ne jamais permettre à toujours `1`, toujours `2`, toujours `3`, toujours la dernière option ou une alternance mécanique d'atteindre la victoire.
- Vérifier le nombre exact de parcours stratégiques complets, pas seulement le nombre de nœuds pointant vers la fin gagnante. Réduire le choix d'ancrage introductif à une seule transition logique pendant ce comptage.

## Format structurel

Produire un document ou objet comportant :

### Chapitre

- `premise` : situation et promesse.
- `dramaticQuestion` : question explorée, sans réponse morale prédéfinie.
- `fixedBeats` : événements indispensables et justification.
- `stateModel` : états sémantiques strictement utiles.
- `acts` : mouvements causaux du chapitre.
- `endings` : une fin gagnante unique, ses deux parcours d'accès, puis les fins d'échec et leur cause narrative.

### Scène

- `id`, `actId`, `title`.
- `role` : `anchoring` uniquement pour la scène d'introduction non stratégique ; `strategic` ou omission ailleurs.
- `situation` : faits visibles au début.
- `driver` : personnage qui agit.
- `goal` : objectif immédiat.
- `tension` : forces incompatibles.
- `turn` : changement qui impose ou prépare la décision.
- `choices` : options structurelles.
- `handoff` : faits et états transmis à la scène suivante.

### Choix

- `id` et `targetNodeId`.
- `role` : `anchoring` pour les options introductives sans conséquence ; `strategic` ou omission pour les décisions réelles.
- `approach` : action ou posture, sans formulation dialoguée.
- `value` : valeur ou priorité défendue.
- `benefit` : gain plausible.
- `cost` : renoncement ou exposition.
- `risk` : ce que le joueur peut raisonnablement craindre.
- `immediateConsequence` : différence visible.
- `delayedTrace` : état ou information conservé, si pertinent.

## Contrat avec ecrire-dialogues

À la fin, produire pour chaque scène un brief contenant uniquement : situation, faits connus, objectifs, informations cachées autorisées, intention communicative, contenu indispensable, gestes imposés par la causalité et résultat narratif.

Interdire toute réplique, citation, `paigeText`, `playerText` ou prose finale. `ecrire-dialogues` transforme ensuite ce brief en texte.
