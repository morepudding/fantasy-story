# Candy

Application Electron de conversation persistante avec Paige, alimentée par le Codex App Server local et la session ChatGPT déjà connectée.

## Démarrer

```powershell
npm install
npm start
```

## Flux conversationnel

1. `ContextComposer` lit l’état canonique local et ne charge que la scène narrative active, les souvenirs pertinents et les échanges récents.
2. Le thread conversationnel de Paige reçoit ce contexte à chaque tour et diffuse uniquement sa réponse naturelle en streaming.
3. La réponse est affichée et persistée immédiatement. Après deux échanges non analysés, `NarrativeCheckpoint` travaille en arrière-plan sur un thread distinct avec un schéma JSON fermé.
4. Le patch proposé passe une validation JSON Schema puis une validation métier déterministe.
5. Un patch accepté est appliqué dans une transaction atomique, puis seuls les échanges traités quittent le tampon durable. Un échec conserve intégralement ce tampon.

Le bouton « Démarrer le chapitre » lance **Sept nuits — Chapitre 1 : La double réservation**. « Recommencer » remet uniquement cette partie à zéro et conserve l’identité permanente de Paige.

Le fichier local versionné est la source de vérité pour l’identité, la personnalité, la relation, la scène, les souvenirs, les événements, les messages récents et l’identifiant du thread conversationnel. Le thread Codex ne fournit que la continuité linguistique.

## Sécurité

- répertoire d’exécution App Server isolé ;
- sandbox de chaque tour en lecture seule avec réseau désactivé ;
- approbations désactivées ;
- shell, exécution unifiée, sous-agents, apps, recherche web et serveurs MCP configurés désactivés ;
- aucune primitive de fichier, processus, commande ou thread exposée au renderer Electron ;
- aucune API expérimentale activée.

Les diagnostics sont ajoutés au renderer uniquement lorsque Candy s’exécute en développement. Ils sont absents de l’API preload de production et restent en lecture seule.

## Tests

```powershell
npm test
npm run check
```

La persistance utilise un fichier temporaire validé, une sauvegarde de la dernière version valide et un remplacement du fichier canonique après synchronisation disque.
