#!/usr/bin/env python3
"""Alert the board when Meta approves the WhatsApp ticket template v4, then
send one test ticket to the operator's phone.

Runs from a systemd timer on the production host. Reads only the production
Directus env file (mode 600) and the message_templates row; never prints the
token, the phone number in logs, or the message body. The alert email carries
the provider verdict so a rejected shape is actionable.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import smtplib
import subprocess
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from email.message import EmailMessage
from pathlib import Path

ENV_PATH = "/opt/afc-production-spec/services/directus/.env"
STATE_DIR = Path("/var/lib/afc-whatsapp-v4")
STATE_PATH = STATE_DIR / "state.json"
TEMPLATE_NAME = "ticket_confirmation_wa_v4"
TEST_PHONE = "2347015124113"          # board operator, E.164 digits
ALERT_EMAIL = "tobsowo@gmail.com"
QR_URL = "https://afc.afcokearo.org/api/tickets/qr/V4TEST"
MAX_SEND_ATTEMPTS = 3


def load_env() -> dict[str, str]:
    env: dict[str, str] = {}
    for line in Path(ENV_PATH).read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        env[key.strip()] = value.strip().strip('"').strip("'")
    return env


def template_row() -> dict[str, str] | None:
    sql = (
        "select json_build_object("
        "'approval_status',approval_status,"
        "'provider_template_id',coalesce(provider_template_id,''),"
        "'active',active,"
        "'variables',variables,"
        "'buttons',buttons"
        f")::text from message_templates where key='{TEMPLATE_NAME}'"
    )
    out = subprocess.run(
        ["docker", "exec", "afc-production-postgres-1", "psql", "-U", "afc_portal",
         "-d", "afc_portal", "-tAc", sql],
        check=False, capture_output=True, text=True,
    )
    text = out.stdout.strip()
    if out.returncode != 0 or not text:
        return None
    return json.loads(text)


def load_state() -> dict:
    try:
        return json.loads(STATE_PATH.read_text())
    except (OSError, ValueError):
        return {}


def save_state(state: dict) -> None:
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    STATE_PATH.write_text(json.dumps(state, indent=2) + "\n")
    os.chmod(STATE_PATH, 0o600)


def send_email(env: dict[str, str], subject: str, body: str) -> str:
    host = env.get("EMAIL_SMTP_HOST", "")
    port = int(env.get("EMAIL_SMTP_PORT", "587") or 587)
    user = env.get("EMAIL_SMTP_USER", "")
    password = env.get("EMAIL_SMTP_PASSWORD", "")
    sender = env.get("EMAIL_FROM", user)
    address = re.search(r"<([^>]+)>", sender)
    from_addr = address.group(1) if address else sender
    if not host or not password:
        return "email not configured"
    message = EmailMessage()
    message["From"] = sender
    message["To"] = ALERT_EMAIL
    message["Subject"] = subject
    message.set_content(body)
    try:
        with smtplib.SMTP(host, port, timeout=20) as smtp:
            smtp.ehlo()
            if str(env.get("EMAIL_SMTP_SECURE", "false")).lower() != "true":
                smtp.starttls()
                smtp.ehlo()
            smtp.login(user, password)
            smtp.send_message(message)
        return "sent"
    except Exception as exc:  # noqa: BLE001 - the alert must not crash the timer
        return f"email failed: {type(exc).__name__}"


def send_test(env: dict[str, str], row: dict) -> tuple[bool, str]:
    token = env.get("WHATSAPP_TOKEN", "").strip()
    phone_id = env.get("WHATSAPP_PHONE_NUMBER_ID", "").strip()
    version = (env.get("WHATSAPP_API_VERSION", "21.0").strip() or "21.0")
    if "." not in version:
        version += ".0"
    lang = env.get("WHATSAPP_TEMPLATE_LANG", "en_US").strip() or "en_US"
    name = str(row.get("provider_template_id") or "").strip()
    if not token or not phone_id or not name:
        return False, "missing token, phone number id or provider template name"

    channel = env.get("WHATSAPP_CHANNEL_ID", "").strip() or "afcokearo"
    payload = {
        "messaging_product": "whatsapp",
        "to": TEST_PHONE,
        "type": "template",
        "template": {
            "name": name,
            "language": {"code": lang},
            "components": [
                {
                    "type": "header",
                    "parameters": [{"type": "image", "image": {"link": QR_URL}}],
                },
                {
                    "type": "body",
                    "parameters": [
                        {"type": "text", "text": "Tobi"},
                        {"type": "text", "text": "2026 Youth Summit & Teen Camp"},
                        {"type": "text", "text": "A four-day gathering for worship, teaching and fellowship at Oke Aro."},
                        {"type": "text", "text": "V4-TEST-0001"},
                    ],
                },
                {
                    "type": "button",
                    "sub_type": "url",
                    "index": "0",
                    "parameters": [{"type": "text", "text": "73e129f6-5bd3-48c2-a39f-52cc2fdd01e3"}],
                },
                {
                    "type": "button",
                    "sub_type": "url",
                    "index": "2",
                    "parameters": [{"type": "text", "text": channel}],
                },
            ],
        },
    }
    request = urllib.request.Request(
        f"https://graph.facebook.com/v{version}/{phone_id}/messages",
        data=json.dumps(payload).encode(),
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            body = json.loads(response.read().decode() or "{}")
        message_id = (body.get("messages") or [{}])[0].get("id")
        return True, f"accepted (wamid {message_id})" if message_id else "accepted"
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode(errors="replace")[:600]
        return False, f"HTTP {exc.code}: {detail}"
    except Exception as exc:  # noqa: BLE001
        return False, f"request failed: {type(exc).__name__}"


def alert_missing_provider(state: dict, stamp: str, check_only: bool) -> int:
    if state.get("approved_alerted"):
        return 0
    if check_only:
        print("approved without a provider id; would alert the board")
        return 0
    env = load_env()
    mail = send_email(
        env,
        "WhatsApp v4 approved — provider template id is missing",
        "Meta reports ticket_confirmation_wa_v4 as approved, but the local row has "
        "no provider_template_id, so the test ticket cannot be sent. Copy the "
        "approved template name into the row, then delete "
        "/var/lib/afc-whatsapp-v4/state.json to arm the test send.\n",
    )
    state["approved_alerted"] = True
    state["last_attempt"] = stamp
    save_state(state)
    print(f"{stamp} approved without provider id; alert {mail}")
    return 0


def build_test_body(ok: bool, attempts: int, provider: str, status: str, result: str) -> str:
    if ok:
        tail = (
            "The test message was accepted by Meta. Check the phone, then switch "
            "WHATSAPP_TEMPLATE_NAME_TICKET and deploy the v4 sender.\n"
        )
    else:
        tail = (
            "Meta rejected the test. Confirm the approved template's header/button "
            "shape, correct the row, then delete /var/lib/afc-whatsapp-v4/state.json "
            "to retry.\n"
        )
    return (
        f"Template: {TEMPLATE_NAME}\n"
        f"Provider name: {provider}\n"
        f"Status: {status}\n"
        f"Test recipient: {TEST_PHONE}\n"
        f"Result: {result}\n\n" + tail
    )


def run_test(row: dict, state: dict, stamp: str) -> int:
    env = load_env()
    ok, result = send_test(env, row)
    attempts = int(state.get("attempts", 0)) + 1
    state.update({"attempts": attempts, "last_result": result, "last_attempt": stamp})
    if ok or attempts >= MAX_SEND_ATTEMPTS:
        state["alerted"] = True
    save_state(state)
    subject = (
        "WhatsApp v4 approved — test ticket sent"
        if ok
        else f"WhatsApp v4 approved — test ticket FAILED (attempt {attempts})"
    )
    body = build_test_body(
        ok, attempts, str(row.get("provider_template_id") or ""),
        str(row.get("approval_status") or ""), result,
    )
    mail = send_email(env, subject, body)
    print(f"{stamp} {subject}; {result}; {mail}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true", help="report state without sending")
    args = parser.parse_args()

    state = load_state()
    row = template_row()
    stamp = datetime.now(timezone.utc).isoformat(timespec="seconds")
    if row is None:
        print(f"{stamp} template row missing")
        return 0

    status = str(row.get("approval_status") or "")
    provider = str(row.get("provider_template_id") or "")
    print(f"{stamp} status={status} provider={provider or '<none>'} active={row.get('active')}")
    if status != "approved":
        return 0
    if not provider:
        return alert_missing_provider(state, stamp, args.check)
    if state.get("alerted"):
        return 0
    if args.check:
        print("approved and not yet alerted; would send the v4 test now")
        return 0
    return run_test(row, state, stamp)


if __name__ == "__main__":
    sys.exit(main())
