import { useTranslation } from 'react-i18next';

// Keep the same language order as the log viewer.
const labels = {
  limits: [
    '服务端抓取上限',
    '伺服器擷取上限',
    'Server capture limits',
    'Лимиты захвата на сервере',
  ],
  manual: ['允许手动抓取', '允許手動擷取', 'Allow manual capture', 'Разрешить ручной захват'],
  manualHint: [
    '允许后仍需手动开始。内存不足时会截断正文，保留摘要并标明缺口。',
    '允許後仍需手動開始。記憶體不足時會截斷內文，保留摘要並標示缺漏。',
    'Capture starts manually. When memory runs low, bodies may be cut short. Summaries and gap markers remain.',
    'Захват запускается вручную. При нехватке памяти содержимое сокращается, сводки и отметки пропусков сохраняются.',
  ],
  'max-duration-seconds': [
    '最长抓取时间（秒）',
    '擷取時長上限（秒）',
    'Capture duration (s)',
    'Длительность захвата (с)',
  ],
  'max-retention-seconds': [
    '最长保留时间（秒）',
    '保留時長上限（秒）',
    'Record retention (s)',
    'Срок хранения (с)',
  ],
  'max-records': ['最多记录数', '記錄數上限', 'Record limit', 'Число записей'],
  'max-memory-mib': [
    '总内存（MiB）',
    '總記憶體（MiB）',
    'Total memory (MiB)',
    'Общая память (МиБ)',
  ],
  'max-record-kib': ['单条上限（KiB）', '單筆上限（KiB）', 'Per record (KiB)', 'На запись (КиБ)'],
  'max-in-flight': ['并发抓取上限', '同時擷取上限', 'Concurrent captures', 'Одновременные запросы'],
  defaultZero: [
    '0 使用默认值',
    '0 使用預設值',
    '0 uses the default',
    'При 0 действует значение по умолчанию',
  ],
  shared: [
    '0 只受总内存限制',
    '0 僅受總記憶體限制',
    '0 uses only the total memory limit',
    'При 0 действует только общий лимит памяти',
  ],
  concurrent: [
    '0 不另限并发',
    '0 不另限並行數',
    '0 sets no extra concurrency limit',
    'При 0 нет отдельного лимита одновременных запросов',
  ],
  range: ['整数范围', '整數範圍', 'Whole numbers', 'Целые числа'],
  full: ['完整日志设置', '完整日誌設定', 'Full log settings', 'Все настройки журналов'],
  draft: [
    '有未保存的修改，请先在完整设置中处理。',
    '有尚未儲存的變更，請先在完整設定中處理。',
    'Resolve unsaved changes in full settings first.',
    'Сначала завершите работу с несохранёнными изменениями в настройках.',
  ],
} satisfies Record<string, [string, string, string, string]>;

export function useLoggingSettingsText() {
  const { i18n } = useTranslation();
  const language = i18n.language.toLowerCase();
  const index = language.startsWith('zh')
    ? /tw|hant|hk/.test(language)
      ? 1
      : 0
    : language.startsWith('ru')
      ? 3
      : 2;
  return (key: keyof typeof labels) => labels[key][index];
}
