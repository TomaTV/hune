# Security policy

## Reporting a vulnerability

Please do not open a public issue for a security problem.

Report it privately through GitHub: open the repository's **Security** tab,
choose **Report a vulnerability**, and describe what you found, the Hune
version, your Windows version and the steps to reproduce it. Only the
maintainers can see the report.

You can expect an acknowledgement within a few days. Hune is maintained by
one person, so a fix may take longer; the report stays private until a fixed
release is published.

## Supported versions

Hune is pre-alpha. Only the latest release (and the `gecko` branch it comes
from) receives security fixes. Please check that the problem still exists in
the latest release before reporting it.

## Scope

In scope:

- Hune's own code and files: the interface and pages (`chrome://hune-*`),
  the update mechanism and its signed manifests, the installer and package
  scripts, the import tools, and the default preferences and policies.
- Anything that leaks user data off the device, or weakens the protections
  Hune turns on by default (tracking protection, the ad blocker).

Out of scope:

- Vulnerabilities in the Gecko engine itself, in the web platform or in
  third-party extensions. Report them to Mozilla (<https://www.mozilla.org/security/>).
  Hune follows Mozilla's security releases and ships them as quickly as it
  can; the delay is tracked in `gecko/docs/upstream.md`.
- Problems that need a machine or a profile that is already compromised.
- Reports from automated scanners without a working proof of concept.
