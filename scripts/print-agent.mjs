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
 * {{event_name}}, {{branch}}, {{team}}, {{category}}, {{room_code}},
 * {{room_name}} or {{job_id}} where dynamic values go, and pass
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
    .replace(/[\u2022\u00b7\u25cf]/g, '|')
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/["\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

const BADGE_TOKENS = [
  'event_name',
  'name',
  'ticket_code',
  'branch',
  'team',
  'category',
  'room_code',
  'room_name',
]

function formatBadgeRoom(roomCode, roomName) {
  const name = tsplText(roomName ?? '')
  const code = tsplText(roomCode ?? '')
  if (!name && !code) return ''
  if (name && code && !name.toLowerCase().includes(code.toLowerCase())) {
    return `${name} (${code})`
  }
  return name || code
}

function badgeValues(job) {
  return {
    event_name: tsplText(job.event_name ?? ''),
    name: tsplText(job.participant_name ?? ''),
    ticket_code: String(job.ticket_code ?? '').replace(/["\\]/g, ''),
    branch: tsplText(job.branch_name ?? ''),
    team: tsplText(job.team_name ?? ''),
    category: tsplText(job.category_name ?? ''),
    room_code: tsplText(job.room_code ?? ''),
    room_name: tsplText(job.room_name ?? ''),
  }
}

function expandBadgeText(template, values) {
  const pattern = new RegExp(`\\{\\s*(${BADGE_TOKENS.join('|')})\\s*\\}`, 'g')
  return String(template ?? '')
    .replace(pattern, (_match, key) => String(values[key] ?? '').trim())
    .replace(/\s*([•,|/])\s*(?=[•,|/]|$)/g, '')
    .replace(/^\s*([•,|/]\s*)+/, '')
    .replace(/[ \t]+/g, ' ')
    .trim()
}

/** Replace placeholders in a custom TSPL template file. */
export function renderTemplate(template, job) {
  const values = {
    ...badgeValues(job),
    job_id: String(job.id ?? ''),
  }
  return String(template).replace(
    /\{\{\s*(ticket_code|name|event_name|job_id|branch|team|room_code|room_name)\s*\}\}/g,
    (_match, key) => values[key] ?? '',
  )
}

const TSPL_FONTS = {
  1: { font: '1', width: 8, height: 12 },
  2: { font: '2', width: 12, height: 20 },
  3: { font: '3', width: 16, height: 24 },
  4: { font: '4', width: 24, height: 32 },
  5: { font: '5', width: 32, height: 48 },
}

const NAME_FONT_MM = { 1: 3, 2: 3.6, 3: 4.4, 4: 5.4, 5: 6.6 }

function scalableFontSpec(font, pointSize, ratio, intrinsicBold) {
  const pt = Math.max(4, Math.round(pointSize))
  const height = Math.max(12, Math.round(pt * 2.82))
  const width = Math.max(6, Math.round(height * ratio))
  return {
    font,
    width,
    height,
    xScale: font === 'ROMAN.TTF' ? 1 : pt,
    yScale: pt,
    intrinsicBold,
  }
}

function fontForSize(sizeMm, family = 'sans', bold = false, legacyFonts = false) {
  const value = Math.max(1, Number(sizeMm) || 3)
  if (!legacyFonts) {
    const pt = (value * 72) / 25.4
    if (family === 'serif') {
      // TSPL2 vector font; distinct face from the fixed-pitch sans fallback.
      return scalableFontSpec('ROMAN.TTF', pt, 0.5, true)
    }
    if (family === 'sans' && bold) {
      // TSPL2 font 0 = Monotype CG Triumvirate Bold Condensed, scalable.
      return scalableFontSpec('0', pt, 0.52, true)
    }
  }
  let key = '1'
  if (value > 6.5) key = '5'
  else if (value > 4.8) key = '4'
  else if (value > 3.4) key = '3'
  else if (value > 2.3) key = '2'
  const base = TSPL_FONTS[key]
  let scale = 1
  if (value > 8) scale = Math.min(4, Math.max(2, Math.round(value / 6)))
  return {
    font: base.font,
    width: base.width * scale,
    height: base.height * scale,
    xScale: scale,
    yScale: scale,
    intrinsicBold: false,
  }
}

function fontSpec(fontId) {
  const base = TSPL_FONTS[String(fontId)] || TSPL_FONTS['3']
  return {
    font: base.font,
    width: base.width,
    height: base.height,
    xScale: 1,
    yScale: 1,
    intrinsicBold: false,
  }
}

function wrapToWidth(value, maxChars, maxLines = 4) {
  const text = tsplText(value)
  if (!text) return []
  const limit = Math.max(1, maxChars)
  const words = text.split(' ')
  const lines = []
  let line = ''
  const pushLine = (part) => {
    if (lines.length < maxLines) lines.push(part)
  }
  for (const word of words) {
    if (line === '') {
      if (word.length <= limit) {
        line = word
      } else {
        for (let i = 0; i < word.length && lines.length < maxLines; i += limit) {
          const chunk = word.slice(i, i + limit)
          if (i + limit >= word.length) line = chunk
          else pushLine(chunk)
        }
      }
      continue
    }
    if (`${line} ${word}`.length <= limit) {
      line = `${line} ${word}`
    } else {
      pushLine(line)
      if (word.length <= limit) {
        line = word
      } else {
        line = ''
        for (let i = 0; i < word.length && lines.length < maxLines; i += limit) {
          const chunk = word.slice(i, i + limit)
          if (i + limit >= word.length) line = chunk
          else pushLine(chunk)
        }
      }
    }
    if (lines.length >= maxLines) break
  }
  if (line && lines.length < maxLines) lines.push(line)
  if (lines.length === maxLines && line && !lines.includes(line)) {
    // Keep the last complete line rather than silently overflowing the label.
    const last = lines[lines.length - 1] ?? ''
    if (last.length > limit && limit > 3) {
      lines[lines.length - 1] = `${last.slice(0, limit - 3)}...`
    }
  }
  return lines
}

function drawTextBlock(commands, input) {
  const {
    text,
    xMm,
    yMm,
    widthMm,
    sizeMm,
    fontId,
    family = 'sans',
    align = 'left',
    bold = false,
    maxLines = 4,
    lineGapDots = 0,
    legacyFonts = false,
  } = input
  if (!text) return Math.round(Number(yMm) * 8)
  const spec = fontId ? fontSpec(fontId) : fontForSize(sizeMm, family, bold, legacyFonts)
  const charWidth = spec.width
  const widthDots = Math.max(8, Math.round(Number(widthMm) * 8))
  const maxChars = Math.max(1, Math.floor(widthDots / charWidth))
  const lines = wrapToWidth(text, maxChars, maxLines)
  const lineHeight = Math.max(12, Math.round(spec.height * 1.12) + (lineGapDots || 0))
  let y = Math.max(0, Math.round(Number(yMm) * 8))
  const left = Math.max(0, Math.round(Number(xMm) * 8))
  for (const line of lines) {
    const safe = line.replace(/["\\]/g, '').slice(0, Math.max(1, maxChars))
    const textWidth = safe.length * charWidth
    let x = left
    if (align === 'center') x = left + Math.floor((widthDots - textWidth) / 2)
    else if (align === 'right') x = left + Math.max(0, widthDots - textWidth)
    x = Math.max(0, Math.floor(x))
    commands.push(
      `TEXT ${x},${y},"${spec.font}",0,${spec.xScale},${spec.yScale},"${safe}"`,
    )
    if (bold && !spec.intrinsicBold) {
      // Double-strike with a visible dot offset for fixed/bitmap fonts.
      const offset = Math.max(1, Math.round(spec.width / 8))
      commands.push(
        `TEXT ${x + offset},${y},"${spec.font}",0,${spec.xScale},${spec.yScale},"${safe}"`,
      )
    }
    y += lineHeight
  }
  return y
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
    name_font_family: 'sans',
    name_bold: true,
    show_event: true,
    show_name: true,
    show_qr: true,
    show_code: true,
    show_branch: true,
    show_team: true,
    show_category: true,
    show_room: true,
    extra_lines: [],
    legacy_fonts: false,
    ...(config || {}),
  }
  const values = badgeValues(job)
  const widthMm = Number(cfg.label_width_mm) || 60
  const heightMm = Number(cfg.label_height_mm) || 40
  const ticket = values.ticket_code
  const commands = [
    `SIZE ${widthMm} mm,${heightMm} mm`,
    'GAP 2 mm,0 mm',
    'DIRECTION 1',
    'REFERENCE 0,0',
    'CLS',
  ]
  if (cfg.show_event !== false && values.event_name) {
    drawTextBlock(commands, {
      text: values.event_name.toUpperCase(),
      xMm: 1.5,
      yMm: 1.2,
      widthMm: Math.max(10, widthMm - 3),
      sizeMm: Math.max(1.8, Math.min(2.8, widthMm / 24)),
      family: 'sans',
      legacyFonts: cfg.legacy_fonts === true,
      align: 'center',
      bold: true,
      maxLines: 1,
    })
  }
  const qrSizeMm = Math.max(8, (Number(cfg.qr_cell) || 6) * 3.2)
  if (cfg.show_qr !== false && ticket) {
    const qrX = Math.round((Number(cfg.qr_x_mm) || 0) * 8)
    const qrY = Math.round((Number(cfg.qr_y_mm) || 0) * 8)
    commands.push(`QRCODE ${qrX},${qrY},M,${Number(cfg.qr_cell) || 6},A,0,"${ticket}"`)
  }
  if (cfg.show_code !== false && ticket) {
    drawTextBlock(commands, {
      text: ticket,
      xMm: Number(cfg.qr_x_mm) || 0,
      yMm: (Number(cfg.qr_y_mm) || 0) + qrSizeMm + 0.6,
      widthMm: qrSizeMm,
      sizeMm: Math.max(1.4, Math.min(2, qrSizeMm / 10)),
      family: 'mono',
      legacyFonts: cfg.legacy_fonts === true,
      align: 'center',
      bold: true,
      maxLines: 1,
    })
  }
  if (cfg.show_name !== false) {
    const configuredNameX = Math.max(0, Number(cfg.name_x_mm) || 0)
    const nameY = Math.max(0, Number(cfg.name_y_mm) || 0)
    const qrX = Math.max(0, Number(cfg.qr_x_mm) || 0)
    const qrY = Math.max(0, Number(cfg.qr_y_mm) || 0)
    const qrRight = qrX + qrSizeMm
    const qrBottom = qrY + qrSizeMm
    // If the name block starts inside the QR band, keep every wrapped line to
    // the right of the QR artwork instead of overprinting into the code.
    const nameX =
      cfg.show_qr !== false && ticket && nameY < qrBottom && configuredNameX < qrRight + 1
        ? qrRight + 1
        : configuredNameX
    const nameWidth = Math.max(8, widthMm - nameX - 1.5)
    const nameFont = String(cfg.name_font || '3')
    const nameSizeMm = NAME_FONT_MM[nameFont] ?? 4.4
    let y = drawTextBlock(commands, {
      text: values.name || 'Guest',
      xMm: nameX,
      yMm: nameY,
      widthMm: nameWidth,
      sizeMm: nameSizeMm,
      family: String(cfg.name_font_family || 'sans'),
      legacyFonts: cfg.legacy_fonts === true,
      align: 'center',
      bold: cfg.name_bold !== false,
      maxLines: 3,
    })
    const detailSizeMm = (NAME_FONT_MM[nameFont] ?? 4.4) * 0.72
    const detailLines = []
    if (cfg.show_branch !== false && values.branch) detailLines.push(values.branch)
    if (cfg.show_team !== false && values.team) detailLines.push(`Team: ${values.team}`)
    if (cfg.show_category !== false && values.category) detailLines.push(values.category)
    const room = formatBadgeRoom(values.room_code, values.room_name)
    if (cfg.show_room !== false && room) detailLines.push(`Room: ${room}`)
    for (const detail of detailLines) {
      y += 6
      y = drawTextBlock(commands, {
        text: detail,
        xMm: nameX,
        yMm: y / 8,
        widthMm: nameWidth,
        sizeMm: detailSizeMm,
        family: String(cfg.name_font_family || 'sans'),
        legacyFonts: cfg.legacy_fonts === true,
        align: 'center',
        bold: true,
        maxLines: 2,
      })
    }
  }
  const extraLines = Array.isArray(cfg.extra_lines)
    ? cfg.extra_lines
    : typeof cfg.extra_lines === 'string' && cfg.extra_lines.trim()
      ? (() => {
          try {
            const parsed = JSON.parse(cfg.extra_lines)
            return Array.isArray(parsed) ? parsed : []
          } catch {
            return []
          }
        })()
      : []
  for (const line of extraLines.slice(0, 40)) {
    if (!line || typeof line !== 'object') continue
    const text = expandBadgeText(line.text, values)
    if (!text) continue
    drawTextBlock(commands, {
      text,
      xMm: Number(line.x_mm) || 0,
      yMm: Number(line.y_mm) || 0,
      widthMm: Number(line.width_mm) || 32,
      sizeMm: Number(line.font_size_mm) || 2.8,
      family: line.font_family || 'sans',
      legacyFonts: cfg.legacy_fonts === true,
      align: line.align || 'left',
      bold: line.bold === true,
      maxLines: 4,
    })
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
      'Usage: node scripts/print-agent.mjs --server URL --event UUID --token TOKEN [--printer dry|lan|usb] [--legacy-fonts] [--template custom.tspl] [--out dir] [--host ip] [--port 9100] [--device /dev/usb/lp0 | PRINTER_NAME] [--once]',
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
          : buildTspl(job, {
              ...(templateConfig || {}),
              legacy_fonts:
                args.has('legacy-fonts') || templateConfig?.legacy_fonts === true,
            })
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
