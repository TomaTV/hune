/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The few words Hune adds to the browser window, in the languages of
// Hune's pages (hune/chrome/pages/i18n.js, same rule): pref hune.locale =
// auto | a language code; auto picks the first language other than
// English, among the interface's and the system's, that Hune has.
// Everything but English and French is machine-drafted, to be reviewed.

export const LOCALE_PREF = "hune.locale";

type Dict = Record<string, string>;

const DICTS: Record<string, Dict> = {
  fr: {
    "Today": "Aujourd'hui",
    "Earlier": "Plus tôt",
    "Theme: follows the system": "Thème : comme le système",
    "Theme: day": "Thème : jour",
    "Theme: night": "Thème : nuit",
    "Personal": "Personnel",
    "Spaces": "Espaces",
    "New space": "Nouvel espace",
    "click for the next space": "cliquer pour l'espace suivant",
  },
  es: {
    "Today": "Hoy",
    "Earlier": "Antes",
    "Theme: follows the system": "Tema: como el sistema",
    "Theme: day": "Tema: día",
    "Theme: night": "Tema: noche",
    "Personal": "Personal",
    "Spaces": "Espacios",
    "New space": "Nuevo espacio",
    "click for the next space": "haz clic para el siguiente espacio",
  },
  de: {
    "Today": "Heute",
    "Earlier": "Früher",
    "Theme: follows the system": "Design: wie das System",
    "Theme: day": "Design: Tag",
    "Theme: night": "Design: Nacht",
    "Personal": "Persönlich",
    "Spaces": "Bereiche",
    "New space": "Neuer Bereich",
    "click for the next space": "klicken für den nächsten Bereich",
  },
  it: {
    "Today": "Oggi",
    "Earlier": "Prima",
    "Theme: follows the system": "Tema: come il sistema",
    "Theme: day": "Tema: giorno",
    "Theme: night": "Tema: notte",
    "Personal": "Personale",
    "Spaces": "Spazi",
    "New space": "Nuovo spazio",
    "click for the next space": "clicca per lo spazio successivo",
  },
  pt: {
    "Today": "Hoje",
    "Earlier": "Antes",
    "Theme: follows the system": "Tema: como o sistema",
    "Theme: day": "Tema: dia",
    "Theme: night": "Tema: noite",
    "Personal": "Pessoal",
    "Spaces": "Espaços",
    "New space": "Novo espaço",
    "click for the next space": "clique para o próximo espaço",
  },
  ru: {
    "Today": "Сегодня",
    "Earlier": "Ранее",
    "Theme: follows the system": "Тема: как в системе",
    "Theme: day": "Тема: день",
    "Theme: night": "Тема: ночь",
    "Personal": "Личное",
    "Spaces": "Пространства",
    "New space": "Новое пространство",
    "click for the next space": "нажмите для следующего пространства",
  },
  zh: {
    "Today": "今天",
    "Earlier": "更早",
    "Theme: follows the system": "主题：跟随系统",
    "Theme: day": "主题：白天",
    "Theme: night": "主题：夜晚",
    "Personal": "个人",
    "Spaces": "空间",
    "New space": "新建空间",
    "click for the next space": "点击切换到下一个空间",
  },
  ja: {
    "Today": "今日",
    "Earlier": "それ以前",
    "Theme: follows the system": "テーマ：システムに合わせる",
    "Theme: day": "テーマ：昼",
    "Theme: night": "テーマ：夜",
    "Personal": "個人",
    "Spaces": "スペース",
    "New space": "新しいスペース",
    "click for the next space": "クリックで次のスペースへ",
  },
  ko: {
    "Today": "오늘",
    "Earlier": "이전",
    "Theme: follows the system": "테마: 시스템 설정",
    "Theme: day": "테마: 낮",
    "Theme: night": "테마: 밤",
    "Personal": "개인",
    "Spaces": "공간",
    "New space": "새 공간",
    "click for the next space": "클릭하면 다음 공간",
  },
  hi: {
    "Today": "आज",
    "Earlier": "पहले",
    "Theme: follows the system": "थीम: सिस्टम के अनुसार",
    "Theme: day": "थीम: दिन",
    "Theme: night": "थीम: रात",
    "Personal": "निजी",
    "Spaces": "स्पेस",
    "New space": "नया स्पेस",
    "click for the next space": "अगले स्पेस के लिए क्लिक करें",
  },
  ar: {
    "Today": "اليوم",
    "Earlier": "سابقًا",
    "Theme: follows the system": "السمة: حسب النظام",
    "Theme: day": "السمة: نهار",
    "Theme: night": "السمة: ليل",
    "Personal": "شخصي",
    "Spaces": "المساحات",
    "New space": "مساحة جديدة",
    "click for the next space": "انقر للانتقال إلى المساحة التالية",
  },
};

/** Language codes Hune speaks, English included. */
export const LANG_CODES: readonly string[] = ["en", ...Object.keys(DICTS)];

/** A language code, from the pref and, for "auto", the given locales. */
export function pickLang(
  pref: string,
  locales: (string | undefined)[],
): string {
  if (LANG_CODES.includes(pref)) return pref;
  for (const l of locales) {
    const base = (l ?? "").toLowerCase().split("-")[0];
    if (base !== "en" && base in DICTS) return base;
  }
  return "en";
}

/** Hune's language for the browser window, read now. */
export function huneLang(): string {
  return pickLang(Services.prefs.getStringPref(LOCALE_PREF, "en"), [
    Services.locale.appLocaleAsBCP47,
    ...(Services.locale.regionalPrefsLocales ?? []),
  ]);
}

/** English text in Hune's language. */
export function tr(en: string, lang: string = huneLang()): string {
  const dict = DICTS[lang];
  return dict && Object.hasOwn(dict, en) ? dict[en] : en;
}
