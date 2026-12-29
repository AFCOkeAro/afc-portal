#!/usr/bin/env python3
"""Sunday/Monday branch attendance reminders.

Run from a daily systemd timer on the production host:

  --mode auto      Sunday: invite every active branch; Monday: remind only the
                   branches still missing a Sunday submission; other days: no-op.
  --mode invite    force the Sunday invite pass
  --mode reminder  force the missing-submission pass for the previous Sunday
  --mode check     print what auto would do; write and send nothing

The code is generated here, hashed for the database and sent once on WhatsApp
(or by email when the WhatsApp template is not approved yet). Plaintext is
never stored, so a database read cannot be replayed as a kiosk link.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import secrets
import smtplib
import subprocess
import sys
import urllib.error
import urllib.request
from datetime import date, datetime, timedelta, timezone
from email.message import EmailMessage
from pathlib import Path

ENV_PATH = "/opt/afc-production-spec/services/directus/.env"
DB = ["docker", "exec", "afc-production-postgres-1", "psql", "-U", "afc_portal", "-d", "afc_portal", "-tAc"]
BASE_URL = "https://office.afcokearo.org"
TEMPLATE_KEY = "branch_attendance_wa"
ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def load_env() -> dict[str, str]:
    env: dict[str, str] = {}
    for line in Path(ENV_PATH).read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        env[key.strip()] = value.strip().strip('"').strip("'")
    return env


def psql_json(sql: str) -> list[dict]:
    out = subprocess.run(DB + [sql], check=True, capture_output=True, text=True)
    text = out.stdout.strip()
    return json.loads(text) if text else []


def psql(sql: str) -> None:
    subprocess.run(DB + [sql], check=True, capture_output=True, text=True)


def sql_quote(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def make_code() -> str:
    return "".join(secrets.choice(ALPHABET) for _ in range(10))


def link_for(code: str) -> str:
    return f"{BASE_URL}/attendance/record?code={code}"


def date_label(value: date) -> str:
    return value.strftime("%A %-d %B %Y")


def branches_for(service_date: date) -> list[dict]:
    return psql_json(
        """
        select json_agg(row_to_json(x)) from (
          select b.id, b.name, b.code, b.email as branch_email, b.phone as branch_phone,
                 p.first_name as pastor_first, p.phone as pastor_phone, p.email as pastor_email,
                 c.first_name as contact_first, c.email as contact_email,
                 (select s.id from sunday_services s
                   where s.branch = b.id and s.service_date = DATE %s
                     and s.service_type = 'sunday' and s.status = 'completed'
                     and s.total_attendance is not null
                   limit 1) as submitted_service,
                 (select a.id from attendance_sessions a
                   where a.branch = b.id and a.session_date = DATE %s
                     and a.session_type = 'sunday_service' and a.headcount_total > 0
                   limit 1) as submitted_session
          from branches b
          left join people p on p.id = b.pastor
          left join lateral (
            select p2.first_name, p2.email
            from people p2
            where p2.status = 'active'
              and length(regexp_replace(coalesce(p2.phone, ''), '[^0-9]', '', 'g')) >= 10
              and right(regexp_replace(coalesce(p2.phone, ''), '[^0-9]', '', 'g'), 10)
                  = right(regexp_replace(coalesce(b.phone, ''), '[^0-9]', '', 'g'), 10)
            order by (p2.email is null), p2.last_name, p2.first_name
            limit 1
          ) c on true
          where b.status = 'active'
          order by b.name
        ) x
        """
        % (sql_quote(service_date.isoformat()), sql_quote(service_date.isoformat()))
    )


def template_row() -> dict | None:
    rows = psql_json(
        "select json_agg(row_to_json(x)) from (select approval_status, provider_template_id, active "
        "from message_templates where key = %s and channel = 'whatsapp' limit 1) x"
        % sql_quote(TEMPLATE_KEY)
    )
    return rows[0] if rows else None


def issue_code(branch_id: str, service_date: date, purpose: str,
               service_kind: str = "sunday") -> str:
    code = make_code()
    code_hash = hashlib.sha256(code.encode()).hexdigest()
    psql(
        """
        insert into branch_attendance_codes
          (branch, code_hash, purpose, service_kind, service_date, expires_at)
        values (%s, %s, %s, %s, DATE %s, now() + interval '14 days')
        """
        % (
            sql_quote(branch_id),
            sql_quote(code_hash),
            sql_quote(purpose),
            sql_quote(service_kind),
            sql_quote(service_date.isoformat()),
        )
    )
    return code


def digits(value: str | None) -> str:
    value = re.sub(r"\D", "", value or "")
    if len(value) == 11 and value.startswith("0"):
        value = "234" + value[1:]
    return value


def send_whatsapp(env: dict[str, str], phone: str, first_name: str, branch_name: str,
                  service_date: date, code: str, template: dict) -> tuple[bool, str]:
    token = env.get("WHATSAPP_TOKEN", "").strip()
    phone_id = env.get("WHATSAPP_PHONE_NUMBER_ID", "").strip()
    version = env.get("WHATSAPP_API_VERSION", "21.0").strip() or "21.0"
    if "." not in version:
        version += ".0"
    lang = env.get("WHATSAPP_TEMPLATE_LANG", "en_US").strip() or "en_US"
    name = str(template.get("provider_template_id") or "").strip()
    if not token or not phone_id or not name:
        return False, "whatsapp not configured"
    payload = {
        "messaging_product": "whatsapp",
        "to": phone,
        "type": "template",
        "template": {
            "name": name,
            "language": {"code": lang},
            "components": [
                {
                    "type": "body",
                    "parameters": [
                        {"type": "text", "text": first_name or "Pastor"},
                        {"type": "text", "text": branch_name},
                        {"type": "text", "text": date_label(service_date)},
                        {"type": "text", "text": link_for(code)},
                        {"type": "text", "text": code},
                    ],
                }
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
        return True, (body.get("messages") or [{}])[0].get("id") or "accepted"
    except urllib.error.HTTPError as exc:
        return False, f"HTTP {exc.code}: {exc.read().decode(errors='replace')[:400]}"
    except Exception as exc:  # noqa: BLE001
        return False, f"{type(exc).__name__}"


def send_email(env: dict[str, str], to: str, branch_name: str, service_date: date,
               code: str) -> tuple[bool, str]:
    host = env.get("EMAIL_SMTP_HOST", "")
    port = int(env.get("EMAIL_SMTP_PORT", "587") or 587)
    user = env.get("EMAIL_SMTP_USER", "")
    password = env.get("EMAIL_SMTP_PASSWORD", "")
    sender = env.get("EMAIL_FROM", user)
    address = re.search(r"<([^>]+)>", sender)
    from_addr = address.group(1) if address else sender
    if not to:
        return False, "no email recipient"
    if not host or not password:
        return False, "email not configured"
    message = EmailMessage()
    message["From"] = sender
    message["To"] = to
    message["Subject"] = f"Attendance for {branch_name} — {date_label(service_date)}"
    message.set_content(
        f"Please record the attendance for {branch_name} on {date_label(service_date)}.\n\n"
        f"Open: {link_for(code)}\nSecret code: {code}\n\n"
        "The link and code expire in 14 days.\n"
    )
    try:
        with smtplib.SMTP(host, port, timeout=20) as smtp:
            smtp.ehlo()
            if str(env.get("EMAIL_SMTP_SECURE", "false")).lower() != "true":
                smtp.starttls()
                smtp.ehlo()
            smtp.login(user, password)
            smtp.send_message(message)
        return True, "email sent"
    except Exception as exc:  # noqa: BLE001
        return False, f"email failed: {type(exc).__name__}"


def first_value(*values):
    for value in values:
        if value:
            return value
    return ""


def recipient_for(row: dict) -> tuple[str, str]:
    phone = digits(row.get("pastor_phone") or row.get("branch_phone"))
    to = first_value(
        row.get("pastor_email"), row.get("branch_email"), row.get("contact_email")
    )
    return phone, to


def record_sent(value: str, code: str) -> None:
    psql(
        "update branch_attendance_codes set sent_at = now(), sent_to = %s "
        "where code_hash = %s"
        % (sql_quote(value), sql_quote(hashlib.sha256(code.encode()).hexdigest()))
    )


def try_whatsapp(env: dict[str, str], phone: str, row: dict, service_date: date,
                 purpose: str, can_whatsapp: bool, template: dict) -> tuple[bool, str]:
    if not (can_whatsapp and phone):
        return False, ""
    code = issue_code(row["id"], service_date, purpose)
    first_name = first_value(
        row.get("pastor_first"), row.get("contact_first"), "Pastor"
    )
    ok, detail = send_whatsapp(
        env, phone, first_name, row["name"], service_date, code, template
    )
    if ok:
        record_sent(phone, code)
    return ok, detail


def try_email(env: dict[str, str], to: str, row: dict, service_date: date,
              purpose: str) -> tuple[bool, str]:
    if not to:
        return False, "no email recipient"
    code = issue_code(row["id"], service_date, purpose)
    ok, detail = send_email(env, to, row["name"], service_date, code)
    if ok:
        record_sent(to, code)
    return ok, detail


def whatsapp_ready(template: dict | None) -> bool:
    return bool(template and template.get("approval_status") == "approved"
                and template.get("provider_template_id") and template.get("active"))


def select_targets(rows: list[dict], purpose: str) -> list[dict]:
    if purpose == "invite":
        return rows
    return [row for row in rows if not row.get("submitted_service")]


def print_summary(service_date: date, purpose: str, rows: list[dict],
                  targets: list[dict], can_whatsapp: bool) -> None:
    summary = {
        "branches": len(rows),
        "missing": len(rows) - len(targets),
        "targets": len(targets),
        "whatsapp_template": "approved" if can_whatsapp else "pending",
    }
    print(f"{purpose} {service_date}: branches={summary['branches']} "
          f"missing={summary['missing']} targets={summary['targets']} "
          f"whatsapp_template={summary['whatsapp_template']}")


def deliver_row(env: dict[str, str], row: dict, service_date: date, purpose: str,
                can_whatsapp: bool, template: dict | None) -> str:
    phone, to = recipient_for(row)
    if not phone and not to:
        print(f"  skip {row['name']}: no phone or email")
        return "skipped"
    ok, detail = try_whatsapp(
        env, phone, row, service_date, purpose, can_whatsapp, template or {}
    )
    if ok:
        return "sent"
    mail_ok, mail_detail = try_email(env, to, row, service_date, purpose)
    if mail_ok:
        return "emailed"
    print(f"  skip {row['name']}: whatsapp={detail or 'off'} email={mail_detail}")
    return "skipped"


def run(service_date: date, purpose: str, check: bool) -> int:
    env = load_env()
    template = template_row()
    can_whatsapp = whatsapp_ready(template)
    rows = branches_for(service_date)
    targets = select_targets(rows, purpose)
    print_summary(service_date, purpose, rows, targets, can_whatsapp)
    if check:
        return 0

    counts = {"sent": 0, "emailed": 0, "skipped": 0}
    for row in targets:
        outcome = deliver_row(env, row, service_date, purpose, can_whatsapp, template)
        counts[outcome] += 1
    print(f"done: whatsapp={counts['sent']} email={counts['emailed']} skipped={counts['skipped']}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode", choices=["auto", "invite", "reminder", "check"], default="auto")
    args = parser.parse_args()

    today = datetime.now(timezone.utc).date()
    if args.mode == "auto":
        if today.weekday() == 6:  # Sunday
            return run(today, "invite", False)
        if today.weekday() == 0:  # Monday
            return run(today - timedelta(days=1), "reminder", False)
        print(f"auto: {today} is {today.strftime('%A')}; nothing to do")
        return 0
    if args.mode == "invite":
        return run(today, "invite", False)
    if args.mode == "reminder":
        return run(today - timedelta(days=1), "reminder", False)
    # check: describe the next auto pass without writing
    if today.weekday() == 0:
        return run(today - timedelta(days=1), "reminder", True)
    return run(today, "invite", True)


if __name__ == "__main__":
    sys.exit(main())
