# Génération locale de Paige

Cette installation utilise exclusivement **ComfyUI Portable officiel v0.28.0 pour NVIDIA, PyTorch CUDA 12.6 / Python 3.12**, adapté à la GTX 1660 Super et au pilote 560.94. Aucun custom node, service cloud, API payante ou clé externe n'est utilisé. Le serveur écoute uniquement sur `127.0.0.1:8188`, sans ouverture automatique du navigateur.

Le moteur isolé se trouve dans `tools/comfyui/` (ignoré par Git). Le checkpoint officiel est attendu dans :

`tools/comfyui/ComfyUI_windows_portable/ComfyUI/models/checkpoints/RealVisXL_V5.0_Lightning_fp16.safetensors`

## Générer les quatre portraits

1. Remplacer **intégralement** `canonicalDescription` dans `config/paige-canonical.json`. Le script refuse volontairement d'inventer Paige tant que le placeholder est présent.
2. Depuis la racine :

```powershell
npm run image:paige:canonical
```

La commande vérifie le checkpoint et CUDA, démarre ComfyUI, attend le serveur, produit quatre images séquentiellement (batch 1), écrit les métadonnées, puis arrête le serveur. Les résultats sont dans `outputs/paige/canonical-candidates/`.

Les seeds se modifient dans le tableau `seeds` du même fichier. Le workflow natif versionné est `workflows/paige-canonical-portrait.json`.

## VRAM

Le mode dynamique par défaut est essayé en premier. Pour chaque OOM, les résolutions sont essayées dans cet ordre : 768×1024, 640×896, 512×768. Si toutes échouent, la commande redémarre en `--lowvram`, puis en dernier recours en `--novram`. Elle ne passe jamais en génération CPU. Les journaux sont dans `logs/`.

Les commandes unitaires utiles sont :

```powershell
powershell -ExecutionPolicy Bypass -File image-generation/scripts/Verify-ComfyUI.ps1
powershell -ExecutionPolicy Bypass -File image-generation/scripts/Start-ComfyUI.ps1
powershell -ExecutionPolicy Bypass -File image-generation/scripts/Wait-ComfyUI.ps1
powershell -ExecutionPolicy Bypass -File image-generation/scripts/Stop-ComfyUI.ps1
```

## Désinstaller

Arrêter d'abord ComfyUI avec le script ci-dessus, puis supprimer uniquement `tools/comfyui/`. Les scripts, le workflow et la configuration restent disponibles ; supprimer aussi `image-generation/outputs/` et `image-generation/logs/` pour effacer les résultats locaux.

## Test de cohérence faciale

La référence canonique retenue est `assets/paige/references/paige-face-canonical.png`. Le test séparé utilise uniquement IP-Adapter Plus Face SDXL ViT-H, chargé depuis le plugin `comfyorg/comfyui-ipadapter` figé au commit documenté dans `config/paige-identity-tests.json`. FaceID/InsightFace et InstantID ne sont pas installés.

```powershell
npm run image:paige:identity-test
```

Les quatre sorties séquentielles, leurs métadonnées et la planche comparative sont écrites dans `outputs/paige/identity-tests/`. La commande commence en 640×896 avec VRAM dynamique, réduit à 512×768 sur OOM, puis essaie `--lowvram` et `--novram` uniquement si nécessaire.
