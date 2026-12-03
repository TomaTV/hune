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
    "Forget this site…": "Oublier ce site…",
    "Forget this site?": "Oublier ce site ?",
    "Hune removes the history, cookies, sign-ins, storage and permissions of {site}. This cannot be undone.":
      "Hune supprime l'historique, les cookies, les connexions, le stockage et les autorisations de {site}. C'est définitif.",
    "Essentials": "Essentiels",
    "Today": "Aujourd'hui",
    "Earlier": "Plus tôt",
    "Theme: follows the system": "Thème : comme le système",
    "Theme: day": "Thème : jour",
    "Theme: night": "Thème : nuit",
    "Personal": "Personnel",
    "Spaces": "Espaces",
    "New space": "Nouvel espace",
    "click for the next space": "cliquer pour l'espace suivant",
    "Back to the split": "Revenir à la vue partagée",
    "Close": "Fermer",
    "Edit space…": "Modifier l'espace…",
    "Fill the split": "Occuper toute la vue partagée",
    "Open a snapshot again": "Rouvrir un instantané",
    "Open in a tab": "Ouvrir dans un onglet",
    "Save a snapshot of this space": "Enregistrer un instantané de cet espace",
    "Take out of the split": "Retirer de la vue partagée",
    "tabs": "onglets",
  },
  es: {
    "Forget this site…": "Olvidar este sitio…",
    "Forget this site?": "¿Olvidar este sitio?",
    "Hune removes the history, cookies, sign-ins, storage and permissions of {site}. This cannot be undone.":
      "Hune elimina el historial, las cookies, los inicios de sesión, el almacenamiento y los permisos de {site}. No se puede deshacer.",
    "Essentials": "Esenciales",
    "Today": "Hoy",
    "Earlier": "Antes",
    "Theme: follows the system": "Tema: como el sistema",
    "Theme: day": "Tema: día",
    "Theme: night": "Tema: noche",
    "Personal": "Personal",
    "Spaces": "Espacios",
    "New space": "Nuevo espacio",
    "click for the next space": "haz clic para el siguiente espacio",
    "Back to the split": "Volver a la vista dividida",
    "Close": "Cerrar",
    "Edit space…": "Editar espacio…",
    "Fill the split": "Ocupar toda la vista dividida",
    "Open a snapshot again": "Volver a abrir una instantánea",
    "Open in a tab": "Abrir en una pestaña",
    "Save a snapshot of this space": "Guardar una instantánea de este espacio",
    "Take out of the split": "Sacar de la vista dividida",
    "tabs": "pestañas",
  },
  de: {
    "Forget this site…": "Diese Website vergessen…",
    "Forget this site?": "Diese Website vergessen?",
    "Hune removes the history, cookies, sign-ins, storage and permissions of {site}. This cannot be undone.":
      "Hune entfernt Chronik, Cookies, Anmeldungen, Speicher und Berechtigungen von {site}. Das lässt sich nicht rückgängig machen.",
    "Essentials": "Wichtiges",
    "Today": "Heute",
    "Earlier": "Früher",
    "Theme: follows the system": "Design: wie das System",
    "Theme: day": "Design: Tag",
    "Theme: night": "Design: Nacht",
    "Personal": "Persönlich",
    "Spaces": "Bereiche",
    "New space": "Neuer Bereich",
    "click for the next space": "klicken für den nächsten Bereich",
    "Back to the split": "Zurück zur geteilten Ansicht",
    "Close": "Schließen",
    "Edit space…": "Bereich bearbeiten…",
    "Fill the split": "Geteilte Ansicht ausfüllen",
    "Open a snapshot again": "Einen Schnappschuss wieder öffnen",
    "Open in a tab": "In einem Tab öffnen",
    "Save a snapshot of this space": "Schnappschuss dieses Bereichs speichern",
    "Take out of the split": "Aus der geteilten Ansicht nehmen",
    "tabs": "Tabs",
  },
  it: {
    "Forget this site…": "Dimentica questo sito…",
    "Forget this site?": "Dimenticare questo sito?",
    "Hune removes the history, cookies, sign-ins, storage and permissions of {site}. This cannot be undone.":
      "Hune rimuove cronologia, cookie, accessi, archiviazione e permessi di {site}. Non si può annullare.",
    "Essentials": "Essenziali",
    "Today": "Oggi",
    "Earlier": "Prima",
    "Theme: follows the system": "Tema: come il sistema",
    "Theme: day": "Tema: giorno",
    "Theme: night": "Tema: notte",
    "Personal": "Personale",
    "Spaces": "Spazi",
    "New space": "Nuovo spazio",
    "click for the next space": "clicca per lo spazio successivo",
    "Back to the split": "Torna alla vista divisa",
    "Close": "Chiudi",
    "Edit space…": "Modifica spazio…",
    "Fill the split": "Riempi la vista divisa",
    "Open a snapshot again": "Riapri un'istantanea",
    "Open in a tab": "Apri in una scheda",
    "Save a snapshot of this space": "Salva un'istantanea di questo spazio",
    "Take out of the split": "Togli dalla vista divisa",
    "tabs": "schede",
  },
  pt: {
    "Forget this site…": "Esquecer este site…",
    "Forget this site?": "Esquecer este site?",
    "Hune removes the history, cookies, sign-ins, storage and permissions of {site}. This cannot be undone.":
      "O Hune remove o histórico, os cookies, os logins, o armazenamento e as permissões de {site}. Isso não pode ser desfeito.",
    "Essentials": "Essenciais",
    "Today": "Hoje",
    "Earlier": "Antes",
    "Theme: follows the system": "Tema: como o sistema",
    "Theme: day": "Tema: dia",
    "Theme: night": "Tema: noite",
    "Personal": "Pessoal",
    "Spaces": "Espaços",
    "New space": "Novo espaço",
    "click for the next space": "clique para o próximo espaço",
    "Back to the split": "Voltar à visualização dividida",
    "Close": "Fechar",
    "Edit space…": "Editar espaço…",
    "Fill the split": "Ocupar toda a visualização dividida",
    "Open a snapshot again": "Reabrir um instantâneo",
    "Open in a tab": "Abrir em uma aba",
    "Save a snapshot of this space": "Salvar um instantâneo deste espaço",
    "Take out of the split": "Retirar da visualização dividida",
    "tabs": "abas",
  },
  ru: {
    "Forget this site…": "Забыть этот сайт…",
    "Forget this site?": "Забыть этот сайт?",
    "Hune removes the history, cookies, sign-ins, storage and permissions of {site}. This cannot be undone.":
      "Hune удалит журнал, куки, входы, хранилище и разрешения {site}. Это нельзя отменить.",
    "Essentials": "Главное",
    "Today": "Сегодня",
    "Earlier": "Ранее",
    "Theme: follows the system": "Тема: как в системе",
    "Theme: day": "Тема: день",
    "Theme: night": "Тема: ночь",
    "Personal": "Личное",
    "Spaces": "Пространства",
    "New space": "Новое пространство",
    "click for the next space": "нажмите для следующего пространства",
    "Back to the split": "Вернуться к разделённому виду",
    "Close": "Закрыть",
    "Edit space…": "Изменить пространство…",
    "Fill the split": "Развернуть на весь разделённый вид",
    "Open a snapshot again": "Снова открыть снимок",
    "Open in a tab": "Открыть во вкладке",
    "Save a snapshot of this space": "Сохранить снимок этого пространства",
    "Take out of the split": "Убрать из разделённого вида",
    "tabs": "вкладки",
  },
  zh: {
    "Forget this site…": "忘记此网站…",
    "Forget this site?": "忘记此网站？",
    "Hune removes the history, cookies, sign-ins, storage and permissions of {site}. This cannot be undone.":
      "Hune 将删除 {site} 的历史记录、Cookie、登录状态、存储和权限。此操作无法撤销。",
    "Essentials": "常用",
    "Today": "今天",
    "Earlier": "更早",
    "Theme: follows the system": "主题：跟随系统",
    "Theme: day": "主题：白天",
    "Theme: night": "主题：夜晚",
    "Personal": "个人",
    "Spaces": "空间",
    "New space": "新建空间",
    "click for the next space": "点击切换到下一个空间",
    "Back to the split": "返回分屏",
    "Close": "关闭",
    "Edit space…": "编辑空间…",
    "Fill the split": "占满分屏",
    "Open a snapshot again": "重新打开快照",
    "Open in a tab": "在标签页中打开",
    "Save a snapshot of this space": "保存此空间的快照",
    "Take out of the split": "移出分屏",
    "tabs": "个标签页",
  },
  ja: {
    "Forget this site…": "このサイトを忘れる…",
    "Forget this site?": "このサイトを忘れますか？",
    "Hune removes the history, cookies, sign-ins, storage and permissions of {site}. This cannot be undone.":
      "Hune は {site} の履歴、Cookie、ログイン、ストレージ、権限を削除します。元に戻せません。",
    "Essentials": "よく使う",
    "Today": "今日",
    "Earlier": "それ以前",
    "Theme: follows the system": "テーマ：システムに合わせる",
    "Theme: day": "テーマ：昼",
    "Theme: night": "テーマ：夜",
    "Personal": "個人",
    "Spaces": "スペース",
    "New space": "新しいスペース",
    "click for the next space": "クリックで次のスペースへ",
    "Back to the split": "分割に戻る",
    "Close": "閉じる",
    "Edit space…": "スペースを編集…",
    "Fill the split": "分割全体に広げる",
    "Open a snapshot again": "スナップショットを再度開く",
    "Open in a tab": "タブで開く",
    "Save a snapshot of this space": "このスペースのスナップショットを保存",
    "Take out of the split": "分割から外す",
    "tabs": "タブ",
  },
  ko: {
    "Forget this site…": "이 사이트 잊기…",
    "Forget this site?": "이 사이트를 잊을까요?",
    "Hune removes the history, cookies, sign-ins, storage and permissions of {site}. This cannot be undone.":
      "Hune이 {site}의 기록, 쿠키, 로그인, 저장소, 권한을 삭제합니다. 되돌릴 수 없습니다.",
    "Essentials": "필수",
    "Today": "오늘",
    "Earlier": "이전",
    "Theme: follows the system": "테마: 시스템 설정",
    "Theme: day": "테마: 낮",
    "Theme: night": "테마: 밤",
    "Personal": "개인",
    "Spaces": "공간",
    "New space": "새 공간",
    "click for the next space": "클릭하면 다음 공간",
    "Back to the split": "분할로 돌아가기",
    "Close": "닫기",
    "Edit space…": "공간 편집…",
    "Fill the split": "분할 화면 채우기",
    "Open a snapshot again": "스냅샷 다시 열기",
    "Open in a tab": "탭에서 열기",
    "Save a snapshot of this space": "이 공간의 스냅샷 저장",
    "Take out of the split": "분할에서 빼기",
    "tabs": "탭",
  },
  hi: {
    "Forget this site…": "यह साइट भूलें…",
    "Forget this site?": "यह साइट भूलें?",
    "Hune removes the history, cookies, sign-ins, storage and permissions of {site}. This cannot be undone.":
      "Hune {site} का इतिहास, कुकीज़, लॉगिन, स्टोरेज और अनुमतियाँ हटा देगा। इसे पूर्ववत नहीं किया जा सकता।",
    "Essentials": "ज़रूरी",
    "Today": "आज",
    "Earlier": "पहले",
    "Theme: follows the system": "थीम: सिस्टम के अनुसार",
    "Theme: day": "थीम: दिन",
    "Theme: night": "थीम: रात",
    "Personal": "निजी",
    "Spaces": "स्पेस",
    "New space": "नया स्पेस",
    "click for the next space": "अगले स्पेस के लिए क्लिक करें",
    "Back to the split": "स्प्लिट पर वापस जाएँ",
    "Close": "बंद करें",
    "Edit space…": "स्पेस संपादित करें…",
    "Fill the split": "पूरा स्प्लिट भरें",
    "Open a snapshot again": "स्नैपशॉट फिर से खोलें",
    "Open in a tab": "टैब में खोलें",
    "Save a snapshot of this space": "इस स्पेस का स्नैपशॉट सहेजें",
    "Take out of the split": "स्प्लिट से बाहर निकालें",
    "tabs": "टैब",
  },
  ar: {
    "Forget this site…": "انسَ هذا الموقع…",
    "Forget this site?": "أتريد نسيان هذا الموقع؟",
    "Hune removes the history, cookies, sign-ins, storage and permissions of {site}. This cannot be undone.":
      "سيحذف Hune التأريخ والكعكات وتسجيلات الدخول والتخزين والأذونات الخاصة بـ {site}. لا يمكن التراجع عن ذلك.",
    "Essentials": "الأساسيات",
    "Today": "اليوم",
    "Earlier": "سابقًا",
    "Theme: follows the system": "السمة: حسب النظام",
    "Theme: day": "السمة: نهار",
    "Theme: night": "السمة: ليل",
    "Personal": "شخصي",
    "Spaces": "المساحات",
    "New space": "مساحة جديدة",
    "click for the next space": "انقر للانتقال إلى المساحة التالية",
    "Back to the split": "العودة إلى العرض المقسّم",
    "Close": "إغلاق",
    "Edit space…": "تحرير المساحة…",
    "Fill the split": "ملء العرض المقسّم",
    "Open a snapshot again": "فتح لقطة مجددًا",
    "Open in a tab": "فتح في علامة تبويب",
    "Save a snapshot of this space": "حفظ لقطة لهذه المساحة",
    "Take out of the split": "إخراج من العرض المقسّم",
    "tabs": "علامات تبويب",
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
