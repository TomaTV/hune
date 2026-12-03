// SPDX-License-Identifier: MPL-2.0
// @ts-nocheck: plain JavaScript for Gecko (Services, ChromeUtils); the decision is tested by hune/default_reminder_test.ts
//
// The default browser reminder (issue #46). Hune counts its launches in the
// profile (hune.defaultReminder.launches). On the 3rd one, if Hune is not
// the default browser and this copy can be made default (installed, see
// HuneDefaultBrowser.sys.mjs), one small card appears at the bottom right of
// the window: "Make default" opens Settings > Default apps on Hune's entry,
// "Not now" closes it. Either way it is never shown again
// (hune.defaultReminder.done). It is not shown at all when
// hune.defaultReminder.enabled is false, nor once Hune is the default. A card
// that is shown and ignored counts as shown: the reminder is for the 3rd
// launch only.
//
// The decision (`decide`) takes plain values so Deno's unit tests can run it
// (hune/default_reminder_test.ts); the rest needs the browser.

const TAG = "[hune-default-reminder]";
const PREF_ENABLED = "hune.defaultReminder.enabled";
const PREF_LAUNCHES = "hune.defaultReminder.launches";
const PREF_DONE = "hune.defaultReminder.done";
const CARD = "hune-default-reminder";
const HTML = "http://www.w3.org/1999/xhtml";

/** The launch on which the card is shown. */
export const REMIND_ON_LAUNCH = 3;

// English and French written; the others machine-drafted, to be reviewed
// (same rule as hune-theme/locale.ts). "Make default" is the settings page's
// word in every language. Order: question, "Make default", "Not now".
const TEXT = {
  en: ["Make Hune your default browser?", "Make default", "Not now"],
  fr: [
    "Faire de Hune votre navigateur par défaut ?",
    "Choisir par défaut",
    "Plus tard",
  ],
  es: [
    "¿Hacer de Hune tu navegador predeterminado?",
    "Hacer predeterminado",
    "Ahora no",
  ],
  de: [
    "Hune als Standardbrowser festlegen?",
    "Als Standard festlegen",
    "Nicht jetzt",
  ],
  it: [
    "Impostare Hune come browser predefinito?",
    "Imposta come predefinito",
    "Non ora",
  ],
  pt: [
    "Definir o Hune como navegador padrão?",
    "Definir como padrão",
    "Agora não",
  ],
  ru: [
    "Сделать Hune браузером по умолчанию?",
    "Сделать по умолчанию",
    "Не сейчас",
  ],
  zh: ["将 Hune 设为默认浏览器？", "设为默认", "暂不"],
  ja: ["Hune を既定のブラウザーにしますか？", "既定にする", "今はしない"],
  ko: ["Hune를 기본 브라우저로 설정할까요?", "기본으로 설정", "나중에"],
  hi: ["Hune को अपना डिफ़ॉल्ट ब्राउज़र बनाएँ?", "डिफ़ॉल्ट बनाएँ", "अभी नहीं"],
  ar: ["هل تجعل Hune متصفحك المبدئي؟", "اجعله المبدئي", "ليس الآن"],
};

/** The card's three texts for an interface locale ("pt-BR" gives Portuguese). */
export function textFor(locale) {
  const lang = String(locale ?? "").toLowerCase().split("-")[0];
  return Object.hasOwn(TEXT, lang) ? TEXT[lang] : TEXT.en;
}

/**
 * What to do at this launch.
 * @param {{ enabled: boolean, launches: number, done: boolean,
 *   isDefault: () => boolean, canMakeDefault: () => boolean }} input
 * @returns {{ show: boolean, done: boolean }} `done` is the value to store
 *   for hune.defaultReminder.done afterwards.
 */
export function decide({ enabled, launches, done, isDefault, canMakeDefault }) {
  if (done) return { show: false, done: true };
  if (!enabled || launches !== REMIND_ON_LAUNCH) {
    return { show: false, done: false };
  }
  if (isDefault()) return { show: false, done: true };
  if (!canMakeDefault()) return { show: false, done: false };
  return { show: true, done: true };
}

function hide(doc) {
  doc.getElementById(CARD)?.remove();
}

function show(win) {
  const doc = win.document;
  hide(doc);
  const [title, makeDefault, notNow] = textFor(
    Services.locale.appLocaleAsBCP47,
  );
  const card = doc.createElementNS(HTML, "div");
  card.id = CARD;
  card.setAttribute("role", "alertdialog");
  card.setAttribute("aria-label", title);
  const text = doc.createElementNS(HTML, "span");
  text.className = "hune-default-reminder-text";
  text.textContent = title;
  const yes = doc.createElementNS(HTML, "button");
  yes.className = "hune-default-reminder-yes";
  yes.textContent = makeDefault;
  yes.addEventListener("click", () => {
    hide(doc);
    try {
      HuneDefaultReminder.makeDefault();
    } catch (e) {
      console.error(`${TAG} could not open Default apps: ${e}`);
    }
  });
  const no = doc.createElementNS(HTML, "button");
  no.className = "hune-default-reminder-no";
  no.textContent = notNow;
  no.addEventListener("click", () => hide(doc));
  card.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hide(doc);
  });
  card.append(text, yes, no);
  doc.body.append(card);
}

export const HuneDefaultReminder = {
  /** "browser-idle-startup" (hune.manifest): once per launch. */
  startup() {
    const launches = Services.prefs.getIntPref(PREF_LAUNCHES, 0) + 1;
    Services.prefs.setIntPref(PREF_LAUNCHES, launches);
    this.evaluate();
  },

  /** Decides from the stored count and shows the card in the front window. */
  evaluate() {
    const { HuneDefaultBrowser } = ChromeUtils.importESModule(
      "resource://hune-modules/HuneDefaultBrowser.sys.mjs",
    );
    const win = Services.wm.getMostRecentWindow("navigator:browser");
    const result = decide({
      enabled: Services.prefs.getBoolPref(PREF_ENABLED, true),
      launches: Services.prefs.getIntPref(PREF_LAUNCHES, 0),
      done: Services.prefs.getBoolPref(PREF_DONE, false),
      isDefault() {
        try {
          return Boolean(
            win?.getShellService?.()?.isDefaultBrowser(false, false),
          );
        } catch {
          return false;
        }
      },
      canMakeDefault: () => HuneDefaultBrowser.registration() !== "",
    });
    Services.prefs.setBoolPref(PREF_DONE, result.done);
    if (result.show && win?.document.body) show(win);
    return result;
  },

  makeDefault() {
    ChromeUtils.importESModule(
      "resource://hune-modules/HuneDefaultBrowser.sys.mjs",
    ).HuneDefaultBrowser.openSettings();
  },
};
