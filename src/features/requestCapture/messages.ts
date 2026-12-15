import { useTranslation } from 'react-i18next';

// Simplified Chinese, traditional Chinese, English, Russian.
// prettier-ignore
const messages = {
  capture: ['请求抓取', '請求擷取', 'Request capture', 'Захват запросов'],
  new: ['新建内存抓取', '新增記憶體擷取', 'New in-memory capture', 'Новый захват в памяти'],
  instance: ['实例', '執行個體', 'Instance', 'Экземпляр'],
  idle: ['未启动', '未啟動', 'Idle', 'Не запущен'],
  running: ['抓取中', '擷取中', 'Capturing', 'Идёт захват'],
  started: ['开始', '開始', 'Started', 'Начало'],
  expires: ['到期', '到期', 'Expires', 'Окончание'],
  stopped: ['已停止', '已停止', 'Stopped', 'Остановлен'],
  active: ['进行中', '進行中', 'Active', 'В работе'],
  dropped: ['丢弃', '捨棄', 'Dropped', 'Пропущено'],
  truncated: ['已截断', '已截斷', 'Truncated', 'Усечено'],
  items: ['条', '筆', 'records', 'записей'],
  loading: ['正在加载…', '載入中…', 'Loading…', 'Загрузка…'],
  unsupported: ['此服务端不支持请求抓取。', '此伺服器不支援請求擷取。', 'This server does not support capture.', 'Сервер не поддерживает захват.'],
  disabled: ['服务端已禁用抓取。', '伺服器已停用擷取。', 'Capture is disabled on this server.', 'Захват отключён на сервере.'],
  disconnected: ['请连接服务端。', '請連線到伺服器。', 'Connect to the server.', 'Подключитесь к серверу.'],
  denied: ['无查看权限，请刷新状态。', '無檢視權限，請重新整理。', 'Access denied. Refresh the status.', 'Доступ запрещён. Обновите статус.'],
  changed: ['实例或会话已变更，请刷新。', '執行個體或工作階段已變更，請重新整理。', 'Instance or session changed. Refresh to check.', 'Экземпляр или сеанс изменился. Обновите статус.'],
  expired: ['记录已过期或已移除。', '紀錄已過期或已移除。', 'Record expired or removed.', 'Срок записи истёк или она удалена.'],
  unavailable: ['抓取接口暂不可用，请刷新。', '擷取介面暫時無法使用，請重新整理。', 'Capture unavailable. Refresh to retry.', 'Захват недоступен. Обновите статус.'],
  invalid: ['请检查格式和服务端上限。', '請檢查格式與伺服器上限。', 'Check the format and server limits.', 'Проверьте формат и лимиты сервера.'],
  limited: ['读取过于频繁，请稍后刷新。', '讀取過於頻繁，請稍後重新整理。', 'Too many reads. Retry later.', 'Слишком много запросов. Повторите позже.'],
  refresh: ['刷新抓取状态', '重新整理擷取狀態', 'Refresh capture status', 'Обновить статус захвата'],
  other: ['仅发起抓取的页面可查看或停止。', '僅發起擷取的頁面可檢視或停止。', 'Only the initiating page can view or stop this capture.', 'Просмотр и остановка доступны только на исходной странице.'],
  diskIndependent: ['另有独立的请求写盘策略', '請求另有獨立的磁碟儲存設定', 'Request files use separate settings', 'Запись на диск настраивается отдельно'],
  diskOff: ['请求文件已关闭', '請求檔案已關閉', 'Request files disabled', 'Запись запросов отключена'],
  diskErrors: ['HTTP 错误另存磁盘', 'HTTP 錯誤另存磁碟', 'HTTP errors also saved to disk', 'Ошибки HTTP также пишутся на диск'],
  diskAll: ['全部请求另存磁盘', '所有請求另存磁碟', 'All requests also saved to disk', 'Все запросы также пишутся на диск'],
  mode: ['抓取方式', '擷取方式', 'Mode', 'Режим'],
  next: ['下一条', '下一筆', 'Next match', 'Следующий запрос'],
  continuous: ['连续抓取', '連續擷取', 'Continuous', 'Непрерывно'],
  outcome: ['结果', '結果', 'Outcome', 'Результат'],
  any: ['全部结果', '所有結果', 'All outcomes', 'Любой результат'],
  failed: ['失败', '失敗', 'Failed', 'Ошибка'],
  finalFailure: ['仅最终失败', '僅最終失敗', 'Final failures only', 'Только итоговые ошибки'],
  failedOnly: ['仅失败', '僅失敗', 'Failed only', 'Только ошибки'],
  retried: ['发生过重试', '曾經重試', 'Retried', 'С повторами'],
  candidate: ['先临时保留候选请求，结果符合时才显示。', '先暫存候選請求，結果相符時才顯示。', 'Candidates are buffered until the outcome matches.', 'До определения результата запросы временно хранятся в памяти.'],
  duration_seconds: ['自动停止（秒）', '自動停止（秒）', 'Stop after (s)', 'Остановить через (с)'],
  retention_seconds: ['保留（秒）', '保留（秒）', 'Retention (s)', 'Хранение (с)'],
  records: ['最多条数', '最多筆數', 'Max records', 'Макс. записей'],
  memory_mib: ['内存上限 MiB', '記憶體上限 MiB', 'Memory (MiB)', 'Память (МиБ)'],
  record_kib: ['每条上限 KiB', '每筆上限 KiB', 'Per record (KiB)', 'На запись (КиБ)'],
  in_flight: ['并发上限', '並行上限', 'Max in flight', 'Одновременно'],
  budgets: ['容量与保留时间', '容量與保留時間', 'Limits and retention', 'Лимиты и хранение'],
  sharedBudget: ['共享预算', '共用預算', 'Shared budget', 'Общий лимит'],
  shared: ['单条和并发填 0 遵循服务端设置，未设限时共享总预算。内存不足仍保留摘要和缺口。', '單筆和並行填 0 依伺服器設定，未設限時共用總預算。記憶體不足仍保留摘要與缺漏。', 'Use 0 for server limits or the shared budget. Summaries and gaps remain when memory runs low.', 'При 0 действует лимит сервера или общий бюджет. При нехватке памяти сохраняются сводки и отметки о пропусках.'],
  filters: ['出站模型、凭证、API Key 和路径', '出站模型、憑證、API Key 與路徑', 'Upstream model, credential, API key and path', 'Исходящая модель, учётная запись, ключ API и путь'],
  client_models: ['客户端模型', '用戶端模型', 'Client model', 'Модель клиента'],
  upstream_models: ['出站模型', '出站模型', 'Upstream model', 'Исходящая модель'],
  credential_refs: ['凭证', '憑證', 'Credential', 'Учётная запись'],
  key_refs: ['API Key', 'API Key', 'API key', 'Ключ API'],
  keyFilter: ['API Key 筛选', 'API Key 篩選', 'API key filter', 'Фильтр по ключам API'],
  currentFilters: ['当前筛选', '目前篩選', 'Current filters', 'Текущие фильтры'],
  paths: ['请求路径', '請求路徑', 'Request path', 'Путь запроса'],
  keySearch: ['搜索名称或 ID', '搜尋名稱或 ID', 'Search by name or ID', 'Поиск по имени или ID'],
  removeKey: ['移除', '移除', 'Remove', 'Убрать'],
  noKey: ['没有匹配的可选项', '沒有相符的可選項目', 'No matching keys to add', 'Нет подходящих ключей для добавления'],
  pendingKey: ['请选择 API Key 或清空搜索。', '請選取 API Key 或清空搜尋。', 'Select an API key or clear the search.', 'Выберите ключ API или очистите поиск.'],
  keyHint: ['按名称选择，也可粘贴 32 位小写十六进制 ID。请勿输入密钥。', '依名稱選取，也可貼上 32 位小寫十六進位 ID。請勿輸入金鑰。', 'Select by name or paste 32-digit lowercase hex IDs. Never enter a secret key.', 'Выберите по имени или вставьте ID из 32 строчных шестнадцатеричных знаков. Не вводите сам ключ.'],
  loadOptions: ['加载模型和 API Key 名称', '載入模型與 API Key 名稱', 'Load models and API key names', 'Загрузить модели и имена ключей API'],
  partialOptions: ['暂时无法加载选项，可手动输入模型和公开 ID。', '暫時無法載入選項，可手動輸入模型和公開 ID。', 'Choices unavailable. Enter models and public IDs manually.', 'Варианты недоступны. Введите модели и публичные ID вручную.'],
  exact: ['精确匹配。多个模型、路径或 ID 用英文逗号分隔。', '精確比對。多個模型、路徑或 ID 請用半形逗號分隔。', 'Exact matches. Separate models, paths or IDs with commas.', 'Точное совпадение. Разделяйте модели, пути или ID запятыми.'],
  all: ['全部', '全部', 'All', 'Все'],
  allTraffic: ['匹配本实例所有可抓取的业务请求', '符合此執行個體所有可擷取的業務請求', 'Matches all eligible requests on this instance', 'Все доступные для захвата запросы экземпляра'],
  parts: ['抓取内容', '擷取內容', 'Content', 'Содержимое'],
  metadata: ['仅元数据', '僅中繼資料', 'Metadata only', 'Только метаданные'],
  compare: ['请求对比', '請求比對', 'Compare requests', 'Сравнить запросы'],
  bodies: ['四段正文', '四段本文', 'All four bodies', 'Все четыре тела'],
  headers: ['头部', '標頭', 'Headers', 'Заголовки'],
  body: ['正文', '本文', 'Body', 'Тело'],
  stream: ['记录所选响应的流事件', '記錄所選回應的串流事件', 'Include events for selected responses', 'Записывать события выбранных ответов'],
  'client.request': ['客户端请求', '用戶端請求', 'Client request', 'Запрос клиента'],
  'upstream.request': ['CPA 出站', 'CPA 出站', 'CPA outbound', 'Запрос от CPA'],
  'upstream.response': ['上游响应', '上游回應', 'Upstream response', 'Ответ поставщика'],
  'client.response': ['返回客户端', '傳回用戶端', 'Return to client', 'Ответ клиенту'],
  sensitive: ['脱敏后仍可能包含提示词、回答和工具参数。确认抓取所选内容？', '遮蔽後仍可能包含提示詞、回答與工具參數。確認擷取所選內容？', 'Redacted content may include prompts, replies and tool arguments. Capture the selected content?', 'После маскировки могут остаться запросы, ответы и параметры инструментов. Захватить выбранное?'],
  lifetime: ['查看权限仅在当前标签页有效，刷新或关闭后失效。', '檢視權限僅在目前分頁有效，重新載入或關閉後失效。', 'Access ends when you reload or close this tab.', 'Доступ действует до перезагрузки или закрытия этой вкладки.'],
  captureNext: ['抓下一条', '擷取下一筆', 'Capture next', 'Захватить следующий'],
  startContinuous: ['开始连续抓取', '開始連續擷取', 'Start continuous capture', 'Начать непрерывный захват'],
  confirmStart: ['确认开始', '確認開始', 'Confirm capture', 'Подтвердить захват'],
  reset: ['重置', '重設', 'Reset', 'Сбросить'],
  cancel: ['取消', '取消', 'Cancel', 'Отмена'],
  stop: ['停止', '停止', 'Stop', 'Остановить'],
  clear: ['清空记录', '清空紀錄', 'Clear records', 'Очистить записи'],
  destroy: ['停止并清空', '停止並清空', 'Stop and clear', 'Остановить и очистить'],
  discard: ['清空并结束会话', '清空並結束工作階段', 'Clear and end session', 'Очистить и завершить сеанс'],
  confirmClear: ['清空本次全部记录并保留会话？', '清空本次所有紀錄並保留工作階段？', 'Clear all records and keep this session?', 'Удалить все записи и сохранить сеанс?'],
  confirmDestroy: ['结束会话并永久清空全部记录？', '結束工作階段並永久刪除所有紀錄？', 'End this session and permanently remove all records?', 'Завершить сеанс и безвозвратно удалить все записи?'],
  confirmOther: ['将销毁其他页面的抓取及全部记录，确认继续？', '將刪除其他頁面的擷取與所有紀錄，確認繼續？', 'Destroy another page’s session and all its records?', 'Уничтожить сеанс другой страницы и все его записи?'],
  confirmDelete: ['确认永久删除', '確認永久刪除', 'Permanently delete', 'Удалить навсегда'],
  scopeDetail: ['抓取范围与上限', '擷取範圍與上限', 'Scope and limits', 'Область и лимиты'],
  firstByte: ['首包', '首包', 'First byte', 'Первый байт'],
  streamOff: ['未选择流事件', '未選取串流事件', 'Stream events not selected', 'События потока не выбраны'],
  partialBody: ['正文不完整', '本文不完整', 'Incomplete body', 'Неполное тело'],
  control: ['控制消息', '控制訊息', 'Control message', 'Управляющее сообщение'],
  notObserved: ['未读取正文', '未讀取本文', 'Body was not read', 'Тело не прочитано'],
  differentSource: ['属于其他尝试', '屬於其他嘗試', 'Different attempt', 'Другая попытка'],
  local: ['本地处理', '本機處理', 'Handled locally', 'Локальная обработка'],
  unknown: ['未确认', '未確認', 'Unconfirmed', 'Не подтверждено'],
  recent: ['最近请求', '最近請求', 'Recent requests', 'Последние запросы'],
  requestId: ['完整请求 ID', '完整請求 ID', 'Full request ID', 'Полный ID запроса'],
  search: ['查找', '搜尋', 'Find', 'Найти'],
  invalidId: ['请输入 CPA 请求 ID。', '請輸入 CPA 請求 ID。', 'Enter a CPA request ID.', 'Введите ID запроса CPA.'],
  offPage: ['该请求已不在本页，请按完整 ID 查找。', '該請求已不在本頁，請以完整 ID 查詢。', 'Request left this page. Search by full ID.', 'Запроса нет на этой странице. Найдите его по полному ID.'],
  select: ['选择一条请求查看详情', '選取一筆請求檢視詳細資料', 'Select a request to see details', 'Выберите запрос для просмотра'],
  waiting: ['等待匹配的请求', '等待相符的請求', 'Waiting for a match', 'Ожидание запроса'],
  noMatches: ['暂无符合条件的抓取', '暫無相符的擷取', 'No matching records', 'Подходящих записей нет'],
  noHistory: ['未找到该请求的抓取记录。可按相同条件抓下一条。', '找不到該請求的擷取紀錄。可用相同條件擷取下一筆。', 'No capture found for this request. Capture the next match.', 'Запись не найдена. Можно захватить следующий подходящий запрос.'],
  previousPage: ['上一页', '上一頁', 'Previous page', 'Предыдущая страница'],
  nextPage: ['下一页', '下一頁', 'Next page', 'Следующая страница'],
  pending: ['等待中', '等待中', 'Pending', 'Ожидание'],
  streaming: ['传输中', '傳輸中', 'Streaming', 'Передача'],
  completed: ['已完成', '已完成', 'Completed', 'Завершено'],
  incomplete: ['部分完成', '部分完成', 'Partial', 'Частично'],
  cancelled: ['已取消', '已取消', 'Cancelled', 'Отменено'],
  processing: ['脱敏中', '遮蔽中', 'Redacting', 'Маскировка'],
  attempt: ['尝试', '嘗試', 'Attempt', 'Попытка'],
  send: ['发送', '傳送', 'Send', 'Отправка'],
  notSent: ['未发送', '未傳送', 'Not sent', 'Не отправлено'],
  laterSend: ['仅在最后一次发送显示客户端响应。', '僅在最後一次傳送顯示用戶端回應。', 'Client response is shown with the last send.', 'Ответ клиенту показан у последней отправки.'],
  missingAttempts: ['部分尝试摘要未保留。', '部分嘗試摘要未保留。', 'Some attempt summaries were omitted.', 'Часть сводок попыток пропущена.'],
  upstreamId: ['上游请求 ID', '上游請求 ID', 'Upstream request ID', 'ID запроса поставщику'],
  download: ['下载脱敏 JSON', '下載遮蔽後的 JSON', 'Download redacted JSON', 'Скачать JSON с маскировкой'],
  cancelExport: ['取消导出', '取消匯出', 'Cancel export', 'Отменить экспорт'],
  exportInterrupted: ['导出中断，未保存文件。', '匯出中斷，未儲存檔案。', 'Export interrupted. No file saved.', 'Экспорт прерван. Файл не сохранён.'],
  close: ['收起详情', '收起詳細資料', 'Close details', 'Закрыть детали'],
  refreshDetail: ['刷新详情', '重新整理詳細資料', 'Refresh details', 'Обновить детали'],
  updated: ['记录已更新，请刷新详情查看新片段。', '紀錄已更新，請重新整理以檢視新片段。', 'Record updated. Refresh details for new chunks.', 'Запись изменилась. Обновите детали для новых фрагментов.'],
  copy: ['复制请求 ID', '複製請求 ID', 'Copy request ID', 'Копировать ID запроса'],
  copied: ['已复制', '已複製', 'Copied', 'Скопировано'],
  copyFailed: ['请手动复制 ID。', '請手動複製 ID。', 'Copy the ID manually.', 'Скопируйте ID вручную.'],
  request: ['请求', '請求', 'Request', 'Запрос'],
  response: ['响应', '回應', 'Response', 'Ответ'],
  diff: ['差异', '差異', 'Diff', 'Различия'],
  raw: ['原文', '原文', 'Raw', 'Текст'],
  json: ['JSON', 'JSON', 'JSON', 'JSON'],
  events: ['事件', '事件', 'Events', 'События'],
  noEvents: ['未记录流事件。', '未記錄串流事件。', 'No stream events captured.', 'События не записаны.'],
  locate: ['定位片段', '定位片段', 'Show chunk', 'К фрагменту'],
  first: ['开头', '開頭', 'Start', 'Начало'],
  previous: ['上一段', '上一段', 'Previous chunk', 'Назад'],
  more: ['下一段', '下一段', 'Next chunk', 'Далее'],
  retained: ['留存', '保留', 'Retained', 'Сохранено'],
  observed: ['观测', '觀測', 'Observed', 'Получено'],
  offset: ['偏移', '位移', 'Offset', 'Смещение'],
  noBody: ['只有摘要，未记录报文。', '只有摘要，未記錄訊息。', 'Summary only. No message content captured.', 'Только сводка. Данные не записаны.'],
  missing: ['未采集', '未擷取', 'Not captured', 'Не записано'],
  notSelected: ['未选择', '未選取', 'Not selected', 'Не выбрано'],
  emptyPart: ['无留存内容', '無保留內容', 'No retained content', 'Нет сохранённых данных'],
  released: ['正文已释放', '本文已釋放', 'Body released', 'Тело освобождено'],
  budget: ['预算不足，仅保留可用片段', '預算不足，僅保留可用片段', 'Budget reached. Some content is missing.', 'Лимит исчерпан. Часть данных пропущена.'],
  queue: ['处理队列已满', '處理佇列已滿', 'Processing queue full', 'Очередь обработки заполнена'],
  unsafe: ['无法安全展示', '無法安全顯示', 'Cannot display safely', 'Небезопасно показывать'],
  early: ['匹配前未采集', '符合前未擷取', 'Not captured before matching', 'До совпадения данные не записаны'],
  safeText: ['原文为脱敏后的应用层文本，仍可能含业务信息。', '原文為遮蔽後的應用層文字，仍可能含業務資訊。', 'Raw shows redacted application text. Business data may remain.', 'Текст после маскировки может содержать данные приложения.'],
  streamText: ['流式内容按原文展示，可切换到事件。', '串流內容以原文顯示，可切換至事件。', 'Stream shown as text. See Events for the timeline.', 'Поток показан текстом. Хронология — в событиях.'],
  fallback: ['无法可靠解析，已显示脱敏原文。', '無法可靠解析，已顯示遮蔽後的原文。', 'Parsing unavailable. Showing redacted text.', 'Не удалось разобрать данные. Показан текст с маскировкой.'],
  incompletePair: ['片段不完整或缺少另一侧，仅展示可用原文。', '片段不完整或缺少另一側，僅顯示可用原文。', 'Incomplete or missing side. Showing available text.', 'Данные неполны. Показан доступный текст.'],
  redacted: ['已脱敏，不可比较', '已遮蔽，無法比較', 'Redacted, cannot compare', 'Скрыто, сравнение невозможно'],
  absent: ['未指定', '未指定', 'Absent', 'Не задано'],
  same: ['未发现字段变化', '未發現欄位變更', 'No field changes', 'Изменений полей нет'],
  limitedDiff: ['仅显示部分差异，请查看原文。', '僅顯示部分差異，請查看原文。', 'Partial diff. Check the raw view.', 'Различия показаны частично. См. текст.'],
} satisfies Record<string, [string, string, string, string]>;

export type Message = keyof typeof messages;

export function useMessages() {
  const { i18n } = useTranslation();
  const lang = (i18n.language || 'en').toLowerCase();
  const index = lang.startsWith('zh')
    ? /tw|hant|hk/.test(lang)
      ? 1
      : 0
    : lang.startsWith('ru')
      ? 3
      : 2;
  return (key: Message) => messages[key]?.[index] ?? '—';
}

export function bytes(size: number) {
  if (size >= 1073741824) return Number((size / 1073741824).toFixed(2)) + ' GiB';
  if (size >= 1048576) return (size / 1048576).toFixed(1) + ' MiB';
  if (size >= 1024) return (size / 1024).toFixed(1) + ' KiB';
  return (size || 0) + ' B';
}

const clock = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});
const calendar = new Intl.DateTimeFormat(undefined, {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function time(value: string | number, withDate = false) {
  const date = new Date(typeof value === 'number' && value < 1e12 ? value * 1000 : value);
  if (!Number.isFinite(date.getTime())) return '—';
  return withDate ? calendar.format(date) + ' ' + clock.format(date) : clock.format(date);
}

export function reason(code: string, t: ReturnType<typeof useMessages>) {
  if (code === 'not_observed') return t('notObserved');
  if (code === 'other_attempt') return t('differentSource');
  if (code === 'events_disabled') return t('streamOff');
  if (code === 'incomplete' || code === 'short_write') return t('partialBody');
  if (code === 'stopped') return t('stopped');
  if (/budget|limit|memory|capacity|too_large/.test(code)) return t('budget');
  if (/queue/.test(code)) return t('queue');
  if (/release/.test(code)) return t('released');
  if (/unsafe|redact|binary|invalid|unsupported|audio|media|unverified/.test(code))
    return t('unsafe');
  if (/not_selected/.test(code)) return t('notSelected');
  if (/not_sent|not_executed/.test(code)) return t('notSent');
  if (/before_match|late_match/.test(code)) return t('early');
  if (/expired/.test(code)) return t('expired');
  return t('missing') + (/^[a-z0-9_-]{1,64}$/i.test(code) ? ' · ' + code : '');
}
