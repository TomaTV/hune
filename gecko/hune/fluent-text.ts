// SPDX-License-Identifier: MPL-2.0
//
// Hune's own wording for a few Firefox messages that would say something
// false of Hune, or read differently from Hune's pages, in every packaged
// language. Applied by hune/locales.ts to every Fluent file of a runtime
// directory. Offline and idempotent.
//
//   - Passwords (about:logins): Hune has no account and no sync service and
//     does not watch for breaches, so the intro and the remove-all dialog
//     no longer promise them (docs/verification-v1.md, Q3).
//   - All settings (about:preferences): with the redesigned settings the
//     first pane is Firefox's "Account and sync". Hune hides the account
//     and sync groups (theme/pages.css) and keeps the rest (default
//     browser, import, profiles, backup): the pane is named "General", the
//     name Firefox gives it without the redesign (Q2).
//   - English only: "New tab", sentence case like Hune's new tab page (Q4).

import { type Entry, FluentParser } from "@fluent/syntax";

/** The languages Hune packages: en-US and the 11 language packs. */
export const TEXT_LOCALES = [
  "en-US",
  "fr",
  "es-ES",
  "de",
  "it",
  "pt-BR",
  "ru",
  "zh-CN",
  "ja",
  "ko",
  "hi-IN",
  "ar",
] as const;

export type TextLocale = typeof TEXT_LOCALES[number];

/** Message ids Hune words itself in every language. */
export const TEXT_IDS = [
  "login-intro-description2",
  "login-intro-instructions-fxa2",
  "login-intro-instructions-fxa-settings",
  "about-logins-confirm-remove-all-dialog-message2",
] as const;

/** Same wording in every language: a reference to Firefox's own words. */
export const COMMON: Record<string, string> = {
  "pane-account-sync-title2":
    "{ pane-general-title }\n    .title = { pane-general-title }",
  "account-sync-section": "\n    .heading = { pane-general-title }",
};

/** `[1]` and other forms of about-logins-confirm-remove-all-dialog-message2. */
function removeAll(one: string, other: string): string {
  return `\n  { $count ->\n     [1] ${one}\n    *[other] ${other}\n  }`;
}

export const TEXTS: Record<
  TextLocale,
  Record<typeof TEXT_IDS[number], string>
> = {
  "en-US": {
    "login-intro-description2":
      "{ -brand-short-name } saves your passwords on this computer and encrypts them.",
    "login-intro-instructions-fxa2":
      "There is no account and no sync service: your passwords never leave this device.",
    "login-intro-instructions-fxa-settings":
      "To use them on another device, export them to a file, then import that file there.",
    "about-logins-confirm-remove-all-dialog-message2": removeAll(
      "This will remove the password saved to { -brand-short-name }. You cannot undo this action.",
      "This will remove the passwords saved to { -brand-short-name }. You cannot undo this action.",
    ),
  },
  "fr": {
    "login-intro-description2":
      "{ -brand-short-name } enregistre vos mots de passe sur cet ordinateur et les chiffre.",
    "login-intro-instructions-fxa2":
      "Il n’y a ni compte ni service de synchronisation : vos mots de passe ne quittent jamais cet appareil.",
    "login-intro-instructions-fxa-settings":
      "Pour les utiliser sur un autre appareil, exportez-les dans un fichier, puis importez ce fichier là-bas.",
    "about-logins-confirm-remove-all-dialog-message2": removeAll(
      "Le mot de passe enregistré dans { -brand-short-name } sera supprimé. Vous ne pouvez pas annuler cette action.",
      "Les mots de passe enregistrés dans { -brand-short-name } seront supprimés. Vous ne pouvez pas annuler cette action.",
    ),
  },
  "es-ES": {
    "login-intro-description2":
      "{ -brand-short-name } guarda tus contraseñas en este equipo y las cifra.",
    "login-intro-instructions-fxa2":
      "No hay cuenta ni servicio de sincronización: tus contraseñas nunca salen de este dispositivo.",
    "login-intro-instructions-fxa-settings":
      "Para usarlas en otro dispositivo, expórtalas a un archivo y luego importa ese archivo allí.",
    "about-logins-confirm-remove-all-dialog-message2": removeAll(
      "Se eliminará la contraseña guardada en { -brand-short-name }. No puedes deshacer esta acción.",
      "Se eliminarán las contraseñas guardadas en { -brand-short-name }. No puedes deshacer esta acción.",
    ),
  },
  "de": {
    "login-intro-description2":
      "{ -brand-short-name } speichert deine Passwörter auf diesem Computer und verschlüsselt sie.",
    "login-intro-instructions-fxa2":
      "Es gibt kein Konto und keinen Synchronisierungsdienst: Deine Passwörter verlassen dieses Gerät nie.",
    "login-intro-instructions-fxa-settings":
      "Um sie auf einem anderen Gerät zu nutzen, exportiere sie in eine Datei und importiere diese Datei dort.",
    "about-logins-confirm-remove-all-dialog-message2": removeAll(
      "Das in { -brand-short-name } gespeicherte Passwort wird entfernt. Diese Aktion kann nicht rückgängig gemacht werden.",
      "Die in { -brand-short-name } gespeicherten Passwörter werden entfernt. Diese Aktion kann nicht rückgängig gemacht werden.",
    ),
  },
  "it": {
    "login-intro-description2":
      "{ -brand-short-name } salva le tue password su questo computer e le cifra.",
    "login-intro-instructions-fxa2":
      "Non ci sono account né servizi di sincronizzazione: le tue password non lasciano mai questo dispositivo.",
    "login-intro-instructions-fxa-settings":
      "Per usarle su un altro dispositivo, esportale in un file e poi importa lì quel file.",
    "about-logins-confirm-remove-all-dialog-message2": removeAll(
      "La password salvata in { -brand-short-name } verrà rimossa. Questa azione non può essere annullata.",
      "Le password salvate in { -brand-short-name } verranno rimosse. Questa azione non può essere annullata.",
    ),
  },
  "pt-BR": {
    "login-intro-description2":
      "O { -brand-short-name } salva suas senhas neste computador e as criptografa.",
    "login-intro-instructions-fxa2":
      "Não há conta nem serviço de sincronização: suas senhas nunca saem deste dispositivo.",
    "login-intro-instructions-fxa-settings":
      "Para usá-las em outro dispositivo, exporte-as para um arquivo e depois importe esse arquivo lá.",
    "about-logins-confirm-remove-all-dialog-message2": removeAll(
      "A senha salva no { -brand-short-name } será removida. Não é possível desfazer esta ação.",
      "As senhas salvas no { -brand-short-name } serão removidas. Não é possível desfazer esta ação.",
    ),
  },
  "ru": {
    "login-intro-description2":
      "{ -brand-short-name } сохраняет ваши пароли на этом компьютере и шифрует их.",
    "login-intro-instructions-fxa2":
      "Здесь нет ни учётной записи, ни службы синхронизации: ваши пароли никогда не покидают это устройство.",
    "login-intro-instructions-fxa-settings":
      "Чтобы использовать их на другом устройстве, экспортируйте их в файл, а затем импортируйте этот файл там.",
    "about-logins-confirm-remove-all-dialog-message2": removeAll(
      "Пароль, сохранённый в { -brand-short-name }, будет удалён. Это действие нельзя отменить.",
      "Пароли, сохранённые в { -brand-short-name }, будут удалены. Это действие нельзя отменить.",
    ),
  },
  "zh-CN": {
    "login-intro-description2":
      "{ -brand-short-name } 会将你的密码加密保存在这台电脑上。",
    "login-intro-instructions-fxa2":
      "没有账户，也没有同步服务：你的密码不会离开这台设备。",
    "login-intro-instructions-fxa-settings":
      "要在其他设备上使用，请先导出到文件，再在那台设备上导入该文件。",
    "about-logins-confirm-remove-all-dialog-message2": removeAll(
      "这将移除保存在 { -brand-short-name } 中的密码。此操作无法撤销。",
      "这将移除保存在 { -brand-short-name } 中的所有密码。此操作无法撤销。",
    ),
  },
  "ja": {
    "login-intro-description2":
      "{ -brand-short-name } はパスワードを暗号化して、このコンピューターに保存します。",
    "login-intro-instructions-fxa2":
      "アカウントも同期サービスもありません。パスワードがこのデバイスの外に出ることはありません。",
    "login-intro-instructions-fxa-settings":
      "ほかのデバイスで使うには、ファイルに書き出して、そのデバイスで読み込みます。",
    "about-logins-confirm-remove-all-dialog-message2": removeAll(
      "{ -brand-short-name } に保存されているパスワードを削除します。この操作は元に戻せません。",
      "{ -brand-short-name } に保存されているパスワードをすべて削除します。この操作は元に戻せません。",
    ),
  },
  "ko": {
    "login-intro-description2": "비밀번호는 암호화되어 이 컴퓨터에 저장됩니다.",
    "login-intro-instructions-fxa2":
      "계정도 동기화 서비스도 없습니다. 비밀번호는 이 기기를 떠나지 않습니다.",
    "login-intro-instructions-fxa-settings":
      "다른 기기에서 사용하려면 파일로 내보낸 다음 그 기기에서 가져오세요.",
    "about-logins-confirm-remove-all-dialog-message2": removeAll(
      "{ -brand-short-name }에 저장된 비밀번호가 삭제됩니다. 이 작업은 되돌릴 수 없습니다.",
      "{ -brand-short-name }에 저장된 비밀번호가 모두 삭제됩니다. 이 작업은 되돌릴 수 없습니다.",
    ),
  },
  "hi-IN": {
    "login-intro-description2":
      "{ -brand-short-name } आपके पासवर्ड इस कंप्यूटर पर एन्क्रिप्ट करके सहेजता है।",
    "login-intro-instructions-fxa2":
      "कोई खाता या सिंक सेवा नहीं है: आपके पासवर्ड इस डिवाइस से बाहर कभी नहीं जाते।",
    "login-intro-instructions-fxa-settings":
      "इन्हें दूसरे डिवाइस पर इस्तेमाल करने के लिए, फ़ाइल में एक्सपोर्ट करें और वहाँ वह फ़ाइल इंपोर्ट करें।",
    "about-logins-confirm-remove-all-dialog-message2": removeAll(
      "{ -brand-short-name } में सहेजा गया पासवर्ड हटा दिया जाएगा। इस कार्रवाई को पूर्ववत नहीं किया जा सकता।",
      "{ -brand-short-name } में सहेजे गए पासवर्ड हटा दिए जाएँगे। इस कार्रवाई को पूर्ववत नहीं किया जा सकता।",
    ),
  },
  "ar": {
    "login-intro-description2":
      "يحفظ { -brand-short-name } كلمات المرور على هذا الجهاز ويشفّرها.",
    "login-intro-instructions-fxa2":
      "لا يوجد حساب ولا خدمة مزامنة: كلمات المرور لا تغادر هذا الجهاز أبدًا.",
    "login-intro-instructions-fxa-settings":
      "لاستخدامها على جهاز آخر، صدّرها إلى ملف ثم استورد هذا الملف على الجهاز الآخر.",
    "about-logins-confirm-remove-all-dialog-message2": removeAll(
      "ستتم إزالة كلمة المرور المحفوظة في { -brand-short-name }. لا يمكن التراجع عن هذا الإجراء.",
      "ستتم إزالة كلمات المرور المحفوظة في { -brand-short-name }. لا يمكن التراجع عن هذا الإجراء.",
    ),
  },
};

/** English only: Firefox's button and tab title, in sentence case. */
export const ENGLISH_ONLY: Record<string, string> = {
  "tabs-toolbar-new-tab": "\n    .label = New tab",
  "tabbrowser-empty-tab-title": "New tab",
  "newtab-page-title": "New tab",
};

/** The messages Hune words itself in one language, by id. */
export function textsFor(locale: string): Record<string, string> {
  const own = TEXTS[locale as TextLocale];
  return {
    ...COMMON,
    ...(own ?? {}),
    ...(locale === "en-US" ? ENGLISH_ONLY : {}),
  };
}

function entryId(entry: Entry): string | undefined {
  return entry.type === "Message" ? entry.id.name : undefined;
}

/**
 * Replaces the whole text after the id of the given messages (value and
 * attributes) with the given text; ids not in the file are left out, comments
 * stay. A text starting with a newline has no value of its own.
 */
export function setMessages(
  src: string,
  texts: Record<string, string>,
): { text: string; count: number } {
  const edits: Array<[number, number, string]> = [];
  const parsed = new FluentParser({ withSpans: true }).parse(src);
  for (const entry of parsed.body) {
    const id = entryId(entry);
    if (!id || !(id in texts) || entry.type !== "Message") continue;
    const start = entry.id.span!.end;
    const end = entry.span!.end;
    const text = " =" + (texts[id].startsWith("\n") ? "" : " ") + texts[id];
    if (src.slice(start, end) !== text) edits.push([start, end, text]);
  }
  let out = src;
  for (const [start, end, text] of edits.sort((a, b) => b[0] - a[0])) {
    out = out.slice(0, start) + text + out.slice(end);
  }
  return { text: out, count: edits.length };
}
