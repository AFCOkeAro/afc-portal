export const GROUP_ANNOUNCEMENT_TEMPLATES = [
  {
    key: 'new_birth',
    label: 'New birth',
    title: 'New birth announcement',
    body: '🎉 *New Birth Alert*\n\nDear {{name}}, we rejoice with our group on the arrival of a new baby! God has blessed the family with a new life.\n\n{{details}}\n\nPlease join us in congratulating and praying for the family.\n— {{group_name}}',
  },
  {
    key: 'bereavement',
    label: 'Bereavement',
    title: 'Bereavement notice',
    body: '🕊️ *Bereavement Notice*\n\nDear {{name}}, with heavy hearts we announce the passing of a loved one.\n\n{{details}}\n\nPlease remember the family in prayer for comfort and strength.\n— {{group_name}}',
  },
  {
    key: 'worship_service',
    label: 'Worship / Service',
    title: 'Worship and service update',
    body: '⛪ *Worship & Service Update*\n\nDear {{name}}, join us for worship and service with {{group_name}}.\n\n{{details}}\n\nWe look forward to seeing you there.\n— {{group_name}}',
  },
  {
    key: 'birthday',
    label: 'Birthday',
    title: 'Birthday greeting',
    body: '🎂 *Happy Birthday!*\n\nDear {{name}}, happy birthday from all of us in {{group_name}}! We celebrate God’s goodness and faithfulness in your life.\n\n{{details}}\n\nHave a blessed and joyful day.\n— {{group_name}}',
  },
  {
    key: 'anniversary',
    label: 'Anniversary',
    title: 'Wedding anniversary greeting',
    body: '❤️ *Happy Wedding Anniversary!*\n\nDear {{name}}, happy anniversary from {{group_name}}! May God continue to bless your home with love, peace and joy.\n\n{{details}}\n\n— {{group_name}}',
  },
  {
    key: 'thanksgiving',
    label: 'Thanksgiving',
    title: 'Thanksgiving announcement',
    body: '🙏 *Thanksgiving*\n\nDear {{name}}, join us in thanksgiving to God.\n\n{{details}}\n\n— {{group_name}}',
  },
  {
    key: 'custom',
    label: 'Custom message',
    title: 'Group announcement',
    body: 'Dear {{name}},\n\n{{details}}\n\n— {{group_name}}',
  },
] as const

export type GroupAnnouncementTemplateKey =
  (typeof GROUP_ANNOUNCEMENT_TEMPLATES)[number]['key']

export const GROUP_ANNOUNCEMENT_TEMPLATE_KEYS = GROUP_ANNOUNCEMENT_TEMPLATES.map(
  (template) => template.key,
) as [GroupAnnouncementTemplateKey, ...GroupAnnouncementTemplateKey[]]

export function groupAnnouncementTemplate(key: string) {
  return GROUP_ANNOUNCEMENT_TEMPLATES.find((template) => template.key === key) ?? null
}

/** Replace only the tokens supplied; a missing token (e.g. {{name}}) stays for per-member rendering. */
export function renderGroupAnnouncement(
  body: string,
  variables: Record<string, string | null | undefined>,
): string {
  return String(body ?? '').replace(/\{\{\s*([^}]+?)\s*\}\}/g, (match, raw) => {
    const key = String(raw).trim()
    if (!(key in variables)) return match
    const value = variables[key]
    return value === null || value === undefined ? '' : String(value)
  })
}
