/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * The site "Forget this site" acts on: the registrable domain of a web
 * address (example.co.uk for www.shop.example.co.uk), or null for pages
 * that are not web sites (about:, file:, chrome:) or have no host.
 * `baseDomain` is Services.eTLD.getBaseDomainFromHost, passed in so the
 * rule can be tested without a browser.
 */
export function siteToForget(
  url: string,
  baseDomain: (host: string) => string,
): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  const host = parsed.hostname;
  if (!host) return null;
  try {
    return baseDomain(host);
  } catch {
    // IP addresses and single-label hosts have no base domain.
    return host;
  }
}
