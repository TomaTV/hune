// SPDX-License-Identifier: MPL-2.0
//
// Translations for Hune's own pages (new tab, welcome, settings). The key
// is the English text, so a missing entry shows English. At load, text
// nodes and a few attributes are translated in place; scripts call
// HuneI18n.t("English text") for what they build.
//
// Language: pref hune.locale = "auto" | "en" | "fr". "auto" uses French
// when Hune's interface or the system is in French.

"use strict";

(() => {
  const FR = {
    // new tab
    "Good night": "Bonne nuit",
    "Good morning": "Bonjour",
    "Good afternoon": "Bon après-midi",
    "Good evening": "Bonsoir",
    "Search or enter address": "Rechercher ou saisir une adresse",
    "Most visited": "Les plus visités",
    "Sites you visit often will gather here.":
      "Les sites que vous visitez souvent viendront se poser ici.",

    // welcome
    "Welcome to Hune": "Bienvenue dans Hune",
    "Steps": "Étapes",
    "A browser as light as the wind: fast, calm, and private by default.":
      "Un navigateur léger comme le vent : rapide, calme et privé par défaut.",
    "Appearance": "Apparence",
    "Follow the system": "Comme le système",
    "Day": "Jour",
    "Night": "Nuit",
    "Bring your things": "Apportez vos affaires",
    "Bookmarks, history, passwords, cookies and open tabs, read from the browsers on this computer. Nothing leaves your device.":
      "Marque-pages, historique, mots de passe, cookies et onglets ouverts, lus depuis les navigateurs de cet ordinateur. Rien ne quitte votre appareil.",
    "Looking for browsers…": "Recherche des navigateurs…",
    "Chrome, Edge and other Chromium browsers: passwords come through a CSV export if they cannot be read directly.":
      "Chrome, Edge et les autres navigateurs Chromium : les mots de passe passent par un export CSV s'ils ne peuvent pas être lus directement.",
    "Found on this computer": "Trouvé sur cet ordinateur",
    "Import…": "Importer…",
    "Import opened in a new tab": "Import ouvert dans un nouvel onglet",
    "No other browser found on this computer.":
      "Aucun autre navigateur trouvé sur cet ordinateur.",
    "Import is not available here.": "L'import n'est pas disponible ici.",
    "Private by default": "Privé par défaut",
    "Trackers and ads blocked": "Traqueurs et publicités bloqués",
    "by strict tracking protection and uBlock Origin.":
      "par la protection stricte contre le pistage et uBlock Origin.",
    "No telemetry": "Aucune télémétrie",
    ", no studies, no sponsored content.":
      ", aucune étude, aucun contenu sponsorisé.",
    "HTTPS only": "HTTPS uniquement",
    ": Hune asks before opening a page without encryption.":
      " : Hune demande avant d'ouvrir une page non chiffrée.",
    "DRM off": "DRM désactivés",
    ": turn it on in settings if a streaming site needs it.":
      " : activez-les dans les paramètres si un site de streaming en a besoin.",
    "Search engine": "Moteur de recherche",
    "Search suggestions are off: nothing you type is sent before you press Enter.":
      "Suggestions de recherche désactivées : rien de ce que vous tapez n'est envoyé avant Entrée.",
    "Your layout": "Votre disposition",
    "Layout": "Disposition",
    "Sidebar": "Barre latérale",
    "Tabs on the left, address bar on top.":
      "Les onglets à gauche, la barre d'adresse en haut.",
    "Compact": "Compact",
    "Only the page. Tabs and address bar come back at the window edge. Ctrl+Shift+S.":
      "Seulement la page. Onglets et barre d'adresse reviennent au bord de la fenêtre. Ctrl+Maj+S.",
    "Spaces": "Espaces",
    "Keep work and the rest apart. Each space has its own tabs; switch at the bottom left.":
      "Séparez le travail du reste. Chaque espace a ses onglets ; changez d'espace en bas à gauche.",
    "First space": "Premier espace",
    "Second space": "Deuxième espace",
    "Work (optional)": "Travail (facultatif)",
    "Make Hune your browser?": "Faire de Hune votre navigateur ?",
    "Links from other apps will open here. Windows shows its own settings page; Hune asks only this once.":
      "Les liens des autres applications s'ouvriront ici. Windows affiche sa propre page de réglages ; Hune ne le demande qu'une fois.",
    "Make Hune the default": "Choisir Hune par défaut",
    "Hune is already your default browser.":
      "Hune est déjà votre navigateur par défaut.",
    "Windows' default apps page is open: pick Hune there.":
      "La page Applications par défaut de Windows est ouverte : choisissez-y Hune.",
    "This build cannot register itself; use the installed version.":
      "Cette version ne peut pas s'enregistrer ; utilisez la version installée.",
    "All set": "Tout est prêt",
    "Run this again any time: type": "Relancez cet accueil quand vous voulez : tapez",
    "in the address bar.": "dans la barre d'adresse.",
    "Skip": "Passer",
    "Back": "Retour",
    "Continue": "Continuer",
    "Get started": "Commencer",
    "Start browsing": "Commencer à naviguer",

    // settings
    "Settings": "Paramètres",
    "Sections": "Sections",
    "All settings": "Tous les paramètres",
    "Search settings": "Rechercher dans les paramètres",
    "No setting matches. Try": "Aucun paramètre ne correspond. Essayez",
    "all settings": "tous les paramètres",
    "or": "ou",
    "General": "Général",
    "When Hune starts": "Au démarrage de Hune",
    "Reopen my tabs": "Rouvrir mes onglets",
    "New tab": "Nouvel onglet",
    "Only the active tab loads; the others wait until you open them.":
      "Seul l'onglet actif se charge ; les autres attendent que vous les ouvriez.",
    "Default browser": "Navigateur par défaut",
    "Make default": "Choisir par défaut",
    "Hune is your default browser": "Hune est votre navigateur par défaut",
    "Pick Hune in Windows' default apps.":
      "Choisissez Hune dans les applications par défaut de Windows.",
    "Use the installed version for this.":
      "Utilisez la version installée pour cela.",
    "Welcome tour": "Visite d'accueil",
    "Theme, import, search engine, layout and spaces, again.":
      "Thème, import, moteur de recherche, disposition et espaces, à nouveau.",
    "Run it again": "La relancer",
    "Language": "Langue",
    "Hune's own pages. Firefox's menus follow the language of the build.":
      "Les pages propres à Hune. Les menus suivent la langue de la version installée.",
    "Automatic": "Automatique",
    "Theme": "Thème",
    "System": "Système",
    "Compact mode": "Mode compact",
    "Hide the tabs and the address bar; they come back at the window edge. Ctrl+Shift+S.":
      "Masque les onglets et la barre d'adresse ; ils reviennent au bord de la fenêtre. Ctrl+Maj+S.",
    "Tabs in a sidebar": "Onglets dans une barre latérale",
    "Off puts the tabs back in a row at the top.":
      "Désactivé, les onglets reviennent en ligne en haut.",
    "Search": "Recherche",
    "Search suggestions": "Suggestions de recherche",
    "Off: nothing you type is sent before you press Enter.":
      "Désactivées : rien de ce que vous tapez n'est envoyé avant Entrée.",
    "Keyword shortcuts": "Raccourcis par mot-clé",
    "Type a keyword before your search to use another engine.":
      "Tapez un mot-clé avant votre recherche pour utiliser un autre moteur.",
    "Edit": "Modifier",
    "Privacy & security": "Vie privée et sécurité",
    "Tracking protection": "Protection contre le pistage",
    "Strict": "Stricte",
    "Standard": "Standard",
    "Strict blocks trackers, fingerprinting and cross-site cookies. Use Standard if a site breaks.":
      "Stricte bloque les traqueurs, l'empreinte numérique et les cookies tiers. Passez en Standard si un site ne marche plus.",
    "Clear cookies, site data and history when Hune closes":
      "Effacer cookies, données de sites et historique à la fermeture",
    "You stay signed out of sites after a restart.":
      "Vous êtes déconnecté des sites après un redémarrage.",
    "Hune asks before opening a page without encryption.":
      "Hune demande avant d'ouvrir une page non chiffrée.",
    "Secure DNS": "DNS sécurisé",
    "DNS over HTTPS hides the sites you visit from your network.":
      "Le DNS via HTTPS cache à votre réseau les sites que vous visitez.",
    "Off": "Désactivé",
    "Play DRM-protected content": "Lire les contenus protégés par DRM",
    "Off by default. Some streaming sites need it.":
      "Désactivé par défaut. Certains sites de streaming en ont besoin.",
    "Site permissions": "Autorisations des sites",
    "Camera, microphone, location, notifications.":
      "Caméra, micro, localisation, notifications.",
    "Manage": "Gérer",
    "Tabs & spaces": "Onglets et espaces",
    "Put inactive tabs to sleep": "Mettre en veille les onglets inactifs",
    "Sleeping tabs give their memory back and keep their scroll position.":
      "Les onglets en veille rendent leur mémoire et gardent leur position.",
    "15 min": "15 min",
    "30 min": "30 min",
    "1 hour": "1 heure",
    "Never": "Jamais",
    "Ctrl+Tab in recently used order": "Ctrl+Tab par ordre d'utilisation",
    "With previews of the tabs.": "Avec un aperçu des onglets.",
    "Passwords": "Mots de passe",
    "Offer to save passwords": "Proposer d'enregistrer les mots de passe",
    "Stored on this device only.": "Gardés sur cet appareil uniquement.",
    "Saved passwords": "Mots de passe enregistrés",
    "Primary password, import and export as CSV.":
      "Mot de passe principal, import et export en CSV.",
    "Open": "Ouvrir",
    "Downloads": "Téléchargements",
    "Ask where to save each file": "Demander où enregistrer chaque fichier",
    "Downloads folder": "Dossier de téléchargement",
    "Change": "Changer",
    "Extensions & mods": "Extensions et mods",
    "Extensions": "Extensions",
    "uBlock Origin is installed on first start.":
      "uBlock Origin est installé au premier démarrage.",
    "Shortcuts": "Raccourcis",
    "Keyboard shortcuts": "Raccourcis clavier",
    "Command palette": "Palette de commandes",
    "Close tab": "Fermer l'onglet",
    "Reopen closed tab": "Rouvrir l'onglet fermé",
    "Recent tabs": "Onglets récents",
    "Address bar": "Barre d'adresse",
    "Find in page": "Rechercher dans la page",
    "History": "Historique",
    "Bookmarks": "Marque-pages",
    "Private window": "Fenêtre privée",
    "Mods": "Mods",
    "CSS files that change Hune's interface or the sites you visit. Yours live in the mods folder.":
      "Des fichiers CSS qui changent l'interface de Hune ou les sites visités. Les vôtres sont dans le dossier des mods.",
    "Open the mods folder": "Ouvrir le dossier des mods",
    "No mod yet. Add one below or put a .css file in the mods folder.":
      "Aucun mod pour l'instant. Ajoutez-en un ci-dessous ou déposez un fichier .css dans le dossier des mods.",
    "Interface": "Interface",
    "Sites": "Sites",
    "Quiet tabs": "Onglets discrets",
    "Close buttons only on the selected tab and the one under the pointer.":
      "Bouton de fermeture seulement sur l'onglet actif et celui sous le pointeur.",
    "No day headings": "Sans titres de jour",
    "Hide “Today” and “Earlier” in the tab list.":
      "Masque « Aujourd'hui » et « Plus tôt » dans la liste d'onglets.",
    "Thin scrollbars": "Barres de défilement fines",
    "Thin scrollbars on every site.": "Barres de défilement fines sur tous les sites.",
    "Add": "Ajouter",
    "Added": "Ajouté",
    "About": "À propos",
    "Licences": "Licences",
    "Free software under the Mozilla Public License 2.0. Hune is built on Floorp by Ablaze and on Mozilla Firefox. ":
      "Logiciel libre sous licence Mozilla Public License 2.0. Hune est construit sur Floorp, d'Ablaze, et sur Mozilla Firefox. ",
    // History and bookmarks pages
    "Search history": "Rechercher dans l'historique",
    "Search bookmarks": "Rechercher dans les marque-pages",
    "Clear recent history…": "Effacer l'historique récent…",
    "Nothing here yet.": "Rien pour l'instant.",
    "Show more": "Afficher plus",
    "Today": "Aujourd'hui",
    "Yesterday": "Hier",
    "Open in a new tab": "Ouvrir dans un nouvel onglet",
    "Remove from history": "Retirer de l'historique",
    "No bookmarks here.": "Aucun marque-page ici.",
    "New folder": "Nouveau dossier",
    "All bookmarks": "Tous les marque-pages",
    "Bookmarks bar": "Barre personnelle",
    "Bookmarks menu": "Menu des marque-pages",
    "Other bookmarks": "Autres marque-pages",
    "Name": "Nom",
    "Address": "Adresse",
    "Delete": "Supprimer",
    "Delete this folder and everything in it?":
      "Supprimer ce dossier et tout son contenu ?",
  };

  function lang() {
    const pref = Services.prefs.getStringPref("hune.locale", "en");
    if (pref === "fr" || pref === "en") return pref;
    const candidates = [
      Services.locale.appLocaleAsBCP47,
      ...(Services.locale.regionalPrefsLocales ?? []),
    ];
    return candidates.some((l) => /^fr\b/i.test(l ?? "")) ? "fr" : "en";
  }

  const current = lang();
  const t = (en) => (current === "fr" ? FR[en] ?? en : en);

  function translate(rootNode) {
    if (current === "en") return;
    const walker = document.createTreeWalker(rootNode, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      const raw = node.nodeValue;
      const key = raw.replace(/\s+/g, " ").trim();
      if (!key || !(key in FR)) continue;
      // Keep the surrounding spaces of inline text (e.g. after <strong>).
      const lead = /^\s/.test(raw) && !/^[,.:;]/.test(FR[key]) ? " " : "";
      const trail = /\s$/.test(raw) ? " " : "";
      node.nodeValue = lead + FR[key] + trail;
    }
    for (const attr of ["placeholder", "aria-label", "title"]) {
      for (const el of rootNode.querySelectorAll(`[${attr}]`)) {
        const v = el.getAttribute(attr);
        if (v in FR) el.setAttribute(attr, FR[v]);
      }
    }
  }

  document.documentElement.lang = current;
  if (current === "fr" && document.title in FR) {
    document.title = FR[document.title];
  }
  translate(document.body);

  globalThis.HuneI18n = { t, lang: current, translate };
})();
