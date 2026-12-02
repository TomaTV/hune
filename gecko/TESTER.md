# Tester Hune (Gecko) sur Windows

Tout ce qui ne peut pas être vérifié dans la session cloud (Linux) est ici.
Durées indicatives. Si un point échoue, note l'erreur exacte dans
`gecko/JOURNAL.md` (ou envoie-la moi).

## 1. Récupérer le build portable (5 min)

**Option A : le build de la CI (recommandé).**

1. Ouvre https://github.com/TomaTV/hune/actions et le workflow
   « Hune Gecko: Windows portable » : le dernier run réussi sur la branche
   `gecko`.
2. En bas, section *Artifacts* : télécharge `Hune-…-windows-x86_64-portable.zip`
   (≈ 170 Mo, gardé 3 jours). GitHub l'emballe dans un second zip : dézippe
   deux fois.
3. Tu dois obtenir un dossier `Hune\` avec `hune.exe` dedans.

Pour lancer un nouveau run (le workflow n'est pas encore sur `main`, donc pas
de bouton « Run workflow ») : modifie `gecko/ci/RUN` sur la branche `gecko`
et pousse. Rien d'autre ne déclenche la CI. Une fois le workflow sur `main`,
le bouton *Run workflow* marche (choisir la branche `gecko`).

**Option B : le construire toi-même (15 min la première fois).**

```powershell
winget install DenoLand.Deno      # ou https://github.com/denoland/deno/releases
git fetch origin gecko
git checkout gecko
cd gecko
deno install
deno run -A hune/package.ts --target windows
```

Résultat : `gecko\_dist\hune-package\Hune-…-windows-x86_64-portable.zip` et le
dossier déplié `gecko\_dist\hune-package\windows\Hune\`. Sans `--rcedit`,
l'icône de `hune.exe` reste celle de Floorp (le reste est à jour).

## 2. Premier lancement (5 min)

1. Lance `Hune\hune.exe`. SmartScreen peut avertir (binaire non signé) :
   « Informations complémentaires » → « Exécuter quand même ».
2. À vérifier :
   - [ ] La fenêtre s'ouvre, titre « … — Hune », pas « Floorp ».
   - [ ] Le profil est créé dans `%APPDATA%\Hune\` (tape `%APPDATA%\Hune` dans
         l'Explorateur) et **aucun** dossier `%APPDATA%\Floorp` n'apparaît.
   - [ ] La recherche par défaut est DuckDuckGo (barre d'adresse : « Search with
         DuckDuckGo »).
   - [ ] uBlock Origin s'installe tout seul en moins d'une minute (icône dans la
         barre d'outils, ou `about:addons`). Non vérifiable dans le cloud : AMO
         y est bloqué.
   - [ ] `about:policies` : statut « Active », pas d'erreur.
   - [ ] Icône de la barre des tâches : la tuile nuit Hune (si le build vient
         de la CI).
3. Ferme, relance : les onglets reviennent (seul l'onglet actif se charge).

## 3. Vidéo, appels, sites du quotidien (15 min)

- [ ] YouTube en 1080p (MSE), une vidéo Twitch en direct.
- [ ] Un appel test sur https://meet.jit.si (caméra + micro : les invites de
      permission s'affichent).
- [ ] Gmail ou Outlook web, Google Docs, Discord web, GitHub.
- [ ] Netflix/Spotify : **attendu cassé** (DRM désactivé par défaut,
      `media.eme.enabled = false`). On peut l'activer dans les paramètres :
      c'est un test de l'interrupteur, pas une demande de licence par Hune.

## 3 bis. Thème jour et nuit (5 min)

- [ ] Au premier lancement, le thème suit Windows (Paramètres → Personnalisation
      → Couleurs → mode clair/sombre). Change le mode Windows : Hune suit sans
      redémarrer.
- [ ] Le bouton demi-disque en haut à droite fait défiler
      système → jour → nuit ; les pages web suivent aussi (un site avec un
      mode sombre change avec).
- [ ] Nouvel onglet (Ctrl+T) : le logo Hune, « Good evening » en italique,
      le champ de recherche ; après quelques visites, les sites fréquents
      apparaissent dessous avec leur icône.
- [ ] Menu principal (≡) la nuit : fond sombre dès la **première** ouverture.
      Dans le cloud (sans compositeur), la première ouverture était claire,
      la deuxième correcte : dis-moi ce que tu vois sur Windows.
- [ ] La page Hune Hub (menu → Hune Hub) est aux couleurs Hune (sable le
      jour, nuit sombre), plus de violet Floorp.
- [ ] Police Red Hat Display dans les onglets et la barre d'adresse (pas
      Segoe UI).

## 3 ter. Disposition (5 min)

- [ ] Onglets verticaux à gauche, « New Tab » en haut, titre « TODAY »
      au-dessus des onglets du jour (« EARLIER » pour ceux restaurés d'un
      autre jour).
- [ ] En haut : bouton barre latérale + recharger à gauche, barre d'adresse
      large et centrée, puis extensions, thème, menu, et les boutons
      **réduire / agrandir / fermer** de Windows à droite (non visibles dans
      le cloud : pas de gestionnaire de fenêtres).
- [ ] Précédent/suivant n'apparaissent que quand on peut revenir en arrière.
- [ ] Ctrl+Maj+S : mode compact, barre latérale et barre du haut cachées ;
      la souris au bord gauche fait revenir les onglets, au bord haut la
      barre d'adresse. Ctrl+Maj+S à nouveau pour sortir.
- [ ] La page est une carte aux coins arrondis, avec une marge autour ;
      en plein écran (F11) ou vidéo plein écran, plus de marge.

## 3 quater. Fonctions (10 min)

- [ ] Ctrl+K : la palette de commandes s'ouvre (onglets, historique,
      commandes, recherche). Échap la ferme.
- [ ] Ctrl+Tab (maintenir Ctrl) : panneau avec **aperçus** des onglets
      (noirs dans le cloud, faute de compositeur). Dis-moi s'il reste un
      contour bleu autour de l'aperçu sélectionné.
- [ ] En bas à gauche : « Personal » (ou le nom choisi à l'accueil) et un point par espace. « + » crée un
      espace (une boîte de dialogue s'ouvre), clic sur un point = changer
      d'espace, molette = espace suivant/précédent, clic droit sur le nom =
      renommer. Le bouton d'espaces de Floorp ne doit **pas** apparaître en
      haut à droite, même au 2e ou 3e lancement.
- [ ] Clic droit sur un onglet → ajouter à un groupe : le groupe apparaît
      dans la liste verticale.
- [ ] Clic droit sur un onglet → vue partagée (split view) avec un autre
      onglet.

## 3 quinquies. Accueil au premier lancement (10 min)

À faire sur un profil **neuf** (supprime `%APPDATA%\Hune` ou lance
`hune.exe -P` et crée un profil). Garde Chrome, Edge ou Firefox installés,
c'est le test de l'import.

- [ ] Au premier lancement, un onglet « Welcome to Hune » s'ouvre tout seul.
      Il ne revient pas au lancement suivant.
- [ ] Étape 1 : les boutons Follow the system / Day / Night changent le thème
      tout de suite, page et fenêtre.
- [ ] Étape 2 (import) : tes navigateurs installés apparaissent en cartes
      (Google Chrome, Microsoft Edge, Firefox…). « Import… » ouvre l'assistant
      d'import. Importe depuis Chrome **et** depuis Firefox : favoris,
      historique, mots de passe. Dis-moi ce qui manque. (Dans le cloud, aucun
      autre navigateur n'est installé : je n'ai vu que « No other browser
      found ».)
- [ ] Étape 3 : moteurs de recherche en pastilles, DuckDuckGo choisi ; en
      choisir un autre change la barre d'adresse.
- [ ] Étape 4 : Sidebar / Compact ; Compact masque les barres tout de suite.
- [ ] Étape 5 : écris deux noms d'espaces (ex. Work, Home), continue : en bas
      à gauche, le premier espace porte le premier nom, le second existe.
- [ ] Étape 6 : « Make Hune the default » ouvre les applications par défaut
      de Windows (version portable : peut refuser, c'est attendu).
- [ ] « Start browsing » mène au nouvel onglet Hune. Taper `about:welcome`
      relance l'accueil. « Skip » à n'importe quelle étape le termine.

## 3 sexies. Paramètres (10 min)

- [ ] Menu ☰ > Paramètres (Settings) ouvre la page de réglages Hune, pas
      celle de Firefox. Même chose avec la roue dentée en bas de la barre
      latérale : dis-moi laquelle s'ouvre.
- [ ] Taper `hune://settings` puis `hune://config` dans la barre d'adresse :
      chaque page s'ouvre (l'adresse affichée reste `about:…`, c'est normal).
- [ ] Dans les réglages : la recherche filtre (« cookie », « dns »), chaque
      interrupteur bouge, le thème change tout de suite.
- [ ] Change 3 réglages (ex. DNS sécurisé Quad9, onglets en veille 1 h,
      DRM activé), ferme Hune **normalement**, rouvre : ils sont gardés.
- [ ] « Make default » : la page Windows des applications par défaut s'ouvre
      (version portable : peut refuser).
- [ ] « All settings » ouvre les paramètres complets, aux couleurs Hune.
- [ ] Le DRM activé ici : Netflix ou Spotify fonctionnent-ils ? (Widevine
      se télécharge depuis Google seulement si tu l'actives ; dis-moi si ça
      marche.)

## 3 septies. Le quotidien (10 min)

- [ ] Ctrl+Maj+P : fenêtre privée, sombre et teintée violet, logo Hune (pas
      de Floorp, pas de renard).
- [ ] Une page qui n'existe pas (ex. `https://hune-test.invalid`) : page
      d'erreur aux couleurs Hune, dessin Hune.
- [ ] Ctrl+F, Ctrl+H, Ctrl+Maj+Y, clic droit sur une page et sur un onglet :
      tout est lisible de jour comme de nuit.
- [ ] Ouvre un PDF : il suit le thème. Une barre « PDFs just got easier »
      peut apparaître une fois : ferme-la, dis-moi si elle revient.
- [ ] Windows en français : les pages Hune (nouvel onglet, accueil,
      paramètres) et « Aujourd'hui / Plus tôt » sont en français ; les
      menus restent en anglais (pack de langue pas encore inclus).
- [ ] Menu ☰ > À propos : fond nuit étoilée Hune, plus de méduses.

## 3 octies. Mods (5 min)

- [ ] Paramètres > Extensions et mods : trois mods proposés (onglets
      discrets, sans titres de jour, barres de défilement fines).
- [ ] « Ajouter » sur « Sans titres de jour » : « Aujourd'hui / Plus tôt »
      disparaissent de la liste d'onglets tout de suite.
- [ ] Coupe l'interrupteur du mod : les titres reviennent. Rallume, quitte
      et relance Hune : l'état est gardé.
- [ ] « Ouvrir le dossier des mods » ouvre l'Explorateur sur le dossier ;
      un fichier `.css` que tu y déposes apparaît dans la liste.

## 3 nonies. Appels vidéo (5 min)

- [ ] Ouvre une page de test d'appel (ex. un appel Jitsi de test) : caméra
      et micro demandés, image visible. Dans `about:plugins` ou
      Modules complémentaires > Plugins, « OpenH264 » est présent après
      quelques minutes. Si non, dis-le moi.

## 4. Mémoire (20 min, plus tard)

Protocole de la note 19 §11 : `gecko/docs/light.md` donne les commandes.

## Ce qui est connu comme cassé ou incomplet

Voir `gecko/HANDOFF.md`, section « Broken or unverified ».
