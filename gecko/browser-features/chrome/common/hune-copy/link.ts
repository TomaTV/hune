/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/** Only web, file and data addresses are worth copying; not about:blank. */
export function isCopyable(url: string): boolean {
  if (!url) return false;
  if (url === "about:blank" || url === "about:newtab" || url === "about:home") {
    return false;
  }
  return /^(https?|file|ftp|about|chrome|data|view-source|moz-extension):/i
    .test(url);
}

/** The stripped address is only offered when it differs from the copied one. */
export function cleanerVersion(
  url: string,
  stripped: string | null | undefined,
): string | null {
  if (!stripped || stripped === url) return null;
  return stripped;
}
