#!/usr/bin/env node
/**
 * AFC badge print agent (Dec 2026).
 *
 * A small local background service that polls the portal's event badge
 * print queue and sends each job to a thermal label printer:
 *   - dry: write TSPL files to a folder (probing / rehearsing, no printer)
 *   - lan: raw TCP 9100 to a network label printer (e.g. XP-365B USB+LAN)
 *   - usb: Linux device path (/dev/usb/lp0), macOS queue name (`lp -o raw`),
 *     or Windows installed printer name (Win32 raw spooler) — works for USB-only printers.
 *
 * Custom design: design the label in BarTender/4Barcode or any TSPL tool,
 * export/save the TSPL commands to a file, use {{ticket_code}}, {{name}},
 * {{event_name}} or {{job_id}} where dynamic values go, and pass
 * --template path/to/design.tspl. Our built-in layout is then replaced.
 *
 * The agent prints automatically once a check-in desk/kiosk queues a job;
 * no PC operator is needed after start-up. QR payload = ticket code;
 * template = 60x40mm label with QR + participant name.
 *
 * Example (dry run against staging):
 *   node scripts/print-agent.mjs --server https://afc-staging.afcokearo.org \
 *     --event <event-id> --token afcprint_... --printer dry --out ./badge-out
 * Example (network printer):
 *   node scripts/print-agent.mjs --server https://office.afcokearo.org \
 *     --event <event-id> --token afcprint_... --printer lan --host 192.168.1.50 --port 9100
 */
import { createConnection } from 'node:net'
import { execFile } from 'node:child_process'
import { mkdir, open, readFile, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

function tsplText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/["\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function wrapName(value) {
  const text = tsplText(value) || 'Guest'
  const useFont3 = text.length <= 28
  const font = useFont3 ? '3' : '2'
  const maxChars = useFont3 ? 14 : 18
  const words = text.split(' ')
  const lines = []
  let line = ''
  for (const word of words) {
    if (!line) {
      line = word.slice(0, maxChars)
      while (word.length > line.length && lines.length < 2) {
        lines.push(line)
        line = word.slice(line.length, line.length + maxChars)
      }
      continue
    }
    if (`${line} ${word}`.length <= maxChars) line = `${line} ${word}`
    else {
      lines.push(line)
      line = word.slice(0, maxChars)
    }
    if (lines.length >= 3) break
  }
  if (line && lines.length < 3) lines.push(line)
  return { font, lines: lines.slice(0, 3) }
}

/** Replace placeholders in a custom TSPL template file. */
export function renderTemplate(template, job) {
  const values = {
    ticket_code: String(job.ticket_code ?? ''),
    name: tsplText(job.participant_name),
    event_name: tsplText(job.event_name ?? ''),
    job_id: String(job.id ?? ''),
    branch: tsplText(job.branch_name ?? ''),
    team: tsplText(job.team_name ?? ''),
  }
  return String(template).replace(
    /\{\{\s*(ticket_code|name|event_name|job_id|branch|team)\s*\}\}/g,
    (_match, key) => values[key] ?? '',
  )
}

/** Build the TSPL label using the event template config (defaults 60x40mm). */
export function buildTspl(job, config = {}) {
  const cfg = {
    label_width_mm: 60,
    label_height_mm: 40,
    qr_x_mm: 3,
    qr_y_mm: 9,
    qr_cell: 6,
    name_x_mm: 27,
    name_y_mm: 18,
    name_font: '3',
    show_branch: true,
    show_team: true,
    ...(config || {}),
  }
  const widthMm = Number(cfg.label_width_mm) || 60
  const heightMm = Number(cfg.label_height_mm) || 40
  const width = widthMm * 8
  const ticket = String(job.ticket_code ?? '').replace(/["\\]/g, '')
  const { font: autoFont, lines } = wrapName(job.participant_name)
  const font = String(cfg.name_font || autoFont)
  const charWidth =
    font === '1' ? 8 : font === '2' ? 12 : font === '3' ? 16 : font === '4' ? 24 : 32
  const lineHeight = Math.max(20, charWidth + 12)
  const nameX = Math.round(Number(cfg.name_x_mm ?? 27) * 8)
  const nameWidth = Math.max(40, width - nameX - 16)
  const branchLine = cfg.show_branch && job.branch_name ? tsplText(job.branch_name) : ''
  const teamLine =
    cfg.show_team && job.team_name ? `Team: ${tsplText(job.team_name)}` : ''
  let y = Math.round(Number(cfg.name_y_mm ?? 18) * 8)
  const commands = [
    `SIZE ${widthMm} mm,${heightMm} mm`,
    'GAP 2 mm,0 mm',
    'DIRECTION 1',
    'REFERENCE 0,0',
    'CLS',
  ]
  if (ticket) {
    const qrX = Math.round(Number(cfg.qr_x_mm ?? 3) * 8)
    const qrY = Math.round(Number(cfg.qr_y_mm ?? 9) * 8)
    commands.push(`QRCODE ${qrX},${qrY},M,${Number(cfg.qr_cell) || 6},A,0,"${ticket}"`)
  }
  for (const line of lines) {
    const lineWidth = line.length * charWidth
    const x = Math.max(nameX, Math.floor(nameX + (nameWidth - lineWidth) / 2))
    commands.push(`TEXT ${x},${y},"${font}",0,1,1,"${line}"`)
    y += lineHeight
  }
  if (branchLine) {
    commands.push(`TEXT ${nameX},${y},"2",0,1,1,"${branchLine.slice(0, 28)}"`)
    y += 26
  }
  if (teamLine) {
    commands.push(`TEXT ${nameX},${y},"2",0,1,1,"${teamLine.slice(0, 28)}"`)
    y += 26
  }
  commands.push('PRINT 1,1')
  return commands.join('\r\n') + '\r\n'
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function writeLan(buffer, host, port) {
  await new Promise((resolve, reject) => {
    const socket = createConnection({ host, port })
    const timer = setTimeout(() => {
      socket.destroy()
      reject(new Error(`Printer connection timed out (${host}:${port})`))
    }, 6000)
    socket.once('connect', () => {
      socket.write(buffer, () => {
        clearTimeout(timer)
        socket.end()
      })
    })
    socket.once('close', () => {
      clearTimeout(timer)
      resolve()
    })
    socket.once('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
  })
}

const WINDOWS_RAW_PRINT_PS1 = `param([string]$PrinterName, [string]$FilePath)
Add-Type -TypeDefinition @"
using System;
using System.IO;
using System.Runtime.InteropServices;
public class AfcRawPrinter {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
  public struct DOCINFOW {
    [MarshalAs(UnmanagedType.LPWStr)] public string pDocName;
    [MarshalAs(UnmanagedType.LPWStr)] public string pOutputFile;
    [MarshalAs(UnmanagedType.LPWStr)] public string pDataType;
  }
  [DllImport("winspool.drv", CharSet=CharSet.Unicode, SetLastError=true)]
  public static extern bool OpenPrinter(string pPrinterName, out IntPtr phPrinter, IntPtr pDefault);
  [DllImport("winspool.drv", SetLastError=true)]
  public static extern bool ClosePrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", CharSet=CharSet.Unicode, SetLastError=true)]
  public static extern bool StartDocPrinter(IntPtr hPrinter, int level, ref DOCINFOW pDocInfo);
  [DllImport("winspool.drv", SetLastError=true)]
  public static extern bool EndDocPrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", SetLastError=true)]
  public static extern bool StartPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", SetLastError=true)]
  public static extern bool EndPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", SetLastError=true)]
  public static extern bool WritePrinter(IntPtr hPrinter, IntPtr pBytes, int dwCount, out int dwWritten);
  public static bool SendFile(string printer, string file) {
    IntPtr h;
    if (!OpenPrinter(printer, out h, IntPtr.Zero)) return false;
    try {
      byte[] bytes = File.ReadAllBytes(file);
      DOCINFOW di = new DOCINFOW();
      di.pDocName = "AFC Badge";
      di.pDataType = "RAW";
      if (!StartDocPrinter(h, 1, ref di)) return false;
      try {
        if (!StartPagePrinter(h)) return false;
        try {
          IntPtr p = Marshal.AllocCoTaskMem(bytes.Length);
          try {
            Marshal.Copy(bytes, 0, p, bytes.Length);
            int written;
            return WritePrinter(h, p, bytes.Length, out written);
          } finally { Marshal.FreeCoTaskMem(p); }
        } finally { EndPagePrinter(h); }
      } finally { EndDocPrinter(h); }
    } finally { ClosePrinter(h); }
  }
}
"@
if (-not [AfcRawPrinter]::SendFile($PrinterName, $FilePath)) { exit 1 }`

/** Send raw TSPL to a USB printer. Linux writes the device node; macOS uses
 * `lp -o raw`; Windows sends directly to the installed printer name via the
 * Win32 spooler (works for USB-only printers such as the XP-365B). */
async function writeUsb(buffer, device) {
  if (process.platform === 'linux') {
    const handle = await open(device, 'w')
    try {
      await handle.write(buffer)
    } finally {
      await handle.close()
    }
    return
  }
  if (process.platform === 'darwin') {
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const tmpFile = join(tmpdir(), `afc-badge-${stamp}.tspl`)
    await writeFile(tmpFile, buffer)
    try {
      await execFileAsync('lp', ['-d', device, '-o', 'raw', tmpFile])
    } finally {
      await unlink(tmpFile).catch(() => {})
    }
    return
  }
  if (process.platform === 'win32') {
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const tmpFile = join(tmpdir(), `afc-badge-${stamp}.tspl`)
    const ps1 = join(tmpdir(), `afc-raw-print-${stamp}.ps1`)
    await writeFile(tmpFile, buffer)
    await writeFile(ps1, WINDOWS_RAW_PRINT_PS1, 'utf8')
    try {
      await execFileAsync('powershell.exe', [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        ps1,
        device,
        tmpFile,
      ])
    } finally {
      await unlink(tmpFile).catch(() => {})
      await unlink(ps1).catch(() => {})
    }
    return
  }
  throw new Error(`USB printing is not supported on ${process.platform}`)
}

function parseArgs(argv) {
  const out = new Map()
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    if (!token.startsWith('--')) continue
    const key = token.slice(2)
    const next = argv[i + 1]
    if (next !== undefined && !next.startsWith('--')) {
      out.set(key, next)
      i += 1
    } else {
      out.set(key, 'true')
    }
  }
  return out
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.has('help')) {
    console.log(
      'Usage: node scripts/print-agent.mjs --server URL --event UUID --token TOKEN [--printer dry|lan|usb] [--template custom.tspl] [--out dir] [--host ip] [--port 9100] [--device /dev/usb/lp0 | PRINTER_NAME] [--once]',
    )
    return
  }
  const server = String(args.get('server') || process.env.AFC_PORTAL_URL || '').replace(
    /\/+$/,
    '',
  )
  const eventId = String(args.get('event') || process.env.AFC_EVENT_ID || '').trim()
  const token = String(
    args.get('token') || process.env.AFC_PRINT_AGENT_TOKEN || '',
  ).trim()
  const printer = String(args.get('printer') || 'dry').toLowerCase()
  const host = String(args.get('host') || '')
  const port = Number(args.get('port') || 9100)
  const device = String(args.get('device') || '/dev/usb/lp0')
  const outDir = String(args.get('out') || './badge-out')
  const templatePath = String(args.get('template') || '').trim()
  let customTemplate = ''
  if (templatePath) {
    try {
      customTemplate = await readFile(templatePath, 'utf8')
    } catch (cause) {
      console.error(
        `Could not read --template ${templatePath}: ${String(cause?.message ?? cause)}`,
      )
      process.exitCode = 2
      return
    }
  }
  const intervalMs = Math.max(250, Number(args.get('interval') || 1000))
  const once = args.has('once')
  if (!server || !eventId || !token) {
    console.error('Missing --server, --event or --token (see --help)')
    process.exitCode = 2
    return
  }
  if (printer === 'lan' && !host) {
    console.error('--host is required for --printer lan')
    process.exitCode = 2
    return
  }
  if (printer !== 'dry' && printer !== 'lan' && printer !== 'usb') {
    console.error('--printer must be dry, lan or usb')
    process.exitCode = 2
    return
  }
  if (printer === 'dry') await mkdir(outDir, { recursive: true })

  let stopping = false
  process.on('SIGINT', () => {
    stopping = true
  })
  process.on('SIGTERM', () => {
    stopping = true
  })
  console.log(
    `[print-agent] event=${eventId} printer=${printer}${
      printer === 'dry'
        ? ` out=${outDir}`
        : printer === 'lan'
          ? ` ${host}:${port}`
          : ` ${device}`
    }`,
  )

  while (!stopping) {
    let claimed = false
    let delay = intervalMs
    try {
      const nextRes = await fetch(`${server}/api/events/${eventId}/print-agent/next`, {
        headers: { 'x-afc-print-agent-token': token },
      })
      if (!nextRes.ok) {
        const body = await nextRes.text().catch(() => '')
        throw new Error(`queue poll failed (${nextRes.status}) ${body.slice(0, 180)}`)
      }
      const payload = await nextRes.json()
      const job = payload?.data
      const templateConfig = payload?.meta?.template ?? null
      if (!job) {
        if (once) break
        await sleep(delay)
        continue
      }
      claimed = true
      console.log(
        `[print-agent] job ${job.id} -> ${job.participant_name} (${job.ticket_code})`,
      )
      let ok = true
      let error = ''
      try {
        const tspl = customTemplate
          ? renderTemplate(customTemplate, job)
          : buildTspl(job, templateConfig)
        if (printer === 'dry') {
          const stamp = new Date().toISOString().replace(/[:.]/g, '-')
          const file = join(outDir, `job-${stamp}-${String(job.id).slice(0, 8)}.tspl`)
          await writeFile(file, tspl, 'utf8')
          console.log(`[print-agent] dry-run wrote ${file}`)
        } else if (printer === 'lan') {
          await writeLan(Buffer.from(tspl, 'ascii'), host, port)
        } else {
          await writeUsb(Buffer.from(tspl, 'ascii'), device)
        }
      } catch (cause) {
        ok = false
        error = String(cause?.message ?? cause)
        console.error(`[print-agent] print failed: ${error}`)
      }
      const completeRes = await fetch(
        `${server}/api/events/${eventId}/print-agent/jobs/${job.id}/complete`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-afc-print-agent-token': token,
          },
          body: JSON.stringify({ ok, error: ok ? null : error }),
        },
      )
      if (!completeRes.ok) {
        const body = await completeRes.text().catch(() => '')
        throw new Error(`job ack failed (${completeRes.status}) ${body.slice(0, 180)}`)
      }
      const done = (await completeRes.json())?.data
      console.log(
        `[print-agent] job ${job.id} ${ok ? 'printed' : `failed/requeued (${done?.status ?? '?'})`}`,
      )
    } catch (cause) {
      console.error(`[print-agent] ${String(cause?.message ?? cause)}`)
      if (once && !claimed) process.exitCode = 1
      delay = Math.min(intervalMs * 3, 5000)
      await sleep(delay)
    }
    if (once && claimed) {
      // drain until queue is empty
      continue
    }
  }
  console.log('[print-agent] stopped')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main()
}
