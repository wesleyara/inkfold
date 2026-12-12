# Security Policy

## Supported versions

Only the latest released version receives security fixes.

## Reporting a vulnerability

Please do not open a public issue for security problems. Use GitHub's private vulnerability
reporting: open the **Security** tab of this repository and choose **Report a vulnerability**.

Include what you found, steps to reproduce, the affected version and operating system, and the
impact you expect. You can expect an acknowledgement within a few days and a fix or mitigation plan
as soon as the report is confirmed.

## Scope

Inkfold is a local desktop app. Relevant areas include handling of untrusted PDF and `.inkfold`
files, the Electron main/preload boundary (IPC) and file access.
