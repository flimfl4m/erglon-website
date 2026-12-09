#!/bin/sh
# PHP's mail() pipes each message here (with -f...). Append it to qa/mail/capture.eml instead of sending it.
mkdir -p /app/qa/mail
{
  printf '%s\n' '----- erglon-captured-message -----'
  printf 'X-Captured-At: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  printf 'X-Sendmail-Args: %s\n' "$*"
  cat
  printf '\n'
} >> /app/qa/mail/capture.eml
exit 0
