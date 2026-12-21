# AFC Portal — Badge Printing with Xprinter XP-450B

Production portal: https://office.afcokearo.org
Printer: Xprinter XP-450B (4-inch / 203 dpi TSPL thermal label printer)
Standard badge stock: 60 × 40 mm thermal labels with gap

---

## 1. What you need

- Xprinter XP-450B, power adapter, label roll, USB cable or Ethernet cable
- A print desk laptop/PC/Raspberry Pi on the **same LAN/Wi-Fi** as the printer
- Node.js **18 or newer** (LTS 20/22 recommended) on the print desk computer
- A portal staff account that can manage event devices/check-in for the event (Branch Admin / Zone Admin / Area Admin / Super Admin or equivalent permission)
- Just the single file `print-agent.mjs` downloaded from the portal (no repository checkout needed)

No npm install is required — the print agent uses only Node.js built-ins.

**Do I need Git?** No. The print desk downloads only `/api/print-agent.mjs` (public endpoint, no login), so no repository clone, GitHub account, deploy key or Git setup is needed.
**Do I need Node.js?** Yes. Node.js 18+ (LTS 20/22 recommended) is still required to run `print-agent.mjs` on the print desk computer / badge server. Git is not required.

---

## 2. Printer setup (XP-450B)

1. Load the **60 × 40 mm** label roll correctly through the guides and close the cover.
2. Power on the printer.
3. Run the printer's **gap/media calibration** (see the XP-450B manual; usually hold the Feed/Pause button through the self-test or use the calibration menu).
4. Print a self-test page to confirm:
   - media size is 60 × 40 mm (or your actual label size),
   - labels stop at the gap,
   - print density is readable (adjust darkness if too light).
5. Keep the printer in **TSPL** emulation mode (default on XP-450B). Do not set it to ESC/POS receipt mode for badges.
6. Leave the printer on a flat surface with labels exiting freely; do not pull the paper manually.

If you use a different label size (for example 100 × 50 mm or 100 × 100 mm), change the dimensions in the portal's **Badge designer** so both the browser badge and the print agent match the stock. Default template is 60 × 40 mm.

---

## 3. Network (LAN) setup — recommended

The print agent prints fastest and most reliably over LAN raw TCP port **9100**.

### 3.1 Connect the printer

1. Connect the XP-450B to the router/switch with an Ethernet cable (or configure Wi-Fi if your unit supports it).
2. Print the printer's network/self-test page to read its **IP address** and MAC address.
3. In the router, create a **DHCP reservation** or assign a **static IP**, for example `192.168.1.50`, on the same subnet as the print desk laptop.
4. Make sure the printer and laptop are on the same network:
   - not on a guest Wi-Fi,
   - router client isolation disabled,
   - VPN on the laptop disabled while printing over LAN.

### 3.2 Test LAN connectivity from the print desk computer

- Windows PowerShell:
  ```powershell
  ping 192.168.1.50
  Test-NetConnection 192.168.1.50 -Port 9100
  ```
- Linux/macOS:
  ```bash
  ping -c 3 192.168.1.50
  nc -vz 192.168.1.50 9100
  ```

`TcpTestSucceeded : True` / `succeeded` means the printer is reachable on raw port 9100. If not, check IP, Wi-Fi isolation and firewall rules.

---

## 4. Portal event setup

Use an admin/staff account with access to the event.

1. Open the portal → **Programs / Events** → create or open the event.
2. Confirm the event is set up for check-in and badges as needed.
3. Open **Badge designer / test print**:
   - URL: `https://office.afcokearo.org/events/<EVENT_ID>/badge-creator`
   - Set **Label width = 60 mm**, **Label height = 40 mm** for standard stock.
   - Set QR position/size, name position/font, and show/hide branch/team/category.
   - Click **Save template**.
   - Click **Test print** to check the browser badge page. Browser print uses the computer's installed printer driver; the print queue uses the local print agent below.
4. Open **Badge print queue**:
   - URL: `https://office.afcokearo.org/events/<EVENT_ID>/print-queue`
5. Under print agents, create an agent with a clear label such as `XP-450B Badge Desk`.
6. **Copy the token immediately** — it is shown only once. Store it safely; do not put it in Git or screenshots.
7. Keep the event id and token ready for the print agent command.

---

## 5. Install and run the print agent

### 5.1 Install Node.js

Install Node.js 18+ from https://nodejs.org (LTS 20/22 recommended), then verify:

```bash
node -v
```

### 5.2 Get the print agent script (single file, no full checkout)

Download only the print agent from the portal itself — the endpoint is public and contains no secrets (each event still requires its own agent token):

```bash
curl -fsSL https://office.afcokearo.org/api/print-agent.mjs -o print-agent.mjs
```

Windows PowerShell:

```powershell
Invoke-WebRequest -Uri "https://office.afcokearo.org/api/print-agent.mjs" -OutFile print-agent.mjs
```

No `npm install` is needed, and you do not need to clone the repository.

**Private repository note.** The GitHub repository is private, so an unauthenticated `git clone https://github.com/...` will fail (GitHub returns authentication/not-found). Use the portal download above where possible. If you specifically need to fetch from Git, use one of these:

- **Read-only deploy key (recommended for a fixed badge server/desk PC):** run `ssh-keygen -t ed25519 -C "badge-desk"`; add `~/.ssh/id_ed25519.pub` in GitHub → repository **Settings → Deploy keys** (read-only); then `git clone git@github.com:AFCOkeAro/afc-portal.git`.
- **GitHub CLI:** `gh auth login`, then `gh repo clone AFCOkeAro/afc-portal`.
- **Sparse/minimal checkout:** `git clone --depth 1 --filter=blob:none --sparse git@github.com:AFCOkeAro/afc-portal.git && cd afc-portal && git sparse-checkout set scripts/print-agent.mjs`.
- **Fine-grained PAT (Contents: read only):** `gh api repos/AFCOkeAro/afc-portal/contents/scripts/print-agent.mjs -H "Accept: application/vnd.github.raw" > print-agent.mjs`. Never commit the token or leave it in shell history; prefer the deploy key or the public download endpoint.

### 5.3 Dry run first (no printer needed)

Use the token from the portal and the event id:

```bash
node print-agent.mjs \
  --server https://office.afcokearo.org \
  --event <EVENT_ID> \
  --token <AGENT_TOKEN> \
  --printer dry \
  --out ./badge-out
```

Queue a test badge from the event/check-in queue; a `.tspl` file should appear under `./badge-out`. Stop the agent with `Ctrl+C`.

### 5.4 Run with the XP-450B over LAN

```bash
node print-agent.mjs \
  --server https://office.afcokearo.org \
  --event <EVENT_ID> \
  --token <AGENT_TOKEN> \
  --printer lan \
  --host 192.168.1.50 \
  --port 9100
```

The agent polls the portal about every second, claims the oldest queued badge, prints it, and then marks it printed or failed. Keep the terminal window open while printing.

Optional one-pass mode:

```bash
node print-agent.mjs ... --once
```

Use environment variables instead of putting the token in shell history:

```bash
export AFC_PORTAL_URL="https://office.afcokearo.org"
export AFC_EVENT_ID="<EVENT_ID>"
export AFC_PRINT_AGENT_TOKEN="<AGENT_TOKEN>"
node print-agent.mjs --printer lan --host 192.168.1.50 --port 9100
```

### 5.5 Run over USB (alternative to LAN)

- Linux: connect the printer and find the device, often `/dev/usb/lp0`:
  ```bash
  node print-agent.mjs \
    --server https://office.afcokearo.org \
    --event <EVENT_ID> --token <AGENT_TOKEN> \
    --printer usb --device /dev/usb/lp0
  ```
  Ensure the user running the agent has write permission to the device.
- Windows: install the XP-450B driver first and use the installed printer name:
  ```powershell
  node print-agent.mjs --server https://office.afcokearo.org --event <EVENT_ID> --token <AGENT_TOKEN> --printer usb --device "XP-450B"
  ```
- macOS: `--device "XP-450B"` using the installed CUPS queue name.

LAN is recommended because it avoids USB driver/device path issues.

---

## 6. Run the agent automatically (recommended for event day)

### Windows (Task Scheduler)

1. Install Node.js and the printer driver.
2. Create a task: **At startup** (or **At log on**).
3. Program: `C:\Program Files\nodejs\node.exe`
4. Arguments: `print-agent.mjs --server https://office.afcokearo.org --event <EVENT_ID> --token <AGENT_TOKEN> --printer lan --host 192.168.1.50 --port 9100`
5. Start in: `C:\path\to\afc-print-agent` (the folder where you saved `print-agent.mjs`)
6. Enable **Run whether user is logged on or not** and **Restart on failure**.

### Linux systemd service example

```ini
[Unit]
Description=AFC badge print agent
After=network-online.target
Wants=network-online.target

[Service]
WorkingDirectory=/opt/afc-print-agent
Environment=AFC_PORTAL_URL=https://office.afcokearo.org
Environment=AFC_EVENT_ID=<EVENT_ID>
Environment=AFC_PRINT_AGENT_TOKEN=<AGENT_TOKEN>
ExecStart=/usr/bin/node print-agent.mjs --printer lan --host 192.168.1.50 --port 9100
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

Then:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now afc-print-agent
```

Disable laptop sleep while the print desk is running.

---

## 7. Event-day workflow

1. Staff open the event kiosk / check-in station.
2. A participant is checked in; staff click **Print badge** (or the kiosk queues it automatically).
3. The print agent claims the queued job and sends TSPL to the XP-450B.
4. Monitor progress in **Print queue**: queued → printing → printed / failed.
5. If a badge jams or prints badly, use **Reprint** from the print queue — never re-tap check-in. The check-in record is already saved.
6. If the agent goes offline, queued jobs stay in the portal and print automatically when the agent reconnects.

---

## 8. Troubleshooting

| Problem                                  | Check                                                                                                                   |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Agent says `queue poll failed (401/403)` | Token wrong, retired, or event id mismatch. Create a new agent token in Print queue.                                    |
| Agent runs but no jobs print             | Confirm a badge is queued, event id matches, and agent shows online in Print queue.                                     |
| `connect ECONNREFUSED` / timed out       | Printer IP changed or port 9100 closed. Reserve IP, test `ping` and `nc -vz <ip> 9100`, check Wi-Fi isolation/firewall. |
| Labels print blank                       | Labels loaded wrong side up, wrong media size, or print density too low. Run self-test and calibration.                 |
| Labels not stopping at gap               | Run gap calibration; confirm label size in Badge designer matches actual stock; check GAP setting.                      |
| Garbled output                           | Printer is not in TSPL mode, or using a non-raw driver. Set TSPL emulation and use print-agent raw TCP.                 |
| Printed text too large/small/misaligned  | Adjust label width/height, name font, QR/name positions in **Badge designer**, save, and test print.                    |
| USB permission error on Linux            | Add user to `lp` group or use LAN; verify device path `/dev/usb/lp0`.                                                   |
| Windows USB print fails                  | Use the installed printer name exactly as shown in Windows printers; LAN raw TCP 9100 is simpler.                       |
| Agent stalls after printer jam           | Clear printer, power-cycle if needed, then reprint from Print queue. Restart the agent if it does not recover.          |

---

## 9. Security and maintenance

- Print agent tokens are shown **once** and stored only as hashes. Keep them in environment variables or a protected service file.
- Retire old agents in **Print queue** if a laptop is lost or replaced.
- Use one active agent per event/printer to avoid two laptops claiming jobs.
- Keep the printer IP reserved/static so the agent command does not break.
- Before every event: send a test job, check QR scan quality, check label alignment, and confirm the print queue shows the agent **online**.
- Keep spare labels and a spare power/Ethernet cable at the desk.
- Clean the printhead with approved cleaning pen/swab after dusty events.

---

## 10. Reference

- Print agent: `print-agent.mjs`
- Badge designer: `/events/<EVENT_ID>/badge-creator`
- Badge print queue: `/events/<EVENT_ID>/print-queue`
- Browser badge print: `/events/<EVENT_ID>/badge` (uses browser/system printer, not the queue)
- Standard badge template: 60 × 40 mm, QR + name + optional branch/team
- Agent transport: raw TCP port 9100 (LAN) or USB device path/printer name
- Portal production: https://office.afcokearo.org
