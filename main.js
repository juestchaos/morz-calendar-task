/*
 * Morz Native SDK plugin: Calendar & Tasks
 * manifest.json + main.js only; no import / require / Node / Electron.
 * Scope of this build: local-first. Remote CalDAV/Google and FullCalendar Premium views are not bundled.
 */
(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // constants & small helpers
  // ---------------------------------------------------------------------------
  var DEFAULTS = {
    language: 'auto',
    defaultView: 'month',
    weekStart: 1,
    dayStartHour: 7,
    dayEndHour: 24,
    snapMinutes: 15,
    defaultDuration: 30,
    dateField: 'scheduled',
    strictDate: false,
    writeFormat: 'dayplanner',
    hiddenStatuses: '-?',
    showCompleted: true,
    showLunar: true,
    showHolidays: true,
    holidayPack: 'cn',
    showWeekNumbers: false,
    density: 'normal',
    fontMode: 'host',
    customFontSize: 14,
    colorMode: 'tag',
    accentColor: 'blue',
    blockOpacity: 26,
    laneGap: 6,
    scrollAfterCreate: false,
    previewRecurring: false,
    yieldOnNoteOpen: true,
    sourceTasks: true,
    sourceDaily: true,
    sourceFrontmatter: true,
    sourceIcs: true,
    sourceFestivals: true,
    // ICS 订阅源：逐行列出库内 .ics 路径，默认空 = 一个都不加载；icsAutoScan 打开则回到「扫全库」
    icsSources: '',
    icsAutoScan: false,
    // 旧版周期笔记默认路径（日记/...）一次性迁移标记
    periodDailyMigrated: false,
        panelWorkbench: true,
    panelQuickEntry: true,
    panelInbox: '',
    panelSection: '',
    panelShowCounters: true,
    panelFocusTodayOnLoad: true,
    panelForwardOverdue: true,
    panelDefaultVisible: false,
    boardJson: '',
    boardIncludePaths: '',
    boardExcludePaths: '',
    boardIncludeTags: '',
    boardExcludeTags: '',
    boardScope: 'all',
    viewPresets: '',
/* __DEFAULTS_ANCHOR__ */
  };

  // 周期笔记（周 / 月 / 季 / 年）：每类一套路径与模板，其中的无日期任务按锚点落到具体一天
  var PERIOD_TYPES = ['week', 'month', 'quarter', 'year'];
  var PERIOD_ORDER = ['year', 'quarter', 'month', 'week'];
  var PERIOD_RANK = { year: 0, quarter: 1, month: 2, week: 3 };
  // 旧版保存位置：升级时若用户仍保留这些默认值，一次性清空以回落到基于宿主日记目录的新默认
  var LEGACY_PERIOD_PATHS = {
    week: '日记/周记/{YYYY}/W{WW}.md',
    month: '日记/月记/{YYYY}/{MM}.md',
    quarter: '日记/季记/{YYYY}/Q{Q}.md',
    year: '日记/年记/{YYYY}.md'
  };
  var PERIOD_DEFAULTS = {
    week: { on: true, path: '{DAILY}/周记/{YYYY}/W{WW}.md', title: '# {YYYY} 年第 {WW} 周', color: 'blue' },
    month: { on: false, path: '{DAILY}/月记/{YYYY}/{MM}.md', title: '# {YYYY} 年 {MM} 月', color: 'violet' },
    quarter: { on: false, path: '{DAILY}/季记/{YYYY}/Q{Q}.md', title: '# {YYYY} 年 Q{Q}', color: 'teal' },
    year: { on: false, path: '{DAILY}/年记/{YYYY}.md', title: '# {YYYY} 年', color: 'amber' }
  };
  // 宿主日记目录（相对库根）：激活时探测，10 秒 TTL；失败回退到「日记」
  var hostDaily = { dir: '日记', supported: false, probed: false, at: 0 };
  var HOST_DAILY_TTL = 10000;
  var PERIOD_LABELS = {
    week: ['周记', 'Weekly note'],
    month: ['月记', 'Monthly note'],
    quarter: ['季记', 'Quarterly note'],
    year: ['年记', 'Yearly note']
  };
  var periodGate = { at: 0, start: 0, end: 0 };

  // 设置页：宿主 schema 不能分组，横向标签与分组表都由插件自己维护
  var PERIOD_BY_CAP = { Week: 'week', Month: 'month', Quarter: 'quarter', Year: 'year' };
  var SET_TABS = [
    { id: 'basic', label: ['基础', 'General'] },
    { id: 'look', label: ['外观', 'Appearance'] },
    { id: 'view', label: ['视图', 'Views'] },
    { id: 'period', label: ['周期笔记', 'Periodic notes'] },
    { id: 'source', label: ['数据源', 'Sources'] },
        { id: 'panel', label: ['侧栏', 'Sidebar'] },
    { id: 'board', label: ['看板', 'Board'] },
/* __TABS_ANCHOR__ */
  ];
  function periodSettingKeys() {
    var out = [];
    PERIOD_TYPES.forEach(function (t) {
      var pn = pcap(t);
      ['On', 'Path', 'Template', 'Title', 'Color'].forEach(function (f) { out.push('period' + pn + f); });
    });
    out.push('periodAnchor');
    return out;
  }
  var SET_GROUP_KEYS = {
    basic: ['language', 'defaultView', 'weekStart', 'density', 'fontMode', 'customFontSize'],
    look: ['colorMode', 'accentColor', 'showLunar', 'showHolidays', 'holidayPack', 'blockOpacity', 'laneGap'],
    view: ['periodAxis', 'dayStartHour', 'dayEndHour', 'snapMinutes', 'defaultDuration', 'showCompleted',
      'hiddenStatuses', 'dateField', 'strictDate', 'writeFormat', 'previewRecurring', 'scrollAfterCreate', 'yieldOnNoteOpen'],
    period: null,
    source: ['sourceTasks', 'sourceDaily', 'sourceFrontmatter', 'sourceIcs', 'icsSources', 'icsAutoScan', 'sourceFestivals'],
        panel: ['panelQuickEntry', 'panelInbox', 'panelSection', 'panelShowCounters',
      'panelFocusTodayOnLoad', 'panelForwardOverdue', 'panelDefaultVisible'],
    board: ['boardJson', 'boardIncludePaths', 'boardExcludePaths', 'boardIncludeTags',
      'boardExcludeTags', 'boardScope', 'viewPresets'],
/* __GROUPS_ANCHOR__ */
  };
  SET_GROUP_KEYS.period = periodSettingKeys();
  // 宿主内联表单只保留这三项：完整设置在插件视图里
  var HOST_SCHEMA_KEYS = ['language', 'defaultView', 'weekStart'];

  // 界面文案一律经 T()/L() 取，不要在渲染代码里直接写死中文
  var SOURCE_LABELS = {
    task: ['任务', 'Tasks'],
    daily: ['日记', 'Daily'],
    frontmatter: ['笔记属性', 'Properties'],
    ics: ['ICS', 'ICS'],
    festival: ['节日', 'Festivals']
  };

  var DATE_EMOJI = { scheduled: '⏳', start: '🛫', due: '📅' };
  var DATE_FIELD_LABEL = {
    scheduled: ['计划', 'Scheduled'],
    start: ['开始', 'Start'],
    due: ['截止', 'Due']
  };
  // 表头写完整「周一」：只写「一」看不出是星期几
  var WEEKDAY_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  var WEEKDAY_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MONTH_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var VIEW_LABELS = {
    month: ['月', 'Month'],
    week: ['周', 'Week'],
    day: ['日', 'Day'],
    '3day': ['3日', '3 days'],
    agenda: ['议程', 'Agenda'],
    list: ['列表', 'List'],
    gantt: ['甘特', 'Gantt'],
        board: ['看板', 'Board'],
/* __VIEWS_ANCHOR__ */
  };
  var MONTH_WORDS = ['', '正', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];
  var CN_DIGITS = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
  var DAY_WORDS = ['初一','初二','初三','初四','初五','初六','初七','初八','初九','初十',
    '十一','十二','十三','十四','十五','十六','十七','十八','十九','二十',
    '廿一','廿二','廿三','廿四','廿五','廿六','廿七','廿八','廿九','三十'];

  // ---------------------------------------------------------------------------
  // i18n: 跟随 Morz 的界面语言（插件设置里可锁定 zh / en）
  // 宿主没有把语言显式交给插件，只能按可靠度依次探测：
  //   1) 插件设置 language
  //   2) ctx / morzApp 上可能存在的 language、locale、i18n 字段
  //   3) localStorage['morz.language']（宿主自己的对话框读的就是这个键）
  //   4) 宿主界面文案采样：设置 / 搜索 / 文件 等标题由宿主按当前语言渲染
  //   5) navigator.language
  // 都拿不到时按英文（Morz 未选语言时的默认界面语言）。
  // ---------------------------------------------------------------------------
  var langMemo = null;

  function normLang(v) {
    if (!v || typeof v !== 'string') return null;
    var s = v.trim().toLowerCase();
    if (!s || s.length > 32) return null;
    if (/^(zh|cn|chs|cht)/.test(s) || s.indexOf('中文') >= 0) return 'zh';
    if (/^en/.test(s) || s.indexOf('english') >= 0) return 'en';
    // 形如 {"language":"en"} 的整串配置
    if (s.indexOf('"language"') >= 0 || s.indexOf('"locale"') >= 0) {
      if (s.indexOf('"en') >= 0) return 'en';
      if (s.indexOf('"zh') >= 0) return 'zh';
    }
    return null;
  }

  var CHROME_HINTS = [
    ['设置', 'Settings'], ['搜索', 'Search'], ['文件', 'Files'],
    ['标签', 'Tags'], ['大纲', 'Outline'], ['插件', 'Plugins']
  ];

  // 只扫宿主的属性/按钮文案，跳过插件自己的 DOM：内容区的中文笔记不能当语言证据
  function sampleHostChrome() {
    var zh = 0, en = 0;
    function score(s) {
      if (!s || s.length > 24) return;
      var v = String(s).trim();
      for (var h = 0; h < CHROME_HINTS.length; h++) {
        if (v === CHROME_HINTS[h][0]) { zh++; return; }
        if (v.toLowerCase() === CHROME_HINTS[h][1].toLowerCase()) { en++; return; }
      }
    }
    try {
      var nodes = document.querySelectorAll('[aria-label],[title],[placeholder],button,[role="tab"],[role="menuitem"]');
      var limit = Math.min(nodes.length, 3000);
      for (var i = 0; i < limit; i++) {
        var n = nodes[i];
        if (n.closest && n.closest('.mc-root,.mc-color-menu,.mc-more-pop')) continue;
        if (!n.getAttribute) continue;
        score(n.getAttribute('aria-label'));
        score(n.getAttribute('title'));
        score(n.getAttribute('placeholder'));
        if (n.tagName === 'BUTTON' || n.getAttribute('role') === 'tab' || n.getAttribute('role') === 'menuitem') {
          var txt = String(n.textContent || '').trim();
          if (txt.length <= 6) score(txt);
        }
      }
    } catch (_) { /* noop */ }
    if (!zh && !en) return null;
    return zh >= en ? 'zh' : 'en';
  }

  function detectLang() {
    var pref = normLang(String(settings.language || 'auto'));
    if (pref) return pref;
    try {
      var c = ctxRef;
      if (c) {
        var cands = [c.language, c.locale, c.lang];
        if (c.i18n) cands.push(c.i18n.language, c.i18n.locale);
        if (c.app) cands.push(c.app.language, c.app.locale);
        for (var i = 0; i < cands.length; i++) {
          var hit = normLang(cands[i]);
          if (hit) return hit;
        }
      }
      var app = window.morzApp || window.morz;
      if (app) {
        var more = [app.language, app.locale];
        if (app.i18n) more.push(app.i18n.language, app.i18n.locale);
        for (var j = 0; j < more.length; j++) {
          var hit2 = normLang(more[j]);
          if (hit2) return hit2;
        }
      }
    } catch (_) { /* noop */ }
    try {
      var stored = window.localStorage && window.localStorage.getItem('morz.language');
      var hit3 = normLang(stored);
      if (hit3) return hit3;
    } catch (_) { /* noop */ }
    var chrome = sampleHostChrome();
    if (chrome) return chrome;
    try {
      var nav = normLang(navigator.language);
      if (nav) return nav;
    } catch (_) { /* noop */ }
    return 'en';
  }

  function lang() {
    if (langMemo == null) langMemo = detectLang();
    return langMemo;
  }
  function refreshLang() {
    langMemo = detectLang();
    return langMemo;
  }
  function isEn() { return lang() === 'en'; }
  // T(中文, English)
  function T(zh, en) { return isEn() ? en : zh; }
  // L(['中文', 'English'])
  function L(pair) { return isEn() ? pair[1] : pair[0]; }

  function weekdayLabel(dow) {
    var i = ((Number(dow) % 7) + 7) % 7;
    return isEn() ? WEEKDAY_EN[i] : WEEKDAY_ZH[i];
  }
  function monthTitle(d) {
    return isEn()
      ? MONTH_EN[d.getMonth()] + ' ' + d.getFullYear()
      : d.getFullYear() + '年' + (d.getMonth() + 1) + '月';
  }
  function dayTitle(d) {
    return isEn()
      ? MONTH_EN[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear()
      : d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }
  function mdTitle(d) {
    return isEn()
      ? MONTH_EN[d.getMonth()] + ' ' + d.getDate()
      : (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }
  function mdNumeric(d) { return (d.getMonth() + 1) + '/' + d.getDate(); }


  function pad(n) { return String(n).padStart(2, '0'); }
  function dateKey(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function fromKey(s) {
    var p = String(s || '').split('-').map(Number);
    if (p.length < 3 || !p[0] || !p[1] || !p[2]) return new Date(NaN);
    return new Date(p[0], p[1] - 1, p[2], 12);
  }
  function addDays(d, n) { var x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; }
  // 设置项经 JSON 往返后数值可能变成字符串（"1"），任何参与取模/加法的运算都必须先转数字。
  // 历史 bug：`(ws + i) % 7` 在 ws="1" 时先做字符串拼接，"10" % 7 = 3，表头整列偏移两位。
  function weekStartNum() {
    var n = Number(settings.weekStart);
    return (n >= 0 && n <= 6 && Math.floor(n) === n) ? n : 1;
  }

  function startOfWeek(d, ws) {
    var x = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12);
    // 不能用 (ws || 1)：0 表示周日，是有效值却是假值，会被静默退化成周一
    var w = Number(ws);
    if (!(w >= 0 && w <= 6 && Math.floor(w) === w)) w = 1;
    var diff = (x.getDay() - w + 7) % 7;
    return addDays(x, -diff);
  }
  function minutesOf(d) { return d.getHours() * 60 + d.getMinutes(); }
  function fmtMinutes(m) { m = Math.max(0, Math.min(1439, Math.round(m))); return pad(Math.floor(m / 60)) + ':' + pad(m % 60); }
  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }
  function btn(label, title, onClick) {
    var b = el('button', 'toolbar-button', label);
    b.type = 'button';
    if (title) b.title = title;
    b.addEventListener('click', onClick);
    return b;
  }
  // Lucide 图标的 path 数据（内联 SVG，不引外部文件、不拼字符串执行）
  var LUCIDE = {
    check: ['M20 6 9 17l-5-5'],
    x: ['M18 6 6 18', 'm6 6 12 12'],
    // 笔记本：周节下半的图标，形状必须一眼看出是「文件 / 笔记」而不是复选框
    notebook: ['M14 3v4a1 1 0 0 0 1 1h4', 'M17 21H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2z', 'M9 13h6', 'M9 17h4'],
    // 滑杆：设置入口。比齿轮在小字号下更清楚，也不会被误认成系统图标
    settings: ['M21 4h-7', 'M10 4H3', 'M21 12h-9', 'M8 12H3', 'M21 20h-5', 'M12 20H3', 'M14 2v4', 'M8 10v4', 'M16 18v4']
  };
  var SVG_NS = 'http://www.w3.org/2000/svg';

  function iconSvg(name, size) {
    var s = document.createElementNS(SVG_NS, 'svg');
    var px = String(size || 16);
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('width', px);
    s.setAttribute('height', px);
    s.setAttribute('fill', 'none');
    s.setAttribute('stroke', 'currentColor');
    s.setAttribute('stroke-width', '2');
    s.setAttribute('stroke-linecap', 'round');
    s.setAttribute('stroke-linejoin', 'round');
    s.setAttribute('aria-hidden', 'true');
    s.setAttribute('focusable', 'false');
    (LUCIDE[name] || []).forEach(function (d) {
      var p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', d);
      s.appendChild(p);
    });
    return s;
  }

  // 纯图标按钮：文案只留在 title / aria-label 里
  function iconBtn(name, title, onClick, primary) {
    var b = el('button', 'toolbar-button mc-icon-btn' + (primary ? ' mc-primary' : ''));
    b.type = 'button';
    if (title) { b.title = title; b.setAttribute('aria-label', title); }
    b.appendChild(iconSvg(name, 16));
    b.addEventListener('click', onClick);
    return b;
  }

  function safe(fn) { try { return fn(); } catch (_) { return null; } }

  function fontVarValue() {
    if (settings.fontMode === 'custom') return clamp(parseInt(settings.customFontSize, 10) || 14, 10, 24) + 'px';
    // 宿主字号变量在不同版本里命名不同，按优先级回退，最后落到 16px。
    return 'var(--write-font-size, var(--editor-font-size, var(--base-font-size, var(--ui-font-size, var(--font-size, 16px)))))';
  }

  function applyFont(node) {
    if (!node || !node.style || !node.style.setProperty) return;
    node.style.setProperty('--mc-font-size', fontVarValue());
    if (node.style.setProperty) node.style.setProperty('font-size', 'var(--mc-font-size)');
  }

  // ---------------------------------------------------------------------------
  // block colors: palette, auto assignment, per-block override
  // ---------------------------------------------------------------------------
  var PALETTE = [
    { id: 'blue', label: ['蓝', 'Blue'], rgb: '96,165,250' },
    { id: 'violet', label: ['紫', 'Violet'], rgb: '167,139,250' },
    { id: 'pink', label: ['粉', 'Pink'], rgb: '244,114,182' },
    { id: 'rose', label: ['玫红', 'Rose'], rgb: '251,113,133' },
    { id: 'amber', label: ['琥珀', 'Amber'], rgb: '251,191,36' },
    { id: 'emerald', label: ['绿', 'Green'], rgb: '52,211,153' },
    { id: 'teal', label: ['青', 'Teal'], rgb: '45,212,191' },
    { id: 'slate', label: ['灰', 'Slate'], rgb: '148,163,184' }
  ];
  var PALETTE_MAP = {};
  PALETTE.forEach(function (p) { PALETTE_MAP[p.id] = p; });
  var SOURCE_COLOR = { task: 'blue', daily: 'emerald', frontmatter: 'violet', ics: 'amber', festival: 'slate' };

  var colorOverrides = {};   // colorKey -> palette id（用户手动指定）
  var tagColors = {};        // #标签 -> palette id（自动分配，尽量不重复）
  var colorMenuEl = null;
  var colorsDirty = false;

  function hashStr(s) {
    var h = 0;
    s = String(s || '');
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return h;
  }

  function tagOf(ev) {
    var m = /(^|\s)#([^\s#]+)/.exec(String(ev && ev.title ? ev.title : ''));
    return m ? m[2] : null;
  }

  // 稳定身份键：源文件 + 行号。行号会随上方插入/删除行漂移，改时间也会换行内容，
  // 所以它只作首选键，另配一个内容键兜底。
  function colorKeyOf(ev) {
    if (!ev) return 'x:';
    if (ev.origin) return 'o:' + ev.origin;
    if (ev.path) return 'p:' + ev.path + ':' + (ev.line || 0);
    return 't:' + (ev.title || '') + '@' + (ev.date || '');
  }

  // 去掉状态、起止时间、日期标记后的核心标题：改时间不改它，因此颜色跟着任务走。
  function coreTitleOf(ev) {
    var t = String((ev && (ev.title || ev.raw)) || '');
    t = t
      .replace(/^\s*[-*+]\s*\[[^\]]?\]\s*/, '')
      .replace(/\(\s*\d{1,2}:\d{2}\s*[-–]\s*\d{1,2}:\d{2}\s*\)/g, '')
      .replace(/\d{1,2}:\d{2}\s*[-–]\s*\d{1,2}:\d{2}/g, '')
      .replace(/(⏳|🛫|📅|✅|❌)\s*\d{4}-\d{2}-\d{2}/g, '')
      .replace(/\[[a-zA-Z]+::\s*[^\]]*\]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    return t;
  }

  function sigKeyOf(ev) {
    if (!ev) return 's:';
    return 's:' + (ev.path || 'inline') + '|' + coreTitleOf(ev).toLowerCase();
  }

  function colorKeysOf(ev) { return [colorKeyOf(ev), sigKeyOf(ev)]; }

  function overrideOf(ev) {
    var keys = colorKeysOf(ev);
    for (var i = 0; i < keys.length; i++) {
      var v = colorOverrides[keys[i]];
      if (v && PALETTE_MAP[v]) {
        // 由内容键命中时顺手补回行号键：否则改完标题，两个键会同时失效
        if (i > 0 && !colorOverrides[keys[0]]) {
          colorOverrides[keys[0]] = v;
          colorsDirty = true;
        }
        return v;
      }
    }
    return null;
  }

  var TAG_ORDER = ['violet', 'emerald', 'amber', 'pink', 'teal', 'rose', 'blue', 'slate'];

  function tagColorId(tag) {
    var t = String(tag).toLowerCase();
    if (tagColors[t] && PALETTE_MAP[tagColors[t]]) return tagColors[t];
    var used = {};
    Object.keys(tagColors).forEach(function (k) { used[tagColors[k]] = true; });
    // 按固定顺序取第一个未占用的颜色，保证不同标签之间色相拉开，而不是哈希撞色。
    var pick = null;
    for (var i = 0; i < TAG_ORDER.length; i++) {
      if (!used[TAG_ORDER[i]]) { pick = TAG_ORDER[i]; break; }
    }
    if (!pick) pick = PALETTE[hashStr(t) % PALETTE.length].id;
    tagColors[t] = pick;
    colorsDirty = true;
    return pick;
  }

  function autoColorId(ev) {
    if (settings.colorMode === 'single') return PALETTE_MAP[settings.accentColor] ? settings.accentColor : 'blue';
    var tag = tagOf(ev);
    if (tag) return tagColorId(tag);
    if (ev && ev.status === 'done') return 'slate';
    return SOURCE_COLOR[ev && ev.source] || 'blue';
  }

  function colorIdOf(ev) {
    var ov = overrideOf(ev);
    if (ov) return ov;
    return autoColorId(ev);
  }

  // 手动改色：同时写入行号键与内容键，任一方存活即可保住颜色。
  function setOverride(ev, id) {
    colorKeysOf(ev).forEach(function (k) { colorOverrides[k] = id; });
  }

  function clearOverride(ev) {
    colorKeysOf(ev).forEach(function (k) { delete colorOverrides[k]; });
  }

  // 事件在文件间搬移或行号变化后，把已有颜色迁到新键上。
  function migrateOverride(fromEv, toPath, toLine, title) {
    var id = overrideOf(fromEv);
    if (!id) return;
    var probe = { path: toPath, line: toLine, title: title || (fromEv && fromEv.title) || '' };
    colorKeysOf(probe).forEach(function (k) { colorOverrides[k] = id; });
    void persistColors();
  }

  function blockAlpha() {
    return clamp(parseFloat(settings.blockOpacity) || 26, 8, 60) / 100;
  }

  // 把调色板色相写到节点上的 CSS 变量，具体视觉由样式表决定。
  function decorateColor(node, ev) {
    if (!node || !node.style || !node.style.setProperty) return;
    var p = PALETTE_MAP[colorIdOf(ev)] || PALETTE_MAP.blue;
    node.style.setProperty('--mc-rgb', p.rgb);
    node.style.setProperty('--mc-alpha', String(blockAlpha()));
    node.setAttribute('data-color', p.id);
  }

  function isTransparent(color) {
    return !color || color === 'transparent' || /rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\)/.test(color);
  }

  function colorLuminance(text) {
    var m = /(\d+)\D+(\d+)\D+(\d+)/.exec(String(text || ''));
    if (!m) return 1;
    return (0.299 * +m[1] + 0.587 * +m[2] + 0.114 * +m[3]) / 255;
  }

  // 向上找到第一个不透明背景色；块要盖住小时分割线，必须先有实底再叠色相。
  function resolvedSurface(node) {
    var bg = null;
    try {
      var cur = node;
      while (cur && cur.nodeType === 1) {
        var c = getComputedStyle(cur).backgroundColor;
        if (!isTransparent(c)) { bg = c; break; }
        cur = cur.parentElement;
      }
    } catch (_) { /* noop */ }
    if (!bg) {
      var fg = '';
      try { fg = getComputedStyle(document.body).color; } catch (_) { /* noop */ }
      // 文字偏亮说明是深色主题：用深底，否则白底
      bg = colorLuminance(fg) > 0.55 ? '#1e1e20' : '#ffffff';
    }
    return bg;
  }

  function applySurface(host) {
    if (!host || !host.style || !host.style.setProperty) return;
    host.style.setProperty('--mc-surface', resolvedSurface(host));
  }

  async function loadColorState() {
    try {
      var s = ctxRef && ctxRef.storage;
      if (!s) return;
      var sc = s.scope ? s.scope('colors') : s;
      var ov = await sc.get('overrides');
      var tg = await sc.get('tags');
      if (ov && typeof ov === 'object') colorOverrides = ov;
      if (tg && typeof tg === 'object') tagColors = tg;
    } catch (_) { /* noop */ }
  }

  function persistColors() {
    try {
      var s = ctxRef && ctxRef.storage;
      if (!s) return Promise.resolve();
      var sc = s.scope ? s.scope('colors') : s;
      return Promise.resolve(sc.set('overrides', colorOverrides))
        .then(function () { return sc.set('tags', tagColors); })
        .catch(function () { /* noop */ });
    } catch (_) { return Promise.resolve(); }
  }

  function closeColorMenu() {
    if (colorMenuEl && colorMenuEl.remove) { try { colorMenuEl.remove(); } catch (_) { /* noop */ } }
    colorMenuEl = null;
  }

  function openColorMenu(ev, x, y) {
    closeColorMenu();
    var menu = el('div', 'mc-color-menu');
    var surf = resolvedSurface(calState.container || document.body);
    menu.style.setProperty('--mc-surface', surf);
    menu.style.setProperty('--mc-line', 'rgba(127,127,127,.20)');
    menu.style.setProperty('--mc-line-strong', 'rgba(127,127,127,.34)');
    try { menu.style.color = getComputedStyle(document.body).color; } catch (_) { /* noop */ }
    menu.append(el('div', 'mc-color-menu-title', ev.title || T('未命名', 'Untitled')));
    var swatches = el('div', 'mc-swatches');
    var current = colorIdOf(ev);
    var forced = !!overrideOf(ev);
    PALETTE.forEach(function (p) {
      var sw = el('button', 'mc-swatch');
      sw.type = 'button';
      sw.title = L(p.label);
      sw.style.setProperty('--mc-rgb', p.rgb);
      if (p.id === current) sw.classList.add(forced ? 'mc-swatch-on' : 'mc-swatch-auto');
      sw.addEventListener('click', function (e) {
        e.stopPropagation();
        setOverride(ev, p.id);
        void persistColors();
        closeColorMenu();
        refreshAll();
      });
      swatches.append(sw);
    });
    menu.append(swatches);

    // 操作区：打开 / 完成 / 删除。删除是破坏性操作，菜单内两步确认，不用系统对话框。
    var actions = el('div', 'mc-menu-actions');
    var actionCount = 0;
    if (ev.path) {
      actions.append(btn(T('打开笔记', 'Open note'), T('在编辑器里打开这一条所在的笔记', 'Open the note that contains this item'), function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        closeColorMenu();
        void openEvent(ev);
      }));
      actionCount++;
    }
    if (ev.writable && !ev.virtual && (ev.source === 'task' || ev.source === 'daily')) {
      actions.append(btn(ev.status === 'done' ? T('取消完成', 'Mark undone') : T('标记完成', 'Mark done'), T('与笔记里的勾选状态双向同步', 'Two-way sync with the checkbox in your note'), function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        closeColorMenu();
        void toggleTask(ev.id);
      }));
      actionCount++;
    }
    if (ev.writable && !ev.virtual && ev.path && ev.line != null) {
      var armed = false;
      var delText = T('删除任务', 'Delete task');
      var delConfirmText = T('确认删除？', 'Confirm?');
      var delBtn = btn(delText, T('从笔记里删除这一行（子项一并删除）', 'Delete this line from the note (subtasks included)'), function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        if (!armed) {
          armed = true;
          delBtn.textContent = delConfirmText;
          delBtn.classList.add('mc-danger');
          setTimeout(function () {
            if (!delBtn.isConnected) return;
            armed = false;
            delBtn.textContent = delText;
            delBtn.classList.remove('mc-danger');
          }, 3200);
          return;
        }
        closeColorMenu();
        void deleteTask(ev);
      });
      actions.append(delBtn);
      actionCount++;
    }
    if (actionCount) menu.append(actions);

    var reset = btn(T('跟随自动配色', 'Use auto colour'), T('清除手动颜色', 'Clear manual colour'), function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      clearOverride(ev);
      void persistColors();
      closeColorMenu();
      refreshAll();
    });
    reset.className = 'toolbar-button mc-color-reset';
    menu.append(reset);
    document.body.appendChild(menu);
    var rect = menu.getBoundingClientRect ? menu.getBoundingClientRect() : { width: 200, height: 90 };
    var left = clamp(x || 0, 8, Math.max(8, (window.innerWidth || 1024) - (rect.width || 200) - 8));
    var top = clamp(y || 0, 8, Math.max(8, (window.innerHeight || 768) - (rect.height || 90) - 8));
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
    colorMenuEl = menu;
    setTimeout(function () {
      document.addEventListener('mousedown', function onDoc(ev2) {
        if (colorMenuEl && colorMenuEl.contains && colorMenuEl.contains(ev2.target)) return;
        document.removeEventListener('mousedown', onDoc);
        closeColorMenu();
      });
    }, 0);
  }

  // ---------------------------------------------------------------------------
  // lunar & festivals: Intl Chinese calendar, no bundled lunar table
  // ---------------------------------------------------------------------------
  var lunarFormatter = safe(function () {
    return new Intl.DateTimeFormat('zh-CN-u-ca-chinese', { year: 'numeric', month: 'long', day: 'numeric' });
  });

  function lunarParts(date) {
    if (!lunarFormatter || !date || isNaN(date.getTime())) return null;
    var parts = lunarFormatter.formatToParts(date);
    var month = null, day = null;
    for (var i = 0; i < parts.length; i++) {
      if (parts[i].type === 'month') month = parts[i].value;
      if (parts[i].type === 'day') day = parseInt(parts[i].value, 10);
    }
    if (!month || !day) return null;
    return { month: month, day: day };
  }

  function lunarMonthInfo(monthText) {
    var s = String(monthText || '');
    var leap = s.indexOf('闰') === 0;
    if (leap) s = s.slice(1);
    s = s.replace('月', '');
    var n = 0;
    if (s === '正') n = 1;
    else if (s === '冬') n = 11;
    else if (s === '腊') n = 12;
    // 十、十一、十二 走「十X」分支：早先按「首位×10+次位」算，十一会拼成 101
    else if (/^十[一二]$/.test(s)) n = 10 + (CN_DIGITS[s[1]] || 0);
    else if (s.length === 1) n = CN_DIGITS[s] || 0;
    else n = parseInt(s, 10);
    return { n: n || 0, leap: leap };
  }

  function dayWord(n) { return DAY_WORDS[n - 1] || String(n); }

  // 农历一律「月+日」成对出现：只留日名看不出是哪个月，面板/议程里更没有上下文可比对
  function lunarLabel(date, compact) {
    var p = lunarParts(date);
    if (!p) return '';
    var info = lunarMonthInfo(p.month);
    if (!info.n) return '';
    if (isEn()) {
      var lead = info.leap ? 'Leap ' : '';
      // 月历格里加 L 前缀：单摆一个数字会和公历日期混淆
      return compact ? ('L' + info.n + '/' + p.day) : 'Lunar ' + lead + info.n + '/' + p.day;
    }
    var monthText = (info.leap ? '闰' : '') + (MONTH_WORDS[info.n] || info.n) + '月';
    return monthText + dayWord(p.day);
  }

  var LUNAR_FESTIVALS_CN = {
    '1-1': '春节', '1-15': '元宵节', '5-5': '端午节', '7-7': '七夕',
    '8-15': '中秋节', '9-9': '重阳节', '12-8': '腊八节'
  };
  var SOLAR_FESTIVALS_CN = {
    '1-1': '元旦', '3-8': '妇女节', '5-1': '劳动节', '6-1': '儿童节',
    '10-1': '国庆节', '10-2': '国庆假期', '10-3': '国庆假期', '12-25': '圣诞节'
  };
  var SOLAR_FESTIVALS_HK = {
    '1-1': '元旦', '5-1': '劳动节', '7-1': '香港回归纪念日', '10-1': '国庆节',
    '12-22': '冬至'
  };
  var LUNAR_FESTIVALS_HK = { '1-1': '春节', '4-8': '佛诞', '5-5': '端午节', '8-15': '中秋节', '9-9': '重阳节' };
  var SOLAR_FESTIVALS_TW = {
    '1-1': '元旦', '2-28': '和平纪念日', '4-4': '儿童节', '5-1': '劳动节',
    '10-10': '国庆日', '11-12': '孙中山诞辰'
  };
  var LUNAR_FESTIVALS_TW = { '1-1': '春节', '5-5': '端午节', '8-15': '中秋节', '9-9': '重阳节' };

  // 节日名和农历一样按界面语言输出；表里统一存中文，显示时翻译
  var FESTIVAL_EN = {
    '元旦': "New Year's Day",
    '妇女节': "Women's Day",
    '劳动节': 'Labour Day',
    '儿童节': "Children's Day",
    '国庆节': 'National Day',
    '国庆假期': 'National Day Holiday',
    '圣诞节': 'Christmas',
    '春节': 'Spring Festival',
    '元宵节': 'Lantern Festival',
    '端午节': 'Dragon Boat Festival',
    '七夕': 'Qixi Festival',
    '中秋节': 'Mid-Autumn Festival',
    '重阳节': 'Double Ninth Festival',
    '腊八节': 'Laba Festival',
    '清明节': 'Qingming Festival',
    '香港回归纪念日': 'HKSAR Establishment Day',
    '冬至': 'Winter Solstice',
    '佛诞': "Buddha's Birthday",
    '和平纪念日': 'Peace Memorial Day',
    '国庆日': 'National Day',
    '孙中山诞辰': "Sun Yat-sen's Birthday"
  };

  function festivalLabel(zh) { return isEn() ? (FESTIVAL_EN[zh] || zh) : zh; }

  function festivalNames(date, pack) {
    if (!pack || pack === 'off') return [];
    var md = (date.getMonth() + 1) + '-' + date.getDate();
    var names = [];
    var solar = pack === 'hk' ? SOLAR_FESTIVALS_HK : pack === 'tw' ? SOLAR_FESTIVALS_TW : SOLAR_FESTIVALS_CN;
    var lunarMap = pack === 'hk' ? LUNAR_FESTIVALS_HK : pack === 'tw' ? LUNAR_FESTIVALS_TW : LUNAR_FESTIVALS_CN;
    if (solar[md]) names.push(solar[md]);
    if (pack === 'cn' && (md === '4-4' || md === '4-5' || md === '4-6')) names.push('清明节');
    if (pack === 'hk' && (md === '4-4' || md === '4-5')) names.push('清明节');
    var p = lunarParts(date);
    if (p) {
      var info = lunarMonthInfo(p.month);
      if (!info.leap && lunarMap[info.n + '-' + p.day]) names.push(lunarMap[info.n + '-' + p.day]);
    }
    // de-duplicate, keep order
    return names.filter(function (v, i) { return names.indexOf(v) === i; }).map(festivalLabel);
  }

  // ---------------------------------------------------------------------------
  // task syntax parser
  // ---------------------------------------------------------------------------
  function parseClock(h, m, mer) {
    h = parseInt(h, 10); m = parseInt(m || '0', 10) || 0;
    if (mer) {
      var upper = String(mer).toUpperCase();
      if (upper === 'PM' && h < 12) h += 12;
      if (upper === 'AM' && h === 12) h = 0;
    }
    if (h > 23 || m > 59) return null;
    return h * 60 + m;
  }

  function normalizeDateValue(v) {
    if (!v) return null;
    var s = String(v).trim();
    var m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2}))?/);
    if (!m) return null;
    var d = new Date(+m[1], +m[2] - 1, +m[3], 12);
    if (isNaN(d.getTime())) return null;
    var out = { date: dateKey(d), minutes: null };
    if (m[4] != null) out.minutes = parseClock(m[4], m[5], null);
    return out;
  }

  var parserSettings = DEFAULTS;

  function parseLine(raw, fallbackKey, path, lineNo, fromDaily) {
    if (!raw || !raw.trim()) return null;
    var m = raw.match(/^(\s*)([-*+]\s+)?(?:\[([^\]])\]\s*)?(.*)$/);
    if (!m) return null;
    var indent = m[1].length;
    var statusRaw = m[3];
    var isTask = statusRaw !== undefined && statusRaw !== null;
    var text = m[4];
    var leading = '';
    var tagMatch;
    while ((tagMatch = text.match(/^(#[^\s\[]+)\s+/))) {
      leading += tagMatch[1] + ' ';
      text = text.slice(tagMatch[0].length);
    }

    var dates = {};
    var chosenToken = null, chosenKind = null, chosenField = null;
    var inlineRecValue = null;
    function record(field, value, token, kind) {
      dates[field] = value;
      if (field === parserSettings.dateField) {
        chosenToken = token; chosenKind = kind; chosenField = field;
      }
    }

    text = text.replace(/(⏳|🛫|📅|✅|❌)\s*(\d{4}-\d{2}-\d{2})/g, function (full, emoji, d) {
      var field = emoji === '⏳' ? 'scheduled' : emoji === '🛫' ? 'start' : emoji === '📅' ? 'due' : null;
      if (field) record(field, d, full, 'emoji');
      return '';
    });

    text = text.replace(/\[([^\]]+)::\s*([^\]]+)\]/g, function (full, k, v) {
      var field = String(k).trim();
      if (field === 'scheduled' || field === 'start' || field === 'due') record(field, String(v).trim(), full, 'inline');
      else if (field === 'recurrence' || field.toLowerCase() === 'rrule') inlineRecValue = String(v).trim();
      return '';
    });
    text = text.replace(/\((scheduled|start|due|recurrence)::\s*([^)]+)\)/g, function (full, k, v) {
      if (k === 'recurrence') return '';
      record(k, String(v).trim(), '[' + k + ':: ' + String(v).trim() + ']', 'inline');
      return '';
    });

    var recurrence = '';
    var recMatch = text.match(/🔁\s*(\S+)/);
    if (recMatch) { recurrence = recMatch[1]; text = text.replace(recMatch[0], ''); }
    var inlineRec = null;
    var recInline = text.match(/\[(?:recurrence|rrule)::\s*([^\]]+)\]/i);
    if (recInline) { inlineRec = recInline[1].trim(); text = text.replace(recInline[0], ''); }

    var priority = '';
    if (text.indexOf('⏫') >= 0) priority = 'high';
    else if (text.indexOf('🔼') >= 0) priority = 'medium';
    else if (text.indexOf('🔽') >= 0) priority = 'low';
    text = text.replace(/[⏫🔼🔽]/g, '');
    text = text.replace(/🆔\s*\S+/g, '').replace(/⛔\s*\S+/g, '').replace(/[⏱🕐]/g, '');

    var startMinutes = null, endMinutes = null, timeToken = null, timeKind = 'none';
    var r;
    r = text.match(/^(\d{1,2}):(\d{2})\s*[-–—~]\s*(\d{1,2}):(\d{2})\s*(.*)$/);
    if (r) {
      startMinutes = parseClock(r[1], r[2], null);
      endMinutes = parseClock(r[3], r[4], null);
      timeToken = r[0].slice(0, r[0].length - r[5].length).trim();
      timeKind = 'dayplanner-range';
      text = r[5];
    } else if ((r = text.match(/^(\d{1,2}):(\d{2})\s+(.*)$/))) {
      startMinutes = parseClock(r[1], r[2], null);
      endMinutes = startMinutes === null ? null : startMinutes + (parserSettings.defaultDuration || 30);
      timeToken = (r[1] + ':' + r[2]);
      timeKind = 'dayplanner-point';
      text = r[3];
    } else if (leading && (r = text.match(/^(\d{4})\s+(.*)$/))) {
      var compact = r[1];
      startMinutes = parseClock(compact.slice(0, 2), compact.slice(2), null);
      if (startMinutes !== null) {
        endMinutes = startMinutes + (parserSettings.defaultDuration || 30);
        timeToken = compact; timeKind = 'studio-compact'; text = r[2];
      }
    }
    if (startMinutes === null) {
      r = text.match(/\((\d{1,2}):(\d{2})(?:\s*-\s*(\d{1,2}):(\d{2}))?(?:\s*([AaPp][Mm]))?\)/);
      if (r) {
        startMinutes = parseClock(r[1], r[2], r[5]);
        if (r[3] != null) endMinutes = parseClock(r[3], r[4], r[5]);
        else if (startMinutes !== null) endMinutes = startMinutes + (parserSettings.defaultDuration || 30);
        timeToken = r[0]; timeKind = 'legacy'; text = text.replace(r[0], ' ');
      }
    }

    var chosenValue = dates[parserSettings.dateField] || null;
    var inlineChosen = null;
    var fieldMatch = text.match(new RegExp('\\[' + parserSettings.dateField + '::\\s*([^\\]]+)\\]'));
    if (fieldMatch) inlineChosen = normalizeDateValue(fieldMatch[1]);
    var chosenDate = chosenValue;
    if (!chosenDate && inlineChosen) chosenDate = inlineChosen.date;
    var explicitAny = !!(dates.scheduled || dates.start || dates.due || inlineChosen);
    if (!chosenDate && parserSettings.strictDate && !fromDaily && explicitAny) chosenDate = null;
    else if (!chosenDate && fromDaily) chosenDate = fallbackKey;
    if (chosenDate) {
      var nd = normalizeDateValue(chosenDate);
      chosenDate = nd ? nd.date : null;
      if (nd && nd.minutes !== null && startMinutes === null) {
        startMinutes = nd.minutes;
        endMinutes = startMinutes + (parserSettings.defaultDuration || 30);
        timeKind = 'inline';
      }
    }

    recurrence = recurrence || inlineRec || inlineRecValue || '';
    var title = String(text || '').trim().replace(/\s+/g, ' ');
    if (!title && !isTask && startMinutes === null) return null;

    var status = 'todo';
    if (statusRaw === 'x' || statusRaw === 'X') status = 'done';
    else if (statusRaw === '-') status = 'cancelled';
    else if (statusRaw) status = statusRaw;

    var dObj = chosenDate ? fromKey(chosenDate) : null;
    var start = null, end = null;
    if (dObj && startMinutes !== null && !isNaN(dObj.getTime())) {
      start = new Date(dObj.getFullYear(), dObj.getMonth(), dObj.getDate(), Math.floor(startMinutes / 60), startMinutes % 60);
      end = new Date(start.getTime() + Math.max(15, (endMinutes || startMinutes + 30) - startMinutes) * 60000);
    }
    var allDay = startMinutes === null;

    return {
      id: (path || 'inline') + ':' + (lineNo || 0) + ':' + Math.random().toString(36).slice(2, 8),
      // 稳定身份：同一源文件同一行只应显示一次，无论被 task 源还是 daily 源解析。
      origin: (path || 'inline') + ':' + (lineNo || 0),
      source: fromDaily ? 'daily' : 'task',
      path: path || null,
      line: lineNo || null,
      // 行号基准：宿主任务索引 t.line 是 0 基，日记解析按行号 1 基。
      // 不显式记下来，跳转与写回就会差一行（历史 bug 的根因）。
      lineBase: fromDaily ? 1 : 0,
      raw: raw,
      indent: indent,
      isTask: isTask,
      status: status,
      statusRaw: statusRaw || ' ',
      priority: priority,
      title: title || T('未命名日程', 'Untitled event'),
      leading: leading,
      date: chosenDate || null,
      start: start,
      end: end,
      allDay: allDay,
      timeToken: timeToken,
      timeKind: timeKind,
      dateToken: chosenToken,
      dateTokenKind: chosenKind,
      dateField: chosenField || parserSettings.dateField,
      explicitDate: !!chosenToken || !!inlineChosen,
      fromDaily: !!fromDaily,
      recurrence: recurrence,
      children: [],
      virtual: false,
      writable: !!path
    };
  }

  // ---------------------------------------------------------------------------
  // recurrence expansion
  // ---------------------------------------------------------------------------
  function recurrenceSpec(text) {
    var s = String(text || '').toLowerCase().replace(/\s+/g, ' ').trim();
    var m;
    if (s === 'every weekday') return { unit: 'weekday', step: 1 };
    var days = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
    for (var i = 0; i < days.length; i++) {
      if (s === 'every ' + days[i]) return { unit: 'weekday', step: 1, dow: i };
    }
    m = s.match(/^every (\d+) (day|week|month|year)s?$/);
    if (m) return { unit: m[2], step: Math.max(1, parseInt(m[1], 10)) };
    m = s.match(/^every (day|week|month|year)$/);
    if (m) return { unit: m[1], step: 1 };
    return null;
  }

  function nextOccurrence(d, spec) {
    var x = new Date(d.getTime());
    if (spec.unit === 'day') x.setDate(x.getDate() + spec.step);
    else if (spec.unit === 'week') x.setDate(x.getDate() + 7 * spec.step);
    else if (spec.unit === 'month') x.setMonth(x.getMonth() + spec.step);
    else if (spec.unit === 'year') x.setFullYear(x.getFullYear() + spec.step);
    else if (spec.unit === 'weekday') {
      if (spec.dow !== undefined) {
        var diff = (spec.dow - x.getDay() + 7) % 7 || 7;
        x.setDate(x.getDate() + diff);
      } else {
        do { x.setDate(x.getDate() + 1); } while (x.getDay() === 0 || x.getDay() === 6);
      }
    } else return null;
    return x;
  }

  function expandEvent(ev, rangeStart, rangeEnd) {
    if (!ev.recurrence || ev.status === 'done' || ev.status === 'cancelled') return [ev];
    if (!settings.previewRecurring) return [ev];
    var spec = recurrenceSpec(ev.recurrence);
    if (!spec || !ev.date) return [ev];
    var out = [ev];
    var cur = fromKey(ev.date);
    for (var i = 0; i < 80; i++) {
      cur = nextOccurrence(cur, spec);
      if (!cur || cur > rangeEnd) break;
      if (cur < rangeStart) continue;
      var clone = Object.assign({}, ev);
      clone.id = ev.id + '#' + dateKey(cur);
      clone.date = dateKey(cur);
      clone.virtual = true;
      clone.start = ev.start ? new Date(cur.getFullYear(), cur.getMonth(), cur.getDate(), ev.start.getHours(), ev.start.getMinutes()) : null;
      clone.end = ev.end && ev.start ? new Date(clone.start.getTime() + (ev.end.getTime() - ev.start.getTime())) : null;
      out.push(clone);
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // ICS parser (local vault files only)
  // ---------------------------------------------------------------------------
  function parseIcsDate(raw) {
    var v = String(raw || '').trim();
    if (/^\d{8}$/.test(v)) {
      var d0 = new Date(+v.slice(0,4), +v.slice(4,6)-1, +v.slice(6,8), 12);
      return { date: dateKey(d0), minutes: null };
    }
    var m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(?:\d{2})?Z?$/);
    if (!m) return null;
    return { date: (+m[1]) + '-' + pad(+m[2]) + '-' + pad(+m[3]), minutes: (+m[4]) * 60 + (+m[5]) };
  }

  function parseIcsText(text, path) {
    var unfolded = String(text || '').replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '');
    var blocks = unfolded.split(/BEGIN:VEVENT/i).slice(1);
    var out = [];
    for (var i = 0; i < blocks.length; i++) {
      var body = blocks[i].split(/END:VEVENT/i)[0];
      var lines = body.split(/\r?\n/);
      var props = {};
      for (var j = 0; j < lines.length; j++) {
        var p = lines[j].match(/^([^:]+):(.*)$/);
        if (!p) continue;
        var name = p[1].split(';')[0].toUpperCase();
        props[name] = p[2];
      }
      var st = parseIcsDate(props.DTSTART);
      if (!st) continue;
      var en = props.DTEND ? parseIcsDate(props.DTEND) : null;
      var dObj = fromKey(st.date);
      var start = st.minutes === null ? null : new Date(dObj.getFullYear(), dObj.getMonth(), dObj.getDate(), Math.floor(st.minutes/60), st.minutes%60);
      var end = null;
      if (en) {
        var eObj = fromKey(en.date);
        end = en.minutes === null ? new Date(eObj.getTime() + 86400000) : new Date(eObj.getFullYear(), eObj.getMonth(), eObj.getDate(), Math.floor(en.minutes/60), en.minutes%60);
      } else if (start) end = new Date(start.getTime() + 30 * 60000);
      var title = String(props.SUMMARY || '').replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim() || T('未命名日程', 'Untitled event');
      out.push({
        id: path + ':ics:' + i,
        source: 'ics', path: path, line: null, raw: '', title: title,
        date: st.date, start: start, end: end, allDay: st.minutes === null,
        status: 'todo', priority: '', children: [], virtual: false, writable: false,
        recurrence: '', leading: '', indent: 0, dateField: '', explicitDate: true
      });
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // runtime state
  // ---------------------------------------------------------------------------
  var ctxRef = null;
  var settings = Object.assign({}, DEFAULTS);
  // 上一次声明给宿主的设置字段签名：字段集合与语言都没变就不重复 defineSchema
  var lastSchemaSig = '';
  var store = {
    version: 0,
    base: [], backlog: [], daily: new Map(), dailyLoaded: new Set(), festivals: new Map(),
    byDay: new Map(), all: [],
    // 周期笔记：key -> { type, key, date, path, exists, tasks }
    period: new Map(), periodTasks: []
  };
  var calState = { view: 'month', anchor: new Date(), hiddenSources: {}, container: null, toolbar: null, scrollToToday: false, viewHandle: null, selfOpenedAt: 0, yieldTimer: 0 };
  // 刷新串行化：读盘与索引都是异步的，交错执行会让旧的一次最后落地、画出过期画面
  var refreshQueue = null;
  var panelState = { date: new Date(), el: null, wbInited: false, wbFilter: 'all' };
  var calendarApi = null, panelApi = null, statusHandle = null;
  var cleanups = [];
  // 月视图「+N」浮层的关闭函数集合：重绘前统一关掉，避免残留节点与监听
  var openPopovers = [];
  // 月格连点判定：第一次点击建创建栏，第二次在 320ms 内落回同格则转入日视图
  var lastCellClick = null;

  function syncViewSelect() {
    var bar = calState.toolbar;
    var sel = bar && bar.querySelector ? bar.querySelector('.mc-view-select') : null;
    if (sel) sel.value = calState.view;
  }

  // 月历里一格塞不下的任务，双击进日视图能完整展开
  function openDayView(cellDate) {
    calState.view = 'day';
    calState.anchor = new Date(cellDate.getFullYear(), cellDate.getMonth(), cellDate.getDate(), 12);
    calState.scrollToToday = false;
    syncViewSelect();
    void calendarApi.refresh();
  }

  // 拖拽/缩放结束后浏览器仍会按 mousedown→mouseup 的共同祖先补发一次 click，
  // 那个 click 会命中块本身，导致“改完时间顺手打开了笔记”。用时间窗吃掉这次点击。
  var clickGuardUntil = 0;
  function guardClicks(ms) { clickGuardUntil = Date.now() + (ms || 400); }
  function clicksGuarded() { return Date.now() < clickGuardUntil; }

  // 吃掉紧接着的一次 click（捕获阶段），用于鼠标已离开手柄、click 落到别处的场景。
  // 只吃“空白/块体”上的那次合成点击：勾选框、手柄、菜单、按钮是真操作，必须放行，
  // 否则调完大小马上点勾选会被一起吃没，表现就是勾选没反应。
  var swallowHandler = null;
  function swallowNextClick() {
    guardClicks(400);
    if (swallowHandler) return;
    swallowHandler = function (e) {
      var t = e.target;
      if (t && t.closest && t.closest('.mc-block-check,.mc-event-check,.mc-block-resize,.mc-color-menu,.toolbar-button')) return;
      try { if (e.stopPropagation) e.stopPropagation(); } catch (_) { /* noop */ }
      stopSwallow();
    };
    try { document.addEventListener('click', swallowHandler, true); } catch (_) { /* noop */ }
    setTimeout(stopSwallow, 220);
  }
  function stopSwallow() {
    if (!swallowHandler) return;
    try { document.removeEventListener('click', swallowHandler, true); } catch (_) { /* noop */ }
    swallowHandler = null;
  }

  // 本地先行补丁：宿主索引落后于文件写入 1–3s，若直接重绘会把块弹回旧尺寸再跳回来。
  // 这里记住“本插件刚写入的最终行”，重建时用它覆盖索引里的旧值，读到一致后自动丢弃。
  var pendingPatches = new Map();

  function patchKeyOf(ev) {
    if (!ev) return '';
    return ev.origin || ((ev.path || 'inline') + ':' + (ev.line || 0));
  }

  function rememberPatch(ev, newRaw, start, end, token, date) {
    var key = patchKeyOf(ev);
    if (!key) return;
    // onEv 记住“我们自己改过的那只对象”：它本来就是新值，不能据此判定磁盘已同步
    pendingPatches.set(key, {
      raw: newRaw, start: start || null, end: end || null,
      token: token || null, date: date || null, at: Date.now(), onEv: ev
    });
  }

  function applyPendingPatches(list) {
    if (!pendingPatches.size) return;
    var now = Date.now();
    pendingPatches.forEach(function (p, key) {
      if (now - p.at > 12000) pendingPatches.delete(key);
    });
    for (var i = 0; i < list.length; i++) {
      var ev = list[i];
      // 周期任务的日期由锚点推导，本地补丁里的旧日期不能覆盖它
      if (ev.pType) continue;
      var key = patchKeyOf(ev);
      var p = pendingPatches.get(key);
      if (!p) continue;
      if (ev === p.onEv) continue;
      if (ev.raw === p.raw) { pendingPatches.delete(key); continue; }
      ev.raw = p.raw;
      if (p.start) ev.start = p.start;
      if (p.end) ev.end = p.end;
      if (p.token) ev.timeToken = p.token;
      if (p.date) ev.date = p.date;
      ev.allDay = !ev.start;
    }
  }

  // 某天某分钟对应的绝对时间（12:00 锚点用于取年月日，避免夏令时抖动）
  function dateAt(dayKey, minutes) {
    var base = fromKey(dayKey);
    if (isNaN(base.getTime())) return null;
    var m = clamp(Math.round(minutes || 0), 0, 24 * 60);
    return new Date(base.getFullYear(), base.getMonth(), base.getDate(), Math.floor(m / 60), m % 60, 0, 0);
  }

  function report(err) {
    try {
      var msg = err && err.message ? err.message : String(err);
      ctxRef && ctxRef.ui && ctxRef.ui.notice(T('日历与任务插件出错：', 'Calendar & Tasks error: ') + msg, { kind: 'error' });
    } catch (_) { /* noop */ }
  }

  function toast(msg, kind) {
    try { if (ctxRef && ctxRef.ui && ctxRef.ui.notice) ctxRef.ui.notice(msg, kind ? { kind: kind } : undefined); } catch (_) { /* noop */ }
  }

  function addCleanup(fn) { if (fn) cleanups.push(fn); }

  // ---------------------------------------------------------------------------
  // data loading
  // ---------------------------------------------------------------------------
  // 宿主任务索引的 text 可能已剥掉 "- [ ] "，勾选状态得单独从索引字段取。
  // 不合并的话：笔记里已完成的任务在日历里永远显示未完成，点勾选也“看不出变化”。
  function applyHostTaskState(ev, t) {
    if (!ev || !t) return;
    ev.isTask = true;
    // 行内自带勾选框时以文本为准，索引字段只作补充
    if (/^\s*(?:[-*+]\s+)?\[[^\]]\]/.test(ev.raw || '')) return;
    var ck = (typeof t.checked === 'boolean') ? t.checked
      : (typeof t.completed === 'boolean') ? t.completed
      : (typeof t.done === 'boolean') ? t.done : null;
    var st = (t.state !== undefined && t.state !== null && t.state !== '') ? String(t.state)
      : (t.status !== undefined && t.status !== null && t.status !== '' ? String(t.status) : null);
    var ch = null;
    if (ck !== null) ch = ck ? 'x' : ' ';
    else if (st !== null) {
      if (st === 'done' || st === 'x' || st === 'X' || st === 'true') ch = 'x';
      else if (st === 'todo' || st === 'open' || st === 'false') ch = ' ';
      else if (st.length === 1) ch = st;
    }
    if (ch === null) return;
    ev.statusRaw = ch;
    ev.status = (ch === 'x' || ch === 'X') ? 'done' : (ch === '-') ? 'cancelled' : (ch === ' ' ? 'todo' : ch);
  }

  async function loadMetaTasks(seen) {
    var out = [];
    if (!ctxRef.meta || !ctxRef.meta.tasks) return out;
    var tasks = await ctxRef.meta.tasks({});
    for (var i = 0; i < (tasks || []).length; i++) {
      var t = tasks[i];
      var path = t.path || (t.file && t.file.path) || null;
      var line = t.line || t.lineNumber || null;
      var raw = t.text || t.title || '';
      var ev = parseLine(raw, null, path, line, false);
      if (!ev) continue;
      applyHostTaskState(ev, t);
      var key = path + ':' + line;
      if (seen.has(key)) continue;
      seen.add(key);
      if (ev.date) out.push(ev); else store.backlog.push(ev);
    }
    return out;
  }

  async function loadFrontmatterTasks(seen) {
    var out = [];
    if (!ctxRef.meta || !ctxRef.meta.pages) return out;
    var pages = await ctxRef.meta.pages({});
    for (var i = 0; i < (pages || []).length; i++) {
      var p = pages[i];
      var fm = p.frontmatter || {};
      var rawDate = fm.due || fm.scheduled || fm.start || null;
      if (!rawDate) continue;
      var nd = normalizeDateValue(rawDate);
      if (!nd) continue;
      var d = fromKey(nd.date);
      var minute = nd.minutes;
      var start = minute === null ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(minute/60), minute%60);
      out.push({
        id: (p.path || 'fm') + ':frontmatter',
        source: 'frontmatter', path: p.path || null, line: 1, raw: '', title: p.heading || p.basename || T('未命名任务', 'Untitled task'),
        date: nd.date, start: start, end: start ? new Date(start.getTime() + (settings.defaultDuration || 30) * 60000) : null,
        allDay: start === null, status: fm.status === 'x' ? 'done' : 'todo', statusRaw: fm.status || ' ',
        priority: '', children: [], virtual: false, writable: !!p.path,
        recurrence: fm.recurrence || '', leading: '', indent: 0, dateField: 'due', explicitDate: true
      });
    }
    return out;
  }

  // ICS 订阅源：设置里逐行写库内路径（# 开头为注释），支持 * 与 ? 通配；
  // 留空且没开「扫全库」时一个都不加载——把「读哪些文件」交给用户决定。
  var icsWarned = {};

  function icsPatterns() {
    return String(settings.icsSources || '')
      .split(/\r?\n/)
      .map(function (line) { return line.trim(); })
      .filter(function (line) { return line && line.charAt(0) !== '#'; })
      .map(function (line) { return line.replace(/\\/g, '/').replace(/^\.?\/+/, ''); });
  }

  // 头部 ICS 筛选项的悬停说明：让人看清当前到底在读哪几个文件
  function icsSourceSummary() {
    if (settings.icsAutoScan) return T('全库 .ics', 'every .ics in the vault');
    var list = icsPatterns();
    if (!list.length) return T('未配置', 'none configured');
    return list.length === 1 ? list[0] : list.length + T(' 个文件 / 通配', ' files or patterns');
  }

  function icsGlobRe(pattern) {
    var body = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*')
      .replace(/\?/g, '.');
    return new RegExp('^' + body + '$', 'i');
  }

  function icsWarnOnce(path, reason) {
    var key = path + '|' + reason;
    if (icsWarned[key]) return;
    icsWarned[key] = 1;
    if (ctxRef && ctxRef.ui && ctxRef.ui.notice) {
      ctxRef.ui.notice(T('ICS：' + path + ' ' + reason, 'ICS: ' + path + ' ' + reason), { kind: 'error' });
    }
  }

  async function loadIcsEvents() {
    var out = [];
    if (!ctxRef.vault || !ctxRef.vault.read) return out;
    var auto = !!settings.icsAutoScan;
    var patterns = icsPatterns();
    if (!auto && !patterns.length) return out;
    var files = [];
    if (ctxRef.vault.attachments) {
      try { files = (await ctxRef.vault.attachments()) || []; } catch (e) { report(e); }
    }
    var res = patterns.map(icsGlobRe);
    var picked = [], seen = {};
    var add = function (p) {
      p = String(p || '').replace(/\\/g, '/').replace(/^\.?\/+/, '');
      if (!p || seen[p]) return;
      if (!/\.ics$/i.test(p)) return;
      seen[p] = 1;
      picked.push(p);
    };
    for (var i = 0; i < files.length; i++) {
      var f = files[i] || {};
      var path = String(f.path || f.name || '').replace(/\\/g, '/');
      var isIcs = /\.ics$/i.test(path) || String(f.ext || '').toLowerCase() === 'ics';
      if (!isIcs) continue;
      if (auto) { add(path); continue; }
      for (var k = 0; k < res.length; k++) {
        if (res[k].test(path)) { add(path); break; }
      }
    }
    // 写死的路径不依赖附件索引：宿主的 attachments() 口径不同也能读到
    if (!auto) {
      patterns.forEach(function (p) {
        if (p.indexOf('*') < 0 && p.indexOf('?') < 0) add(p);
      });
    }
    for (var j = 0; j < picked.length; j++) {
      try {
        var text = await ctxRef.vault.read(picked[j]);
        if (!text) { icsWarnOnce(picked[j], T('不存在或为空', 'is missing or empty')); continue; }
        out.push.apply(out, parseIcsText(text, picked[j]));
      } catch (e) {
        icsWarnOnce(picked[j], T('读取失败', 'could not be read'));
        report(e);
      }
    }
    return out;
  }

  async function ensureRange(startDate, endDate) {
    if (!startDate || !endDate || isNaN(startDate.getTime()) || isNaN(endDate.getTime())) return;
    var d = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate(), 12);
    var end = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate(), 12);
    var guard = 0;
    while (d <= end && guard++ < 120) {
      var k = dateKey(d);
      if (!store.dailyLoaded.has(k)) {
        var events = [];
        var path = null;
        try {
          if (settings.sourceDaily && ctxRef.daily && ctxRef.daily.path) {
            path = await ctxRef.daily.path(d);
            if (path && ctxRef.vault.exists && await ctxRef.vault.exists(path)) {
              var text = await ctxRef.vault.read(path);
              events = parseDailyText(text, path, k);
            }
          }
        } catch (e) { /* daily note may not exist */ }
        store.daily.set(k, events);
        store.dailyLoaded.add(k);
      }
      if (!store.festivals.has(k)) {
        if (!settings.showHolidays || !settings.sourceFestivals) store.festivals.set(k, []);
        else {
          var names = festivalNames(d, settings.holidayPack);
          if (names.length) {
            store.festivals.set(k, [{
              id: 'festival:' + k,
              source: 'festival', path: null, line: null, raw: '', title: names.join(' · '),
              date: k, start: null, end: null, allDay: true, status: 'todo', priority: '',
              children: [], virtual: false, writable: false, recurrence: '', leading: '',
              indent: 0, dateField: '', explicitDate: true
            }]);
          } else store.festivals.set(k, []);
        }
      }
      d = addDays(d, 1);
    }
  }

  function parseDailyText(text, path, dayKey) {
    var lines = String(text || '').split('\n');
    var out = [];
    var last = null, lastIndent = -1;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (!line.trim()) continue;
      var indent = (line.match(/^\s*/) || [''])[0].length;
      var ev = parseLine(line, dayKey, path, i + 1, true);
      if (!ev) continue;
      // 任务行统一由 task 数据源提供；日记源只保留纯时间块。
      // 这样创建后同一行不会同时出现「任务」和「日记」两个事件。
      // 无日期却带时段的任务不会在 task 源里落天（会进 backlog），这类要由日记源负责显示
      if (ev.isTask && settings.sourceTasks && (ev.explicitDate || !ev.timeToken)) {
        last = ev;
        lastIndent = indent;
        continue;
      }
      // Nested lines stay inside the parent block (timed children keep their text but
      // are not duplicated as independent calendar entries).
      if (indent > lastIndent && last) {
        last.children.push(line.trim());
        continue;
      }
      // Headings and plain prose are not calendar events unless they carry a time.
      if (!ev.isTask && ev.start === null) continue;
      out.push(ev);
      last = ev;
      lastIndent = indent;
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // periodic notes (week / month / quarter / year)
  // ---------------------------------------------------------------------------
  function pcap(v) { var s = String(v || ''); return s.charAt(0).toUpperCase() + s.slice(1); }

  // ISO 周号与归属年：12/28–次年 1/3 常同属上一年的 W52/W53，用日历年会写错目录
  function isoParts(date) {
    var d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    var dow = (d.getUTCDay() + 6) % 7;
    d.setUTCDate(d.getUTCDate() - dow + 3);
    var isoYear = d.getUTCFullYear();
    var first = new Date(Date.UTC(isoYear, 0, 4));
    var fd = (first.getUTCDay() + 6) % 7;
    first.setUTCDate(first.getUTCDate() - fd + 3);
    return { year: isoYear, week: 1 + Math.round((d - first) / (7 * 864e5)) };
  }

  function quarterOf(d) { return Math.floor(d.getMonth() / 3) + 1; }

  function periodOn(type) {
    var v = settings['period' + pcap(type) + 'On'];
    return v === undefined || v === null ? !!PERIOD_DEFAULTS[type].on : !!v;
  }

  function anyPeriodOn() {
    return PERIOD_TYPES.some(function (t) { return periodOn(t); });
  }

  // 默认对象用小写键（path/title），字段名是 Path/Title，取值前必须转一次
  function periodCfgText(type, field) {
    var v = settings['period' + pcap(type) + pcap(field)];
    var def = PERIOD_DEFAULTS[type] || {};
    var low = String(field || '').charAt(0).toLowerCase() + String(field || '').slice(1);
    if (v === undefined || v === null || String(v).trim() === '') return def[low] === undefined ? '' : String(def[low]);
    return String(v);
  }

  function periodColorOf(type) {
    var v = String(settings['period' + pcap(type) + 'Color'] || '');
    return PALETTE_MAP[v] ? v : PERIOD_DEFAULTS[type].color;
  }

  function periodRgb(type) {
    var p = PALETTE_MAP[periodColorOf(type)] || PALETTE_MAP.blue;
    return p.rgb;
  }

  function periodKeyOf(type, d) {
    if (type === 'week') { var iso = isoParts(d); return 'W' + iso.year + '-' + pad(iso.week); }
    if (type === 'month') return 'M' + d.getFullYear() + '-' + pad(d.getMonth() + 1);
    if (type === 'quarter') return 'Q' + d.getFullYear() + '-' + quarterOf(d);
    return 'Y' + d.getFullYear();
  }

  function periodStartOf(type, d) {
    var day = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12);
    if (type === 'week') {
      var ws = weekStartNum();
      return addDays(day, -(((day.getDay() - ws) + 7) % 7));
    }
    if (type === 'month') return new Date(day.getFullYear(), day.getMonth(), 1, 12);
    if (type === 'quarter') return new Date(day.getFullYear(), quarterOf(day) * 3 - 3, 1, 12);
    return new Date(day.getFullYear(), 0, 1, 12);
  }

  function periodEndOf(type, d) {
    if (type === 'week') return addDays(periodStartOf('week', d), 6);
    if (type === 'month') return new Date(d.getFullYear(), d.getMonth() + 1, 0, 12);
    if (type === 'quarter') return new Date(d.getFullYear(), quarterOf(d) * 3, 0, 12);
    return new Date(d.getFullYear(), 11, 31, 12);
  }

  // 周期任务落位：默认末日，可在设置里改为首日（周的首末随「每周第一天」推算）
  function periodAnchorDate(type, d) {
    return settings.periodAnchor === 'first' ? periodStartOf(type, d) : periodEndOf(type, d);
  }

  function periodBadgeOf(type, d) {
    if (type === 'week') return 'W' + pad(isoParts(d).week);
    if (type === 'month') return 'M' + pad(d.getMonth() + 1);
    if (type === 'quarter') return 'Q' + quarterOf(d);
    return 'Y' + String(d.getFullYear()).slice(2);
  }

  // 宿主日记目录 token：把 hostDaily.dir 规范为库内相对路径；含 .. 或盘符时回退「日记」，库根为空串
  function dailyDirToken() {
    var d = String(hostDaily && hostDaily.dir != null ? hostDaily.dir : '');
    d = d.replace(/\\/g, '/').trim().replace(/\/+/g, '/').replace(/^\/+|\/+$/g, '');
    if (/^[a-zA-Z]:/.test(d) || /(^|\/)\.\.(\/|$)/.test(d)) return '日记';
    return d;
  }

  // 探测宿主当前日记目录：取 4 个样本日期返回路径的「目录部分」公共前缀，
  // 自动剥离 YYYY/MM/DD 等变化段，也兼容日记在库根（结果为 ''）
  async function refreshHostDaily(force) {
    var now = Date.now();
    if (!force && hostDaily.probed && now - hostDaily.at < HOST_DAILY_TTL) return hostDaily;
    var fallback = { dir: '日记', supported: false, probed: true, at: Date.now() };
    var ctx = ctxRef;
    if (!ctx || !ctx.daily || typeof ctx.daily.path !== 'function') {
      hostDaily = fallback;
      return hostDaily;
    }
    var y = new Date().getFullYear();
    var samples = [
      new Date(y, 0, 1, 12),
      new Date(y, 6, 15, 12),
      new Date(y + 1, 0, 1, 12),
      new Date(y + 1, 6, 15, 12)
    ];
    var dirs = [];
    try {
      for (var i = 0; i < samples.length; i++) {
        var p = await ctx.daily.path(samples[i]);
        if (p === null || p === undefined) { hostDaily = fallback; return hostDaily; }
        p = String(p).replace(/\\/g, '/').trim();
        if (!p) { hostDaily = fallback; return hostDaily; }
        var ix = p.lastIndexOf('/');
        dirs.push(ix >= 0 ? p.slice(0, ix) : '');
      }
    } catch (_) {
      hostDaily = fallback;
      return hostDaily;
    }
    var parts = dirs.map(function (s) {
      return s.replace(/^\/+|\/+$/g, '').split('/').filter(function (x) { return x !== ''; });
    });
    var segs = parts[0] ? parts[0].slice() : [];
    for (var j = 1; j < parts.length; j++) {
      var cur = parts[j];
      var n = 0;
      while (n < segs.length && n < cur.length && segs[n] === cur[n]) n++;
      segs = segs.slice(0, n);
    }
    var dir = segs.join('/');
    var bad = /(^|\/)\.\.(\/|$)/.test(dir) || /^[a-zA-Z]:/.test(dir);
    for (var k = 0; k < parts.length && !bad; k++) {
      if (/^[a-zA-Z]:/.test(parts[k].join('/')) || parts[k].some(function (x) { return x === '..'; })) bad = true;
    }
    if (bad) {
      hostDaily = fallback;
      return hostDaily;
    }
    hostDaily = { dir: dir, supported: true, probed: true, at: Date.now() };
    return hostDaily;
  }

  // 旧版默认路径一次性迁移：只清空仍等于旧默认值的项，用户自定义的路径不动
  async function migrateLegacyPeriodPaths() {
    if (!settings || settings.periodDailyMigrated) return;
    var patch = { periodDailyMigrated: true };
    PERIOD_TYPES.forEach(function (type) {
      var key = 'period' + pcap(type) + 'Path';
      var cur = settings[key];
      if (cur !== undefined && cur !== null && String(cur).trim() === LEGACY_PERIOD_PATHS[type]) {
        settings[key] = '';
        patch[key] = '';
      }
    });
    settings.periodDailyMigrated = true;
    if (ctxRef && ctxRef.settings && ctxRef.settings.set) {
      try { await ctxRef.settings.set(patch); } catch (e) { report(e); }
    }
  }

  function periodTokenMap(type, d) {
    var iso = isoParts(d);
    var y = type === 'week' ? iso.year : d.getFullYear();
    return {
      YYYY: String(y), YY: pad(y % 100),
      MM: pad(d.getMonth() + 1), M: String(d.getMonth() + 1),
      DD: pad(d.getDate()), D: String(d.getDate()),
      WW: pad(iso.week), Q: String(quarterOf(d)),
      DAILY: dailyDirToken()
    };
  }

  function fillPeriodTokens(tpl, type, d) {
    var t = periodTokenMap(type, d);
    return String(tpl || '').replace(/\{(YYYY|YY|MM|DD|WW|Q|M|D|DAILY)\}/g, function (full, k) {
      return t[k] === undefined ? full : t[k];
    });
  }

  // 路径一律相对库根；先清掉前导 /（日记在库根时 {DAILY} 为空会产生 / 开头），
  // 盘符、.. 一律拒绝，宁可不建也不写到库外
  function periodPathOf(type, d) {
    var p = fillPeriodTokens(periodCfgText(type, 'Path'), type, d)
      .replace(/\\/g, '/').trim().replace(/^\/+/, '');
    if (!p || /^[a-zA-Z]:/.test(p) || p.indexOf('//') >= 0 || /(^|\/)\.\.(\/|$)/.test(p)) return null;
    if (!/\.md$/i.test(p)) p += '.md';
    return p;
  }

  // 模板文件路径同样支持 token 与 {DAILY}；为空或非法时返回空串（只写标题）
  function periodTemplatePathOf(type, d) {
    var p = fillPeriodTokens(periodCfgText(type, 'Template'), type, d)
      .replace(/\\/g, '/').trim().replace(/^\/+/, '');
    if (!p || /^[a-zA-Z]:/.test(p) || p.indexOf('//') >= 0 || /(^|\/)\.\.(\/|$)/.test(p)) return '';
    return p;
  }

  function periodSourceLabel(type, d) {
    var iso = isoParts(d);
    if (type === 'week') return T('来自 ' + iso.year + ' 年第 ' + iso.week + ' 周 · 周记', 'From week ' + iso.week + ' of ' + iso.year + ' · Weekly note');
    if (type === 'month') return T('来自 ' + d.getFullYear() + ' 年 ' + (d.getMonth() + 1) + ' 月 · 月记', 'From ' + MONTH_EN[d.getMonth()] + ' ' + d.getFullYear() + ' · Monthly note');
    if (type === 'quarter') return T('来自 ' + d.getFullYear() + ' 年第 ' + quarterOf(d) + ' 季度 · 季记', 'From Q' + quarterOf(d) + ' ' + d.getFullYear() + ' · Quarterly note');
    return T('来自 ' + d.getFullYear() + ' 年 · 年记', 'From ' + d.getFullYear() + ' · Yearly note');
  }

  function invalidatePeriod() {
    store.period.clear();
    store.periodTasks = [];
    periodGate.at = 0;
  }

  // 只为可见范围算路径：42 天里一般只有 6 周 + 2 月 + 1 季 + 1 年
  function collectPeriodTargets(start, end) {
    var out = [];
    var seen = {};
    var d = new Date(start.getFullYear(), start.getMonth(), start.getDate(), 12);
    var guard = 0;
    while (d <= end && guard++ < 400) {
      for (var i = 0; i < PERIOD_TYPES.length; i++) {
        var type = PERIOD_TYPES[i];
        if (!periodOn(type)) continue;
        var key = periodKeyOf(type, d);
        if (seen[key]) continue;
        seen[key] = 1;
        out.push({ type: type, date: new Date(d.getTime()), key: key });
      }
      d = addDays(d, 1);
    }
    return out;
  }

  // 周期笔记里只认「无日期、无时段、无重复规则」的任务行；带日期的按普通任务走原索引
  function parsePeriodTasks(text, path, type, entry) {
    var lines = String(text || '').split('\n');
    var limit = Math.min(lines.length, 2000);
    var out = [];
    for (var i = 0; i < limit; i++) {
      var line = lines[i];
      if (!line || !line.trim()) continue;
      var ev = parseLine(line, null, path, i + 1, false);
      if (!ev || !ev.isTask) continue;
      if (ev.explicitDate || ev.timeToken || ev.recurrence) continue;
      ev.source = 'task';
      ev.fromDaily = false;
      ev.lineBase = 1;
      ev.writable = true;
      ev.allDay = true;
      ev.origin = 'period:' + path + ':' + (i + 1);
      ev.pType = type;
      ev.pKey = entry.key;
      ev.pDate = entry.date;
      ev.date = dateKey(periodAnchorDate(type, entry.date));
      out.push(ev);
    }
    return out;
  }

  async function ensurePeriods(start, end) {
    if (!ctxRef || !ctxRef.vault) return;
    await refreshHostDaily(false);
    var sTime = start.getTime(), eTime = end.getTime();
    // 拖动/勾选会连续触发重绘，同一范围 800ms 内不重复读文件
    if (periodGate.start === sTime && periodGate.end === eTime && Date.now() - periodGate.at < 800
      && store.period.size && store.periodTasks.length) return;
    periodGate.start = sTime;
    periodGate.end = eTime;
    periodGate.at = Date.now();

    var targets = collectPeriodTargets(start, end);
    var tasks = [];
    store.period.clear();
    for (var i = 0; i < targets.length; i++) {
      var it = targets[i];
      var path = periodPathOf(it.type, it.date);
      if (!path) continue;
      var entry = { type: it.type, key: it.key, date: it.date, path: path, exists: false, tasks: [] };
      try {
        entry.exists = ctxRef.vault.exists ? !!(await ctxRef.vault.exists(path)) : false;
        if (entry.exists) {
          var text = await ctxRef.vault.read(path);
          entry.tasks = parsePeriodTasks(text, path, it.type, entry);
        }
      } catch (e) { report(e); }
      tasks.push.apply(tasks, entry.tasks);
      store.period.set(it.key, entry);
    }
    store.periodTasks = tasks;
  }

  function periodEntryOf(type, d) {
    return store.period.get(periodKeyOf(type, d)) || null;
  }

  // 确保某周期的某篇笔记存在；不写宿主日记设置，路径完全由插件配置决定
  async function ensurePeriodNoteFile(type, date) {
    var path = periodPathOf(type, date);
    if (!path) return { path: null, created: false, invalid: true };
    var exists = false;
    try { exists = ctxRef.vault.exists ? !!(await ctxRef.vault.exists(path)) : false; } catch (_) { exists = false; }
    if (exists) return { path: path, created: false };
    var body = '';
    var tpl = periodTemplatePathOf(type, date);
    if (tpl) {
      try {
        if (ctxRef.vault.exists && await ctxRef.vault.exists(tpl)) body = fillPeriodTokens(await ctxRef.vault.read(tpl), type, date);
      } catch (_) { body = ''; }
    }
    if (!String(body).trim()) body = fillPeriodTokens(periodCfgText(type, 'Title'), type, date) + '\n';
    try {
      await ctxRef.vault.create(path, body);
    } catch (err) {
      report(err);
      return { path: path, created: false, error: err };
    }
    return { path: path, created: true };
  }

  // 打开或新建周期笔记；不写宿主日记设置，路径完全由插件配置决定
  async function openPeriodNote(type, date) {
    await refreshHostDaily(false);
    if (!periodOn(type)) {
      toast(T(L(PERIOD_LABELS[type]) + '未启用，可在插件设置里开启', L(PERIOD_LABELS[type]) + ' is off — enable it in the plugin settings'));
      return;
    }
    var res = await ensurePeriodNoteFile(type, date);
    if (res.invalid) {
      toast(T('路径不合法：请检查「' + L(PERIOD_LABELS[type]) + '」的保存位置', 'Invalid path — check the note location in the settings'), 'error');
      return;
    }
    if (res.error) {
      toast(T('无法创建「' + res.path + '」，请检查目录是否可写', 'Could not create ' + res.path + ' — check the folder'), 'error');
      return;
    }
    if (res.created) {
      invalidatePeriod();
      scheduleRebuild();
      toast(T('已新建 ' + res.path, 'Created ' + res.path));
    }
    invalidatePeriod();
    markSelfOpen();
    try { await ctxRef.openFile(res.path, { newTab: true }); } catch (err) { report(err); }
  }

  // 按宿主日记目录，为所有已启用周期生成当前这一篇（目录随文件一起落地）
  async function initPeriodDirs() {
    await refreshHostDaily(true);
    var today = new Date();
    var d = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12);
    var created = [], existing = [], failed = [];
    for (var i = 0; i < PERIOD_TYPES.length; i++) {
      var type = PERIOD_TYPES[i];
      if (!periodOn(type)) continue;
      var res = await ensurePeriodNoteFile(type, d);
      if (res.invalid || res.error) failed.push(L(PERIOD_LABELS[type]));
      else if (res.created) created.push(res.path);
      else existing.push(res.path);
    }
    if (created.length) {
      invalidatePeriod();
      await rebuild();
    }
    return { created: created, existing: existing, failed: failed };
  }

  function notifyInitResult(res) {
    var c = res && res.created ? res.created.length : 0;
    var e = res && res.existing ? res.existing.length : 0;
    var f = res && res.failed ? res.failed.length : 0;
    if (!c && !e && !f) {
      toast(T('没有已启用的周期笔记，请先在设置里开启', 'No periodic notes are enabled — turn one on in the settings'));
      return;
    }
    if (!c && !e && f) {
      toast(T('生成周期笔记失败：' + res.failed.join('、'), 'Could not create periodic notes: ' + res.failed.join(', ')), 'error');
      return;
    }
    var msg = T('已就绪：新建 ' + c + ' 篇，已存在 ' + e + ' 篇', 'Ready: ' + c + ' created, ' + e + ' already existed');
    if (f) msg += T('，失败 ' + f + ' 篇（' + res.failed.join('、') + '）', ', ' + f + ' failed (' + res.failed.join(', ') + ')');
    toast(msg);
  }

  function invalidateDaily() {
    store.daily.clear();
    store.dailyLoaded.clear();
    store.festivals.clear();
  }

  function recalcIndex(rangeStart, rangeEnd) {
    var all = [];
    var seenId = new Set();
    function push(list) {
      for (var i = 0; i < list.length; i++) {
        var ev = list[i];
        if (!ev) continue;
        // 按源文件行去重；store.base 先入列，因此 task 源优先于 daily 源。
        var identity = ev.origin || ev.id;
        if (seenId.has(identity)) continue;
        seenId.add(identity);
        if (ev.id) seenId.add(ev.id);
        all.push(ev);
      }
    }
    push(store.base);
    // 周期笔记里的未排期任务：date 已按锚点算好，直接当作当日任务参与排序
    push(store.periodTasks);
    store.daily.forEach(function (list) { push(list); });
    store.festivals.forEach(function (list) { push(list); });

    // 索引可能还没跟上刚落盘的行，先用本地补丁覆盖，避免界面弹回旧时间
    applyPendingPatches(all);

    var byDay = new Map();
    for (var i = 0; i < all.length; i++) {
      var ev = all[i];
      if (!ev.date) continue;
      var instances = expandEvent(ev, rangeStart || fromKey('1970-01-01'), rangeEnd || addDays(new Date(), 3650));
      for (var j = 0; j < instances.length; j++) {
        var e = instances[j];
        if (!byDay.has(e.date)) byDay.set(e.date, []);
        byDay.get(e.date).push(e);
      }
    }
    byDay.forEach(function (list) {
      list.sort(function (a, b) {
        // 带时刻 → 周期任务（年 > 季 > 月 > 周）→ 其余无时刻项
        var ra = a.pType ? 1 : (a.allDay ? 2 : 0);
        var rb = b.pType ? 1 : (b.allDay ? 2 : 0);
        if (ra !== rb) return ra - rb;
        if (ra === 1) {
          var pa = PERIOD_RANK[a.pType] === undefined ? 9 : PERIOD_RANK[a.pType];
          var pb = PERIOD_RANK[b.pType] === undefined ? 9 : PERIOD_RANK[b.pType];
          if (pa !== pb) return pa - pb;
        }
        if (!a.allDay && !b.allDay && a.start && b.start) return a.start.getTime() - b.start.getTime();
        return String(a.title).localeCompare(String(b.title), 'zh-CN');
      });
    });
    store.all = all;
    store.byDay = byDay;
  }

  async function rebuild() {
    if (!ctxRef) return;
    await refreshHostDaily(false);
    var v = ++store.version;
    var seen = new Set();
    store.base = [];
    store.backlog = [];
    try {
      if (settings.sourceTasks) store.base.push.apply(store.base, await loadMetaTasks(seen));
      if (settings.sourceFrontmatter) store.base.push.apply(store.base, await loadFrontmatterTasks(seen));
      if (settings.sourceIcs) store.base.push.apply(store.base, await loadIcsEvents());
    } catch (e) { report(e); }
    if (v !== store.version) return;
    invalidateDaily();
    invalidatePeriod();
    recalcIndex();
    refreshAll();
  }

  function refreshAll() {
    applyFont(calState.container);
    applyFont(calState.toolbar);
    applyFont(panelState.el);
    if (colorsDirty) { colorsDirty = false; void persistColors(); }
    if (calendarApi && calendarApi.refresh) void calendarApi.refresh();
    if (panelApi && panelApi.refresh) panelApi.refresh();
    if (statusHandle && statusHandle.refresh) statusHandle.refresh();
  }

  // ---------------------------------------------------------------------------
  // write-back helpers
  // ---------------------------------------------------------------------------
  function findEvent(id) {
    for (var i = 0; i < store.all.length; i++) if (store.all[i].id === id) return store.all[i];
    for (var j = 0; j < store.backlog.length; j++) if (store.backlog[j].id === id) return store.backlog[j];
    return null;
  }

  function tokenForNewTime(oldToken, kind, minutes, duration) {
    var end = minutes + duration;
    if (kind === 'legacy') return '(' + fmtMinutes(minutes) + '-' + fmtMinutes(end) + ')';
    if (kind === 'dayplanner-point' || kind === 'studio-compact') return fmtMinutes(minutes) + ' - ' + fmtMinutes(end);
    return fmtMinutes(minutes) + ' - ' + fmtMinutes(end);
  }

  // 索引里的 t.text 可能只是「去掉 - [ ] 的任务正文」，行号也可能 0 基/1 基差一位；
  // 直接拿它回写会把 - [ ] 任务语法改写成普通时间块，或者写到相邻的空行上，
  // 于是原行还在、新行又长出来一条。所以回写前一律以文件里的真实行为准。
  function lineMatches(line, ev) {
    var s = String(line || '');
    if (!s || !ev) return false;
    if (ev.title && s.indexOf(ev.title) < 0) return false;
    if (ev.timeToken) return s.indexOf(ev.timeToken) >= 0;
    if (ev.start) return s.indexOf(fmtMinutes(minutesOf(ev.start))) >= 0;
    return !!ev.title;
  }

  async function readTextOf(path) {
    try {
      if (ctxRef.active && ctxRef.active.path && ctxRef.active.path() === path && ctxRef.active.text) return ctxRef.active.text();
      return (ctxRef.vault && ctxRef.vault.read) ? await ctxRef.vault.read(path) : '';
    } catch (_) { return ''; }
  }

  // ev.line 统一转成宿主 openFile 需要的 0 基行号
  function lineIndex0(ev) {
    if (!ev || ev.line == null) return null;
    var n = Number(ev.line);
    if (!isFinite(n) || n < 0) return null;
    return ev.lineBase === 0 ? Math.floor(n) : Math.floor(n) - 1;
  }

  async function baseRawOf(ev) {
    if (!ev || !ev.raw) return ev && ev.raw ? ev.raw : '';
    if (ev.source !== 'task' && ev.source !== 'daily') return ev.raw;
    if (!ev.path || ev.line == null) return ev.raw;
    var arr = String(await readTextOf(ev.path) || '').split('\n');
    if (!arr.length) return ev.raw;
    var base0 = lineIndex0(ev);
    var idx = clamp(base0 == null ? 0 : base0, 0, arr.length - 1);
    if (!lineMatches(arr[idx], ev)) {
      for (var i = 0; i < arr.length; i++) {
        if (lineMatches(arr[i], ev)) { idx = i; break; }
      }
    }
    if (lineMatches(arr[idx], ev)) {
      ev.line = idx + 1;   // 行号以实测位置为准，后续写入才不会错行
      ev.lineBase = 1;
      return arr[idx];
    }
    return ev.raw;
  }

  function patchRaw(ev, changes, baseRaw) {
    var out = String(baseRaw === undefined || baseRaw === null ? (ev.raw || '') : baseRaw);
    if (changes.minutes !== null && changes.minutes !== undefined) {
      var duration = (changes.endMinutes !== null && changes.endMinutes !== undefined)
        ? Math.max(5, Math.round(changes.endMinutes - changes.minutes))
        : ((ev.end && ev.start ? Math.round((ev.end.getTime() - ev.start.getTime()) / 60000) : settings.defaultDuration) || settings.defaultDuration);
      var token = tokenForNewTime(ev.timeToken, ev.timeKind, changes.minutes, duration);
      if (ev.timeToken && out.indexOf(ev.timeToken) >= 0) out = out.replace(ev.timeToken, token);
      else {
        var insertAt = out.search(/(?<=\])\s/);
        if (insertAt < 0) insertAt = out.search(/[-*+]\s+/);
        insertAt = insertAt < 0 ? 0 : insertAt;
        out = out.slice(0, insertAt) + token + ' ' + out.slice(insertAt);
      }
    }
    if (changes.date) {
      var marker = DATE_EMOJI[settings.dateField] || DATE_EMOJI.scheduled;
      if (ev.dateToken && out.indexOf(ev.dateToken) >= 0) {
        var replacement = ev.dateTokenKind === 'inline'
          ? '[' + settings.dateField + ':: ' + changes.date + ']'
          : marker + ' ' + changes.date;
        out = out.replace(ev.dateToken, replacement);
      } else if (!ev.fromDaily) {
        out = out.replace(new RegExp(/(⏳|🛫|📅)\s*\d{4}-\d{2}-\d{2}/g), '').trim() + ' ' + marker + ' ' + changes.date;
      }
    }
    if (changes.status) {
      var sm = out.match(/^(\s*(?:[-*+]\s+)?\[)([^\]])(]\s*)/);
      if (sm) out = out.replace(sm[0], sm[1] + changes.status + sm[3]);
    }
    return out;
  }

  async function writeLines(path, lines) {
    if (!path) return;
    var text = Array.isArray(lines) ? lines.join('\n') : String(lines);
    if (ctxRef.active && ctxRef.active.path && ctxRef.active.path() === path && ctxRef.active.setText) ctxRef.active.setText(text);
    else if (ctxRef.vault && ctxRef.vault.write) await ctxRef.vault.write(path, text);
  }

  // 追加多行到当日日记（周期任务迁移时父行与缩进子项一起搬，保持结构）
  async function appendToDailyLines(dayKey, lines) {
    var d = fromKey(dayKey);
    if (!ctxRef.daily || !ctxRef.daily.path) return null;
    var path = await ctxRef.daily.path(d);
    var exists = ctxRef.vault.exists ? await ctxRef.vault.exists(path) : true;
    if (!exists) await ctxRef.vault.create(path, '# ' + dayKey + '\n');
    var text = await ctxRef.vault.read(path);
    var body = String(text || '').replace(/\s*$/, '');
    var next = body + '\n' + lines.join('\n') + '\n';
    await writeLines(path, next);
    var total = next.split('\n').length;
    return { path: path, line: Math.max(1, total - lines.length) };
  }

  // 周期任务拖到某天：先写当日日记，成功后才从周期笔记删原行；删失败就把刚写的行撤掉
  async function applyPeriodMove(ev, newLine, dayKey) {
    var text = await readTextOf(ev.path);
    var arr = String(text || '').split('\n');
    var idx = clamp(ev.line - 1, 0, arr.length - 1);
    if (!lineMatches(arr[idx], ev)) throw new Error('period line not found');
    var indent = (arr[idx].match(/^\s*/) || [''])[0].length;
    var count = 1;
    for (var i = idx + 1; i < arr.length; i++) {
      if (!arr[i].trim()) break;
      if (((arr[i].match(/^\s*/) || [''])[0].length) > indent) count++;
      else break;
    }
    var block = arr.slice(idx, idx + count);
    var remain = arr.slice(0, idx).concat(arr.slice(idx + count));

    var added = await appendToDailyLines(dayKey, [newLine].concat(block.slice(1)));
    if (!added) throw new Error('daily note unavailable');
    try {
      await writeLines(ev.path, remain);
    } catch (err) {
      try {
        var t2 = String(await readTextOf(added.path) || '').split('\n');
        t2.splice(Math.max(0, added.line - 1), count);
        await writeLines(added.path, t2);
      } catch (_) { /* rollback best effort */ }
      throw err;
    }
    invalidatePeriod();
    scheduleRebuild();
    return added;
  }

  async function applyLinePatch(ev, newLine, moveToDate) {
    if (!ev || !ev.path || ev.line == null) return null;
    var result = null;
    if (moveToDate && moveToDate !== ev.date && ev.fromDaily && !ev.explicitDate) {
      var oldText = await ctxRef.vault.read(ev.path);
      var lines = oldText.split('\n');
      lines.splice(ev.line - 1, 1);
      await writeLines(ev.path, lines);
      result = await appendToDaily(moveToDate, newLine);
    } else {
      var isActive = !!(ctxRef.active && ctxRef.active.path && ctxRef.active.path() === ev.path);
      var text = isActive && ctxRef.active.text ? ctxRef.active.text() : await ctxRef.vault.read(ev.path);
      var arr = text.split('\n');
      var idx = clamp(ev.line - 1, 0, arr.length - 1);
      if (isActive && ctxRef.active.replaceRange) {
        var before = arr.slice(0, idx).join('\n');
        var from = before.length + (idx > 0 ? 1 : 0);
        ctxRef.active.replaceRange(from, from + arr[idx].length, newLine);
      } else {
        arr[idx] = newLine;
        await writeLines(ev.path, arr);
      }
      result = { path: ev.path, line: ev.line };
    }
    invalidateDaily();
    await rebuild();
    return result;
  }

  async function appendToDaily(dayKey, line) {
    var d = fromKey(dayKey);
    if (!ctxRef.daily || !ctxRef.daily.path) return null;
    var path = await ctxRef.daily.path(d);
    var exists = ctxRef.vault.exists ? await ctxRef.vault.exists(path) : true;
    if (!exists) await ctxRef.vault.create(path, '# ' + dayKey + '\n');
    var text = await ctxRef.vault.read(path);
    var body = String(text || '').replace(/\s*$/, '');
    var next = body + '\n' + line + '\n';
    await writeLines(path, next);
    return { path: path, line: Math.max(1, next.split('\n').length - 1) };
  }

  async function createTask(dayKey, minutes, title, endMinutes) {
    if (!title || !title.trim()) return;
    var status = ' ';
    var hasStart = minutes !== null && minutes !== undefined;
    var hasEnd = hasStart && endMinutes !== null && endMinutes !== undefined;
    var end = hasStart ? (hasEnd ? Math.max(minutes + 15, endMinutes) : minutes + (settings.defaultDuration || 30)) : null;
    var line;
    // 显式圈选/填写的起止时间统一用 Day Planner range 写回：这是唯一能无损保留 end
    // 且被现有解析器识别的语法，甘特图因此可直接取到开始与结束时间。
    if (hasEnd) {
      line = '- [' + status + '] ' + fmtMinutes(minutes) + ' - ' + fmtMinutes(end) + ' ' + title.trim();
    } else if (settings.writeFormat === 'legacy' && end !== null) {
      line = '- [' + status + '] ' + title.trim() + ' (' + fmtMinutes(minutes) + '-' + fmtMinutes(end) + ')';
    } else if (settings.writeFormat === 'studio' && end !== null) {
      line = '- [' + status + '] ' + fmtMinutes(minutes) + ' ' + title.trim();
    } else {
      line = '- [' + status + '] ' + (end !== null ? fmtMinutes(minutes) + ' - ' + fmtMinutes(end) + ' ' : '') + title.trim();
    }
    var marker = DATE_EMOJI[settings.dateField] || DATE_EMOJI.scheduled;
    line += ' ' + marker + ' ' + dayKey;
    await appendToDaily(dayKey, line);
    calState.pendingFocus = { key: dayKey, title: title.trim() };
    await rebuild();
  }

  async function reschedule(id, dayKey, minutes) {
    var ev = findEvent(id);
    if (!ev || !ev.writable || !ev.raw) return;
    var base = await baseRawOf(ev);
    var changes = { date: dayKey, minutes: minutes === undefined ? null : minutes };
    var newLine = patchRaw(ev, changes, base);
    if (!newLine || newLine === base) return;

    // 周期任务拖到别的日期：不是原地补一个日期，而是整行迁出周期笔记、落到当日日记
    var movedPeriod = (ev.pType && dayKey !== ev.date) ? { type: ev.pType, key: ev.pKey, date: ev.pDate } : null;
    var old = {
      date: ev.date, start: ev.start, end: ev.end, raw: base, token: ev.timeToken, allDay: ev.allDay,
      pType: ev.pType, pKey: ev.pKey, pDate: ev.pDate
    };
    var span = (ev.start && ev.end) ? Math.max(5, Math.round((ev.end.getTime() - ev.start.getTime()) / 60000)) : (settings.defaultDuration || 30);
    var start = (minutes === undefined || minutes === null)
      ? (ev.start ? dateAt(dayKey, minutesOf(ev.start)) : null)
      : dateAt(dayKey, minutes);
    var end = start ? new Date(start.getTime() + Math.min(span, 24 * 60 - minutesOf(start)) * 60000) : null;

    // 本地先落地：拖到别的日期/时段立即生效；周期任务立刻摘掉角标，避免回弹到锚点日
    if (movedPeriod) { ev.pType = null; ev.pKey = null; ev.pDate = null; }
    ev.date = dayKey;
    ev.raw = newLine;
    if (start) {
      ev.start = start;
      ev.end = end;
      ev.allDay = false;
      ev.timeToken = tokenForNewTime(ev.timeToken, ev.timeKind, minutesOf(start), Math.round((end - start) / 60000));
    }
    rememberPatch(ev, newLine, start, end, ev.timeToken, dayKey);
    recalcIndex();
    refreshAll();

    try {
      var res = movedPeriod ? await applyPeriodMove(ev, newLine, dayKey) : await applyLinePatch(ev, newLine, dayKey);
      if (res) {
        // 事件被搬到别的日记文件后 origin 变了，把已设颜色迁过去
        if (res.path !== ev.path || res.line !== ev.line) {
          migrateOverride({ path: ev.path, line: ev.line, title: ev.title }, res.path, res.line, ev.title);
          ev.origin = res.path + ':' + res.line;
          ev.path = res.path;
          ev.line = res.line;
          rememberPatch(ev, newLine, start, end, ev.timeToken, dayKey);
        }
      }
    } catch (err) {
      ev.date = old.date; ev.start = old.start; ev.end = old.end; ev.raw = old.raw;
      ev.timeToken = old.token; ev.allDay = old.allDay;
      ev.pType = old.pType; ev.pKey = old.pKey; ev.pDate = old.pDate;
      pendingPatches.delete(patchKeyOf(ev));
      report(err);
      recalcIndex();
      refreshAll();
    }
  }

  async function toggleTask(id) {
    var ev = findEvent(id);
    if (!ev || !ev.writable || !ev.raw) return;
    var next = ev.status === 'done' ? ' ' : 'x';
    var base = await baseRawOf(ev);
    var newLine = patchRaw(ev, { status: next }, base);
    if (!newLine || newLine === base) return;
    var old = { raw: base, status: ev.status, statusRaw: ev.statusRaw };
    // 勾选同样本地先落地，不必等索引刷新
    ev.raw = newLine;
    ev.status = next === 'x' ? 'done' : 'todo';
    ev.statusRaw = next;
    rememberPatch(ev, newLine, ev.start, ev.end, ev.timeToken, ev.date);
    refreshAll();
    try {
      await applyLinePatch(ev, newLine, null);
    } catch (err) {
      ev.raw = old.raw; ev.status = old.status; ev.statusRaw = old.statusRaw;
      pendingPatches.delete(patchKeyOf(ev));
      report(err);
      refreshAll();
    }
  }

  // 删除任务：连同它的缩进子项一起从笔记里删掉。行位置以实测为准，
  // 找不到对应行就放弃（宁可不删，也不删错）。
  async function deleteTask(ev) {
    if (!ev || ev.virtual || !ev.writable || !ev.raw) { toast(T('该来源不支持删除', 'This source cannot be deleted')); return; }
    if (ev.path == null || ev.line == null) return;
    try {
      await baseRawOf(ev);
      var arr = String(await readTextOf(ev.path) || '').split('\n');
      var idx = clamp(ev.line - 1, 0, arr.length - 1);
      if (!lineMatches(arr[idx], ev)) { toast(T('找不到对应的行，可能已被改动，请稍后再试', 'Could not locate that line — the note may have changed. Try again.'), 'error'); return; }
      var indent = (arr[idx].match(/^\s*/) || [''])[0].length;
      var remove = 1;
      for (var i = idx + 1; i < arr.length; i++) {
        if (!arr[i].trim()) break;
        var lead = (arr[i].match(/^\s*/) || [''])[0].length;
        if (lead > indent) remove++;
        else break;
      }
      arr.splice(idx, remove);
      // 删完别留下连续空行（任务行上下常各有一条空行）
      if (arr[idx - 1] !== undefined && arr[idx] !== undefined && !arr[idx - 1].trim() && !arr[idx].trim()) arr.splice(idx, 1);
      await writeLines(ev.path, arr);
      clearOverride(ev);
      void persistColors();
      invalidateDaily();
      await rebuild();
      toast(T('已删除「' + (ev.title || '未命名') + '」', 'Deleted "' + (ev.title || 'Untitled') + '"')
        + (remove > 1 ? T('（含 ' + (remove - 1) + ' 个子项）', ' (with ' + (remove - 1) + ' subtasks)') : ''));
    } catch (err) {
      report(err);
    }
  }

  async function saveNested(id, childLines) {
    var ev = findEvent(id);
    if (!ev || !ev.path || ev.line == null) return;
    await baseRawOf(ev);   // 行号同样以实测位置为准
    var text = await ctxRef.vault.read(ev.path);
    var lines = text.split('\n');
    var start = ev.line;
    var count = ev.children ? ev.children.length : 0;
    var indent = '  ';
    var replacement = [ev.raw];
    for (var i = 0; i < childLines.length; i++) {
      var c = String(childLines[i]).trim();
      if (c) replacement.push(indent + c);
    }
    lines.splice(start - 1, 1 + count, replacement.join('\n').split('\n'));
    await writeLines(ev.path, lines);
    invalidateDaily();
    await rebuild();
  }

  async function openEvent(ev) {
    if (!ev || !ev.path || !ctxRef.openFile) return;
    markSelfOpen();
    // 跳行一律交给宿主的 openFile({ line })（0 基）。
    // 旧实现自己按行数累加字符偏移再 ctx.active.scrollTo(pos)：宿主在所见即所得模式下
    // 会为定位重建行内装饰，一旦插件在宿主事务/事件派发过程中触碰编辑器，就会抛
    // "Block decorations may not be specified via plugins"。
    var opts = { newTab: true };
    var idx = lineIndex0(ev);
    if (idx != null) opts.line = idx;
    await ctxRef.openFile(ev.path, opts);
  }

  // ---------------------------------------------------------------------------
  // shared rendering helpers
  // ---------------------------------------------------------------------------
  function visibleEvents(dayKey) {
    var list = (store.byDay.get(dayKey) || []).slice();
    var hidden = String(settings.hiddenStatuses || '').split(/[,，\s]+/).filter(Boolean);
    // 头部勾选框写的是 calState.hiddenSources（会话级），这里必须读同一个源，
    // 之前读 settings.hiddenSources 导致勾选后过滤完全不生效
    var hiddenSources = calState.hiddenSources || {};
    return list.filter(function (ev) {
      if (hiddenSources[ev.source]) return false;
      if (!settings.showCompleted && ev.status === 'done') return false;
      if (hidden.indexOf(ev.statusRaw) >= 0) return false;
      return true;
    });
  }

  // 完成勾选框：与笔记里的 - [ ] / - [x] 双向同步。
  // 必须自己拦掉 mousedown/dragstart，否则按在勾选框上会被当成「拖动整块」，
  // 松手后又补发一次 click 落到块上，看起来就是「勾选没生效还乱跳」。
  function makeCheckBox(ev, cls) {
    var done = ev.status === 'done';
    var box = el('span', cls, done ? '✓' : '');
    box.title = done ? T('取消完成（同步笔记）', 'Mark undone (syncs note)') : T('标记完成（同步笔记）', 'Mark done (syncs note)');
    box.setAttribute('role', 'checkbox');
    box.setAttribute('aria-checked', done ? 'true' : 'false');
    box.draggable = false;
    box.addEventListener('mousedown', function (e) { e.stopPropagation(); e.preventDefault(); });
    box.addEventListener('dragstart', function (e) { e.preventDefault(); e.stopPropagation(); });
    box.addEventListener('click', function (e) {
      e.stopPropagation();
      e.preventDefault();
      if (ev.virtual || !ev.writable) { toast(T('该来源不支持直接勾选', 'This source cannot be checked directly')); return; }
      void toggleTask(ev.id);
    });
    return box;
  }

  function makeEventNode(ev, compact, showRange) {
    var node = el('div', 'mc-event mc-src-' + ev.source + (ev.virtual ? ' mc-virtual' : '') + (ev.status === 'done' ? ' mc-done' : ''));
    decorateColor(node, ev);
    // 周期角标：W50 / M12 / Q4 / Y26，颜色取该类周期的配置色
    if (ev.pType) {
      var badge = el('span', 'mc-pbadge', periodBadgeOf(ev.pType, ev.pDate || calState.anchor));
      badge.style.background = 'rgba(' + periodRgb(ev.pType) + ',.18)';
      badge.style.color = 'rgb(' + periodRgb(ev.pType) + ')';
      node.append(badge);
    }
    // 小尺寸场景不给来源文字标签（占宽），任务用勾选框、其他来源用色点。
    if (ev.source === 'task' || ev.source === 'daily') {
      node.append(makeCheckBox(ev, 'mc-event-check'));
    } else {
      node.append(el('span', 'mc-event-dot'));
    }
    node.append(el('span', 'mc-event-title', ev.title));
    if (ev.start) {
      var timeText = showRange && ev.end
        ? fmtMinutes(minutesOf(ev.start)) + '–' + fmtMinutes(minutesOf(ev.end))
        : fmtMinutes(minutesOf(ev.start));
      node.append(el('span', 'mc-event-time', timeText));
    }
    node.title = ev.title
      + (ev.pType ? '\n' + periodSourceLabel(ev.pType, ev.pDate || calState.anchor) : '')
      + (ev.path ? '\n' + ev.path + (ev.line ? ':' + ev.line : '') : '')
      + T('\n单击打开源文件编辑 · 右键改颜色', '\nClick to open the source note · Right-click to change colour');
    node.setAttribute('data-event-id', ev.id);
    if (ev.writable && !ev.virtual) {
      node.draggable = true;
      node.addEventListener('dragstart', function (e) {
        e.dataTransfer.setData('text/plain', ev.id);
        e.dataTransfer.effectAllowed = 'move';
        // 拖块会在松手后残留一次 click，先挡住以免打开笔记
        guardClicks(300);
      });
    }
    node.addEventListener('click', function (e) { e.stopPropagation(); if (clicksGuarded()) return; void openEvent(ev); });
    if (!compact) node.addEventListener('dblclick', function (e) { e.stopPropagation(); if (clicksGuarded()) return; void toggleTask(ev.id); });
    node.addEventListener('contextmenu', function (e) {
      e.preventDefault();
      e.stopPropagation();
      openColorMenu(ev, e.clientX, e.clientY);
    });
    return node;
  }

  // 拖拽块的上下边界调整起止时间：只重写该行的时间 token，任务语法其余部分原样保留。
  function attachBlockResize(node, ev, geo) {
    if (!node || !ev || !ev.writable || ev.virtual || !ev.start || !ev.raw) return;
    if (ev.path == null || ev.line == null) return;
    var pxPerMin = (geo && geo.pxPerMin) || (46 / 60);
    var snap = clamp(parseInt(settings.snapMinutes, 10) || 15, 5, 60);
    var os = minutesOf(ev.start);
    var oe = ev.end && ev.end > ev.start ? minutesOf(ev.end) : os + (settings.defaultDuration || 30);
    var lo = (geo && geo.startHour) === undefined ? (clamp(settings.dayStartHour || 7, 0, 22) * 60) : geo.startHour * 60;
    var hi = (geo && geo.endHour) === undefined ? (clamp(settings.dayEndHour || 22, 8, 24) * 60) : geo.endHour * 60;
    var timeEl = node.querySelector('.mc-block-time');
    var tipEl = null;

    function showValue(ns, ne) {
      var text = fmtMinutes(ns) + '–' + fmtMinutes(ne);
      // 矮块的时间行被折叠，改用它自己的浮标显示，避免拖完看不到结果
      if (timeEl && !node.classList.contains('mc-block-tiny')) { timeEl.textContent = text; return; }
      if (!tipEl) { tipEl = el('div', 'mc-resize-tip'); node.append(tipEl); }
      tipEl.textContent = text;
    }

    function bind(edge) {
      var h = el('div', 'mc-block-resize mc-resize-' + edge);
      h.title = edge === 'top' ? T('拖动调整开始时间', 'Drag to adjust the start time') : T('拖动调整结束时间', 'Drag to adjust the end time');
      h.draggable = false;
      node.append(h);
      var st = null;

      function onMove(e) {
        if (!st) return;
        if (Math.abs(e.clientY - st.y0) > 3) st.moved = true;
        var delta = Math.round((e.clientY - st.y0) / pxPerMin / snap) * snap;
        var ns = st.s, ne = st.e;
        if (edge === 'top') ns = clamp(st.s + delta, lo, st.e - snap);
        else ne = clamp(st.e + delta, st.s + snap, hi);
        st.ns = ns; st.ne = ne;
        node.style.top = ((ns - lo) * pxPerMin) + 'px';
        node.style.height = Math.max(16, (ne - ns) * pxPerMin - 3) + 'px';
        showValue(ns, ne);
        if (e.cancelable) e.preventDefault();
      }

      function onUp() {
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
        if (!st) return;
        var s = st;
        st = null;
        node.classList.remove('mc-resizing');
        if (tipEl && tipEl.remove) { tipEl.remove(); tipEl = null; }
        // 手柄上按过就吃掉随后的 click：无论有没有拖动，都不该被当成“打开笔记”
        swallowNextClick();
        if (s.ns === undefined) return;
        if (s.ns === s.s && s.ne === s.e) return;
        void commitBlockRange(ev, s.ns, s.ne);
      }

      h.addEventListener('mousedown', function (e) {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        st = { y0: e.clientY, s: os, e: oe };
        node.classList.add('mc-resizing');
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
      });
      // 手柄上的点击/双击不应触发“打开源文件”和“切换完成”
      h.addEventListener('click', function (e) { e.stopPropagation(); });
      h.addEventListener('dblclick', function (e) { e.stopPropagation(); e.preventDefault(); });
    }

    bind('top');
    bind('bottom');
  }

  async function commitBlockRange(ev, startMin, endMin) {
    if (!ev || !ev.writable || !ev.raw) return;
    var s = clamp(Math.round(startMin), 0, 24 * 60 - 15);
    var e2 = clamp(Math.round(endMin), s + 5, 24 * 60);
    var base = await baseRawOf(ev);
    var newLine = patchRaw(ev, { minutes: s, endMinutes: e2 }, base);
    if (!newLine || newLine === base) return;

    var old = { raw: base, start: ev.start, end: ev.end, token: ev.timeToken, allDay: ev.allDay };
    var token = tokenForNewTime(ev.timeToken, ev.timeKind, s, e2 - s);
    var start = dateAt(ev.date, s);
    var end = dateAt(ev.date, e2);

    // 1) 先在内存落地并重绘：松手即刻看到新起止，不等磁盘与索引
    ev.raw = newLine;
    if (start) ev.start = start;
    if (end) ev.end = end;
    ev.timeToken = token;
    ev.allDay = false;
    rememberPatch(ev, newLine, start, end, token);
    refreshAll();

    // 2) 再落盘；失败时回滚内存，界面与文件保持一致
    try {
      await applyLinePatch(ev, newLine, null);
    } catch (err) {
      ev.raw = old.raw; ev.start = old.start; ev.end = old.end; ev.token = old.token; ev.timeToken = old.token; ev.allDay = old.allDay;
      pendingPatches.delete(patchKeyOf(ev));
      report(err);
      refreshAll();
    }
  }

  // 时间网格/时间轴里的块：一块到底，内部不再透出小时分割线。
  function makeBlockNode(ev, geo) {
    var geoInfo = geo || {};
    var h = geoInfo.height || 0;
    // 高度不足时切换为紧凑布局，避免标题被裁掉一半
    var sizeClass = h < 34 ? ' mc-block-tiny' : (h < 62 ? ' mc-block-compact' : '');
    // 分栏较多时列宽很窄，收紧内边距与字号，尽量多露字
    if ((geoInfo.lanes || 1) >= 3) sizeClass += ' mc-block-narrow';
    var node = el('div', 'mc-block' + sizeClass + (ev.status === 'done' ? ' mc-done' : '') + (ev.virtual ? ' mc-virtual' : ''));
    decorateColor(node, ev);
    node.setAttribute('data-event-id', ev.id);
    node.style.top = (geoInfo.top || 0) + 'px';
    if (geoInfo.height) node.style.height = geoInfo.height + 'px';
    if (geoInfo.left !== undefined) node.style.left = geoInfo.left;
    if (geoInfo.right !== undefined) node.style.right = geoInfo.right;
    if (geoInfo.width !== undefined) { node.style.width = geoInfo.width; node.style.right = 'auto'; }
    if (geoInfo.zIndex) node.style.zIndex = String(geoInfo.zIndex);

    var head = el('div', 'mc-block-head');
    var isTask = ev.source === 'task' || ev.source === 'daily';
    if (isTask) head.append(makeCheckBox(ev, 'mc-block-check'));
    head.append(el('span', 'mc-block-title', ev.title));
    node.append(head);
    var timeText = ev.start
      ? (ev.end ? fmtMinutes(minutesOf(ev.start)) + '–' + fmtMinutes(minutesOf(ev.end)) : fmtMinutes(minutesOf(ev.start)))
      : T('全天', 'All day');
    node.append(el('div', 'mc-block-time', timeText));
    if (ev.children && ev.children.length) {
      var kidCount = ev.children.length;
      node.append(el('div', 'mc-block-sub', T(kidCount + ' 子项', kidCount + (kidCount === 1 ? ' subtask' : ' subtasks'))));
    }
    node.title = ev.title + '\n' + timeText
      + (ev.path ? '\n' + ev.path + (ev.line ? ':' + ev.line : '') : '')
      + T('\n单击打开源文件 · 双击切换完成 · 右键更多（改色 / 删除） · 拖上下边缘改时间',
        '\nClick to open the source note · Double-click to toggle done · Right-click for more (colour / delete) · Drag edges to resize');

    // 记下按下点：只有「没怎么移动、也不在勾选框/手柄上」的点击才算“打开笔记”。
    // 之前只靠全局时间窗兜底，拖完块再点勾选框会被一起吃进守卫里。
    var pressInfo = null;
    node.addEventListener('mousedown', function (e) {
      if (e.button !== 0) return;
      var t = e.target;
      pressInfo = {
        x: e.clientX, y: e.clientY,
        onGrip: !!(t && t.closest && t.closest('.mc-block-resize,.mc-block-check'))
      };
    });

    if (ev.writable && !ev.virtual) {
      node.draggable = true;
      node.addEventListener('dragstart', function (e) {
        // 从手柄 / 勾选框按下时不允许开始拖动整块，否则「调整边界」会变成「移动任务」
        if ((pressInfo && pressInfo.onGrip) || node.classList.contains('mc-resizing')) {
          e.preventDefault();
          return;
        }
        e.dataTransfer.setData('text/plain', ev.id);
        e.dataTransfer.effectAllowed = 'move';
        // 拖块会在松手后残留一次 click，先挡住以免打开笔记
        guardClicks(300);
      });
    }
    node.addEventListener('click', function (e) {
      e.stopPropagation();
      if (clicksGuarded()) return;
      var t = e.target;
      if (t && t.closest && t.closest('.mc-block-check,.mc-block-resize')) return;
      var p = pressInfo;
      pressInfo = null;
      // 按下后移动超过 4px 视作拖拽，不再打开笔记
      if (p && (Math.abs(e.clientX - p.x) > 4 || Math.abs(e.clientY - p.y) > 4)) return;
      void openEvent(ev);
    });
    node.addEventListener('dblclick', function (e) { e.stopPropagation(); if (clicksGuarded()) return; void toggleTask(ev.id); });
    node.addEventListener('contextmenu', function (e) {
      e.preventDefault();
      e.stopPropagation();
      openColorMenu(ev, e.clientX, e.clientY);
    });
    attachBlockResize(node, ev, geoInfo);
    return node;
  }

  // 重叠任务分栏：按时间簇做列装箱，簇内每个事件拿到 lane / lanes。
  function layoutLanes(list, startHour, endHour, rowH) {
    var items = [];
    (list || []).forEach(function (ev) {
      if (!ev || !ev.start) return;
      var s = minutesOf(ev.start);
      var e = ev.end ? minutesOf(ev.end) : s + (settings.defaultDuration || 30);
      if (ev.end && ev.end.getTime() - ev.start.getTime() > 12 * 3600 * 1000) e = endHour * 60;
      if (e <= s) e = s + (settings.defaultDuration || 30);
      s = clamp(s, startHour * 60, endHour * 60);
      e = clamp(e, startHour * 60, endHour * 60);
      if (e <= s) return;
      items.push({ ev: ev, s: s, e: e });
    });
    items.sort(function (a, b) { return (a.s - b.s) || ((b.e - b.s) - (a.e - a.s)); });
    var clusters = [], cur = [], curEnd = -1;
    items.forEach(function (it) {
      if (cur.length && it.s >= curEnd) { clusters.push(cur); cur = []; curEnd = -1; }
      cur.push(it);
      curEnd = Math.max(curEnd, it.e);
    });
    if (cur.length) clusters.push(cur);
    clusters.forEach(function (cl) {
      var laneEnds = [];
      cl.forEach(function (it) {
        var lane = 0;
        while (lane < laneEnds.length && laneEnds[lane] > it.s) lane++;
        laneEnds[lane] = it.e;
        it.lane = lane;
      });
      cl.forEach(function (it) { it.lanes = laneEnds.length; });
    });
    return items.map(function (it) {
      var top = (it.s - startHour * 60) / 60 * rowH;
      // 下限 16px 而不是 22px：行高被压到 30px 左右时，22px 会让相邻半小时块互相压住
      var height = Math.max(16, (it.e - it.s) / 60 * rowH - 2);
      return { ev: it.ev, top: top, height: height, lane: it.lane || 0, lanes: it.lanes || 1 };
    });
  }

  function hostWidthForPanel(host) {
    try {
      var w = host && (host.clientWidth || (host.parentElement && host.parentElement.clientWidth));
      if (w && w > 80) return w;
    } catch (_) { /* noop */ }
    return 300;
  }

  // lanes <= 1：铺满；宽度够：并排分栏留间隙；太窄：错位叠放，保证可点可选。
  // 分栏用 left/right 百分比内缩实现，宽度自适应，不会越出列边界。
  // 返回相对轨道容器的左右内缩：纵向 gutter 由轨道统一让出，块只做百分比分栏。
  function laneGeometry(geo, trackWidth, minLane) {
    var lanes = geo.lanes || 1;
    var gap = clamp(parseFloat(settings.laneGap) || 0, 0, 14);
    if (lanes <= 1) return { left: '0px', right: '0px', zIndex: 2, lanes: 1 };
    var laneWidth = (trackWidth - gap * (lanes - 1)) / lanes;
    // 太窄时退化为两栏：前两栏并排，第 3 栏起向右错位，保证每块都能看到并点到
    if (laneWidth < (minLane || 62)) {
      var cols = Math.min(lanes, 2);
      var w2 = 100 / cols;
      var g2 = gap / 2;
      if (geo.lane < cols) {
        return {
          left: 'calc(' + (w2 * geo.lane) + '% + ' + (geo.lane === 0 ? 0 : g2) + 'px)',
          right: 'calc(' + (w2 * (cols - 1 - geo.lane)) + '% + ' + (geo.lane === cols - 1 ? 0 : g2) + 'px)',
          zIndex: 2 + geo.lane,
          lanes: lanes
        };
      }
      var extra = (geo.lane - cols + 1) * 12;
      return {
        left: 'calc(' + (w2 * (cols - 1)) + '% + ' + (g2 + extra) + 'px)',
        right: '0px',
        zIndex: 2 + geo.lane,
        lanes: lanes
      };
    }
    var w = 100 / lanes;
    var pad = gap / 2;
    return {
      left: 'calc(' + (w * geo.lane) + '% + ' + (geo.lane === 0 ? 0 : pad) + 'px)',
      right: 'calc(' + (w * (lanes - 1 - geo.lane)) + '% + ' + (geo.lane === lanes - 1 ? 0 : pad) + 'px)',
      zIndex: 2 + geo.lane,
      lanes: lanes
    };
  }

  function showCreateBar(host, dayKey, minutes, endMinutes) {
    var old = host.querySelector('.mc-create-bar');
    if (old) old.remove();
    var bar = el('div', 'mc-create-bar');
    var title = el('input', 'mc-input');
    title.type = 'text';
    title.placeholder = T('新日程标题，回车创建', 'New event title, press Enter');
    var time = el('input', 'mc-input mc-time-input');
    time.type = 'time';
    time.value = minutes === null || minutes === undefined ? '' : fmtMinutes(minutes);
    var endTime = el('input', 'mc-input mc-time-input');
    endTime.type = 'time';
    endTime.value = endMinutes === null || endMinutes === undefined ? '' : fmtMinutes(endMinutes);
    function parseTimeInput(input) {
      if (!input.value) return null;
      var p = input.value.split(':');
      var h = parseInt(p[0], 10), m = parseInt(p[1], 10);
      return isNaN(h) || isNaN(m) ? null : h * 60 + m;
    }
    var ok = iconBtn('check', T('创建日程（回车）', 'Create the event (Enter)'), function () {
      void createTask(dayKey, parseTimeInput(time), title.value, parseTimeInput(endTime));
    }, true);
    title.addEventListener('keydown', function (e) { if (e.key === 'Enter') ok.click(); });
    var cancel = iconBtn('x', T('取消', 'Cancel'), function () { bar.remove(); });
    bar.append(title, time, endTime, ok, cancel);
    host.insertBefore(bar, host.firstChild);
    // preventScroll：输入框在容器顶部，聚焦会让整页跳回顶端
    try { title.focus({ preventScroll: true }); } catch (_) { title.focus(); }
  }

  // ---------------------------------------------------------------------------
  // calendar view
  // ---------------------------------------------------------------------------
  function rangeForView() {
    var a = calState.anchor;
    var ws = weekStartNum();
    if (calState.view === 'week') { var s = startOfWeek(a, ws); return [s, addDays(s, 6)]; }
    if (calState.view === 'day') return [a, a];
    if (calState.view === '3day') return [a, addDays(a, 2)];
    if (calState.view === 'gantt') return [startOfWeek(a, ws), addDays(startOfWeek(a, ws), 29)];
    var first = new Date(a.getFullYear(), a.getMonth(), 1, 12);
    var ms = startOfWeek(first, ws);
    return [ms, addDays(ms, 41)];
  }

  function shiftAnchor(delta) {
    if (calState.view === 'day') calState.anchor = addDays(calState.anchor, delta);
    else if (calState.view === '3day') calState.anchor = addDays(calState.anchor, delta * 3);
    else if (calState.view === 'week') calState.anchor = addDays(calState.anchor, delta * 7);
    else if (calState.view === 'gantt') calState.anchor = addDays(calState.anchor, delta * 30);
    else calState.anchor = new Date(calState.anchor.getFullYear(), calState.anchor.getMonth() + delta, 1, 12);
  }

  function titleForRange() {
    var r = rangeForView();
    if (calState.view === 'day') return dayTitle(r[0]);
    // 月视图标题必须用 anchor 所在年月；range[0] 是周起始日，常落在上个月。
    if (calState.view === 'month') return monthTitle(calState.anchor);
    return dateKey(r[0]) + ' — ' + dateKey(r[1]);
  }

  function buildToolbar(host) {
    var bar = el('div', 'mc-toolbar');
    applyFont(bar);
    bar.append(
      btn('◀', T('上一段', 'Previous'), function () { shiftAnchor(-1); void calendarApi.refresh(); }),
      btn(T('今天', 'Today'), T('回到今天', 'Jump to today'), function () {
        var now = new Date();
        calState.anchor = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
        calState.scrollToToday = true;
        void calendarApi.refresh();
      }),
      btn('▶', T('下一段', 'Next'), function () { shiftAnchor(1); void calendarApi.refresh(); })
    );
    var sel = el('select', 'mc-view-select');
    Object.keys(VIEW_LABELS).forEach(function (key) {
      var o = el('option', null, L(VIEW_LABELS[key])); o.value = key; sel.append(o);
    });
    sel.value = calState.view;
    sel.addEventListener('change', function () { calState.view = sel.value; void calendarApi.refresh(); });
    bar.append(sel);
    bar.append(btn(T('新建', 'New'), T('在当前定位日期新建日程', 'Create an event on the anchored date'), function () { showCreateBar(calState.container, dateKey(calState.anchor), null); }));
    bar.append(iconBtn('settings', T('日历设置', 'Calendar settings'), openSettingsView));
    host.append(bar);
    calState.toolbar = bar;
    return function () { bar.remove(); };
  }

  // 关闭按钮属于「视图」而不是「工具」：挂在视图头右上角，不随工具行换行漂移
  function viewCloseButton() {
    var closeBtn = btn('✕', T('关闭日历视图（Esc）', 'Close the calendar view (Esc)'), function () {
      if (!closeCalendarView() && ctxRef.ui && ctxRef.ui.notice) {
        ctxRef.ui.notice(T('当前宿主不支持关闭视图，可按 Esc 或切回文档标签', 'This host cannot close the view — press Esc or switch back to a note tab'), { kind: 'error' });
      }
    });
    closeBtn.classList.add('mc-close-btn');
    return closeBtn;
  }

  // 面包屑：年 ▸ 季 ▸ 月 ▸ 周，周期笔记的唯一统一入口（甘特用分界线标签，不占标题区）
  function periodCrumbSegs() {
    var d = calState.anchor;
    var order = PERIOD_ORDER;
    var out = [];
    for (var i = 0; i < order.length; i++) {
      var type = order[i];
      var label = '';
      if (type === 'year') label = String(d.getFullYear());
      else if (type === 'quarter') label = 'Q' + quarterOf(d);
      else if (type === 'month') label = L([(d.getMonth() + 1) + '月', MONTH_EN[d.getMonth()]]);
      else label = 'W' + pad(isoParts(d).week);
      out.push({ type: type, date: d, on: periodOn(type), label: label });
    }
    return out;
  }

  function renderBreadcrumb() {
    var box = el('div', 'mc-crumbs');
    if (calState.view === 'gantt') {
      box.append(el('div', 'mc-title', titleForRange()));
      return box;
    }
    // 可见标题已由面包屑承担；这个节点留给读屏与标题定位，不占视觉位置
    box.append(el('div', 'mc-title mc-sr-only', titleForRange()));
    var narrow = false;
    try {
      var cw = (calState.container && calState.container.clientWidth) || 0;
      // 首帧容器可能还没量到宽度：0 视为「宽」，否则会误折叠成 Q4 · 12月
      narrow = cw > 0 && cw < 620;
    } catch (_) { narrow = false; }
    var segs = periodCrumbSegs();
    function crumb(seg) {
      var b = el('button', 'mc-crumb' + (seg.on ? '' : ' is-off'), seg.label);
      b.type = 'button';
      b.title = seg.on
        ? T('打开或新建' + L(PERIOD_LABELS[seg.type]), 'Open or create the ' + L(PERIOD_LABELS[seg.type]).toLowerCase())
        : T('该类周期笔记未启用', 'This periodic note type is off');
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        if (!seg.on) {
          toast(T(L(PERIOD_LABELS[seg.type]) + '未启用：在插件设置里勾选「启用」即可', L(PERIOD_LABELS[seg.type]) + ' is off — enable it in the plugin settings'));
          return;
        }
        void openPeriodNote(seg.type, seg.date);
      });
      return b;
    }
    function sep() { return el('span', 'mc-crumb-sep', '▸'); }
    if (narrow) {
      // 窄窗：只留年 + 合段（Q4 · 12月）+ 周，避免三段各占一份宽度把标题挤没
      box.append(crumb(segs[0]));
      var midSrc = segs[2].on ? segs[2] : (segs[1].on ? segs[1] : null);
      var midLabel = segs[1].label + ' · ' + segs[2].label;
      var mid = midSrc
        ? { type: midSrc.type, date: midSrc.date, on: true, label: midLabel }
        : { type: segs[2].type, date: segs[2].date, on: false, label: midLabel };
      box.append(sep(), crumb(mid));
      box.append(sep(), crumb(segs[3]));
    } else {
      for (var i = 0; i < segs.length; i++) {
        if (i) box.append(sep());
        box.append(crumb(segs[i]));
      }
    }
    if (calState.view === 'day' || calState.view === '3day' || calState.view === 'agenda' || calState.view === 'list') {
      box.append(el('span', 'mc-crumb-now', dayTitle(calState.anchor)));
    }
    return box;
  }

  function renderHeader(host) {
    var head = el('div', 'mc-head');
    var left = el('div', 'mc-head-left');
    left.append(renderBreadcrumb());
    head.append(left);
    var right = el('div', 'mc-head-right');
    var filters = el('div', 'mc-filters');
    // 没配任何 ICS 源时不摆这个筛选项：点了也不会有内容，只是噪声
    var icsOn = !!(settings.icsAutoScan || icsPatterns().length);
    Object.keys(SOURCE_LABELS).forEach(function (src) {
      if (src === 'ics' && !icsOn) return;
      var lab = el('label', 'mc-filter');
      var cb = el('input'); cb.type = 'checkbox'; cb.checked = !calState.hiddenSources[src];
      cb.addEventListener('change', function () { calState.hiddenSources[src] = !cb.checked; void calendarApi.refresh(); });
      lab.append(cb, el('span', null, L(SOURCE_LABELS[src])));
      if (src === 'ics') lab.title = T('来源：' + icsSourceSummary(), 'Sources: ' + icsSourceSummary());
      filters.append(lab);
    });
    right.append(filters);
    right.append(viewCloseButton());
    head.append(right);
    host.append(head);
  }

  function renderMonth(host, range) {
    var grid = el('div', 'mc-month');
    var ws = weekStartNum();
    // 左列：周号 + 周记图标（双热区）。periodAxis=num 回到 0.3.5 的纯周号，off 则整列不渲染
    var axis = settings.periodAxis || 'both';
    var showAxis = axis !== 'off';
    var showNoteIcon = axis === 'both' && periodOn('week');
    if (showAxis) grid.classList.add('mc-with-weeknum');
    var names = [];
    for (var i = 0; i < 7; i++) names.push(weekdayLabel((ws + i) % 7));
    if (showAxis) {
      var wkHead = el('div', 'mc-dow mc-weeknum-head', T('周数', 'Wk'));
      wkHead.title = showNoteIcon
        ? T('周号：点击打开整周视图；下方图标：打开或新建该周周记', 'Number: open the week view. Icon below: open or create the weekly note')
        : T('左侧一列是该行所属的 ISO 周数，点击打开整周视图', 'Left column is the ISO week number of that row, click to open the week');
      grid.append(wkHead);
    }
    names.forEach(function (n, idx) {
      var wd = (ws + idx) % 7;
      grid.append(el('div', 'mc-dow' + (wd === 0 || wd === 6 ? ' mc-weekend' : ''), n));
    });
    var cells = [];
    var d = range[0];
    var todayKey = dateKey(new Date());
    for (var k = 0; k < 42; k++) {
      if (showAxis && k % 7 === 0) {
        // 每行开头插一格周节：格子按 DOM 顺序自动落进网格的第一列
        (function (rowStart) {
          var n = weekNumberOfWeek(rowStart);
          // 锚在星期四：周视图一定完整覆盖这一行，ISO 归属年也因此正确
          var thu = thursdayOfWeek(rowStart);
          var wc = el('div', 'mc-weeknum-cell');
          wc.setAttribute('data-week', n);
          var num = el('div', 'mc-weeknum-num', n);
          num.title = T('第 ' + n + ' 周 · 点击打开这一周', 'Week ' + n + ' · click to open this week');
          wc.append(num);
          if (showNoteIcon) {
            var entry = periodEntryOf('week', thu);
            var nb = el('button', 'mc-weeknote' + (entry && entry.exists ? ' is-on' : ''));
            nb.type = 'button';
            nb.title = (entry && entry.exists ? T('打开第 ' + n + ' 周周记', 'Open the weekly note for week ' + n)
              : T('新建第 ' + n + ' 周周记', 'Create the weekly note for week ' + n));
            nb.setAttribute('aria-label', nb.title);
            nb.appendChild(iconSvg('notebook', 13));
            nb.addEventListener('click', function (e) {
              e.stopPropagation();
              if (clicksGuarded()) return;
              void openPeriodNote('week', thu);
            });
            wc.append(nb);
          }
          // 整格仍是「看这一周」：图标自己吃掉点击，两个语义不混
          wc.addEventListener('click', function (e) {
            e.stopPropagation();
            calState.anchor = thu;
            calState.view = 'week';
            void calendarApi.refresh();
          });
          grid.append(wc);
        })(d);
      }
      // 必须用 IIFE 锁定每格日期：var key 会被循环推进，闭包会全部指向最后一格。
      (function (cellDate) {
        var key = dateKey(cellDate);
        var isToday = key === todayKey;
        var isWeekend = cellDate.getDay() === 0 || cellDate.getDay() === 6;
        var cell = el('div', 'mc-cell'
          + (cellDate.getMonth() === calState.anchor.getMonth() ? '' : ' mc-out')
          + (isWeekend ? ' mc-weekend' : '')
          + (isToday ? ' mc-today' : ''));
        cell.setAttribute('data-date', key);
        var top = el('div', 'mc-cell-top');
        top.append(el('span', 'mc-daynum', cellDate.getDate()));
        // 农历与日期同行：单独占一行会吃掉一格近 1/6 的高度，任务就少显示一条
        if (settings.showLunar) top.append(el('span', 'mc-lunar mc-lunar-inline', lunarLabel(cellDate, true)));
        cell.append(top);
        if (settings.showHolidays) {
          var fn = festivalNames(cellDate, settings.holidayPack);
          if (fn.length) cell.append(el('div', 'mc-festival', fn.join(' · ')));
        }
        cell.__date = cellDate;
        cell.__events = visibleEvents(key);
        cell.addEventListener('click', function (e) {
          // 只有点格子空白才新建；点到任务块或「+N」不触发
          if (e.target !== this) return;
          var now = Date.now();
          // 同一格 320ms 内连点两下＝进入该日视图。不用原生 dblclick：
          // 第一次点击弹出的创建栏会抢走焦点，原生 dblclick 常被打断。
          if (lastCellClick && lastCellClick.key === key && now - lastCellClick.t < 320) {
            lastCellClick = null;
            openDayView(cellDate);
            return;
          }
          lastCellClick = { key: key, t: now };
          showCreateBar(host, key, null);
        });
        cell.addEventListener('dragover', function (e) { e.preventDefault(); });
        cell.addEventListener('drop', function (e) {
          e.preventDefault();
          var id = e.dataTransfer.getData('text/plain');
          if (id) void reschedule(id, key, null);
        });
        cells.push(cell);
        grid.append(cell);
      })(d);
      d = addDays(d, 1);
    }
    host.append(grid);

    // 第二遍填充：网格已布局，按每格实测可用高度决定能放几条（原先固定 3/5 条，
    // 格子被拉高时浪费空间、被压矮时又溢出）。
    var chipH = 24;
    var probeCell = null;
    for (var pi = 0; pi < cells.length; pi++) {
      if (cells[pi].__events.length) { probeCell = cells[pi]; break; }
    }
    if (probeCell) {
      // 量真实胶囊高度（含 margin），字号改成自定义后条数自动跟着变
      var probe = makeEventNode(probeCell.__events[0], true);
      probe.style.visibility = 'hidden';
      probe.style.position = 'absolute';
      probe.style.left = '0';
      probeCell.append(probe);
      var mt = 4;
      try { mt = parseFloat(window.getComputedStyle(probe).marginTop) || 0; } catch (_) { mt = 4; }
      chipH = (probe.offsetHeight || 18) + mt;
      probeCell.removeChild(probe);
    }
    var MORE_H = 17;
    cells.forEach(function (cell) {
      var events = cell.__events;
      var last = cell.lastElementChild;
      var metaBottom = last ? last.offsetTop + last.offsetHeight : 8;
      var availH = cell.clientHeight - metaBottom - 2;
      var slots = Math.max(1, Math.floor((availH + 2) / chipH));
      var shown = Math.min(slots, events.length);
      // 「+N」本身要占一行，空间不够时让出一条任务
      while (shown > 1 && events.length > shown && availH - shown * chipH < MORE_H) shown -= 1;
      for (var j = 0; j < shown; j++) cell.append(makeEventNode(events[j], true));
      if (events.length > shown) {
        var more = el('div', 'mc-more', '+' + (events.length - shown));
        more.title = T('查看当天全部 ' + events.length + ' 项 · 双击格子空白进入日视图',
          'Show all ' + events.length + ' items · Double-click empty space for the day view');
        attachMorePopover(host, more, cell, events);
        cell.append(more);
      }
    });
  }

  // 「+N」浮层：悬停或单击展开当天全部任务，点条目直接跳到源文件；不占用格子高度
  function attachMorePopover(host, anchor, cell, events) {
    var pop = null;
    var hideTimer = 0;
    var onDocDown = null;

    function onKey(e) { if (e.key === 'Escape') close(); }

    function place() {
      if (!pop) return;
      var ar = anchor.getBoundingClientRect();
      var hr = host.getBoundingClientRect();
      var pw = pop.offsetWidth || 200;
      var ph = pop.offsetHeight || 160;
      var left = ar.left - hr.left + host.scrollLeft - 8;
      var maxLeft = host.clientWidth - pw - 8;
      if (left > maxLeft) left = Math.max(8, maxLeft);
      if (left < 8) left = 8;
      var top = ar.bottom - hr.top + host.scrollTop + 4;
      if (top + ph > host.clientHeight - 6) {
        top = ar.top - hr.top + host.scrollTop - ph - 4;
        if (top < 4) top = Math.max(4, host.clientHeight - ph - 6);
      }
      pop.style.left = left + 'px';
      pop.style.top = top + 'px';
    }

    function close() {
      if (hideTimer) { clearTimeout(hideTimer); hideTimer = 0; }
      if (onDocDown) { document.removeEventListener('mousedown', onDocDown, true); onDocDown = null; }
      document.removeEventListener('keydown', onKey, true);
      if (pop && pop.parentElement) pop.parentElement.removeChild(pop);
      pop = null;
      var idx = openPopovers.indexOf(close);
      if (idx >= 0) openPopovers.splice(idx, 1);
    }

    function scheduleClose() {
      if (hideTimer) clearTimeout(hideTimer);
      hideTimer = setTimeout(close, 180);
    }

    function open() {
      if (pop) return;
      if (hideTimer) { clearTimeout(hideTimer); hideTimer = 0; }
      var dt = cell.__date;
      pop = el('div', 'mc-more-pop');
      pop.append(el('div', 'mc-more-pop-head',
        T(mdTitle(dt) + ' · 共 ' + events.length + ' 项', mdTitle(dt) + ' · ' + events.length + ' items')));
      events.forEach(function (ev) { pop.append(makeEventNode(ev, true)); });
      pop.addEventListener('mouseenter', function () {
        if (hideTimer) { clearTimeout(hideTimer); hideTimer = 0; }
      });
      pop.addEventListener('mouseleave', scheduleClose);
      // 点条目会打开笔记，浮层使命结束
      pop.addEventListener('click', function (e) { e.stopPropagation(); setTimeout(close, 0); });
      host.appendChild(pop);
      place();
      onDocDown = function (e) {
        if (pop && (pop.contains(e.target) || anchor.contains(e.target))) return;
        close();
      };
      document.addEventListener('mousedown', onDocDown, true);
      document.addEventListener('keydown', onKey, true);
      openPopovers.push(close);
    }

    anchor.addEventListener('mouseenter', open);
    anchor.addEventListener('mouseleave', scheduleClose);
    anchor.addEventListener('click', function (e) {
      e.stopPropagation();
      if (pop) close(); else open();
    });
  }

  function closeAllPopovers() {
    openPopovers.slice().forEach(function (fn) { try { fn(); } catch (_) { /* noop */ } });
    openPopovers.length = 0;
  }

  // 视图是否真的占着屏幕：被文档标签页盖住时 offsetParent 为 null
  function viewIsVisible() {
    var c = calState.container;
    if (!c || !c.isConnected) return false;
    try { return c.offsetParent !== null; } catch (_) { return true; }
  }

  // 关闭日历视图。ViewSpec 声明了 toolbar 之后宿主不再渲染自己的关闭按钮，
  // 出口必须由插件提供，否则视图只能靠切换标签页躲开。
  function closeCalendarView() {
    closeAllPopovers();
    var host = calState.container;
    if (host) {
      var bar = host.querySelector('.mc-create-bar');
      if (bar) bar.remove();
    }
    var v = calState.viewHandle;
    try {
      if (v && typeof v.close === 'function') { v.close(); return true; }
    } catch (_) { /* noop */ }
    try {
      if (ctxRef.views && ctxRef.views.close) {
        var act = ctxRef.views.active ? ctxRef.views.active() : null;
        if (!act || act.kind === 'plugin') { ctxRef.views.close(); return true; }
      }
    } catch (_) { /* noop */ }
    return false;
  }

  // 自己发起 openFile 时记一笔，避免「打开源笔记 → 顺带把日历关掉」两步同时触发
  function markSelfOpen() { calState.selfOpenedAt = Date.now(); }

  // 打开自建设置页（宿主设置页只有三项基础设置，完整设置在这里）
  function openSettingsView() {
    if (!ctxRef || !ctxRef.views || !ctxRef.views.open) {
      if (ctxRef && ctxRef.ui && ctxRef.ui.notice) ctxRef.ui.notice(T('当前宿主不支持打开插件视图', 'This host cannot open plugin views'), { kind: 'error' });
      return;
    }
    try { ctxRef.views.open('calendar-settings'); } catch (e) { report(e); }
  }

  function weekNumber(d) {
    var target = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12);
    target.setDate(target.getDate() + 4 - (target.getDay() || 7));
    var yearStart = new Date(target.getFullYear(), 0, 1, 12);
    return Math.ceil((((target - yearStart) / 86400000) + 1) / 7);
  }

  // 月视图左侧一列：整行共用一个周数。
  // 任意连续 7 天里必有一个星期四，用星期四算 ISO 周数，
  // 周起始日设成周日/周六时也不会出现一行里跨两个周数的情况。
  function weekNumberOfWeek(start) {
    var d = new Date(start.getFullYear(), start.getMonth(), start.getDate(), 12);
    for (var i = 0; i < 7; i++) {
      if (d.getDay() === 4) return weekNumber(d);
      d = addDays(d, 1);
    }
    return weekNumber(start);
  }

  function thursdayOfWeek(start) {
    var d = new Date(start.getFullYear(), start.getMonth(), start.getDate(), 12);
    for (var i = 0; i < 7; i++) {
      if (d.getDay() === 4) return d;
      d = addDays(d, 1);
    }
    return d;
  }

  // 时间轴行高：按容器可用高度均分（日/3日/周视图共用），让一屏内尽量不出现纵向滚动条。
  function measureRowHeight(host, rows, grid) {
    var h = 0;
    try { h = host.clientHeight || 0; } catch (_) { /* noop */ }
    if (!h) {
      try { h = (host.parentElement && host.parentElement.clientHeight) || 0; } catch (_) { /* noop */ }
    }
    if (!h || h < 160) return 46;
    var used = 0;
    for (var i = 0; i < host.children.length; i++) {
      var c = host.children[i];
      // 时间网格自己是被 flex 撑满的容器，算进去会把可用空间吃掉
      if (c === grid) continue;
      used += c.offsetHeight || 0;
    }
    if (grid) {
      for (var gi = 0; gi < grid.children.length; gi++) {
        var gc = grid.children[gi];
        if (gc.classList && gc.classList.contains('mc-time-body')) continue;
        used += gc.offsetHeight || 0;
      }
    }
    var avail = h - used - 10;
    // 窗户很矮时优先压缩行高而不是出滚动条；20px 是小时刻度的下限
    return clamp(Math.floor(avail / Math.max(1, rows)), 20, 72);
  }

  function periodToolBtn(type, date) {
    var b = el('button', 'mc-period-btn' + ' mc-period-' + type, L(PERIOD_LABELS[type]));
    b.type = 'button';
    b.title = T('打开或新建' + L(PERIOD_LABELS[type]), 'Open or create the ' + L(PERIOD_LABELS[type]).toLowerCase());
    b.addEventListener('click', function (e) { e.stopPropagation(); void openPeriodNote(type, date); });
    return b;
  }

  function renderTimeGrid(host, range) {
    var startHour = clamp(settings.dayStartHour || 7, 0, 22);
    var endHour = clamp(settings.dayEndHour || 22, startHour + 1, 24);
    var days = [];
    for (var d = new Date(range[0].getTime()); d <= range[1]; d = addDays(d, 1)) days.push(new Date(d.getTime()));
    // 用于判断分栏是否过窄：拿不到宽度时按 900px 估算
    var hostWidth = 900;
    try { hostWidth = host.clientWidth || (host.parentElement && host.parentElement.clientWidth) || 900; } catch (_) { /* noop */ }
    var colWidth = Math.max(120, (hostWidth - 54) / Math.max(1, days.length));
    var todayKey = dateKey(new Date());
    var grid = el('div', 'mc-time-grid');
    var head = el('div', 'mc-time-head');
    head.append(el('div', 'mc-time-gutter'));
    days.forEach(function (day) {
      var isWeekend = day.getDay() === 0 || day.getDay() === 6;
      var h = el('div', 'mc-time-dayhead'
        + (isWeekend ? ' mc-weekend' : '')
        + (dateKey(day) === todayKey ? ' mc-time-dayhead-today' : ''));
      h.append(el('div', 'mc-time-dayhead-name', weekdayLabel(day.getDay()) + ' ' + mdNumeric(day)));
      h.append(el('div', 'mc-lunar', settings.showLunar ? lunarLabel(day) : ''));
      head.append(h);
    });
    grid.append(head);

    // 全天行：无时刻任务（含周期笔记里的待办）落在这一天，没有这一行它们只在月视图可见
    var allDayRow = el('div', 'mc-time-allday');
    allDayRow.append(el('div', 'mc-allday-gutter', T('全天', 'All day')));
    var allDayCells = el('div', 'mc-allday-cells');
    allDayCells.style.setProperty('--n', String(days.length));
    var allDayCount = 0;
    days.forEach(function (day) {
      var dkey = dateKey(day);
      var list = visibleEvents(dkey).filter(function (ev) { return ev.allDay; });
      if (list.length > 3) list = list.slice(0, 3);
      var acell = el('div', 'mc-allday-cell');
      acell.setAttribute('data-date', dkey);
      list.forEach(function (ev) { acell.append(makeEventNode(ev, true)); });
      allDayCount += list.length;
      acell.addEventListener('dragover', function (e) { e.preventDefault(); });
      acell.addEventListener('drop', function (e) {
        e.preventDefault();
        var id = e.dataTransfer.getData('text/plain');
        if (id) void reschedule(id, dkey, null);
      });
      acell.addEventListener('click', function (e) {
        if (e.target !== this) return;
        showCreateBar(host, dkey, null);
      });
      allDayCells.append(acell);
    });
    allDayRow.append(allDayCells);
    if (allDayCount) grid.append(allDayRow);

    // 周 / 日视图给一条工具行：周期笔记按钮不挤进表头，避免破坏七列对齐
    var tools = el('div', 'mc-view-tools');
    if (periodOn('week')) tools.append(periodToolBtn('week', days[0]));
    if (periodOn('month')) tools.append(periodToolBtn('month', days[0]));
    if (tools.childNodes.length) host.append(tools);
    // 先挂上表头再量高度：此刻容器里只有头部与工具行，剩下的就是时间轴的可用空间
    host.append(grid);
    var rowH = measureRowHeight(host, endHour - startHour, grid);
    grid.style.setProperty('--mc-row-h', rowH + 'px');
    var body = el('div', 'mc-time-body');
    var gutter = el('div', 'mc-time-gutter');
    // 刻度标签与小时行一一对应（每行标注起始时间），不再多出 endHour 标签撑高容器。
    for (var h = startHour; h < endHour; h++) gutter.append(el('div', 'mc-hour-label', pad(h) + ':00'));
    body.append(gutter);
    days.forEach(function (day) {
      var key = dateKey(day);
      var isWeekend = day.getDay() === 0 || day.getDay() === 6;
      var col = el('div', 'mc-time-col'
        + (isWeekend ? ' mc-weekend' : '')
        + (key === todayKey ? ' mc-time-col-today' : ''));
      col.style.height = ((endHour - startHour) * rowH) + 'px';
      col.setAttribute('data-date', key);
      var dragState = null;
      var suppressDblUntil = 0;
      var snap = settings.snapMinutes || 15;

      function minutesAt(clientY) {
        var rect = col.getBoundingClientRect();
        var y = clamp(clientY - rect.top, 0, (endHour - startHour) * rowH);
        return clamp(Math.round((startHour * 60 + y / rowH * 60) / snap) * snap, startHour * 60, endHour * 60);
      }
      function onDragMove(e) {
        if (!dragState) return;
        var cur = minutesAt(e.clientY);
        var lo = Math.min(dragState.start, cur);
        var hi = Math.max(dragState.start, cur);
        if (hi - lo < snap) hi = Math.min(endHour * 60, lo + snap);
        dragState.lo = lo;
        dragState.hi = hi;
        dragState.band.style.top = ((lo - startHour * 60) / 60 * rowH) + 'px';
        dragState.band.style.height = ((hi - lo) / 60 * rowH) + 'px';
        dragState.band.textContent = fmtMinutes(lo) + ' - ' + fmtMinutes(hi);
      }
      function onDragEnd() {
        document.removeEventListener('mousemove', onDragMove);
        document.removeEventListener('mouseup', onDragEnd);
        if (!dragState) return;
        var st = dragState;
        dragState = null;
        if (st.band && st.band.remove) st.band.remove();
        var lo = st.lo === undefined ? st.start : st.lo;
        var hi = st.hi === undefined ? Math.min(endHour * 60, st.start + snap) : st.hi;
        if (hi - lo >= 15) {
          suppressDblUntil = Date.now() + 400;
          showCreateBar(host, st.key, lo, hi);
        }
      }
      // 鼠标拖拽圈选时间段：起止分钟吸附到 snapMinutes，松手后带起止时间创建。
      col.addEventListener('mousedown', function (e) {
        if (e.button !== 0) return;
        var rowEl = e.target && e.target.closest ? e.target.closest('.mc-hour-row') : null;
        if (!rowEl) return;
        var start = minutesAt(e.clientY);
        if (start >= endHour * 60) start = endHour * 60 - snap;
        var band = el('div', 'mc-drag-selection');
        band.style.top = ((start - startHour * 60) / 60 * rowH) + 'px';
        band.style.height = (snap / 60 * rowH) + 'px';
        band.textContent = fmtMinutes(start);
        col.appendChild(band);
        dragState = { key: key, start: start, lo: start, hi: Math.min(endHour * 60, start + snap), band: band };
        document.addEventListener('mousemove', onDragMove);
        document.addEventListener('mouseup', onDragEnd);
        e.preventDefault();
      });

      for (var hh = startHour; hh < endHour; hh++) {
        var row = el('div', 'mc-hour-row');
        row.style.height = rowH + 'px';
        row.setAttribute('data-hour', hh);
        row.addEventListener('dblclick', function (e) {
          if (Date.now() < suppressDblUntil) return;
          showCreateBar(host, key, clamp(minutesAt(e.clientY), startHour * 60, endHour * 60 - 15));
        });
        row.addEventListener('dragover', function (e) { e.preventDefault(); });
        row.addEventListener('drop', function (e) {
          e.preventDefault();
          var mins = minutesAt(e.clientY);
          var id = e.dataTransfer.getData('text/plain');
          if (id) void reschedule(id, key, clamp(mins, startHour * 60, endHour * 60 - 15));
        });
        col.append(row);
      }
      var events = visibleEvents(key).filter(function (ev) { return !ev.allDay && ev.start; });
      // 轨道容器让出左右 gutter 与时间刻度宽度，块在其中按 lane 百分比分栏。
      var track = el('div', 'mc-lane-track');
      track.style.height = ((endHour - startHour) * rowH) + 'px';
      var trackWidth = Math.max(60, colWidth - 16);
      layoutLanes(events, startHour, endHour, rowH).forEach(function (geo) {
        var g = laneGeometry(geo, trackWidth);
        g.top = geo.top;
        // 上下各留 3px 缝：块之间与块边缘都能点到空白，鼠标不用挤在 1px 上
        g.height = Math.max(16, geo.height - 3);
        g.pxPerMin = rowH / 60;
        g.startHour = startHour;
        g.endHour = endHour;
        track.append(makeBlockNode(geo.ev, g));
      });
      col.append(track);
      if (dateKey(new Date()) === key) {
        var now = new Date();
        var nm = minutesOf(now);
        if (nm >= startHour * 60 && nm <= endHour * 60) {
          var line = el('div', 'mc-now-line');
          line.style.top = ((nm - startHour * 60) / 60 * rowH) + 'px';
          col.append(line);
        }
      }
      body.append(col);
    });
    grid.append(body);
    // 表头阶段已挂到容器，这里只补一次（避免把网格挪到创建栏之后）
    if (!grid.isConnected) host.append(grid);
  }

  function renderAgenda(host, range, asList) {
    var box = el('div', asList ? 'mc-list' : 'mc-agenda');
    var d = new Date(range[0].getTime());
    while (d <= range[1]) {
      var key = dateKey(d);
      var events = visibleEvents(key);
      if (asList) {
        // 列表：扁平连续清单，日期作为行内前缀；不按天分组，也不为空日期占位。
        events.forEach(function (ev) {
          var line = el('div', 'mc-list-row');
          var dateLabel = mdNumeric(d) + ' ' + weekdayLabel(d.getDay());
          line.append(el('span', 'mc-list-date', dateLabel));
          var node = makeEventNode(ev, false, true);
          node.classList.add('mc-list-event');
          line.append(node);
          box.append(line);
        });
      } else {
        // 议程：按天分组，保留农历/节日与空日程提示，适合查看某天安排。
        var section = el('div', 'mc-agenda-day');
        var head = el('div', 'mc-agenda-head', mdTitle(d) + ' · ' + weekdayLabel(d.getDay()));
        if (settings.showLunar) head.append(el('span', 'mc-lunar', ' ' + lunarLabel(d)));
        section.append(head);
        if (!events.length) section.append(el('div', 'mc-empty', T('无日程', 'No events')));
        events.forEach(function (ev) {
          var row = makeEventNode(ev, false, true);
          section.append(row);
        });
        box.append(section);
      }
      d = addDays(d, 1);
    }
    if (asList && !box.children.length) box.append(el('div', 'mc-empty', T('范围内暂无日程', 'Nothing scheduled in this range')));
    host.append(box);
  }

  function renderGantt(host, range) {
    var box = el('div', 'mc-gantt');
    var head = el('div', 'mc-gantt-head');
    head.append(el('div', 'mc-gantt-label', T('任务', 'Task')));
    var days = [];
    for (var d = new Date(range[0].getTime()); d <= range[1]; d = addDays(d, 1)) {
      days.push(new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12));
    }
    days.forEach(function (day) { head.append(el('div', 'mc-gantt-day', String(day.getDate()))); });
    box.append(head);
    var rows = [];
    store.all.forEach(function (ev) {
      if (!ev.date || !ev.end) return;
      // 时段任务用真实开始时刻；全天任务才回退到当天 12:00 锚点。
      // 否则当天 09:00-11:00 的 end 会早于 12:00 锚点而被误判为无效。
      var s = ev.start ? new Date(ev.start.getTime()) : fromKey(ev.date);
      var e = ev.end;
      if (e <= s) return;
      rows.push({ ev: ev, s: s, e: e });
    });
    if (!rows.length) box.append(el('div', 'mc-empty', T('暂无跨天任务', 'No multi-day tasks')));
    rows.forEach(function (row) {
      var line = el('div', 'mc-gantt-row');
      line.append(el('div', 'mc-gantt-label', row.ev.title));
      var track = el('div', 'mc-gantt-track');
      var startIdx = Math.max(0, Math.round((row.s - days[0]) / 86400000));
      var span = Math.max(1, Math.min(days.length - startIdx, Math.ceil((row.e - row.s) / 86400000)));
      var bar = el('div', 'mc-gantt-bar', row.ev.title);
      decorateColor(bar, row.ev);
      bar.style.marginLeft = (startIdx * 34) + 'px';
      bar.style.width = Math.max(34, span * 34 - 4) + 'px';
      bar.addEventListener('click', function () { void openEvent(row.ev); });
      track.append(bar);
      line.append(track);
      box.append(line);
    });
    host.append(box);
  }

  // 重绘会丢掉滚动位置，新建/拖拽后应当停在原处，除非用户显式要求“定位到新任务”
  function captureScroll() {
    var list = [];
    try {
      var n = calState.container;
      while (n && n !== document.body) {
        if (n.scrollHeight > n.clientHeight + 2) list.push([n, n.scrollTop]);
        n = n.parentElement;
      }
      var sc = document.scrollingElement;
      if (sc) list.push([sc, sc.scrollTop]);
    } catch (_) { /* noop */ }
    return list;
  }

  function restoreScroll(list) {
    (list || []).forEach(function (item) {
      try { item[0].scrollTop = item[1]; } catch (_) { /* noop */ }
    });
  }

  function focusPendingEvent(host) {
    var p = calState.pendingFocus;
    if (!p || !host) return;
    var day = host.querySelector('[data-date="' + p.key + '"]');
    if (!day) return;
    var target = null;
    var opts = day.querySelectorAll('.mc-block, .mc-event');
    for (var i = 0; i < opts.length; i++) {
      if (String(opts[i].textContent).indexOf(p.title) >= 0) { target = opts[i]; break; }
    }
    if (!target) target = day;
    try { if (target.scrollIntoView) target.scrollIntoView({ block: 'center', inline: 'nearest' }); } catch (_) { /* noop */ }
    if (target.classList) {
      target.classList.add('mc-flash');
      setTimeout(function () { try { target.classList.remove('mc-flash'); } catch (_) { /* noop */ } }, 1500);
    }
  }

  // 窄容器：角标、勾选框、时间文字都让位给标题，否则 460px 下每格只能看到一两个字
  function applyNarrowClass(host) {
    if (!host) return;
    var w = 0;
    try { w = host.clientWidth || 0; } catch (_) { w = 0; }
    if (!w) return;
    if (w < 620) host.classList.add('mc-narrow');
    else host.classList.remove('mc-narrow');
  }

  function drawCalendar() {
    var host = calState.container;
    if (!host) return;
    applyNarrowClass(host);
    closeAllPopovers();
    var keepScroll = captureScroll();
    host.replaceChildren();
    applySurface(host);
    renderHeader(host);
    var range = rangeForView();
    if (calState.view === 'month') renderMonth(host, range);
    else if (calState.view === 'agenda') renderAgenda(host, range, false);
    else if (calState.view === 'list') renderAgenda(host, range, true);
    else if (calState.view === 'gantt') renderGantt(host, range);
    else if (calState.view === 'board') renderBoardView(host, range);
    else renderTimeGrid(host, range);
    boardChromeSync(host);
    tnDecorate(host);
    if (calState.scrollToToday) {
      calState.scrollToToday = false;
      try {
        var target = host.querySelector('.mc-today');
        if (target && target.scrollIntoView) target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      } catch (_) { /* noop */ }
      calState.pendingFocus = null;
    } else if (calState.pendingFocus && settings.scrollAfterCreate) {
      focusPendingEvent(host);
      calState.pendingFocus = null;
    } else {
      calState.pendingFocus = null;
      restoreScroll(keepScroll);
    }
  }

  calendarApi = {
    refresh: function () {
      var run = async function () {
        var range = rangeForView();
        if (calState.view === 'board') recalcIndex();
        else {
          await ensureRange(range[0], range[1]);
          await ensurePeriods(range[0], range[1]);
          recalcIndex(range[0], range[1]);
        }
        drawCalendar();
      };
      refreshQueue = (refreshQueue || Promise.resolve()).then(run, run);
      return refreshQueue;
    }
  };

  // ---------------------------------------------------------------------------
  // Day Planner panel
  // ---------------------------------------------------------------------------
  function openNestedEditor(ev) {
    var box = el('div', 'mc-nested-editor');
    box.append(el('div', 'mc-nested-title', T('嵌套项：', 'Subtasks: ') + ev.title));
    var ta = el('textarea', 'mc-textarea');
    ta.rows = 8;
    ta.value = (ev.children || []).join('\n');
    box.append(ta);
    var handle = null;
    var actions = el('div', 'mc-actions');
    actions.append(btn(T('保存', 'Save'), '', function () {
      void saveNested(ev.id, ta.value.split('\n')).then(function () { if (handle && handle.hide) handle.hide(); });
    }), btn(T('取消', 'Cancel'), '', function () { if (handle && handle.hide) handle.hide(); }));
    box.append(actions);
    if (ctxRef.ui && ctxRef.ui.floating) handle = ctxRef.ui.floating({ render: function () { return box; } });
    else ctxRef.ui.notice(T('当前宿主不支持浮动编辑器', 'This host does not support floating editors'), { kind: 'error' });
  }

  function drawTimeline(host) {
    if (!host) return;
    if (settings.panelWorkbench !== false) { renderWorkbench(host); return; }
    host.replaceChildren();
    applySurface(host);
    var dayKey = dateKey(panelState.date);
    var head = el('div', 'mc-panel-head');
    head.append(
      btn('◀', T('前一天', 'Previous day'), function () { panelState.date = addDays(panelState.date, -1); void ensureRange(panelState.date, panelState.date).then(function () { drawTimeline(host); }); }),
      el('span', 'mc-panel-title', dayKey + ' · ' + weekdayLabel(panelState.date.getDay())),
      btn('▶', T('后一天', 'Next day'), function () { panelState.date = addDays(panelState.date, 1); void ensureRange(panelState.date, panelState.date).then(function () { drawTimeline(host); }); }),
      btn(T('今天', 'Today'), '', function () { panelState.date = new Date(); void ensureRange(panelState.date, panelState.date).then(function () { drawTimeline(host); }); })
    );
    host.append(head);
    host.append(el('div', 'mc-lunar mc-panel-lunar', settings.showLunar ? lunarLabel(panelState.date) : ''));

    var events = visibleEvents(dayKey);
    var allDay = el('div', 'mc-allday');
    allDay.append(el('span', 'mc-allday-label', T('全天', 'All day')));
    events.filter(function (e) { return e.allDay; }).forEach(function (ev) { allDay.append(makeEventNode(ev, true)); });
    host.append(allDay);

    var startHour = clamp(settings.dayStartHour || 7, 0, 22);
    var endHour = clamp(settings.dayEndHour || 22, startHour + 1, 24);
    var rowH = 44;
    var timeline = el('div', 'mc-timeline');
    timeline.style.height = ((endHour - startHour) * rowH) + 'px';
    var timed = events.filter(function (e) { return !e.allDay && e.start; });
    for (var h = startHour; h < endHour; h++) {
      var row = el('div', 'mc-tl-row');
      row.style.height = rowH + 'px';
      row.append(el('span', 'mc-tl-hour', pad(h) + ':00'));
      row.addEventListener('dragover', function (e) { e.preventDefault(); });
      row.addEventListener('drop', function (e) {
        e.preventDefault();
        var rect = timeline.getBoundingClientRect();
        var snap = settings.snapMinutes || 15;
        var mins = Math.round((startHour * 60 + (e.clientY - rect.top) / rowH * 60) / snap) * snap;
        var id = e.dataTransfer.getData('text/plain');
        if (id) void reschedule(id, dayKey, clamp(mins, startHour * 60, endHour * 60 - 15));
      });
      timeline.append(row);
    }
    var panelTrack = el('div', 'mc-lane-track mc-lane-track-panel');
    panelTrack.style.height = ((endHour - startHour) * rowH) + 'px';
    var panelTrackWidth = Math.max(60, hostWidthForPanel(host) - 58);
    layoutLanes(timed, startHour, endHour, rowH).forEach(function (geo) {
      var g = laneGeometry(geo, panelTrackWidth, 56);
      g.top = geo.top;
      g.height = Math.max(16, geo.height - 3);
      g.pxPerMin = rowH / 60;
      g.startHour = startHour;
      g.endHour = endHour;
      var node = makeBlockNode(geo.ev, g);
      (geo.ev.children || []).slice(0, 3).forEach(function (c) { node.append(el('div', 'mc-child', c.replace(/^\s*[-*+]\s*/, ''))); });
      var more = btn('⋯', T('编辑嵌套项', 'Edit subtasks'), function (e) { e.stopPropagation(); openNestedEditor(geo.ev); });
      more.className = 'mc-nested-btn';
      node.append(more);
      panelTrack.append(node);
    });
    timeline.append(panelTrack);
    if (dateKey(new Date()) === dayKey) {
      var now = minutesOf(new Date());
      if (now >= startHour * 60 && now <= endHour * 60) {
        var line = el('div', 'mc-now-line');
        line.style.top = ((now - startHour * 60) / 60 * rowH) + 'px';
        timeline.append(line);
      }
    }
    host.append(timeline);

    var backlog = el('div', 'mc-backlog');
    backlog.append(el('div', 'mc-backlog-title', T('Backlog · 未排期 ', 'Backlog · Unscheduled ') + store.backlog.length));
    store.backlog.slice(0, 30).forEach(function (ev) {
      var item = el('div', 'mc-backlog-item', ev.title);
      item.draggable = ev.writable;
      item.setAttribute('data-event-id', ev.id);
      item.addEventListener('dragstart', function (e) { e.dataTransfer.setData('text/plain', ev.id); });
      item.addEventListener('click', function () { void openEvent(ev); });
      backlog.append(item);
    });
    host.append(backlog);
  }

  panelApi = {
    refresh: function () { if (panelState.el && panelState.el.isConnected) drawTimeline(panelState.el); }
  };

  // ---------------------------------------------------------------------------
  // CSS
  // ---------------------------------------------------------------------------
  var CSS = `
.mc-root{
  --mc-radius:10px;
  --mc-line:rgba(127,127,127,.20);
  --mc-line-strong:rgba(127,127,127,.34);
  --mc-soft:rgba(127,127,127,.09);
  --mc-hover:rgba(127,127,127,.16);
  font:inherit;
  font-size:var(--mc-font-size,var(--write-font-size,16px));
  color:var(--text-color,inherit);
  /* 视图容器必须撑满：高度交给 flex 分配，避免月历/时间轴下方留大片空白 */
  display:flex;flex-direction:column;
  height:100%;min-height:0;position:relative;box-sizing:border-box;
  padding:0 8px 8px;
  -webkit-font-smoothing:antialiased;
}
.mc-root>.mc-head,.mc-root>.mc-toolbar{flex:none;}
.mc-root *{box-sizing:border-box;}
.mc-root ::-webkit-scrollbar{width:9px;height:9px;}
.mc-root ::-webkit-scrollbar-thumb{background:rgba(127,127,127,.34);border-radius:999px;}
.mc-root ::-webkit-scrollbar-track{background:transparent;}

/* toolbar & header */
/* 工具栏由宿主渲染在 chrome 里，不在 .mc-root 内：选择器必须带 .mc-toolbar，
   否则会吃到宿主自己那套大号按钮样式（文字被挤成竖排两行）。
   变量也要在这里补一份——出了 .mc-root 就取不到 --mc-line-strong，边框会直接失效。 */
.mc-toolbar{
  --mc-line:rgba(127,127,127,.20);
  --mc-line-strong:rgba(127,127,127,.34);
  --mc-soft:rgba(127,127,127,.09);
  --mc-hover:rgba(127,127,127,.16);
  display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:6px 0 10px;
  font-size:var(--mc-font-size,var(--write-font-size,16px));
}
.mc-root .toolbar-button,.mc-toolbar .toolbar-button,.mc-color-menu .toolbar-button{
  flex:0 0 auto;white-space:nowrap;
  font:inherit;font-size:.86em;line-height:1.2;min-height:26px;padding:3px 10px;
  border:1px solid var(--mc-line-strong);border-radius:8px;background:transparent;
  color:var(--text-color,inherit);cursor:pointer;
  transition:background .14s ease,border-color .14s ease,transform .14s ease;
}
.mc-root .toolbar-button:hover,.mc-toolbar .toolbar-button:hover,.mc-color-menu .toolbar-button:hover{background:var(--mc-hover);border-color:var(--primary-color,var(--mc-line-strong));}
.mc-root .toolbar-button:active,.mc-toolbar .toolbar-button:active,.mc-color-menu .toolbar-button:active{transform:translateY(1px);}
.mc-toolbar .mc-view-select{flex:0 0 auto;max-width:10em;font-size:.86em;min-height:26px;padding:2px 6px;}
/* 关闭按钮：视图头右上角，方形图标钮，悬停才提高不透明度 */
.mc-close-btn{
  flex:none;width:28px;height:28px;padding:0;display:inline-flex;align-items:center;justify-content:center;
  font-size:.86em;line-height:1;opacity:.5;transition:opacity .12s ease,background .12s ease;
}
.mc-close-btn:hover{opacity:1;}
/* 纯图标按钮：创建 / 取消不再占用文字宽度 */
.mc-root .mc-icon-btn,.mc-toolbar .mc-icon-btn{display:inline-flex;align-items:center;justify-content:center;padding:4px 9px;flex:none;}
.mc-root .mc-icon-btn svg,.mc-toolbar .mc-icon-btn svg{display:block;pointer-events:none;}
.mc-root .mc-icon-btn.mc-primary{
  background:var(--primary-color,#60a5fa);border-color:var(--primary-color,#60a5fa);color:#fff;
}
.mc-root .mc-icon-btn.mc-primary:hover{background:var(--primary-color,#60a5fa);filter:brightness(1.08);}
.mc-view-select{
  font:inherit;font-size:.86em;min-height:28px;padding:3px 8px;cursor:pointer;
  border:1px solid var(--mc-line-strong);border-radius:8px;
  background:transparent;color:var(--text-color,inherit);
}
.mc-head{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;margin:0 0 10px;position:relative;}
.mc-head-right{display:flex;align-items:center;gap:8px;flex:none;margin-left:auto;}
.mc-sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0;}
.mc-title{font-weight:650;font-size:1.16em;letter-spacing:.2px;}
.mc-filters{display:flex;flex-wrap:wrap;gap:6px;font-size:.78em;}
.mc-filter{
  display:inline-flex;gap:4px;align-items:center;cursor:pointer;
  padding:3px 9px;border-radius:999px;border:1px solid var(--mc-line);background:var(--mc-soft);
  transition:background .14s ease;
}
.mc-filter:hover{background:var(--mc-hover);}

/* month grid */
.mc-month{
  display:grid;grid-template-columns:repeat(7,minmax(0,1fr));
  /* 六行均分剩余高度；min-height 兜住窗口很矮的情况，防止格子被压扁到不可用 */
  grid-template-rows:auto repeat(6,minmax(0,1fr));
  flex:1 1 auto;min-height:396px;
  gap:1px;background:var(--mc-line-strong);
  border:1px solid var(--mc-line-strong);border-radius:var(--mc-radius);overflow:hidden;
}
.mc-dow{padding:7px 4px;text-align:center;font-weight:600;font-size:.8em;letter-spacing:.5px;opacity:.7;background:var(--mc-surface,transparent);}
.mc-cell{position:relative;min-height:0;padding:6px 6px 5px;overflow:hidden;background:var(--mc-surface,#fff);cursor:pointer;transition:background .12s ease;}
.mc-cell:hover{background:linear-gradient(var(--mc-hover),var(--mc-hover)),var(--mc-surface,#fff);}
/* 月历网格靠父级背景画线，格子一旦透明就会露出灰底 —— 底色必须不透明，只叠极淡色相 */
.mc-dow.mc-weekend{opacity:.42;}
.mc-cell.mc-weekend:not(:hover){background:linear-gradient(rgba(127,127,127,.028),rgba(127,127,127,.028)),var(--mc-surface,#fff);}
.mc-cell.mc-out:not(:hover){background:var(--mc-surface,#fff);}
.mc-cell.mc-out .mc-daynum,.mc-cell.mc-out .mc-lunar{opacity:.36;}
.mc-cell.mc-out .mc-festival{opacity:.5;}
.mc-cell.mc-out .mc-event{opacity:.72;}
.mc-cell.mc-today{background:linear-gradient(rgba(96,165,250,.11),rgba(96,165,250,.11)),var(--mc-surface,#fff);box-shadow:inset 0 0 0 2px rgba(96,165,250,.55);}
.mc-cell-top{display:flex;gap:5px;justify-content:space-between;align-items:center;font-size:.85em;}
.mc-daynum{font-weight:600;font-variant-numeric:tabular-nums;flex:none;}
/* 行内农历：跟在日期后面，超长省略，不与任务条抢高度 */
.mc-lunar-inline{
  flex:1 1 auto;min-width:0;text-align:left;font-size:.88em;line-height:1.2;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
}
.mc-today .mc-daynum{
  display:inline-flex;align-items:center;justify-content:center;min-width:22px;height:22px;padding:0 6px;
  border-radius:999px;background:var(--primary-color,#60a5fa);color:#fff;font-weight:700;
}
/* 周数独占最左一列：整行一个数字 */
.mc-month.mc-with-weeknum{grid-template-columns:auto repeat(7,minmax(0,1fr));}
.mc-weeknum-head{
  padding:7px 5px;text-align:center;font-weight:600;font-size:.74em;letter-spacing:.3px;
  opacity:.5;white-space:nowrap;background:var(--mc-surface,transparent);
}
.mc-weeknum-cell{
  display:flex;align-items:flex-start;justify-content:center;
  padding:7px 5px;min-width:26px;background:var(--mc-surface,#fff);
  font-size:.74em;font-variant-numeric:tabular-nums;opacity:.5;cursor:pointer;
  transition:background .12s ease,color .12s ease,opacity .12s ease;
}
.mc-weeknum-cell:hover{opacity:1;color:var(--primary-color,inherit);background:var(--mc-hover);}
.mc-lunar{font-size:.75em;opacity:.66;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
/* 窄格放不下「十一月廿九」：整条隐藏，避免只剩「十一月…」看不出是哪天 */
.mc-narrow .mc-lunar-inline{display:none;}
.mc-festival{font-size:.75em;color:var(--primary-color,inherit);font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.mc-more{
  font-size:.72em;opacity:.72;margin-top:3px;padding:0 5px;border-radius:5px;
  display:inline-block;cursor:pointer;font-variant-numeric:tabular-nums;line-height:1.5;
  transition:background .12s ease,color .12s ease;
}
.mc-more::after{content:' ▾';opacity:.6;}
.mc-more:hover{opacity:1;background:var(--mc-hover);color:var(--primary-color,inherit);}
/* 当天全部任务浮层：挂在视图容器内（绝对定位），重绘时随容器一起清掉 */
.mc-more-pop{
  position:absolute;z-index:30;min-width:190px;max-width:300px;max-height:56vh;overflow:auto;
  padding:8px;border-radius:10px;border:1px solid var(--mc-line-strong);
  background:var(--mc-surface,#fff);color:var(--text-color,inherit);
  box-shadow:0 12px 30px rgba(0,0,0,.18);
}
.mc-more-pop-head{font-size:.72em;opacity:.6;margin:0 0 6px 2px;font-variant-numeric:tabular-nums;}
.mc-more-pop .mc-event{margin-top:3px;white-space:normal;}

/* event chips (month / agenda / list / all-day) */
.mc-event{
  display:flex;gap:4px;align-items:center;margin-top:3px;padding:1px 6px 1px 7px;border-radius:6px;
  font-size:.78em;line-height:1.4;cursor:pointer;overflow:hidden;white-space:nowrap;
  background:rgba(var(--mc-rgb,127,127,127),.18);
  box-shadow:inset 3px 0 0 rgba(var(--mc-rgb,127,127,127),.9);
  transition:background .14s ease;
}
.mc-event:hover{background:rgba(var(--mc-rgb,127,127,127),.32);}
.mc-event-check{
  position:relative;flex:none;width:13px;height:13px;border-radius:3px;cursor:pointer;
  border:1.5px solid rgba(var(--mc-rgb,127,127,127),.75);
  display:inline-flex;align-items:center;justify-content:center;
  font-size:8px;line-height:1;color:#fff;
}
.mc-event-check::after{content:'';position:absolute;inset:-3px;}
.mc-event-check:hover{background:rgba(var(--mc-rgb,127,127,127),.3);}
.mc-done .mc-event-check{background:rgba(var(--mc-rgb,127,127,127),.9);}
.mc-event-dot{flex:none;width:6px;height:6px;border-radius:50%;background:rgba(var(--mc-rgb,127,127,127),.95);}
.mc-event-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;font-weight:500;}
.mc-event-time{flex:none;margin-left:4px;opacity:.62;font-size:.88em;font-variant-numeric:tabular-nums;}
.mc-done .mc-event-title{text-decoration:line-through;opacity:.6;}
.mc-virtual{opacity:.6;}
.mc-src-festival{background:transparent;box-shadow:none;color:var(--primary-color,inherit);font-weight:600;padding-left:0;overflow:hidden;}
.mc-src-festival .mc-event-dot{background:var(--primary-color,#60a5fa);}

/* create bar & inputs */
.mc-create-bar{
  display:flex;flex-wrap:wrap;gap:6px;align-items:center;
  /* 浮在视图底部而不是插进流里：插入文档流会把日历顶下去，
     用户刚点的格子会在鼠标下移走，连点判定和视觉都跟着乱 */
  position:absolute;left:10px;right:10px;bottom:8px;z-index:25;margin:0;
  padding:8px;border-radius:10px;
  border:1px solid var(--mc-line-strong);background:var(--mc-surface,#fff);
  box-shadow:0 12px 32px rgba(0,0,0,.22);
}
.mc-input{
  font:inherit;font-size:.86em;flex:1;min-width:90px;padding:5px 8px;
  border:1px solid var(--mc-line-strong);border-radius:8px;
  background:var(--mc-surface,transparent);color:var(--text-color,inherit);
  outline:none;transition:border-color .14s ease,box-shadow .14s ease;
}
.mc-input:focus{border-color:var(--primary-color,#60a5fa);box-shadow:0 0 0 3px rgba(96,165,250,.18);}
.mc-time-input{flex:0 0 100px;}

/* time grid */
/* 行高由 JS 按可用高度算出并写进 --mc-row-h，尽量不出现纵向滚动条 */
.mc-time-grid{background:var(--mc-surface,transparent);display:flex;flex-direction:column;flex:1 1 auto;min-height:0;}
.mc-time-head{
  display:flex;position:sticky;top:0;z-index:5;
  background:var(--mc-surface,transparent);border-bottom:1px solid var(--mc-line-strong);
  font-size:.82em;
}
.mc-time-gutter{flex:0 0 56px;}
.mc-time-dayhead{flex:1;min-width:0;text-align:center;padding:6px 2px 5px;border-left:1px solid var(--mc-line);}
.mc-time-dayhead-name{font-weight:600;}
.mc-time-dayhead-today .mc-time-dayhead-name{color:var(--primary-color,#60a5fa);}
.mc-time-dayhead-today{box-shadow:inset 0 -2px 0 var(--primary-color,#60a5fa);}
/* 周末仅在时间网格里给极淡底色，月历表头靠文字淡化区分 */
.mc-time-col.mc-weekend{background-color:rgba(127,127,127,.022);}
.mc-time-dayhead.mc-weekend .mc-time-dayhead-name{opacity:.66;}
.mc-time-body{display:flex;position:relative;overflow:visible;flex:1 1 auto;min-height:0;}
.mc-time-allday{display:flex;flex:none;border-bottom:1px solid var(--mc-line-strong);background:var(--mc-surface,transparent);}
.mc-allday-gutter{flex:0 0 56px;padding:4px 8px 0 0;text-align:right;font-size:.7em;opacity:.5;}
.mc-allday-cells{flex:1;min-width:0;display:grid;grid-template-columns:repeat(var(--n,7),minmax(0,1fr));gap:1px;background:var(--mc-line);}
.mc-allday-cell{min-height:24px;max-height:72px;overflow:hidden;padding:2px 3px 3px;background:var(--mc-surface,#fff);cursor:pointer;}
.mc-allday-cell:hover{background:linear-gradient(var(--mc-hover),var(--mc-hover)),var(--mc-surface,#fff);}
.mc-allday-cell .mc-event{margin-top:2px;}
.mc-hour-label{height:var(--mc-row-h,46px);display:flex;align-items:flex-start;justify-content:flex-end;padding-right:8px;font-size:.72em;opacity:.5;font-variant-numeric:tabular-nums;}
.mc-time-col{
  flex:1;min-width:0;position:relative;border-left:1px solid var(--mc-line);
  background-image:linear-gradient(to bottom,var(--mc-line) 1px,transparent 1px);
  background-size:100% var(--mc-row-h,46px);
}
.mc-time-col-today{background-color:rgba(96,165,250,.05);}
.mc-hour-row{height:var(--mc-row-h,46px);}
/* 轨道左右各让出可点击空白：块贴边会让人点不到空白格，无法新建 */
.mc-lane-track{position:absolute;left:4px;right:12px;top:0;pointer-events:none;}
.mc-lane-track .mc-block{pointer-events:auto;}
.mc-lane-track-panel{left:46px;right:12px;}
.mc-drag-selection{
  position:absolute;left:3px;right:3px;z-index:3;pointer-events:none;
  border:1px dashed var(--primary-color,#60a5fa);border-radius:6px;
  background:rgba(96,165,250,.20);color:var(--text-color,inherit);
  font-size:.7em;padding:1px 5px;overflow:hidden;white-space:nowrap;
}

/* event blocks: one solid block, no hour lines showing through */
.mc-block{
  position:absolute;z-index:2;display:flex;flex-direction:column;gap:2px;overflow:hidden;
  padding:4px 7px 4px 10px;cursor:pointer;border-radius:7px;
  background-color:var(--mc-surface,#fff);
  background-image:linear-gradient(rgba(var(--mc-rgb,96,165,250),var(--mc-alpha,.22)),rgba(var(--mc-rgb,96,165,250),var(--mc-alpha,.22)));
  border:1px solid rgba(var(--mc-rgb,96,165,250),.30);
  box-shadow:0 1px 2px rgba(0,0,0,.07);
  transition:box-shadow .15s ease,transform .15s ease;
}
.mc-block::before{content:'';position:absolute;left:0;top:0;bottom:0;width:4px;background:rgba(var(--mc-rgb,96,165,250),.92);}
.mc-block:hover{box-shadow:0 6px 16px rgba(0,0,0,.16);transform:translateY(-1px);z-index:7;}
.mc-block.mc-virtual{border-style:dashed;}
/* 上下边界拖拽手柄：默认透明，悬停块时显形 */
.mc-block-resize{position:absolute;left:0;right:0;height:7px;z-index:4;cursor:ns-resize;}
.mc-block-resize::after{
  content:'';position:absolute;left:50%;transform:translateX(-50%);
  width:26px;height:3px;border-radius:2px;background:rgba(var(--mc-rgb,96,165,250),.55);
  opacity:0;transition:opacity .12s ease;
}
.mc-resize-top{top:0;}
.mc-resize-bottom{bottom:0;}
.mc-block:hover .mc-block-resize::after{opacity:.9;}
.mc-block.mc-resizing{box-shadow:0 8px 20px rgba(0,0,0,.20);z-index:8;}
@keyframes mc-flash{0%,100%{box-shadow:0 0 0 0 rgba(96,165,250,0);}30%{box-shadow:0 0 0 3px rgba(96,165,250,.55);}}
.mc-flash{animation:mc-flash 1.2s ease-out 1;}
.mc-block.mc-resizing .mc-block-resize::after{opacity:1;background:var(--primary-color,#60a5fa);}
.mc-resize-tip{
  position:absolute;left:50%;transform:translateX(-50%);top:1px;z-index:9;pointer-events:none;
  padding:0 5px;border-radius:4px;font-size:.62em;line-height:1.6;white-space:nowrap;
  background:var(--primary-color,#60a5fa);color:#fff;
}
.mc-block.mc-done{opacity:.62;}
.mc-block.mc-block-tiny{flex-direction:row;align-items:center;gap:5px;padding:0 5px 0 8px;}
.mc-block-tiny .mc-block-head{font-size:.74em;font-weight:600;flex:1;min-width:0;line-height:1.15;}
.mc-block-tiny .mc-block-title{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.mc-block-tiny .mc-block-time{display:block;flex:none;font-size:.66em;opacity:.65;}
.mc-block-tiny .mc-block-sub{display:none;}
.mc-block-tiny .mc-block-check{width:12px;height:12px;margin-top:0;border-radius:3px;font-size:9px;}
.mc-block.mc-block-narrow{padding:3px 4px 3px 8px;gap:1px;}
.mc-block-narrow .mc-block-head{font-size:.76em;gap:4px;}
.mc-block-narrow .mc-block-title{-webkit-line-clamp:3;}
.mc-block-narrow .mc-block-time{font-size:.66em;}
.mc-block-narrow .mc-block-check{width:12px;height:12px;border-radius:3px;font-size:9px;}
/* 又矮又窄时优先保住标题，时间交给悬停提示 */
.mc-block-tiny.mc-block-narrow .mc-block-time{display:none;}
.mc-block.mc-block-compact{padding:2px 6px 2px 9px;gap:1px;}
.mc-block-compact .mc-block-title{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.mc-block-compact .mc-block-time{font-size:.68em;}
.mc-block-compact .mc-block-sub{display:none;}
.mc-block-head{display:flex;gap:5px;align-items:flex-start;min-width:0;font-size:.8em;font-weight:600;line-height:1.25;}
.mc-block-title{overflow:hidden;display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;word-break:break-word;}
.mc-block-time{font-size:.72em;opacity:.66;font-variant-numeric:tabular-nums;letter-spacing:.2px;}
.mc-block-sub{font-size:.68em;opacity:.58;}
.mc-block-check{
  flex:none;width:14px;height:14px;margin-top:1px;border-radius:4px;
  border:1.5px solid rgba(var(--mc-rgb,96,165,250),.7);
  display:inline-flex;align-items:center;justify-content:center;
  font-size:10px;line-height:1;color:#fff;cursor:pointer;
  transition:background .12s ease,transform .1s ease;
}
.mc-block-check::after{content:'';position:absolute;inset:-3px;}
.mc-block-check:hover{background:rgba(var(--mc-rgb,96,165,250),.28);}
.mc-block.mc-done .mc-block-check{background:rgba(var(--mc-rgb,96,165,250),.9);}
.mc-block.mc-done .mc-block-title{text-decoration:line-through;}

/* color picker */
.mc-color-menu{
  position:fixed;z-index:2147483000;min-width:204px;padding:9px;border-radius:12px;
  background:var(--mc-surface,#fff);border:1px solid var(--mc-line-strong);
  box-shadow:0 16px 40px rgba(0,0,0,.24);color:var(--text-color,inherit);font-size:12px;
}
.mc-color-menu-title{font-weight:650;margin-bottom:8px;max-width:190px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;opacity:.9;}
.mc-swatches{display:grid;grid-template-columns:repeat(8,1fr);gap:6px;}
.mc-swatch{
  width:18px;height:18px;padding:0;border-radius:50%;cursor:pointer;
  border:2px solid transparent;background:rgb(var(--mc-rgb,127,127,127));
  transition:transform .12s ease;
}
.mc-swatch:hover{transform:scale(1.16);}
.mc-swatch.mc-swatch-on{border-color:var(--text-color,#666);}
.mc-swatch.mc-swatch-auto{outline:1px dashed rgba(127,127,127,.65);outline-offset:2px;}
.mc-color-reset{margin-top:9px;width:100%;display:block;}
.mc-menu-actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:9px;padding-top:9px;border-top:1px solid var(--mc-line);}
.mc-menu-actions .toolbar-button{flex:1 1 auto;min-width:78px;text-align:center;}
.mc-color-menu .mc-danger,
.mc-color-menu .mc-danger:hover{
  border-color:#ef4444;color:#ef4444;background:rgba(239,68,68,.12);font-weight:600;
}

/* now line */
.mc-now-line{position:absolute;left:0;right:0;height:2px;z-index:1;border-radius:2px;background:var(--error-color,#f43f5e);}
.mc-now-line::before{content:'';position:absolute;left:-4px;top:-3px;width:8px;height:8px;border-radius:50%;background:var(--error-color,#f43f5e);}

/* agenda & list */
.mc-agenda{display:flex;flex-direction:column;gap:10px;}
.mc-agenda-day{border:1px solid var(--mc-line);border-radius:10px;padding:8px 10px;background:var(--mc-soft);}
.mc-agenda-head{display:flex;align-items:baseline;gap:6px;font-weight:650;margin-bottom:5px;}
.mc-list{display:flex;flex-direction:column;}
.mc-list-row{display:flex;gap:8px;align-items:flex-start;padding:4px 0;border-bottom:1px solid var(--mc-line);}
.mc-list-date{flex:0 0 74px;font-size:.78em;opacity:.6;padding-top:4px;font-variant-numeric:tabular-nums;}
.mc-list-event{flex:1;margin-top:0;}
.mc-empty{text-align:center;font-size:.8em;opacity:.5;padding:14px;border:1px dashed var(--mc-line);border-radius:9px;}

/* gantt */
.mc-gantt{overflow:auto;border:1px solid var(--mc-line);border-radius:var(--mc-radius);}
.mc-gantt-head{display:flex;border-bottom:1px solid var(--mc-line-strong);font-size:.82em;}
.mc-gantt-label{flex:0 0 140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:3px 6px;}
.mc-gantt-day{flex:0 0 34px;text-align:center;font-size:.75em;opacity:.65;}
.mc-gantt-row{display:flex;align-items:center;border-bottom:1px solid var(--mc-line);}
.mc-gantt-row:last-child{border-bottom:none;}
.mc-gantt-track{position:relative;height:26px;overflow:hidden;}
.mc-gantt-bar{
  height:20px;margin-top:3px;border-radius:6px;font-size:.72em;padding:2px 8px;
  white-space:nowrap;overflow:hidden;cursor:pointer;
  background-color:var(--mc-surface,#fff);
  background-image:linear-gradient(rgba(var(--mc-rgb,96,165,250),.30),rgba(var(--mc-rgb,96,165,250),.30));
  border:1px solid rgba(var(--mc-rgb,96,165,250),.42);
  box-shadow:inset 3px 0 0 rgba(var(--mc-rgb,96,165,250),.9);
}

/* day planner panel */
.mc-panel{padding:0 4px 16px;display:block;height:auto;}
.mc-panel-head{display:flex;align-items:center;gap:6px;margin-bottom:6px;}
.mc-panel-title{flex:1;text-align:center;font-weight:650;font-size:.92em;}
.mc-panel-lunar{margin-bottom:6px;}
.mc-allday{display:flex;flex-wrap:wrap;gap:5px;align-items:center;padding:6px 0;border-bottom:1px solid var(--mc-line);margin-bottom:6px;}
.mc-allday-label{font-size:.76em;opacity:.55;}
.mc-timeline{position:relative;border:1px solid var(--mc-line);border-radius:9px;background:var(--mc-surface,transparent);}
.mc-tl-row{height:44px;position:relative;border-bottom:1px solid var(--mc-line);}
.mc-tl-row:last-child{border-bottom:none;}
.mc-tl-hour{position:absolute;left:0;top:1px;width:40px;text-align:right;padding-right:5px;font-size:.7em;opacity:.5;font-variant-numeric:tabular-nums;}
.mc-child{font-size:.7em;opacity:.7;padding-left:6px;border-left:2px solid rgba(var(--mc-rgb,127,127,127),.4);margin-top:2px;}
.mc-nested-btn{margin-left:auto;flex:none;padding:0 5px;font-size:.72em;line-height:1.2;border:none;background:transparent;color:inherit;cursor:pointer;opacity:.6;}
.mc-nested-btn:hover{opacity:1;}
.mc-backlog{margin-top:10px;border-top:1px solid var(--mc-line);padding-top:8px;}
.mc-backlog-title{font-weight:650;font-size:.86em;margin-bottom:5px;opacity:.85;}
.mc-backlog-item{
  padding:4px 8px;margin-bottom:4px;border-radius:7px;font-size:.82em;cursor:grab;
  background:var(--mc-soft);border:1px solid transparent;
  transition:background .14s ease,border-color .14s ease;
}
.mc-backlog-item:hover{background:var(--mc-hover);border-color:var(--mc-line-strong);}

/* floating editors */
.mc-nested-editor{padding:12px;min-width:280px;}
.mc-nested-title{font-weight:650;margin-bottom:8px;}
.mc-textarea{
  width:100%;font:inherit;font-size:.88em;padding:6px 8px;border-radius:8px;outline:none;
  background:var(--mc-surface,transparent);color:var(--text-color,inherit);
  border:1px solid var(--mc-line-strong);
}
.mc-textarea:focus{border-color:var(--primary-color,#60a5fa);box-shadow:0 0 0 3px rgba(96,165,250,.18);}
.mc-actions{display:flex;gap:6px;justify-content:flex-end;margin-top:10px;}

/* ---------- periodic notes ---------- */
.mc-head-left{display:flex;align-items:center;gap:10px;min-width:0;flex:1 1 320px;}
.mc-crumbs{
  display:flex;align-items:center;gap:1px;min-width:0;font-size:.98em;
  flex-wrap:nowrap;overflow:hidden;
}
.mc-crumb{
  font:inherit;font-weight:650;letter-spacing:.2px;padding:2px 4px;border:0;border-radius:6px;
  background:transparent;color:var(--text-color,inherit);cursor:pointer;white-space:nowrap;
  transition:background .12s ease,color .12s ease;
}
.mc-crumb:hover{background:var(--mc-hover);color:var(--primary-color,inherit);}
.mc-crumb.is-off{opacity:.38;cursor:default;font-weight:500;}
.mc-crumb.is-off:hover{background:transparent;color:var(--text-color,inherit);}
.mc-crumb-sep{opacity:.32;font-size:.78em;user-select:none;}
.mc-crumb-now{
  margin-left:4px;font-weight:500;font-size:.92em;opacity:.7;white-space:nowrap;
}
.mc-weeknum-cell{
  display:flex;flex-direction:column;align-items:center;justify-content:flex-start;gap:2px;
  padding:6px 4px 4px;min-width:32px;background:var(--mc-surface,#fff);
  cursor:pointer;transition:background .12s ease;
}
.mc-weeknum-cell:hover{background:var(--mc-hover);}
.mc-weeknum-num{
  width:100%;display:flex;align-items:center;justify-content:center;
  font-size:.74em;font-variant-numeric:tabular-nums;opacity:.55;line-height:1.5;
}
.mc-weeknum-cell:hover .mc-weeknum-num{opacity:1;color:var(--primary-color,inherit);}
.mc-weeknote{
  display:grid;place-items:center;width:20px;height:20px;padding:0;border:0;border-radius:6px;
  background:transparent;color:var(--mc-line-strong);cursor:pointer;
  opacity:.55;transition:opacity .12s ease,color .12s ease,background .12s ease;
}
.mc-weeknote:hover{opacity:1;background:var(--mc-hover);color:var(--primary-color,inherit);}
.mc-weeknote.is-on{opacity:1;color:var(--primary-color,#60a5fa);}
.mc-weeknote svg{display:block;}
.mc-pbadge{
  display:inline-flex;align-items:center;justify-content:center;
  min-width:22px;max-width:42px;height:14px;padding:0 4px;border-radius:4px;flex:none;
  font-size:.66em;font-weight:700;letter-spacing:.01em;line-height:1;
  font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;
}
.mc-narrow .mc-pbadge{display:none;}
.mc-narrow .mc-event{gap:2px;padding:1px 4px;box-shadow:inset 2px 0 0 rgba(var(--mc-rgb,127,127,127),.9);}
.mc-narrow .mc-event-check{display:none;}
.mc-narrow .mc-event-time{display:none;}
.mc-narrow .mc-weeknum-cell{min-width:24px;padding:5px 2px 3px;gap:1px;}
.mc-narrow .mc-weeknum-num{font-size:.7em;}
.mc-narrow .mc-weeknote{width:16px;height:16px;}
.mc-narrow .mc-weeknote svg{width:11px;height:11px;}
.mc-narrow .mc-daynum{font-size:.95em;}
.mc-narrow .mc-crumb{font-size:.92em;}
.mc-view-tools{display:flex;gap:6px;justify-content:flex-end;flex:none;margin:0 0 6px;}
.mc-period-btn{
  font:inherit;font-size:.78em;padding:2px 9px;border-radius:999px;cursor:pointer;
  border:1px solid var(--mc-line-strong);background:var(--mc-soft);color:var(--text-color,inherit);
  transition:background .12s ease,border-color .12s ease;
}
.mc-period-btn:hover{background:var(--mc-hover);}

/* ---------- settings page (self-built, horizontal tabs) ---------- */
.mc-set-page{display:block;height:100%;overflow:auto;padding:16px 18px 28px;}
.mc-set-head{display:flex;align-items:center;gap:12px;margin-bottom:6px;}
.mc-set-title{flex:1 1 auto;font-weight:700;font-size:1.04em;}
.mc-set-back{
  flex:none;font:inherit;font-size:.8em;padding:4px 10px;border-radius:8px;cursor:pointer;
  border:1px solid var(--mc-line-strong);background:transparent;color:inherit;
  transition:background .12s ease,border-color .12s ease;
}
.mc-set-back:hover{background:var(--mc-hover);border-color:var(--primary-color,var(--mc-line-strong));}
.mc-set-note{font-size:.78em;line-height:1.55;opacity:.55;margin:0 0 14px;max-width:840px;}
.mc-set-tabs{display:flex;flex-wrap:wrap;gap:2px;border-bottom:1px solid var(--mc-line);margin-bottom:2px;}
.mc-set-tab{
  font:inherit;font-size:.86em;padding:7px 14px;border:0;border-bottom:2px solid transparent;
  background:transparent;color:inherit;cursor:pointer;opacity:.62;white-space:nowrap;
  transition:opacity .12s ease,color .12s ease,border-color .12s ease;
}
.mc-set-tab:hover{opacity:1;}
.mc-set-tab.is-on{opacity:1;font-weight:650;border-bottom-color:var(--primary-color,#60a5fa);color:var(--primary-color,inherit);}
.mc-set-body{display:flex;flex-direction:column;max-width:880px;padding-top:4px;}
.mc-set-row{display:flex;align-items:center;gap:18px;padding:9px 2px;border-bottom:1px solid var(--mc-line);}
.mc-set-row-tall{align-items:flex-start;}
.mc-set-row-tall .mc-set-label{padding-top:5px;}
.mc-set-label{flex:1 1 auto;min-width:0;display:flex;align-items:center;gap:6px;font-size:.9em;}
.mc-set-name{min-width:0;}
.mc-set-help{
  flex:none;display:inline-flex;align-items:center;justify-content:center;width:15px;height:15px;
  border-radius:50%;border:1px solid var(--mc-line-strong);font-size:.66em;opacity:.55;cursor:help;
}
.mc-set-help:hover{opacity:1;border-color:var(--primary-color,#60a5fa);}
.mc-set-ctl{flex:0 0 auto;display:flex;align-items:center;gap:6px;}
.mc-set-input{
  font:inherit;font-size:.86em;padding:4px 8px;border-radius:8px;outline:none;width:260px;
  border:1px solid var(--mc-line-strong);background:var(--mc-surface,transparent);color:inherit;
}
.mc-set-input:focus{border-color:var(--primary-color,#60a5fa);box-shadow:0 0 0 3px rgba(96,165,250,.16);}
.mc-set-select{cursor:pointer;}
.mc-set-num{width:96px;}
.mc-set-area{
  width:min(420px,44vw);min-height:78px;resize:vertical;line-height:1.55;
  font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
}
.mc-set-check{width:16px;height:16px;cursor:pointer;accent-color:var(--primary-color,#60a5fa);}
.mc-set-empty{font-size:.86em;opacity:.6;padding:16px 2px;}
.mc-set-host{
  display:flex;flex-direction:column;gap:6px;padding:10px 12px;margin:0 0 10px;
  border:1px solid var(--mc-line);border-radius:10px;background:var(--mc-soft);
  font-size:.84em;line-height:1.5;max-width:100%;box-sizing:border-box;
}
.mc-set-host-title{font-weight:650;font-size:.95em;}
.mc-set-host-line{margin:0;opacity:.86;min-width:0;overflow-wrap:anywhere;}
.mc-set-host-dir{
  font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.94em;
  padding:1px 5px;border-radius:5px;background:var(--mc-surface,#fff);
  border:1px solid var(--mc-line);color:var(--primary-color,inherit);
  overflow-wrap:anywhere;word-break:break-all;
}
.mc-set-host-list{
  margin:0;padding-left:18px;display:flex;flex-direction:column;gap:2px;min-width:0;
  font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.94em;
}
.mc-set-host-list li{overflow-wrap:anywhere;word-break:break-word;}
.mc-set-btn{
  align-self:flex-start;max-width:100%;font:inherit;font-size:.86em;padding:5px 12px;border-radius:8px;cursor:pointer;
  border:1px solid var(--primary-color,#60a5fa);background:var(--primary-color,#60a5fa);color:#fff;
  transition:opacity .12s ease;
}
.mc-set-btn:hover{opacity:.9;}
.mc-set-btn:disabled{opacity:.5;cursor:default;}
@media (max-width:620px){
  .mc-set-page{padding:14px 12px 24px;}
  .mc-set-row{flex-direction:column;align-items:stretch;gap:6px;}
  .mc-set-ctl{width:100%;}
  .mc-set-input,.mc-set-area{width:100%;}
  .mc-set-num{width:120px;}
}
  /* 0.4.0 右侧今日工作台 */
.mc-wb{--mc-wb-strip:34px;--mc-wb-radius:10px;--mc-wb-radius-ctl:6px;--mc-wb-radius-info:3px;--mc-wb-quick:150ms;--mc-wb-ease:cubic-bezier(.22,1,.36,1);--mc-wb-accent:var(--primary-color,var(--interactive-accent,#60a5fa));--mc-wb-on-accent:var(--text-on-accent,#fff);--mc-wb-form:var(--background-modifier-form-field,var(--mc-soft,rgba(127,127,127,.09)));--mc-wb-control:var(--interactive-normal,var(--mc-soft,rgba(127,127,127,.09)));--mc-wb-shadow:var(--input-shadow,0 1px 2px rgba(0,0,0,.08));--mc-wb-hover:var(--background-modifier-hover,var(--mc-hover,rgba(127,127,127,.16)));--mc-wb-overdue:var(--color-red,#f87171);--mc-wb-done:var(--color-green,#4ade80);--mc-wb-process:var(--color-orange,#fb923c);--mc-wb-muted:var(--text-muted,var(--mc-line-strong,rgba(127,127,127,.6)));display:flex;flex-direction:column;height:100%;min-height:0;gap:10px;padding:10px 8px 14px;box-sizing:border-box;font-size:calc(var(--mc-font-size,14px) - 1px);}
.mc-wb *{box-sizing:border-box;}
.mc-wb-head{display:grid;grid-template-columns:minmax(0,1fr) auto;grid-template-rows:auto auto;align-items:center;column-gap:10px;row-gap:4px;flex:none;padding:0 4px;}
.mc-wb-title{grid-column:1;grid-row:1;text-align:left;font-size:19px;line-height:1.35;font-weight:700;letter-spacing:.01em;color:var(--mc-wb-accent);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.mc-wb-today{grid-column:2;grid-row:1;justify-self:end;flex:none;height:28px;padding:0 10px;border:1px solid var(--mc-line,rgba(127,127,127,.2));border-radius:999px;background:var(--mc-wb-control);box-shadow:var(--mc-wb-shadow);color:inherit;cursor:pointer;font:inherit;font-size:.82em;transition:background-color var(--mc-wb-quick) var(--mc-wb-ease);}
.mc-wb-date{grid-column:1;grid-row:2;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:15px;font-weight:600;color:var(--text-normal,inherit);}
.mc-wb-sub{grid-column:2;grid-row:2;display:flex;align-items:center;justify-content:flex-end;gap:6px;min-width:0;font-size:.82em;color:var(--mc-wb-muted);white-space:nowrap;}
.mc-wb-weekday{white-space:nowrap;}
.mc-lunar.mc-wb-lunar{margin:0;font-size:1em;opacity:.85;}
.mc-wb-sub .mc-wb-lunar::before{content:'·';margin-right:6px;opacity:.6;}
.mc-wb-entry{display:grid;grid-template-columns:var(--mc-wb-strip) minmax(0,1fr) auto;align-items:center;flex:none;min-height:38px;padding:2px 4px 2px 0;border:1px solid var(--mc-line-strong,var(--mc-line,rgba(127,127,127,.3)));border-radius:var(--mc-wb-radius-ctl);background:var(--mc-wb-form);transition:border-color var(--mc-wb-quick) var(--mc-wb-ease);}
.mc-wb-entry:focus-within{border-color:var(--mc-wb-accent);}
.mc-wb-entry::before{content:'';grid-column:1;justify-self:center;align-self:center;width:3px;height:16px;border-radius:2px;background:var(--mc-wb-accent);opacity:.6;transition:opacity var(--mc-wb-quick) var(--mc-wb-ease);}
.mc-wb-entry:focus-within::before{opacity:1;}
.mc-wb-input{grid-column:2;width:100%;min-width:0;height:32px;padding:0;border:0;background:transparent;box-shadow:none;color:var(--text-normal,inherit);font:inherit;font-size:14px;text-overflow:ellipsis;}
.mc-wb-input:focus{outline:none;}
.mc-wb-add{grid-column:3;display:flex;align-items:center;justify-content:center;width:30px;height:30px;padding:0;border:0;border-radius:var(--mc-wb-radius-ctl);background:var(--mc-wb-accent);color:var(--mc-wb-on-accent);cursor:pointer;font:inherit;font-size:19px;line-height:1;font-weight:400;white-space:nowrap;transition:filter var(--mc-wb-quick) var(--mc-wb-ease),transform var(--mc-wb-quick) var(--mc-wb-ease);}
.mc-wb-add:hover{filter:brightness(1.08);}
.mc-wb-add:active{transform:scale(.97);}
.mc-wb-hint{flex:none;margin:-6px 0 0 calc(var(--mc-wb-strip) + 4px);font-size:.76em;line-height:1.4;opacity:.6;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.mc-wb-counters{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;flex:none;}
.mc-wb-counter{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;min-height:46px;padding:4px 2px;border:1px solid transparent;border-radius:var(--mc-wb-radius);background:var(--mc-wb-control);box-shadow:var(--mc-wb-shadow);color:inherit;cursor:pointer;font:inherit;overflow:hidden;transition:background-color var(--mc-wb-quick) var(--mc-wb-ease),color var(--mc-wb-quick) var(--mc-wb-ease);}
.mc-wb-counter-num{font-size:18px;font-weight:600;line-height:1.15;white-space:nowrap;}
.mc-wb-counter-label{max-width:100%;font-size:.72em;line-height:1.2;opacity:.72;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.mc-wb-counter.is-on{color:var(--mc-wb-accent);border-color:var(--mc-wb-accent);background:var(--mc-wb-hover);}
.mc-wb-counter.is-on .mc-wb-counter-label{opacity:1;}
.mc-wb-body{flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:10px;padding:0 2px;}
.mc-wb-group{display:flex;flex-direction:column;gap:0;}
.mc-wb-group-head{display:flex;align-items:center;gap:6px;padding:4px 4px 6px var(--mc-wb-strip);position:sticky;top:0;background:var(--mc-surface,var(--background-primary,transparent));z-index:2;font-size:.86em;}
.mc-wb-group-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:1.02em;font-weight:700;color:var(--text-normal,inherit);}
.mc-wb-group-count{flex:none;padding:1px 6px;border:0;border-radius:999px;background:var(--mc-wb-control);font-size:.8em;opacity:.85;}
.mc-wb-row{display:flex;align-items:flex-start;gap:6px;position:relative;padding:5px 2px 6px var(--mc-wb-strip);border:0;border-radius:var(--mc-wb-radius-info);background:transparent;color:inherit;transition:background-color var(--mc-wb-quick) var(--mc-wb-ease);}
.mc-wb-row::before{content:'';position:absolute;left:16px;top:0;bottom:0;width:1.5px;background:rgba(var(--mc-rgb,148,163,184),.55);}
.mc-wb-row.is-overdue::before{background:var(--mc-wb-overdue);}
.mc-wb-row.is-done::before{background:var(--mc-wb-done);}
.mc-wb-row.is-upcoming::before,.mc-wb-row.is-unplanned::before{background:var(--mc-wb-process);}
.mc-wb-row:focus-visible{outline:2px solid var(--mc-wb-accent);outline-offset:1px;}
.mc-wb-row.is-done .mc-wb-text{text-decoration:line-through;color:var(--mc-wb-muted);opacity:.8;}
.mc-wb-row.is-done .mc-wb-chip{opacity:.6;}
.mc-wb-row.is-done .mc-wb-check{opacity:.8;}
.mc-wb-check{position:absolute;left:9px;top:7px;z-index:1;width:15px;height:15px;margin:0;border:1.5px solid var(--mc-line-strong,rgba(127,127,127,.5));border-radius:50%;background:var(--mc-surface,var(--background-primary,#fff));color:var(--mc-wb-accent);cursor:pointer;font-size:11px;line-height:12px;text-align:center;user-select:none;}
.mc-wb-row.is-overdue .mc-wb-check{border-color:var(--mc-wb-overdue);}
.mc-wb-row.is-done .mc-wb-check{border-color:var(--mc-wb-done);background:var(--mc-wb-done);color:var(--mc-wb-on-accent);}
.mc-wb-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;}
.mc-wb-text{display:block;width:100%;padding:0;border:0;background:transparent;color:var(--text-normal,inherit);font:inherit;font-size:14px;line-height:1.5;text-align:left;cursor:pointer;word-break:break-word;}
.mc-wb-text:hover{text-decoration:underline;}
.mc-wb-meta{display:flex;flex-wrap:wrap;gap:4px 8px;line-height:1.2;}
.mc-wb-chip{padding:1px 3px;border:0;border-radius:var(--mc-wb-radius-info);background:transparent;font-size:.72em;line-height:1.2;color:var(--mc-wb-muted);white-space:nowrap;}
.mc-wb-row.is-overdue .mc-wb-chip:first-child{color:var(--mc-wb-overdue);}
.mc-wb-file{max-width:130px;overflow:hidden;text-overflow:ellipsis;opacity:.75;}
.mc-wb-more{flex:none;width:22px;height:22px;border:0;border-radius:var(--mc-wb-radius-ctl);background:transparent;color:inherit;cursor:pointer;line-height:1;opacity:.4;}
.mc-wb-menu{position:fixed;right:auto;z-index:100;width:168px;padding:4px;border:1px solid var(--mc-line-strong,rgba(127,127,127,.4));border-radius:var(--mc-wb-radius-ctl);background:var(--mc-surface,var(--background-primary,#fff));box-shadow:0 8px 24px rgba(0,0,0,.32),0 2px 6px rgba(0,0,0,.18);display:flex;flex-direction:column;gap:1px;opacity:1;transform-origin:top right;animation:mc-wb-menu-in var(--mc-wb-quick) var(--mc-wb-ease);}
.mc-wb-menu-item{padding:5px 7px;border:0;border-radius:4px;background:transparent;color:inherit;cursor:pointer;font:inherit;font-size:.86em;text-align:left;white-space:nowrap;}
.mc-wb-menu-jump{margin-top:3px;padding-top:7px;border-top:1px solid var(--mc-line,rgba(127,127,127,.24));color:var(--mc-wb-accent);font-weight:600;}
.mc-wb-menu-jump::before{content:'↗';margin-right:6px;font-weight:400;}
.mc-wb-empty{padding:22px 4px;text-align:center;opacity:.55;font-size:.88em;}
.mc-wb-empty::before{content:'';display:block;width:26px;height:26px;margin:0 auto 10px;border:1.5px dashed var(--mc-line-strong,rgba(127,127,127,.4));border-radius:50%;}
@keyframes mc-wb-menu-in{from{opacity:0;transform:scale(.97);}to{opacity:1;transform:scale(1);}}
@media (hover:hover){.mc-wb-today:hover,.mc-wb-counter:hover,.mc-wb-row:hover{background:var(--mc-wb-hover);}.mc-wb-more:hover{opacity:1;background:var(--mc-wb-hover);}.mc-wb-menu-item:hover{background:var(--mc-wb-hover);}}
@media (max-width:320px){.mc-wb-counters{grid-template-columns:repeat(2,minmax(0,1fr));}}
@media (prefers-reduced-motion:reduce){.mc-wb-today,.mc-wb-entry,.mc-wb-add,.mc-wb-counter,.mc-wb-row{transition:none!important;}.mc-wb-menu{animation:none!important;}.mc-wb-add:active{transform:none;}}
/* 0.5.0 看板视图：规则列 / 状态色 / 卡片色板 / 排序与筛选浮层 */
.mc-bd{display:flex;flex-direction:column;flex:1;min-height:0;gap:8px;font-size:calc(var(--mc-font-size,14px) - 1px);}
.mc-bd-bar{display:flex;align-items:center;gap:8px;flex:none;padding-bottom:7px;border-bottom:1px solid var(--mc-line);}
.mc-bd-titles{display:flex;flex-direction:row;gap:6px;overflow-x:auto;flex:1;min-width:0;scrollbar-width:thin;}
.mc-bd-title{flex:none;padding:4px 11px;border:1px solid transparent;border-radius:999px;background:transparent;color:inherit;cursor:pointer;font:inherit;white-space:nowrap;opacity:.72;transition:background .12s ease,color .12s ease,opacity .12s ease;}
.mc-bd-title:hover{background:var(--mc-hover);opacity:1;}
.mc-bd-title.is-on{background:rgba(var(--mc-rgb,96,165,250),.14);border-color:rgba(var(--mc-rgb,96,165,250),.45);color:var(--primary-color,inherit);font-weight:600;opacity:1;}
.mc-bd-title-add{padding:3px 9px;font-weight:600;border:1px dashed var(--mc-line-strong);}
.mc-bd-info{flex:none;font-size:.82em;opacity:.62;white-space:nowrap;}
.mc-bd-addcol{flex:none;height:25px;padding:0 10px;border:1px solid var(--mc-line);border-radius:6px;background:var(--mc-soft);color:inherit;cursor:pointer;font:inherit;font-size:.84em;white-space:nowrap;}
.mc-bd-addcol:hover{background:var(--mc-hover);border-color:var(--mc-line-strong);}
.mc-bd-cols{display:flex;flex-direction:row;gap:10px;overflow-x:auto;overflow-y:hidden;flex:1;min-height:0;padding-block:4px 2px;}
.mc-bd-col{flex:0 0 244px;display:flex;flex-direction:column;min-height:0;max-height:100%;border:1px solid var(--mc-line);border-top:3px solid rgba(var(--mc-bd-col-rgb,96,165,250),.85);border-radius:9px;background:rgba(var(--mc-bd-col-rgb,96,165,250),.045);transition:background .12s ease,box-shadow .12s ease;}
.mc-bd-col.is-over{background:rgba(var(--mc-bd-col-rgb,96,165,250),.13);box-shadow:inset 0 0 0 1px rgba(var(--mc-bd-col-rgb,96,165,250),.45);}
.mc-bd-col.is-none{--mc-bd-col-rgb:148,163,184;}
.mc-bd-col-head{display:flex;flex-direction:row;justify-content:space-between;align-items:center;gap:5px;flex:none;padding:7px 9px 6px;cursor:grab;}
.mc-bd-col-title-sec{display:flex;align-items:center;gap:7px;min-width:0;}
.mc-bd-col-title{font-weight:650;font-size:.94em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;letter-spacing:.01em;}
.mc-bd-count{flex:none;min-width:20px;padding:1px 6px;border:1px solid rgba(var(--mc-bd-col-rgb,96,165,250),.4);border-radius:999px;background:rgba(var(--mc-bd-col-rgb,96,165,250),.16);font-size:.76em;line-height:1.4;text-align:center;cursor:pointer;}
.mc-bd-wip{flex:none;font-size:.74em;color:#e05252;white-space:nowrap;}
.mc-bd-col-acts{display:flex;gap:2px;flex:none;}
.mc-bd-icon{width:21px;height:21px;padding:0;border:0;border-radius:5px;background:transparent;color:inherit;cursor:pointer;line-height:1;opacity:.55;font-size:13px;}
.mc-bd-icon:hover{opacity:1;background:var(--mc-hover);}
.mc-bd-body{flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:7px;padding:2px 8px 9px;}
.mc-bd-card{flex:none;padding:8px 9px;border:1px solid var(--mc-line);border-left:3px solid var(--mc-bd-accent,rgba(var(--mc-rgb,96,165,250),.85));border-radius:7px;background:rgba(var(--mc-bd-tint-rgb,96,165,250),.075);box-shadow:0 2px 6px rgba(0,0,0,.07);transition:box-shadow .15s ease,transform .15s ease,opacity .15s ease;cursor:grab;}
.mc-bd-card:hover{box-shadow:0 5px 14px rgba(0,0,0,.14);transform:translateY(-1px);}
.mc-bd-card.is-dragging{opacity:.42;}
.mc-bd-card.is-done{opacity:.62;}
.mc-bd-card.is-done .mc-bd-text{text-decoration:line-through;}
.mc-bd-card.is-readonly{cursor:default;border-left-style:dashed;}
.mc-bd-card-head{display:flex;align-items:flex-start;gap:7px;}
.mc-bd-check{flex:none;width:14px;height:14px;margin-top:2px;border:1px solid var(--mc-line-strong);border-radius:4px;cursor:pointer;font-size:10px;line-height:12px;text-align:center;user-select:none;}
.mc-bd-dot{flex:none;width:7px;height:7px;margin-top:6px;border-radius:50%;background:var(--mc-bd-accent,rgba(var(--mc-rgb,96,165,250),.85));}
.mc-bd-text{flex:1;min-width:0;padding:0;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;line-height:1.4;word-break:break-word;}
.mc-bd-text:hover{text-decoration:underline;}
.mc-bd-meta{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px;}
.mc-bd-chip{padding:1px 5px;border:1px solid var(--mc-line);border-radius:5px;background:var(--mc-soft);font-size:.72em;opacity:.78;white-space:nowrap;}
.mc-bd-file{max-width:150px;overflow:hidden;text-overflow:ellipsis;}
.mc-bd-empty{padding:14px 4px;text-align:center;opacity:.5;font-size:.85em;}
.mc-bd-new{display:flex;flex:none;}
.mc-bd-new-input{width:100%;height:27px;padding:0 8px;border:1px solid var(--primary-color,#60a5fa);border-radius:6px;background:var(--mc-surface,transparent);color:inherit;font:inherit;box-sizing:border-box;}
/* 浮层：fixed 实底，不受滚动裁剪与父级透明度影响 */
.mc-bd-popup{position:fixed;z-index:9999;min-width:196px;max-width:280px;max-height:70vh;overflow-y:auto;padding:9px;display:flex;flex-direction:column;gap:7px;border:1px solid var(--mc-line-strong);border-radius:9px;background:var(--mc-surface,#202127);box-shadow:0 10px 28px rgba(0,0,0,.28);font-size:calc(var(--mc-font-size,14px) - 1px);}
.mc-bd-pop-title{font-weight:650;font-size:.88em;opacity:.82;}
.mc-bd-pop-row{display:flex;align-items:center;gap:7px;}
.mc-bd-pop-label{flex:0 0 76px;font-size:.8em;opacity:.7;}
.mc-bd-input,.mc-bd-select{flex:1;min-width:0;height:25px;padding:0 6px;border:1px solid var(--mc-line);border-radius:5px;background:var(--mc-soft);color:inherit;font:inherit;font-size:.84em;box-sizing:border-box;}
.mc-bd-pop-save{height:27px;margin-top:2px;border:1px solid rgba(var(--mc-rgb,96,165,250),.5);border-radius:6px;background:rgba(var(--mc-rgb,96,165,250),.16);color:inherit;cursor:pointer;font:inherit;font-size:.85em;}
.mc-bd-pop-save:hover{background:rgba(var(--mc-rgb,96,165,250),.28);}
.mc-bd-pop-item{display:block;width:100%;padding:5px 7px;border:0;border-radius:5px;background:transparent;color:inherit;cursor:pointer;font:inherit;font-size:.84em;text-align:left;}
.mc-bd-pop-item:hover{background:var(--mc-hover);}
.mc-bd-pop-hint{font-size:.8em;opacity:.6;}
.mc-bd-rule{font-size:.8em;opacity:.75;word-break:break-all;}
.mc-bd-checkline{display:flex;align-items:center;gap:6px;font-size:.8em;opacity:.85;cursor:pointer;}
.mc-bd-checkline input{margin:0;}
.mc-bd-swatches{display:flex;flex-wrap:wrap;gap:6px;}
.mc-bd-swatch{width:19px;height:19px;padding:0;border:2px solid transparent;border-radius:50%;cursor:pointer;}
.mc-bd-swatch.is-on{border-color:currentColor;box-shadow:0 0 0 2px var(--mc-surface,#202127) inset;}
.mc-bd-swatch-clear{height:19px;padding:0 6px;border:1px solid var(--mc-line);border-radius:9px;background:var(--mc-soft);color:inherit;cursor:pointer;font:inherit;font-size:.72em;}
/* 工作台子任务层级 */
.mc-wb-row.is-sub .mc-wb-text{opacity:.9;}
.mc-wb-sub-chip{font-style:italic;opacity:.62;}
@media (max-width: 620px){.mc-bd-col{flex-basis:200px;}.mc-bd-info{display:none;}.mc-bd-pop-label{flex-basis:64px;}}
@media (prefers-reduced-motion: reduce){.mc-bd-title,.mc-bd-col,.mc-bd-card{transition:none;}.mc-bd-card:hover{transform:none;}}
/* 5.1.1 方案 A：看板视图收敛日期导航，工具栏换成显式切换入口 */
.mc-toolbar.is-board>.mc-bd-nav-hide{display:none;}
.mc-toolbar .mc-bd-switch{flex:0 0 auto;white-space:nowrap;font:inherit;font-size:.86em;line-height:1.2;min-height:26px;padding:3px 10px;border:1px solid rgba(var(--mc-rgb,96,165,250),.5);border-radius:8px;background:transparent;color:var(--text-color,inherit);cursor:pointer;transition:background .14s ease,border-color .14s ease;}
.mc-toolbar .mc-bd-switch:hover{background:rgba(var(--mc-rgb,96,165,250),.14);border-color:var(--primary-color,var(--mc-line-strong));}
.mc-toolbar .mc-bd-switch.is-on{background:rgba(var(--mc-rgb,96,165,250),.2);font-weight:650;}
.mc-board-active>.mc-head{margin:0 0 3px;min-height:0;}
.mc-board-active>.mc-head .mc-crumbs{display:none;}
.mc-board-active>.mc-head .mc-head-left{flex:0 0 0;min-width:0;}
/* 卡片右键菜单：分区标题 + 网格选项 + 来源入口 */
.mc-bd-pop-sec{font-size:.74em;letter-spacing:.04em;opacity:.58;margin-top:2px;}
.mc-bd-pop-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px;}
.mc-bd-pop-opt{min-height:25px;padding:3px 6px;border:1px solid var(--mc-line);border-radius:6px;background:var(--mc-soft);color:inherit;cursor:pointer;font:inherit;font-size:.82em;text-align:center;white-space:nowrap;}
.mc-bd-pop-opt:hover{background:var(--mc-hover);}
.mc-bd-pop-opt.is-on{border-color:rgba(var(--mc-rgb,96,165,250),.65);background:rgba(var(--mc-rgb,96,165,250),.2);font-weight:650;}
.mc-bd-pop-src{text-align:center;border:1px solid var(--mc-line-strong);border-radius:6px;background:var(--mc-soft);}
/* 5.2 任务视图：视图预设标签 / 工具行 / 周历条 / 紧凑任务行 / 议程日头 / 当前时刻线 */
.mc-viewbar{display:flex;flex-direction:column;flex:none;gap:3px;padding-bottom:4px;border-bottom:1px solid var(--mc-line);font-size:calc(var(--mc-font-size,14px) - 2px);}
.mc-tn-tabs{display:flex;flex-direction:row;align-items:center;gap:4px;overflow-x:auto;overflow-y:hidden;min-width:0;scrollbar-width:thin;}
.mc-tn-tab{flex:none;padding:2px 10px;border:1px solid var(--mc-line);border-radius:999px;background:transparent;color:var(--text-color,inherit);cursor:pointer;font:inherit;font-size:.94em;line-height:1.5;white-space:nowrap;opacity:.74;transition:background .12s ease,color .12s ease,opacity .12s ease,border-color .12s ease;}
.mc-tn-tab:hover{background:var(--mc-hover);opacity:1;}
.mc-tn-tab.is-on{background:rgba(var(--mc-rgb,96,165,250),.14);border-color:rgba(var(--mc-rgb,96,165,250),.45);color:var(--primary-color,inherit);font-weight:600;opacity:1;}
.mc-tn-tab-add{flex:none;min-width:22px;padding:2px 8px;border:1px dashed var(--mc-line-strong);border-radius:999px;background:transparent;color:var(--text-color,inherit);cursor:pointer;font:inherit;font-size:.94em;line-height:1.5;opacity:.72;transition:background .12s ease,opacity .12s ease;}
.mc-tn-tab-add:hover{background:var(--mc-hover);opacity:1;}
.mc-tn-bar{display:flex;flex-direction:row;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;}
.mc-tn-state{font-size:.86em;opacity:.7;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;}
.mc-tn-acts{display:flex;flex-direction:row;align-items:center;gap:4px;flex-wrap:nowrap;margin-left:auto;min-width:0;}
.mc-tn-act{display:inline-flex;align-items:center;justify-content:center;height:24px;padding:0 8px;border:1px solid var(--mc-line-strong);border-radius:6px;background:transparent;color:var(--text-color,inherit);cursor:pointer;font:inherit;font-size:.9em;line-height:1;white-space:nowrap;transition:background .12s ease,border-color .12s ease;}
.mc-tn-act:hover{background:var(--mc-hover);}
.mc-tn-search{height:24px;width:120px;min-width:0;padding:0 7px;border:1px solid var(--mc-line-strong);border-radius:6px;background:transparent;color:inherit;font:inherit;font-size:.9em;box-sizing:border-box;outline:none;}
.mc-tn-search:focus{border-color:rgba(var(--mc-rgb,96,165,250),.6);}
.mc-tn-search::placeholder{color:inherit;opacity:.5;}
.mc-tn-week{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:2px;flex:none;padding:4px 0 5px;border-bottom:1px solid var(--mc-line);}
.mc-tn-day{display:grid;grid-template-columns:repeat(3,4px);grid-template-rows:auto auto 6px;justify-content:center;justify-items:center;align-items:center;column-gap:2px;row-gap:1px;padding:3px 0 4px;border-radius:8px;cursor:pointer;line-height:1.15;transition:background .12s ease;}
.mc-tn-day:hover{background:var(--mc-hover);}
.mc-tn-day.is-today{background:rgba(var(--mc-rgb,96,165,250),.1);}
.mc-tn-dow{grid-column:1 / -1;font-size:.78em;opacity:.62;white-space:nowrap;}
.mc-tn-num{grid-column:1 / -1;display:inline-flex;align-items:center;justify-content:center;min-width:19px;height:19px;padding:0 4px;border-radius:999px;font-size:.9em;font-weight:600;font-variant-numeric:tabular-nums;box-sizing:border-box;}
.mc-tn-day.is-today .mc-tn-num{background:var(--primary-color,rgba(var(--mc-rgb,96,165,250),1));color:var(--mc-surface,#fff);}
.mc-tn-dot{width:4px;height:4px;border-radius:50%;background:#facc15;}
.mc-tn-dot.is-warn{background:#fb923c;}
.mc-tn-dot.is-hot{background:#f87171;}
.mc-tn-row{display:flex;align-items:center;gap:6px;flex-wrap:nowrap;min-width:0;line-height:1.4;padding:3px 0;border-bottom:1px solid var(--mc-line);transition:background .12s ease;}
.mc-tn-row:hover{background:var(--mc-hover);}
.mc-tn-row.is-hidden{display:none;}
.mc-tn-row.is-focused{background:rgba(var(--mc-rgb,96,165,250),.08);outline:2px solid rgba(var(--mc-rgb,96,165,250),.6);outline-offset:-2px;}
.mc-tn-row.mc-event{padding-top:2px;padding-bottom:2px;}
.mc-tn-row .mc-list-date{flex:0 0 auto;padding-top:0;white-space:nowrap;}
.mc-tn-row .mc-tn-row{padding-top:0;padding-bottom:0;border-bottom:none;}
.mc-tn-row .mc-tn-row:hover{background:transparent;}
.mc-tn-props{display:flex;flex-direction:row;align-items:center;gap:6px;flex-wrap:nowrap;flex:none;margin-left:auto;min-width:0;overflow:hidden;white-space:nowrap;}
.mc-tn-prop{flex:none;font-size:.8em;opacity:.68;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:140px;}
.mc-tn-prop-date{font-variant-numeric:tabular-nums;}
.mc-tn-prop-priority{font-weight:650;opacity:.8;}
.mc-tn-prop-tag{color:var(--primary-color,inherit);opacity:.8;max-width:90px;}
.mc-tn-prop-file{font-style:italic;opacity:.55;max-width:110px;}
.mc-tn-prop-status{font-size:.72em;line-height:1.5;padding:0 6px;border:1px solid var(--mc-line);border-radius:999px;background:var(--mc-soft);opacity:.8;}
.mc-tn-prop-count{font-variant-numeric:tabular-nums;opacity:.6;}
.mc-tn-dayhead{padding-left:7px;border-left:3px solid var(--primary-color,rgba(var(--mc-rgb,96,165,250),.85));font-weight:650;font-size:.86em;line-height:1.3;color:var(--primary-color,inherit);}
.mc-time-grid{position:relative;}
.mc-tn-nowline{position:absolute;left:0;right:0;height:1px;background:#f87171;pointer-events:none;z-index:3;}
.mc-tn-help-desc{flex:1;min-width:0;font-size:.86em;opacity:.72;line-height:1.5;}
@media (max-width: 620px){.mc-tn-act{padding:0 4px;font-size:.78em;}.mc-tn-search{width:84px;}.mc-tn-props{display:none;}}
@media (prefers-reduced-motion: reduce){.mc-tn-tab,.mc-tn-tab-add,.mc-tn-act,.mc-tn-day,.mc-tn-row{transition:none;}}
/* 5.3.0 样式层补齐：单一工具行 / 层级收敛 / 属性列对齐 / 周条与日过滤 / 时间轴 / 工作台修复 */
/* 1) 单一工具行：改为横向排列，保留 flex:none、下边框与小字号 */
.mc-viewbar{display:flex;flex-direction:row;align-items:center;flex-wrap:nowrap;gap:6px;flex:none;padding-bottom:4px;border-bottom:1px solid var(--mc-line);font-size:calc(var(--mc-font-size,14px) - 2px);}
.mc-tn-state{flex:0 0 auto;}
.mc-tn-tabs{flex:1 1 auto;min-width:0;}
.mc-tn-acts{flex:0 0 auto;}
/* 2) 层级收敛：旧看板工具条隐藏，看板态隐藏宿主视图下拉，看板动作改描边小按钮 */
.mc-tn-legacy{display:none!important;}
.mc-tn-legacy-bar{display:none!important;}
.mc-toolbar.is-board .mc-tn-sel-hide{display:none;}
.mc-tn-boardact{display:inline-flex;align-items:center;justify-content:center;height:24px;padding:0 8px;border:1px solid var(--mc-line-strong);border-radius:6px;background:transparent;color:var(--text-color,inherit);cursor:pointer;font:inherit;font-size:.88em;line-height:1;white-space:nowrap;transition:background .12s ease,border-color .12s ease;}
.mc-tn-boardact:hover{background:var(--mc-hover);}
/* 3) 浮层锚定态 */
.mc-bd-popup.is-anchored{border-color:rgba(var(--mc-rgb,96,165,250),.45);box-shadow:0 12px 30px rgba(0,0,0,.32);}
/* 4) 属性列对齐：固定 9 列网格，按 data-col 定列，属性关闭时其余列仍严格对齐 */
.mc-tn-props.is-aligned{display:grid;grid-template-columns:78px 20px 72px 86px 54px 44px 84px 18px 90px;justify-items:stretch;align-items:center;column-gap:4px;margin-left:auto;}
.mc-tn-props.is-aligned [data-col=date]{grid-column:1;}
.mc-tn-props.is-aligned [data-col=priority]{grid-column:2;}
.mc-tn-props.is-aligned [data-col=tag]{grid-column:3;}
.mc-tn-props.is-aligned [data-col=file]{grid-column:4;}
.mc-tn-props.is-aligned [data-col=status]{grid-column:5;}
.mc-tn-props.is-aligned [data-col=count]{grid-column:6;}
.mc-tn-props.is-aligned [data-col=project]{grid-column:7;}
.mc-tn-props.is-aligned [data-col=prio]{grid-column:8;}
.mc-tn-props.is-aligned [data-col=done]{grid-column:9;}
.mc-tn-props.is-aligned .mc-tn-prop{max-width:none;justify-self:stretch;text-align:left;}
/* 5) 新增 chip：项目 / 优先级圆点 / 子任务完成数 */
.mc-tn-prop-project{font-style:italic;opacity:.6;}
.mc-tn-prop-prio{display:flex;justify-content:flex-end;}
.mc-tn-prio-dot{display:inline-block;width:6px;height:6px;border-radius:50%;}
.mc-tn-prio-dot.is-high{background:#f87171;}
.mc-tn-prio-dot.is-mid{background:#fb923c;}
.mc-tn-prio-dot.is-low{background:#facc15;}
.mc-tn-prop-done{color:#34d399;opacity:.85;font-size:.74em;}
.mc-tn-row.is-table{display:flex;min-height:24px;}
/* 6) 周条控件与选中日高亮 */
.mc-tn-weekbar{grid-column:1/-1;display:flex;align-items:center;justify-content:space-between;gap:6px;padding:0 2px 3px;font-size:.82em;opacity:.85;}
.mc-tn-weekbar button{height:20px;padding:0 6px;border:1px solid var(--mc-line-strong);border-radius:5px;background:transparent;color:inherit;cursor:pointer;font:inherit;line-height:1;transition:background .12s ease,border-color .12s ease;}
.mc-tn-weekbar button:hover{background:var(--mc-hover);}
.mc-tn-weekbar .mc-tn-week-label,.mc-tn-weekbar .mc-tn-weeklabel{font-weight:600;opacity:.8;}
.mc-tn-day.is-filtered{background:rgba(var(--mc-rgb,96,165,250),.22);outline:1px solid rgba(var(--mc-rgb,96,165,250),.5);}
/* 7) 日过滤与议程补齐 */
.mc-tn-row.is-dayhidden,[data-event-id].is-dayhidden{display:none;}
.mc-tn-daybadge{display:inline-flex;align-items:center;justify-content:center;min-width:20px;height:20px;margin-right:6px;border-radius:6px;background:rgba(var(--mc-rgb,96,165,250),.18);color:var(--primary-color,inherit);font-weight:700;font-size:.9em;}
.mc-tn-info{font-size:.86em;color:var(--primary-color,inherit);opacity:.8;margin-left:4px;}
/* 8) 时间轴：常驻全天行 / 当前时刻圆点 / 紧凑时间块 */
.mc-allday-cell{min-height:18px;background:var(--mc-surface,transparent);}
.mc-tn-nowdot{position:absolute;left:-3px;top:-3px;width:7px;height:7px;border-radius:50%;background:#f87171;box-shadow:0 0 0 2px rgba(248,113,113,.18);}
.mc-time-grid .mc-time-allday{font-size:.82em;}
.mc-time-grid .mc-event{font-size:.82em;line-height:1.25;padding:2px 4px;}
/* 9) 工作台修复：层级参考线 / 徽标文字 / 逾期首徽标 / meta 间距 */
.mc-wb-row::before{left:var(--mc-wb-line,16px);width:1.5px;opacity:.72;}
.mc-wb-chip{color:rgba(127,127,127,.72);font-size:.78em;line-height:1.35;}
.mc-wb-row.is-overdue .mc-wb-chip:first-child{font-weight:600;}
.mc-wb-meta{gap:3px 8px;}
/* 10) 窄窗与动效 */
@media (max-width: 620px){.mc-viewbar{flex-wrap:nowrap;gap:4px;}.mc-tn-state{display:none;}.mc-tn-tabs{max-width:110px;}.mc-tn-boardact{display:none;}.mc-tn-props.is-aligned{display:none;}}
@media (prefers-reduced-motion: reduce){.mc-tn-weekbar button,.mc-bd-popup.is-anchored,.mc-tn-props.is-aligned{transition:none;}}
/* 11) 实际截图复核微调：周栏左聚右 Today / 列表行去重复日期前缀 */
.mc-tn-weekbar{justify-content:flex-start;gap:6px;}
.mc-tn-weekbar .mc-tn-weekbtn-today{margin-left:auto;}
.mc-tn-weekbar .mc-tn-weekbtn{min-width:20px;padding:0 5px;line-height:1;}
.mc-tn-row.is-table .mc-list-date{display:none;}
.mc-tn-row.is-table .mc-list-event{min-width:0;}
/* 5.4.0 样式层补齐：IA 分层视觉 / list 图形 chip / 双栏并排（仅追加，不修改既有规则） */
/* 1) IA 分层：is-scoped 下导航段保持横向可滚动的单行 flex（不改列） */
.mc-viewbar.is-scoped .mc-tn-tabs{display:flex;flex-direction:row;align-items:center;flex-wrap:nowrap;gap:4px;overflow-x:auto;overflow-y:hidden;min-width:0;flex:1 1 auto;}
/* 2) 组标签 / 组分隔线 / 段标签 / 段分隔线 */
.mc-tn-grouplabel{font-size:.72em!important;opacity:.5!important;white-space:nowrap;flex:none;letter-spacing:.02em;}
.mc-tn-groupsep{display:inline-block;flex:none;width:1px;height:14px;margin:0 4px!important;background:var(--mc-line-strong,rgba(148,163,184,.45));}
.mc-tn-seg{font-size:.72em!important;opacity:.55!important;white-space:nowrap;flex:none;letter-spacing:.02em;}
.mc-tn-sep{display:inline-block;width:1px;height:14px;background:var(--mc-line-strong,rgba(148,163,184,.45));flex:none;margin:0 6px!important;}
/* 3) 内容层 + New：描边略强调，不做填充色 */
.mc-tn-act.mc-tn-create{background:transparent;border:1px solid rgba(var(--mc-rgb,96,165,250),.6);font-weight:600;transition:background .12s ease,border-color .12s ease;}
.mc-tn-act.mc-tn-create:hover{background:var(--mc-hover);}
/* 4) 筛选徽标：小胶囊 + 溢出省略 */
.mc-tn-filterbadge{display:inline-block;margin-left:4px;padding:0 5px;border-radius:999px;font-size:.82em;line-height:1.5;vertical-align:middle;max-width:72px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:rgba(var(--mc-rgb,96,165,250),.16);color:var(--primary-color,inherit);}
/* 5) 配置层作用域标签：preset / board 用极淡描边区分，is-on 高亮态保持不变 */
.mc-tn-tab[data-scope=preset]{border-color:rgba(var(--mc-rgb,96,165,250),.18);}
.mc-tn-tab[data-scope=board]{border-color:rgba(var(--mc-rgb,96,165,250),.35);}
.mc-tn-tab.is-on[data-scope=preset],.mc-tn-tab.is-on[data-scope=board]{border-color:rgba(var(--mc-rgb,96,165,250),.45);}
/* 6) 结构层创建入口：列区尾部第 N 列（描边按钮，不做填充色） */
.mc-tn-coltools{flex:0 0 132px!important;display:flex;flex-direction:column;gap:4px;padding:6px!important;border:1px dashed var(--mc-line-strong);border-radius:10px;background:var(--mc-surface,transparent);align-self:flex-start;margin-left:4px;box-sizing:border-box;}
.mc-tn-coltools-label{font-size:.78em;opacity:.62;white-space:nowrap;user-select:none;}
.mc-tn-coltools .mc-tn-boardact{width:100%;height:26px;text-align:left;justify-content:flex-start;padding:0 8px;font-size:.88em;border:1px solid var(--mc-line-strong);border-radius:6px;background:transparent;color:var(--text-color,inherit);}
.mc-tn-coltools .mc-tn-boardact:hover{background:var(--mc-hover);}
/* 7) 双栏开启时隐藏原单列内容 */
.mc-tn-split-hidden{display:none;}
/* 8) 自绘拖拽幽灵 */
.mc-tn-dragghost{position:fixed;z-index:9999;pointer-events:none;max-width:220px;padding:6px 10px!important;border:1px solid rgba(var(--mc-rgb,96,165,250),.6);border-radius:8px;background:var(--mc-surface,var(--mc-soft,#1f2430))!important;color:var(--text-color,inherit)!important;font-size:.86em!important;box-shadow:0 10px 26px rgba(0,0,0,.35)!important;opacity:.92!important;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
/* 9) list 模式图形 chip：优先级圆点 / 属性列对齐 */
.mc-tn-prio-dot{display:inline-block;width:6px;height:6px;border-radius:50%;vertical-align:middle;}
.mc-tn-prio-dot.is-high{background:#f87171;}
.mc-tn-prio-dot.is-mid{background:#fb923c;}
.mc-tn-prio-dot.is-low{background:#facc15;}
.mc-tn-prop-priority{display:flex;align-items:center;justify-content:flex-end;}
/* 10) 计数 / 完成数徽标 */
.mc-tn-prop.is-badge{padding:0 5px;border:1px solid var(--mc-line);border-radius:999px;font-size:.76em;opacity:.8;}
.mc-tn-prop-done.is-badge{color:#34d399;}
/* 11) 描述信息点 */
.mc-tn-prop-info{opacity:.8;color:var(--primary-color,inherit);font-size:.86em;}
/* 12) 双栏切换按钮：描边小按钮，is-on 只加极淡底 + 描边 + 加粗 */
.mc-tn-splitbtn{display:inline-flex;align-items:center;justify-content:center;flex:none;height:24px;padding:0 6px!important;border:1px solid var(--mc-line-strong)!important;border-radius:6px!important;background:transparent!important;color:var(--text-color,inherit)!important;cursor:pointer;font:inherit;font-size:.88em!important;line-height:1!important;transition:background .12s ease,border-color .12s ease;}
.mc-tn-splitbtn.is-on{background:rgba(var(--mc-rgb,96,165,250),.14)!important;border-color:rgba(var(--mc-rgb,96,165,250),.45)!important;color:var(--primary-color,inherit)!important;font-weight:600!important;}
/* 13) 双栏容器 / 两栏 / 拖拽分隔条 */
.mc-tn-splitwrap{flex:1 1 auto;display:flex;min-height:0;overflow:hidden;gap:0;border-top:1px solid var(--mc-line);box-sizing:border-box;}
.mc-tn-splitwrap .mc-tn-pane{display:flex;flex-direction:column;min-width:0;min-height:0;overflow:hidden!important;}
.mc-tn-pane[data-pane=left]{flex:0 0 var(--mc-tn-splitw,46%);}
.mc-tn-pane[data-pane=right]{flex:1 1 auto;border-left:1px solid var(--mc-line);}
.mc-tn-splitdivider{flex:0 0 5px!important;cursor:col-resize;background:var(--mc-line)!important;opacity:.6;border-radius:3px;transition:background .12s ease;}
.mc-tn-splitdivider:hover{background:rgba(var(--mc-rgb,96,165,250),.5)!important;}
/* 14) 双栏栏头与按钮 */
.mc-tn-splitbar{display:flex;align-items:center;gap:6px;flex:none;height:28px;padding:0 8px!important;border-bottom:1px solid var(--mc-line);font-size:.82em;opacity:.9;box-sizing:border-box;}
.mc-tn-splitstate{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;}
.mc-tn-splitbar button{flex:none;height:20px;padding:0 6px!important;border:1px solid var(--mc-line-strong)!important;border-radius:5px!important;background:transparent!important;color:var(--text-color,inherit)!important;cursor:pointer;font:inherit;font-size:.9em!important;line-height:1!important;white-space:nowrap;transition:background .12s ease,border-color .12s ease;}
.mc-tn-splitbar button:hover{background:var(--mc-hover)!important;}
.mc-tn-splitclose{margin-left:auto;}
/* 15) 左栏任务清单行 */
.mc-tn-splitlist{flex:1 1 auto;overflow:auto;padding:2px 6px;}
.mc-tn-splitrow{display:flex;align-items:center;gap:6px;min-height:26px;border-bottom:1px solid var(--mc-line);font-size:.9em!important;box-sizing:border-box;}
.mc-tn-splitrow:hover{background:var(--mc-hover);}
.mc-tn-splitrow.is-focused{box-shadow:inset 2px 0 0 var(--primary-color,rgba(var(--mc-rgb,96,165,250),.85));background:rgba(var(--mc-rgb,96,165,250),.08);outline:none;}
.mc-tn-hollow{flex:none;width:14px!important;text-align:center;opacity:.75!important;}
.mc-tn-splittitle{flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.mc-tn-splitrow .mc-tn-props.is-aligned{flex:0 0 auto;}
/* 16) 右栏 7 天日历（兼容 allday 在 grid 内 / 外两种结构） */
.mc-tn-splitcal{flex:1 1 auto;display:grid!important;grid-template-columns:repeat(7,minmax(0,1fr));grid-template-rows:auto 1fr;min-height:0;overflow:auto;font-size:.82em;}
.mc-tn-splitcal>.mc-tn-splitgrid{grid-column:1/-1;min-width:0;min-height:0;}
.mc-tn-splitallday{grid-column:1/-1;border-bottom:1px solid var(--mc-line);padding:3px 6px!important;opacity:.6!important;}
.mc-tn-splitday{display:flex;flex-direction:column;min-width:0;border-right:1px solid var(--mc-line)!important;position:relative;}
.mc-tn-splitday.is-today{background:rgba(var(--mc-rgb,96,165,250),.06);}
.mc-tn-splitdayhead{flex:none;padding:3px 4px!important;border-bottom:1px solid var(--mc-line);text-align:center;opacity:.75!important;justify-content:center!important;}
.mc-tn-splitdaybody{flex:1 1 auto;min-height:60px!important;padding:3px;display:flex;flex-direction:column;gap:2px;}
.mc-tn-splitblk{padding:2px 4px!important;border-left:2px solid rgba(var(--mc-rgb,96,165,250),.55);border-radius:4px;background:var(--mc-soft,transparent)!important;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer;transition:background .12s ease;}
.mc-tn-splitblk:hover{background:var(--mc-hover)!important;}
.mc-tn-splitmore{opacity:.6!important;font-size:.9em!important;}
.mc-tn-splitnowdot{position:absolute;left:-3px;width:7px!important;height:7px!important;border-radius:50%;background:#f87171!important;box-shadow:0 0 0 2px rgba(248,113,113,.18);pointer-events:none;z-index:2;}
/* 17) 窄窗与动效 */
@media (max-width: 900px){.mc-tn-splitwrap{--mc-tn-splitw:100%!important;flex-direction:column!important;}.mc-tn-splitwrap [data-pane=left]{flex:0 0 50%!important;}.mc-tn-splitwrap [data-pane=right]{border-left:0;border-top:1px solid var(--mc-line);}.mc-tn-splitdivider{display:none;}.mc-tn-coltools{display:none!important;}}
@media (max-width: 620px){.mc-tn-seg,.mc-tn-grouplabel,.mc-tn-groupsep,.mc-tn-filterbadge{display:none!important;}.mc-tn-splitrow .mc-tn-props.is-aligned{display:none!important;}}
@media (prefers-reduced-motion: reduce){.mc-tn-splitbtn,.mc-tn-create,.mc-tn-splitblk,.mc-tn-splitdivider{transition:none!important;}}
/* 5.4.0 实测修复：双栏左栏标题被九列属性网格挤成 0 宽（仅追加，不修改既有规则） */
.mc-tn-splitrow .mc-tn-props.is-aligned{flex:0 1 auto;max-width:52%;overflow:hidden;grid-template-columns:74px 18px 62px 70px;column-gap:3px;}
.mc-tn-splitrow .mc-tn-props.is-aligned [data-col=date]{grid-column:1}
.mc-tn-splitrow .mc-tn-props.is-aligned [data-col=priority]{grid-column:2}
.mc-tn-splitrow .mc-tn-props.is-aligned [data-col=tag]{grid-column:3}
.mc-tn-splitrow .mc-tn-props.is-aligned [data-col=file]{grid-column:4}
.mc-tn-splitrow .mc-tn-props.is-aligned [data-col]:not([data-col=date]):not([data-col=priority]):not([data-col=tag]):not([data-col=file]){display:none}
.mc-tn-splitrow .mc-tn-splittitle{flex:1 1 auto;min-width:110px;}
@media (max-width: 900px){.mc-tn-splitrow .mc-tn-props.is-aligned{max-width:44%}}
/* 5.4.1 第 10 层：状态段精简 / Filter 按钮激活态 / 视图标签管理菜单（仅追加，不修改既有规则） */
.mc-tn-state.is-compact{font-size:.78em;opacity:.55;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.mc-tn-act.is-on{background:rgba(var(--mc-rgb,96,165,250),.14);border-color:rgba(var(--mc-rgb,96,165,250),.55);color:var(--primary-color,inherit);}
.mc-tn-act.is-on:hover{background:rgba(var(--mc-rgb,96,165,250),.22);}
.mc-tn-act .mc-tn-filterbadge{flex:none;margin-left:3px;max-width:56px;}
.mc-bd-popup.mc-tn-tabmenu{min-width:236px;max-width:300px;}
.mc-bd-popup .mc-tn-tabmenu-title{font-weight:650;font-size:.9em;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.mc-bd-popup .mc-tn-tabmenu-row{display:flex;align-items:center;gap:6px;min-width:0;}
.mc-bd-popup .mc-tn-tabmenu-input{flex:1 1 0;min-width:0;}
.mc-bd-popup .mc-tn-tabmenu-actions{display:flex;flex-direction:row;align-items:center;gap:6px;flex-wrap:nowrap;margin-top:2px;}
.mc-bd-popup .mc-tn-tabmenu-btn{flex:1 1 0;min-width:0;height:27px;padding:0 8px;border:1px solid var(--mc-line-strong);border-radius:6px;background:transparent;color:var(--text-color,inherit);cursor:pointer;font:inherit;font-size:.85em;line-height:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transition:background .12s ease,border-color .12s ease,color .12s ease;}
.mc-bd-popup .mc-tn-tabmenu-btn:hover{background:var(--mc-hover);}
.mc-bd-popup .mc-tn-tabmenu-rename{border-color:rgba(var(--mc-rgb,96,165,250),.55);color:var(--primary-color,inherit);}
.mc-bd-popup .mc-tn-tabmenu-rename:hover{background:rgba(var(--mc-rgb,96,165,250),.14);}
.mc-bd-popup .mc-tn-tabmenu-del{border-color:var(--mc-danger,var(--mc-now-color,#e05252));color:var(--mc-danger,var(--mc-now-color,#e05252));background:transparent;}
.mc-bd-popup .mc-tn-tabmenu-del:hover{background:transparent;border-color:var(--mc-danger,var(--mc-now-color,#e05252));color:var(--mc-danger,var(--mc-now-color,#e05252));font-weight:600;}
@media (max-width: 620px){.mc-bd-popup .mc-tn-tabmenu-actions{flex-wrap:wrap;}.mc-bd-popup .mc-tn-tabmenu-btn{flex:1 1 calc(50% - 3px);}}
@media (prefers-reduced-motion: reduce){.mc-bd-popup .mc-tn-tabmenu-btn{transition:none;}}
/* 5.4.1 第 11 层后置覆写：拖拽手柄 + 拖放诊断探针（仅追加，不修改既有规则） */
.mc-bd-grip{flex:none;display:inline-flex;align-items:center;justify-content:center;min-width:16px;height:18px;margin:1px 0 0 -2px;padding:0 2px;border:1px solid var(--mc-line-strong);border-radius:4px;background:transparent;color:inherit;opacity:.5;font-size:.72em;line-height:1;cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-user-drag:none;}
.mc-bd-grip:hover{background:var(--mc-hover);opacity:.85;cursor:grab;}
.mc-bd-grip:active{background:var(--mc-hover);cursor:grabbing;}
.mc-bd-card.is-readonly .mc-bd-grip{display:none;}
.mc-bd-popup.mc-tn-probe-pop{min-width:250px;max-width:340px;}
.mc-bd-popup .mc-tn-probe-state{line-height:1.4;}
.mc-bd-popup .mc-tn-probe-actions{display:flex;flex-direction:row;align-items:center;gap:6px;flex-wrap:nowrap;}
.mc-bd-popup .mc-tn-probe-actions .mc-bd-pop-opt{flex:1 1 0;min-width:0;height:27px;min-height:27px;padding:0 8px;border:1px solid var(--mc-line-strong);border-radius:6px;background:transparent;color:var(--text-color,inherit);cursor:pointer;font:inherit;font-size:.85em;line-height:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transition:background .12s ease,border-color .12s ease;}
.mc-bd-popup .mc-tn-probe-actions .mc-bd-pop-opt:hover{background:var(--mc-hover);}
.mc-tn-probe-log{margin:0;padding:6px 8px;border:1px solid var(--mc-line);border-radius:6px;background:var(--mc-soft);color:inherit;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace;font-size:.74em;line-height:1.45;max-height:260px;overflow:auto;white-space:pre-wrap;word-break:break-word;user-select:text;-webkit-user-select:text;}
.mc-bd-popup .mc-tn-probe-hint{line-height:1.4;}
@media (max-width: 620px){.mc-tn-probe-log{max-height:160px;}}
@media (prefers-reduced-motion: reduce){.mc-bd-popup .mc-tn-probe-actions .mc-bd-pop-opt{transition:none;}}
/* 5.4.2 第 12 层：看板新建/管理范围设置（仅追加，不修改既有规则） */
.mc-bd-popup.mc-tn-tabmenu{max-height:80vh;}
.mc-bd-popup .mc-tn-scope-row{display:flex;align-items:center;gap:7px;}
.mc-bd-popup .mc-tn-scope-input{width:100%;}
.mc-bd-popup .mc-tn-scope-hint{line-height:1.4;opacity:.7;}
.mc-bd-popup .mc-tn-scope-row .mc-bd-pop-label{flex:0 0 76px;}
@media (max-width: 620px){.mc-bd-popup .mc-tn-scope-row{flex-direction:column;align-items:stretch;gap:4px;}.mc-bd-popup .mc-tn-scope-row .mc-bd-pop-label{flex-basis:auto;}}
/* 5.4.2 第 13 层：工作台对齐（仅追加，不修改既有规则） */
.mc-wb-row.is-aligned-542::before{left:var(--mc-wb-line,12px);top:24px;bottom:2px;width:1.5px;background:var(--mc-line-strong,rgba(127,127,127,.45));opacity:.55;}
.mc-wb-row.is-aligned-542:not(.is-sub)::before{display:none;}
.mc-wb-row.is-aligned-542 .mc-wb-check{left:4.5px;top:6px;}
.mc-wb-row.is-aligned-542.is-sub::before{left:calc(var(--mc-wb-line,12px) + var(--mc-wb-indent,0px));}
/* 5.4.2 第 14 层：双栏左栏交互 / 看板拖放锁列头 / 工作台计数去重（仅追加，不修改既有规则） */
.mc-tn-hollow-btn{cursor:pointer;border-radius:4px;transition:background .12s ease;}
.mc-tn-hollow-btn:hover{background:var(--mc-hover);}
.mc-tn-hollow-btn:focus-visible,.mc-tn-splittitle-btn:focus-visible{outline:1px solid var(--primary-color,rgba(var(--mc-rgb,96,165,250),.85));outline-offset:1px;}
.mc-tn-splittitle-btn{cursor:pointer;}
.mc-tn-splittitle-btn:hover{text-decoration:underline;}
.mc-tn-splitstate.is-compact{font-size:.82em;opacity:.72;font-weight:500;}
.mc-bd-body{padding-top:8px;}
.mc-bd-col-head.is-draglock{cursor:default;}
/* 5.4.3 第 16 层：工作台分组标题 12px 对齐（仅追加，不修改既有规则） */
.mc-wb-group-head{padding-left:12px;}
/* 5.5.0 第 18 层：手柄唯一 Pointer 拖放 + 第 19 层右键写回加固（仅追加，不修改既有规则） */
.mc-bd-card{cursor:default;}
.mc-bd-card.is-readonly{cursor:default;}
.mc-bd-grip{display:inline-block;flex:none;box-sizing:border-box;width:14px;height:18px;min-width:14px;margin:1px 2px 0 0;padding:3px;border:0;border-radius:0;background-color:transparent;background-image:radial-gradient(currentColor 1px,transparent 1px);background-size:4px 4px;background-repeat:repeat;background-origin:content-box;background-clip:content-box;background-position:0 0;color:inherit;font-size:0;line-height:0;opacity:.5;cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-user-drag:none;}
.mc-bd-grip:hover{background-color:transparent;background-image:radial-gradient(currentColor 1px,transparent 1px);background-size:4px 4px;background-repeat:repeat;background-origin:content-box;background-clip:content-box;background-position:0 0;opacity:.9;cursor:grab;}
.mc-bd-grip:active{background-color:transparent;background-image:radial-gradient(currentColor 1px,transparent 1px);background-size:4px 4px;background-repeat:repeat;background-origin:content-box;background-clip:content-box;background-position:0 0;cursor:grabbing;}
.mc-tn-grip-dragging,.mc-tn-grip-dragging *{cursor:grabbing!important;user-select:none!important;-webkit-user-select:none!important;}
.mc-bd-card.is-dragging{opacity:.45;}
.mc-bd-card.is-dragging .mc-bd-grip{opacity:1;}
.mc-bd-pop-hint.mc-bd-pop-ro550{line-height:1.4;opacity:.75;}
/* 5.5.0 第 20 层：全插件配色系统向 tasknotes 靠拢（宿主语义变量 + 低饱和 color-mix，仅追加，不修改既有规则） */
/* 1) 语义 token：优先宿主原生变量，缺失时回落到插件变量与兜底色 */
.mc-root,.mc-set-page,.mc-bd-popup,.mc-wb{
  --mc-tn-bg:var(--background-primary,var(--mc-surface,#fff));
  --mc-tn-bg2:var(--background-secondary,var(--mc-soft,rgba(127,127,127,.06)));
  --mc-tn-text:var(--text-normal,var(--text-color,inherit));
  --mc-tn-muted:var(--text-muted,rgba(127,127,127,.65));
  --mc-tn-faint:var(--text-faint,rgba(127,127,127,.45));
  --mc-tn-border:var(--background-modifier-border,var(--mc-line,rgba(127,127,127,.2)));
  --mc-tn-border-hover:var(--background-modifier-border-hover,var(--mc-line-strong,rgba(127,127,127,.35)));
  --mc-tn-hover:var(--background-modifier-hover,var(--mc-hover,rgba(127,127,127,.12)));
  --mc-tn-accent:var(--interactive-accent,var(--primary-color,#60a5fa));
  --mc-tn-on-accent:var(--text-on-accent,#fff);
  --mc-tn-c-red:var(--color-red,#e05252);
  --mc-tn-c-orange:var(--color-orange,#ea580c);
  --mc-tn-c-yellow:var(--color-yellow,#ca8a04);
  --mc-tn-c-green:var(--color-green,#16a34a);
  --mc-tn-c-cyan:var(--color-cyan,#0891b2);
  --mc-tn-c-blue:var(--color-blue,#2563eb);
  --mc-tn-c-purple:var(--color-purple,#7c3aed);
  --mc-tn-c-pink:var(--color-pink,#db2777);
}
/* 2) 看板：中性表面 + 1px hairline；状态列仅 5% 低饱和底色，拖放高亮 10% + 1px 描边 */
.mc-bd-col{border:1px solid var(--mc-tn-border);border-top:1px solid var(--mc-tn-border);background:var(--mc-tn-bg2);transition:background .12s ease,border-color .12s ease,box-shadow .12s ease;}
.mc-bd-col.is-status-colored{background:color-mix(in srgb,var(--tn-kanban-status-color,var(--mc-tn-accent)) 5%,var(--mc-tn-bg2));}
.mc-bd-col.is-over{background:color-mix(in srgb,var(--tn-kanban-status-color,var(--mc-tn-accent)) 10%,var(--mc-tn-bg2));box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--tn-kanban-status-color,var(--mc-tn-accent)) 55%,transparent);}
.mc-bd-col-head{background:transparent;}
.mc-bd-col-title{color:var(--mc-tn-text);}
.mc-bd-count{border:1px solid var(--mc-tn-border);background:var(--mc-tn-hover);color:var(--mc-tn-muted);}
.mc-bd-wip{color:var(--mc-tn-c-red);}
.mc-bd-card{border:1px solid var(--mc-tn-border);border-left:2px solid var(--mc-bd-accent,var(--mc-tn-accent));background:var(--mc-tn-bg);color:var(--mc-tn-text);box-shadow:none;transition:box-shadow .15s ease,border-color .15s ease,opacity .15s ease;}
.mc-bd-card:hover{border-top-color:var(--mc-tn-border-hover);border-right-color:var(--mc-tn-border-hover);border-bottom-color:var(--mc-tn-border-hover);box-shadow:0 1px 3px rgba(0,0,0,.06);transform:none;}
.mc-bd-chip{border:1px solid var(--mc-tn-border);background:var(--mc-tn-bg2);color:var(--mc-tn-muted);}
.mc-bd-popup{border:1px solid var(--mc-tn-border);background:var(--mc-tn-bg);color:var(--mc-tn-text);box-shadow:0 8px 24px rgba(0,0,0,.18);}
.mc-bd-popup.is-anchored{border-color:var(--mc-tn-border-hover);box-shadow:0 8px 24px rgba(0,0,0,.18);}
.mc-bd-pop-title{color:var(--mc-tn-text);}
.mc-bd-pop-label,.mc-bd-pop-sec{color:var(--mc-tn-muted);}
.mc-bd-pop-opt{border:1px solid var(--mc-tn-border);background:var(--mc-tn-bg2);color:var(--mc-tn-text);}
.mc-bd-pop-opt:hover{background:var(--mc-tn-hover);}
.mc-bd-pop-opt.is-on{border-color:color-mix(in srgb,var(--mc-tn-accent) 45%,transparent);background:color-mix(in srgb,var(--mc-tn-accent) 12%,transparent);color:var(--mc-tn-accent);}
.mc-bd-pop-save{border:1px solid var(--mc-tn-border);background:var(--mc-tn-bg2);color:var(--mc-tn-text);}
.mc-bd-pop-save:hover{background:color-mix(in srgb,var(--mc-tn-accent) 12%,transparent);border-color:color-mix(in srgb,var(--mc-tn-accent) 45%,transparent);color:var(--mc-tn-accent);}
.mc-bd-pop-item{background:transparent;color:var(--mc-tn-text);}
.mc-bd-pop-item:hover{background:var(--mc-tn-hover);}
/* 3) 工具行 / 列表 / 双栏：透明底 + 语义边框，激活态用低饱和 color-mix 与 accent 文字 */
.mc-tn-tab,.mc-tn-act,.mc-tn-boardact,.mc-tn-weekbar button{background:transparent;border:1px solid var(--mc-tn-border);color:var(--mc-tn-text);}
.mc-tn-tab:hover,.mc-tn-act:hover,.mc-tn-boardact:hover,.mc-tn-weekbar button:hover{background:var(--mc-tn-hover);}
.mc-tn-tab.is-on,.mc-tn-act.is-on{background:color-mix(in srgb,var(--mc-tn-accent) 12%,transparent);border-color:color-mix(in srgb,var(--mc-tn-accent) 45%,transparent);color:var(--mc-tn-accent);}
.mc-tn-tab.is-on:hover,.mc-tn-act.is-on:hover{background:color-mix(in srgb,var(--mc-tn-accent) 18%,transparent);}
.mc-tn-tab[data-scope=preset],.mc-tn-tab[data-scope=board]{border-color:var(--mc-tn-border);}
.mc-tn-tab.is-on[data-scope=preset],.mc-tn-tab.is-on[data-scope=board]{border-color:color-mix(in srgb,var(--mc-tn-accent) 45%,transparent);}
.mc-tn-act.mc-tn-create{border-color:color-mix(in srgb,var(--mc-tn-accent) 45%,transparent);}
.mc-tn-act.mc-tn-create:hover{background:var(--mc-tn-hover);}
.mc-tn-coltools{border:1px dashed var(--mc-tn-border);background:transparent;}
.mc-tn-coltools .mc-tn-boardact{border:1px solid var(--mc-tn-border);background:transparent;color:var(--mc-tn-text);}
.mc-tn-coltools .mc-tn-boardact:hover{background:var(--mc-tn-hover);}
.mc-tn-splitbtn{border:1px solid var(--mc-tn-border)!important;background:transparent!important;color:var(--mc-tn-text)!important;}
.mc-tn-splitbtn.is-on{background:color-mix(in srgb,var(--mc-tn-accent) 12%,transparent)!important;border-color:color-mix(in srgb,var(--mc-tn-accent) 45%,transparent)!important;color:var(--mc-tn-accent)!important;}
.mc-tn-day.is-today{background:color-mix(in srgb,var(--mc-tn-accent) 10%,transparent);}
.mc-tn-day.is-today .mc-tn-num{background:var(--mc-tn-accent);color:var(--mc-tn-on-accent);}
.mc-tn-day.is-filtered{background:color-mix(in srgb,var(--mc-tn-accent) 12%,transparent);outline:1px solid color-mix(in srgb,var(--mc-tn-accent) 45%,transparent);color:var(--mc-tn-accent);}
.mc-tn-row.is-focused{background:color-mix(in srgb,var(--mc-tn-accent) 8%,transparent);outline:2px solid color-mix(in srgb,var(--mc-tn-accent) 45%,transparent);outline-offset:-2px;color:var(--mc-tn-accent);}
.mc-tn-search:focus{border-color:color-mix(in srgb,var(--mc-tn-accent) 55%,transparent);}
.mc-tn-dot{background:var(--mc-tn-c-yellow);}
.mc-tn-dot.is-warn{background:var(--mc-tn-c-orange);}
.mc-tn-dot.is-hot{background:var(--mc-tn-c-red);}
.mc-tn-prio-dot.is-high{background:var(--mc-tn-c-red);}
.mc-tn-prio-dot.is-mid{background:var(--mc-tn-c-orange);}
.mc-tn-prio-dot.is-low{background:var(--mc-tn-c-yellow);}
.mc-tn-prop-done,.mc-tn-prop-done.is-badge{color:var(--mc-tn-c-green);}
.mc-tn-nowline{background:var(--mc-tn-c-red);}
.mc-tn-nowdot{background:var(--mc-tn-c-red);box-shadow:0 0 0 2px color-mix(in srgb,var(--mc-tn-c-red) 18%,transparent);}
.mc-tn-splitnowdot{background:var(--mc-tn-c-red)!important;box-shadow:0 0 0 2px color-mix(in srgb,var(--mc-tn-c-red) 18%,transparent);}
.mc-tn-dragghost{border:1px solid var(--mc-tn-border-hover,var(--mc-line-strong,rgba(127,127,127,.35)))!important;background:var(--mc-tn-bg,var(--mc-surface,var(--background-primary,#fff)))!important;color:var(--mc-tn-text,var(--text-normal,var(--text-color,inherit)))!important;box-shadow:0 2px 8px rgba(0,0,0,.12)!important;}
.mc-tn-splitblk{background:var(--mc-soft)!important;border-left:2px solid color-mix(in srgb,var(--mc-tn-accent) 55%,transparent);}
.mc-tn-splitday.is-today{background:color-mix(in srgb,var(--mc-tn-accent) 6%,transparent);}
.mc-tn-splitrow.is-focused{background:color-mix(in srgb,var(--mc-tn-accent) 8%,transparent);box-shadow:inset 2px 0 0 var(--mc-tn-accent);outline:none;color:var(--mc-tn-accent);}
.mc-tn-splitdivider:hover{background:color-mix(in srgb,var(--mc-tn-accent) 50%,transparent)!important;}
.mc-tn-dayhead{color:var(--mc-tn-accent);border-left-color:color-mix(in srgb,var(--mc-tn-accent) 55%,transparent);}
/* 4) 工作台与设置页：工作台色彩变量改走宿主语义 token，设置页遵循宿主背景 */
.mc-wb{--mc-wb-accent:var(--mc-tn-accent);--mc-wb-hover:var(--mc-tn-hover);--mc-wb-control:var(--mc-tn-bg2);--mc-wb-form:var(--mc-tn-bg);--mc-wb-overdue:var(--mc-tn-c-red);--mc-wb-done:var(--mc-tn-c-green);--mc-wb-process:var(--mc-tn-c-orange);--mc-wb-muted:var(--mc-tn-muted);}
.mc-set-row{border-bottom-color:var(--mc-tn-border);}
.mc-set-check{accent-color:var(--mc-tn-accent);}
.mc-set-page{background:var(--background-primary,var(--mc-surface,transparent));color:var(--mc-tn-text);}
/* 5) 日历：保留 --mc-rgb 机制（事件块不动），仅强调色改用 color-mix + accent token */
.mc-cell.mc-today{background:linear-gradient(color-mix(in srgb,var(--mc-tn-accent) 11%,var(--mc-tn-bg)),color-mix(in srgb,var(--mc-tn-accent) 11%,var(--mc-tn-bg))),var(--mc-tn-bg);box-shadow:inset 0 0 0 2px color-mix(in srgb,var(--mc-tn-accent) 55%,transparent);}
.mc-time-col-today{background-color:color-mix(in srgb,var(--mc-tn-accent) 5%,transparent);}
.mc-input:focus,.mc-textarea:focus,.mc-set-input:focus{border-color:var(--mc-tn-accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--mc-tn-accent) 18%,transparent);}
/* 5.5.0 第 21 层：新建看板浮层加宽 + 设置页「看板」管理区块 */
.mc-bd-popup.mc-tn-newwide550{min-width:400px;max-width:460px;max-height:86vh;}
.mc-bd-popup.mc-tn-newwide550 .mc-bd-pop-label{flex:0 0 92px;}
.mc-bd-popup.mc-tn-newwide550 .mc-bd-pop-row{align-items:flex-start;}
.mc-bd-popup .mc-bd-input.mc-tn-scope-area{height:auto;min-height:38px;resize:vertical;line-height:1.4;padding:4px 6px;}
.mc-bd-popup.mc-tn-tabmenu{min-width:280px;max-width:360px;}
.mc-set-body .mc-set-boards550{display:flex;flex-direction:column;gap:10px;margin-bottom:14px;padding-bottom:14px;border-bottom:1px solid var(--mc-tn-border,var(--mc-line));}
.mc-set-boards550-head{display:flex;align-items:center;gap:10px;}
.mc-set-boards550-title{flex:1 1 auto;font-weight:650;font-size:.95em;}
.mc-set-boards550-head .mc-set-btn{flex:none;}
.mc-set-boards550-note{font-size:.8em;line-height:1.5;opacity:.62;}
.mc-set-bcard550{display:flex;flex-direction:column;gap:7px;padding:10px;border:1px solid var(--mc-tn-border,var(--mc-line));border-radius:8px;background:var(--mc-tn-bg2,transparent);}
.mc-set-bcard550.is-active{border-color:color-mix(in srgb,var(--mc-tn-accent,var(--primary-color,#60a5fa)) 55%,transparent);}
.mc-set-bcard550-head{display:flex;align-items:center;gap:6px;}
.mc-set-bcard550-name{flex:1 1 180px;min-width:100px;font-weight:600;}
.mc-set-bcard550-badge{flex:none;padding:1px 6px;border:1px solid color-mix(in srgb,var(--mc-tn-accent,var(--primary-color,#60a5fa)) 45%,transparent);border-radius:999px;font-size:.72em;color:var(--mc-tn-accent,var(--primary-color,inherit));}
.mc-set-bcard550-btn{flex:none;height:24px;padding:0 8px;border:1px solid var(--mc-tn-border-hover,var(--mc-line-strong));border-radius:5px;background:transparent;color:inherit;cursor:pointer;font:inherit;font-size:.8em;white-space:nowrap;}
.mc-set-bcard550-btn:hover{background:var(--mc-tn-hover,var(--mc-hover));}
.mc-set-bcard550-btn.is-del{border-color:var(--mc-tn-c-red,var(--mc-danger,#e05252));color:var(--mc-tn-c-red,var(--mc-danger,#e05252));}
.mc-set-bcard550-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:6px 10px;}
.mc-set-bcard550-field{display:flex;align-items:center;gap:6px;min-width:0;}
.mc-set-bcard550-field>span{flex:0 0 68px;font-size:.8em;opacity:.7;}
.mc-set-bcard550-field>input,.mc-set-bcard550-field>select,.mc-set-bcard550-field>textarea{flex:1 1 0;min-width:0;}
.mc-set-bcard550-area{height:auto;min-height:38px;resize:vertical;line-height:1.4;padding:4px 6px;}
.mc-set-bcard550-summary{font-size:.76em;opacity:.58;}
@media (max-width:620px){.mc-bd-popup.mc-tn-newwide550{min-width:0;max-width:calc(100vw - 16px);}.mc-bd-popup.mc-tn-newwide550 .mc-bd-pop-row{flex-direction:column;align-items:stretch;gap:3px;}.mc-bd-popup.mc-tn-newwide550 .mc-bd-pop-label{flex-basis:auto;}.mc-set-bcard550-grid{grid-template-columns:1fr;}}
/* 5.6.0 第 23 层：列表勾选对齐 / 卡片菜单来源行与删除项 / 看板空态 */
.mc-tn-row.is-table .mc-list-event{padding:3px 8px 3px 10px;gap:6px;align-items:center;}
.mc-tn-row.is-table .mc-list-event .mc-event-check{flex:0 0 14px;width:14px;height:14px;margin:0 2px 0 0;position:relative;z-index:1;}
.mc-tn-row.is-table .mc-list-event .mc-event-title{flex:1 1 auto;min-width:0;}
.mc-list-row .mc-tn-row{padding-top:0;padding-bottom:0;}
.mc-bd-popup .mc-bd-pop-src.mc-bd-pop-srcrow{display:block;width:100%;text-align:left;border:0;border-radius:5px;background:transparent;padding:5px 7px;color:var(--mc-tn-text,inherit);}
.mc-bd-popup .mc-bd-pop-src.mc-bd-pop-srcrow:hover{background:var(--mc-tn-hover,var(--mc-hover));}
.mc-bd-popup .mc-bd-pop-sep552{height:1px;margin:4px 0;background:var(--mc-tn-border,var(--mc-line));}
.mc-bd-popup .mc-bd-pop-del552{color:var(--mc-tn-c-red,var(--mc-danger,#e05252));}
.mc-bd-popup .mc-bd-pop-del552:hover{background:color-mix(in srgb,var(--mc-tn-c-red,var(--mc-danger,#e05252)) 12%,transparent);}
.mc-bd-popup .mc-bd-pop-del552.is-armed{font-weight:650;border:1px solid color-mix(in srgb,var(--mc-tn-c-red,var(--mc-danger,#e05252)) 55%,transparent);}
.mc-bd-empty552{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;min-height:180px;padding:24px 12px;border:1px dashed var(--mc-tn-border,var(--mc-line));border-radius:10px;color:var(--mc-tn-muted,inherit);}
.mc-bd-empty552 .mc-bd-empty-msg552{font-size:.92em;opacity:.8;}
.mc-set-boards550-empty{font-size:.82em;opacity:.62;padding:8px 2px;}
/* 5.6.0 第 24 层：范围选择器（多选 chip + 搜索 + 目录树 / #tag 建议） */
.mc-sp-orig552{display:none!important;}
.mc-sp552{display:flex;flex-direction:column;gap:4px;flex:1 1 auto;min-width:0;font-size:.92em;}
.mc-set-bcard550-field>.mc-sp552{flex:1 1 0;min-width:0;}
.mc-bd-popup .mc-bd-pop-row>.mc-sp552{flex:1 1 auto;min-width:0;}
.mc-bd-popup .mc-tn-scope-row>.mc-sp552{flex:1 1 auto;min-width:0;}
.mc-sp-chips552{display:flex;flex-wrap:wrap;gap:4px;}
.mc-sp-chips552:empty{display:none;}
.mc-sp-chip552{display:inline-flex;align-items:center;gap:2px;max-width:100%;padding:1px 4px 1px 7px;border:1px solid var(--mc-tn-border);border-radius:999px;line-height:1.5;font-size:.86em;background:transparent;}
.mc-sp-chiptx552{max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.mc-sp-chipx552{flex:none;width:15px;height:15px;padding:0;border:0;border-radius:50%;background:transparent;color:inherit;cursor:pointer;opacity:.65;line-height:15px;font-size:12px;font-family:inherit;}
.mc-sp-chipx552:hover{opacity:1;background:var(--mc-tn-hover);}
.mc-sp-bar552{display:flex;align-items:center;gap:4px;}
.mc-sp-in552{flex:1 1 auto;min-width:0;height:26px;padding:0 7px;border:1px solid var(--mc-tn-border);border-radius:5px;background:transparent;color:inherit;font:inherit;font-size:.92em;}
.mc-sp-in552:focus{outline:none;border-color:var(--mc-tn-accent);}
.mc-sp-treebtn552{flex:none;height:26px;padding:0 7px;border:1px solid var(--mc-tn-border);border-radius:5px;background:transparent;color:inherit;cursor:pointer;font-family:inherit;font-size:.86em;white-space:nowrap;}
.mc-sp-treebtn552:hover{background:var(--mc-tn-hover);}
.mc-sp-treebtn552.is-on{border-color:var(--mc-tn-accent);color:var(--mc-tn-accent);}
.mc-sp-sug552,.mc-sp-tree552{border:1px solid var(--mc-tn-border);border-radius:6px;background:var(--mc-tn-bg);color:var(--mc-tn-text);}
.mc-sp-sug552:empty,.mc-sp-tree552:empty{display:none;}
.mc-sp-sug552.is-off,.mc-sp-tree552.is-off{display:none;}
.mc-sp-sug552{max-height:176px;overflow:auto;}
.mc-sp-tree552{max-height:176px;overflow:auto;}
.mc-sp-row552{display:flex;align-items:center;gap:4px;min-height:24px;padding:0 4px;cursor:pointer;white-space:nowrap;}
.mc-sp-row552:hover{background:var(--mc-tn-hover);}
.mc-sp-caret552{flex:none;width:16px;height:20px;padding:0;border:0;background:transparent;color:inherit;opacity:.6;cursor:pointer;font-size:10px;line-height:1;}
.mc-sp-caret552.is-leaf{visibility:hidden;pointer-events:none;}
.mc-sp-cb552{flex:none;width:13px;height:13px;margin:0;}
.mc-sp-nm552{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;font-size:.92em;}
.mc-sp-row552.is-on .mc-sp-nm552{font-weight:600;}
.mc-sp-hash552{flex:none;width:12px;text-align:center;opacity:.55;font-size:.86em;}
.mc-sp-empty552{padding:6px 8px;opacity:.6;font-size:.86em;}
@media (max-width:620px){.mc-sp-treebtn552{display:inline-block;}.mc-bd-popup .mc-bd-pop-row>.mc-sp552{flex:1 1 100%;}}

/* 5.8.0 第 26 层：工作台层级树线 / 悬停父子链高亮 / 今日已完成 */
.mc-wb-row.is-aligned-542 .mc-wb-check{left:calc(4.5px + var(--mc-wb-indent,0px));}
.mc-wb-row.is-aligned-542.is-sub::before{display:none;}
.mc-wb-row.is-aligned-542 .mc-wb-main,.mc-wb-row.is-aligned-542 .mc-wb-more{position:relative;z-index:1;}
.mc-wb-guides580{position:absolute;left:0;top:0;right:0;bottom:0;pointer-events:none;z-index:0;}
.mc-wb-guide580{position:absolute;display:block;pointer-events:none;border-radius:1px;background:var(--mc-line-strong,rgba(127,127,127,.42));opacity:.72;transition:background-color .12s ease,opacity .12s ease;}
.mc-wb-guide580-v{width:1.5px;}
.mc-wb-guide580-h{height:1.5px;}
.mc-wb-row.is-chain580{background:rgba(var(--mc-rgb,96,165,250),.07);}
.mc-wb-row.is-chain580 .mc-wb-guide580{background:var(--mc-wb-accent,var(--mc-tn-accent,#60a5fa));opacity:1;}
.mc-wb-row.is-chain580 .mc-wb-check{border-color:var(--mc-wb-accent,var(--mc-tn-accent,#60a5fa));}
.mc-wb-row.is-chain-self580{background:var(--mc-wb-hover,var(--mc-hover));}
@media (prefers-reduced-motion: reduce){.mc-wb-guide580{transition:none;}}

/* 5.11.0 第 29 层：树线圆角拐角与路径高亮 */
.mc-wb-guide580-l{background:none;border-left:1.5px solid var(--mc-line-strong,rgba(127,127,127,.42));border-bottom:1.5px solid var(--mc-line-strong,rgba(127,127,127,.42));border-bottom-left-radius:6px;}
.mc-wb-guide580.is-on580{background:var(--mc-wb-accent,var(--mc-tn-accent,#60a5fa));opacity:1;}
.mc-wb-guide580-l.is-on580{background:none;border-color:var(--mc-wb-accent,var(--mc-tn-accent,#60a5fa));}
.mc-wb-row.is-path580{background:rgba(var(--mc-rgb,96,165,250),.07);}
.mc-wb-row.is-path580 .mc-wb-check{border-color:var(--mc-wb-accent,var(--mc-tn-accent,#60a5fa));}
@media (prefers-reduced-motion: reduce){.mc-wb-guide580.is-on580,.mc-wb-guide580-l{transition:none;}}

/* 5.12.0：模式分段开关（日历 | 看板）+ 工具栏按钮盒模型锁定（宿主样式会把 .toolbar-button 的内边距压成 0，文字会贴边溢出圆角边框） */
.mc-toolbar .mc-bd-switch{display:none!important;}
.mc-toolbar .toolbar-button{box-sizing:border-box!important;flex:0 0 auto!important;width:auto!important;max-width:none!important;height:auto!important;min-height:26px!important;padding:3px 10px!important;font-size:.86em!important;line-height:1.2!important;white-space:nowrap!important;overflow:visible!important;text-overflow:clip!important;}
.mc-toolbar .toolbar-button.mc-icon-btn{padding:4px 9px!important;}
.mc-toolbar .mc-view-select{box-sizing:border-box!important;flex:0 0 auto!important;width:auto!important;min-height:26px!important;padding:2px 6px!important;font-size:.86em!important;}
.mc-toolbar .mc-mode-seg{display:inline-flex;align-items:center;flex:0 0 auto;gap:2px;height:26px;padding:2px;border:1px solid var(--mc-line-strong,rgba(127,127,127,.34));border-radius:8px;background:var(--mc-soft,rgba(127,127,127,.09));box-sizing:border-box;}
.mc-toolbar .mc-mode-btn{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;height:20px;margin:0;padding:0 10px!important;border:0;border-radius:6px;background:transparent;color:var(--text-color,inherit);cursor:pointer;font:inherit;font-size:.86em;line-height:1!important;white-space:nowrap!important;box-sizing:border-box!important;opacity:.72;transition:background .12s ease,opacity .12s ease;}
.mc-toolbar .mc-mode-btn:hover{opacity:1;background:rgba(var(--mc-rgb,96,165,250),.12);}
.mc-toolbar .mc-mode-btn.is-on{background:rgba(var(--mc-rgb,96,165,250),.22);opacity:1;font-weight:650;}
.mc-toolbar .mc-mode-btn:focus-visible{outline:1.5px solid var(--mc-wb-accent,var(--mc-tn-accent,#60a5fa));outline-offset:1px;}
@media (prefers-reduced-motion: reduce){.mc-toolbar .mc-mode-btn{transition:none;}}
/* 5.13.0 第 31 层：圆角统一 6px + 模式控件矩阵 + 筛选弹层时间筛选 */
.mc-tn-tab,.mc-tn-tab-add,.mc-bd-title,.mc-filter,.mc-tn-filterbadge{border-radius:6px!important;}
.mc-toolbar .mc-mode-seg{border-radius:6px!important;}
.mc-toolbar .toolbar-button,.mc-toolbar .mc-view-select{border-radius:6px!important;}
.mc-vmode-noncal513 .mc-filters{display:none!important;}
.mc-mode-hide513{display:none!important;}
.mc-toolbar.is-board>.mc-bd-nav-hide.mc-keep-new513{display:inline-flex;align-items:center;}
.mc-bd-pop-range513{display:flex;align-items:center;gap:4px;flex:1 1 0;min-width:0;}
.mc-bd-date513{flex:1 1 0;min-width:0;}
.mc-bd-pop-dash513{flex:none;opacity:.55;}
.mc-bd-timeblock513{display:flex;flex-direction:column;gap:6px;}

/* 5.13.4 第 37 层：时间网格列宽自适应 + 横向滚动（周 / 日 / 3 日） */
.mc-time-grid.mc-hscroll5135{overflow-x:auto;overflow-y:auto;}
.mc-hscroll5135 .mc-time-head,.mc-hscroll5135 .mc-time-body,.mc-hscroll5135 .mc-time-allday{flex-shrink:0;}
.mc-hscroll5135 .mc-time-gutter,.mc-hscroll5135 .mc-allday-gutter{position:sticky;left:0;z-index:30;background:var(--mc-surface,#fff);}

/* 5.13.5 第 39 层：议程 / 甘特下工具行仅剩双栏按钮，靠右与显示段相邻 */
.mc-tn-tabs.mc-tabs-right515{justify-content:flex-end;}
/* __CSS_ANCHOR__ */
`;

    // ---------------------------------------------------------------------------
  // 0.4.0 右侧今日工作台：快捷输入 / 了解当前 / 查看今天
  // 唯一真值仍是笔记源行；这里只做分组、显示与就地写回，不新增任何日期字段。
  // ---------------------------------------------------------------------------
  var QUICK_DATE_KEYS = {
    'due:': '\uD83D\uDCC5', 'start:': '\uD83D\uDEEB', 'scheduled:': '\u23F3',
    'done:': '\u2705', 'repeat:': '\uD83D\uDD01', 'recurring:': '\uD83D\uDD01'
  };
  var QUICK_PRIORITY = ['\uD83D\uDD3A', '\u23EB', '\uD83D\uDD3C', '\uD83D\uDD3D', '\u23EC'];

  function quickDate(word) {
    var n = new Date();
    var d = new Date(n.getFullYear(), n.getMonth(), n.getDate(), 12);
    var w = String(word || '').toLowerCase();
    if (w === 'today' || w === '\u4ECA\u5929') return dateKey(d);
    if (w === 'tomorrow' || w === '\u660E\u5929') return dateKey(addDays(d, 1));
    if (w === 'yesterday' || w === '\u6628\u5929') return dateKey(addDays(d, -1));
    return '';
  }

  // 把一行输入拆成「标题 + 现有日期标记」，不引入新的日期语义：
  // 识别 due:/start:/scheduled:/done:/repeat: 与 today/tomorrow/yesterday，
  // 优先级、重复、#标签等 emoji/文本原样保留在标题里，交给 parseLine 处理。
  function parseQuickEntry(input) {
    var s = String(input || '').trim();
    if (!s) return null;
    var date = '';
    var extras = [];
    s = s.replace(/(due|start|scheduled|done|repeat|recurring)\s*[:：]\s*([\w\u4e00-\u9fa5-]+)/gi, function (all, k, v) {
      var emoji = QUICK_DATE_KEYS[String(k).toLowerCase() + ':'];
      var d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : quickDate(v);
      if (d && (k.toLowerCase() === 'due' || k.toLowerCase() === 'start' || k.toLowerCase() === 'scheduled')) {
        // 日历只按一个日期字段分桶，因此三种说法都收敛到 settings.dateField 的标记
        if (!date) date = d;
      } else if (emoji && d) extras.push(emoji + ' ' + d);
      else if (emoji) extras.push(emoji);
      return ' ';
    });
    s = s.replace(/(today|tomorrow|yesterday|\u4ECA\u5929|\u660E\u5929|\u6628\u5929)/gi, function (all) {
      var d = quickDate(all);
      if (d && !date) date = d;
      return ' ';
    });
    var title = s.replace(/\s+/g, ' ').trim();
    if (!title) return null;
    if (!date) date = dateKey(new Date());
    var marker = DATE_EMOJI[settings.dateField] || DATE_EMOJI.scheduled;
    var line = '- [ ] ' + title;
    if (extras.length) line += ' ' + extras.join(' ');
    line += ' ' + marker + ' ' + date;
    return { line: line, title: title, date: date };
  }

  // 落点：默认宿主日记目录；配置了 Inbox 时追加到该笔记的指定 section。
  async function submitQuickEntry(text) {
    var q = parseQuickEntry(text);
    if (!q || !q.title) return false;
    var target = String(settings.panelInbox || '').trim();
    if (target) {
      var exists = ctxRef.vault.exists ? await ctxRef.vault.exists(target) : true;
      if (!exists && ctxRef.vault.create) await ctxRef.vault.create(target, '');
      var arr = String(await readTextOf(target) || '').split('\n');
      if (!arr.length || (arr.length === 1 && !arr[0])) arr = [];
      var section = String(settings.panelSection || '').trim().replace(/^#+\s*/, '');
      if (section) {
        var at = -1;
        for (var i = 0; i < arr.length; i++) {
          if (arr[i].trim().replace(/^#+\s*/, '') === section) { at = i; break; }
        }
        if (at >= 0) {
          var j = at + 1;
          while (j < arr.length && !arr[j].trim()) j++;
          arr.splice(j, 0, q.line);
        } else arr.push('', '## ' + section, q.line);
      } else arr.push(q.line);
      await writeLines(target, arr);
    } else {
      await appendToDaily(q.date, q.line);
    }
    invalidateDaily();
    await rebuild();
    toast(T('已添加「' + q.title + '」', 'Added "' + q.title + '"'));
    return true;
  }

  // 今天 / 逾期 / 未排期 / 未来：全是派生数据，重绘即重算，不落盘。
  function wbEvents() {
    var today = dateKey(new Date());
    var hidden = String(settings.hiddenStatuses || '').split(/[,，\s]+/).filter(Boolean);
    var hiddenSources = calState.hiddenSources || {};
    var all = store.base.concat(store.backlog).filter(function (ev) {
      if (!ev || hiddenSources[ev.source]) return false;
      if (!settings.showCompleted && ev.status === 'done') return false;
      if (hidden.indexOf(ev.statusRaw) >= 0) return false;
      return true;
    });
    var groups = { today: [], overdue: [], unplanned: [], upcoming: [] };
    all.forEach(function (ev) {
      var d = ev.date || '';
      if (!d) { if (ev.status !== 'done') groups.unplanned.push(ev); return; }
      if (d < today) { if (ev.status !== 'done') groups.overdue.push(ev); }
      else if (d === today) groups.today.push(ev);
      else groups.upcoming.push(ev);
    });
    var cmp = function (a, b) {
      return String(a.date || '').localeCompare(String(b.date || '')) || String(a.title || '').localeCompare(String(b.title || ''));
    };
    Object.keys(groups).forEach(function (k) { groups[k].sort(cmp); });
    groups.all = all;
    groups.key = today;
    return groups;
  }

  function wbDateMenu(ev, anchor, btn) {
    var old = anchor.querySelector('.mc-wb-menu');
    if (old) { if (old.__mcClose) old.__mcClose(); return; }
    var menu = el('div', 'mc-wb-menu');
    // 浮动菜单用 fixed 定位到触发按钮附近：不受父行 opacity 与滚动区裁剪影响
    var anchorRect = null;
    if (btn && btn.getBoundingClientRect) {
      var r = btn.getBoundingClientRect();
      var vw = (typeof window !== 'undefined' && window.innerWidth) || 9999;
      anchorRect = r;
      menu.style.left = Math.max(8, Math.min(r.right - 168, vw - 176)) + 'px';
      menu.style.top = (r.bottom + 4) + 'px';
    }
    var closeMenu = function () {
      menu.remove();
      if (typeof document !== 'undefined') document.removeEventListener('click', closeOutside, true);
    };
    var closeOutside = function (e) { if (!menu.contains(e.target)) closeMenu(); };
    menu.__mcClose = closeMenu;
    if (typeof document !== 'undefined') document.addEventListener('click', closeOutside, true);
    var today = dateKey(new Date());
    var opts = [
      [T('改到今天', 'Move to today'), today],
      [T('改到明天', 'Move to tomorrow'), dateKey(addDays(new Date(), 1))],
      [T('顺延 7 天', 'Postpone 7 days'), dateKey(addDays(new Date(), 7))],
      [T('按原日期 +7 天', 'Shift original date +7 days'), ev.date ? dateKey(addDays(fromKey(ev.date), 7)) : '']
    ];
    opts.forEach(function (o) {
      if (!o[1]) return;
      var b = el('button', 'mc-wb-menu-item', o[0]);
      b.type = 'button';
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        closeMenu();
        if (!ev.writable || ev.virtual) { toast(T('该来源不支持改期', 'This source cannot be rescheduled')); return; }
        void reschedule(ev.id, o[1]);
      });
      menu.append(b);
    });
    var jump = el('button', 'mc-wb-menu-item mc-wb-menu-jump', T('打开原笔记', 'Open source note'));
    jump.type = 'button';
    jump.addEventListener('click', function (e) { e.stopPropagation(); closeMenu(); void openEvent(ev); });
    menu.append(jump);
    anchor.append(menu);
    // 靠近视口底部时上翻，保证「打开原笔记」这一项完整可见
    if (anchorRect) {
      var mh = menu.offsetHeight || 150;
      var vh = (typeof window !== 'undefined' && window.innerHeight) || 9999;
      if (anchorRect.bottom + 4 + mh > vh - 8) {
        menu.style.top = Math.max(8, anchorRect.top - mh - 4) + 'px';
      }
    }
  }

  function wbRow(ev, group) {
    var isOverdue = ev.status !== 'done' && ev.date && ev.date < dateKey(new Date());
    var row = el('div', 'mc-wb-row' + (ev.status === 'done' ? ' is-done' : '') + (isOverdue ? ' is-overdue' : '') + (ev.virtual || !ev.writable ? ' is-readonly' : '') + (group ? ' is-' + group : ''));
    row.tabIndex = 0;
    row.setAttribute('data-event-id', ev.id);
    decorateColor(row, ev);
    row.append(makeCheckBox(ev, 'mc-wb-check'));
    var main = el('div', 'mc-wb-main');
    var text = el('button', 'mc-wb-text', coreTitleOf(ev) || ev.title || T('未命名任务', 'Untitled task'));
    text.type = 'button';
    text.addEventListener('click', function (e) { e.stopPropagation(); void openEvent(ev); });
    main.append(text);
    var meta = el('div', 'mc-wb-meta');
    if (ev.date) meta.append(el('span', 'mc-wb-chip', ev.date + (group === 'overdue' ? ' · ' + T('逾期', 'Overdue') : '')));
    if (ev.priority) meta.append(el('span', 'mc-wb-chip', ev.priority));
    var tag = tagOf(ev);
    if (tag) meta.append(el('span', 'mc-wb-chip', '#' + tag));
    if (ev.path) {
      var parts = String(ev.path).split('/');
      meta.append(el('span', 'mc-wb-chip mc-wb-file', parts[parts.length - 1].replace(/\.md$/, '')));
    }
    main.append(meta);
    row.append(main);
    var more = el('button', 'mc-wb-more', '\u22EF');
    more.type = 'button';
    more.title = T('改期 / 打开原笔记', 'Reschedule / open source note');
    more.addEventListener('click', function (e) { e.stopPropagation(); wbDateMenu(ev, row, more); });
    row.append(more);
    row.addEventListener('keydown', function (e) {
      if (e.key === ' ' || e.key === 'Spacebar') {
        e.preventDefault();
        if (ev.virtual || !ev.writable) { toast(T('该来源不支持直接勾选', 'This source cannot be checked directly')); return; }
        void toggleTask(ev.id);
      }
    });
    return row;
  }

  function wbGroup(box, title, list, key, count) {
    if (!list || !list.length) return;
    var g = el('div', 'mc-wb-group');
    var h = el('div', 'mc-wb-group-head');
    h.append(el('span', 'mc-wb-group-title', title), el('span', 'mc-wb-group-count', String(count === undefined ? list.length : count)));
    g.append(h);
    list.forEach(function (ev) { g.append(wbRow(ev, key)); });
    box.append(g);
  }

  function renderWorkbench(host) {
    host.replaceChildren();
    applySurface(host);
    if (!panelState.wbInited) {
      panelState.wbInited = true;
      panelState.wbFilter = settings.panelFocusTodayOnLoad ? 'today' : 'all';
    }
    var g = wbEvents();
    var box = el('div', 'mc-wb');
    var head = el('div', 'mc-wb-head');
    head.append(el('span', 'mc-wb-title', T('今日工作台', 'Today Workbench')));
    var todayBtn = el('button', 'mc-wb-today', T('今天', 'Today'));
    todayBtn.type = 'button';
    todayBtn.addEventListener('click', function () { panelState.wbFilter = 'today'; renderWorkbench(host); });
    head.append(todayBtn);
    head.append(el('span', 'mc-wb-date', g.key));
    var sub = el('div', 'mc-wb-sub');
    sub.append(el('span', 'mc-wb-weekday', weekdayLabel(new Date().getDay())));
    if (settings.showLunar) sub.append(el('span', 'mc-lunar mc-wb-lunar', lunarLabel(new Date())));
    head.append(sub);
    box.append(head);

    if (settings.panelQuickEntry !== false) {
      var entry = el('div', 'mc-wb-entry');
      var input = el('input', 'mc-wb-input');
      input.type = 'text';
      input.placeholder = T('添加任务… 支持 due:明天 #标签 ⏫', 'Add a task… try due:tomorrow #tag ⏫');
      var add = el('button', 'mc-wb-add', '+');
      add.type = 'button';
      add.title = T('添加任务（Enter）', 'Add task (Enter)');
      add.setAttribute('aria-label', T('添加任务', 'Add task'));
      var submit = async function () {
        if (!input.value.trim()) return;
        var okDone = await submitQuickEntry(input.value);
        if (okDone) { input.value = ''; renderWorkbench(host); var again = host.querySelector('.mc-wb-input'); if (again) again.focus(); }
      };
      add.addEventListener('click', function () { void submit(); });
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); void submit(); }
        else if (e.key === 'Escape') { e.stopPropagation(); input.value = ''; input.blur(); }
      });
      entry.append(input, add);
      box.append(entry);
      var hint = el('div', 'mc-wb-hint', T('due: / start: / scheduled: · 今天 / 明天 / 昨天 · 优先级与 #标签原样保留',
        'due: / start: / scheduled: · today / tomorrow / yesterday · priority and #tags kept verbatim'));
      hint.title = hint.textContent;
      box.append(hint);
    }

    if (settings.panelShowCounters !== false) {
      var bar = el('div', 'mc-wb-counters');
      var items = [
        ['all', T('全部', 'All'), g.all.length],
        ['today', T('今天', 'Today'), g.today.length],
        ['overdue', T('逾期', 'Overdue'), g.overdue.length],
        ['unplanned', T('未排期', 'Unplanned'), g.unplanned.length]
      ];
      items.forEach(function (it) {
        var b = el('button', 'mc-wb-counter' + (panelState.wbFilter === it[0] ? ' is-on' : ''));
        b.append(el('span', 'mc-wb-counter-num', String(it[2])), el('span', 'mc-wb-counter-label', it[1]));
        b.type = 'button';
        b.addEventListener('click', function () { panelState.wbFilter = it[0]; renderWorkbench(host); });
        bar.append(b);
      });
      box.append(bar);
    }

    var body = el('div', 'mc-wb-body');
    var f = panelState.wbFilter || 'all';
    var forward = settings.panelForwardOverdue !== false;
    var todayList = g.today.slice();
    if (forward && (f === 'all' || f === 'today')) todayList = todayList.concat(g.overdue);
    if (f === 'all' || f === 'today') wbGroup(body, T('今天', 'Today'), todayList, 'today');
    if (f === 'all' || f === 'overdue') wbGroup(body, T('逾期（原日期仍在笔记里）', 'Overdue (original date kept)'), g.overdue, 'overdue');
    if (f === 'all' || f === 'unplanned') wbGroup(body, T('未排期', 'Unplanned'), g.unplanned, 'unplanned');
    if (f === 'all') wbGroup(body, T('接下来', 'Upcoming'), g.upcoming, 'upcoming');
    if (!body.children.length) body.append(el('div', 'mc-wb-empty', T('这里暂时没有任务', 'Nothing here right now')));
    box.append(body);
    host.append(box);
  }

  // ---------------------------------------------------------------------------
  // 0.5.0 看板视图：全库任务即卡片 / 先筛选后放列 / 列是派生数据 / 拖卡只改一个字段
  // ---------------------------------------------------------------------------
  var boardState = { active: '', dragCol: '' };

  function defaultBoards() {
    return [{
      id: 'default',
      name: T('任务看板', 'Tasks'),
      columns: [
        { id: 'todo', type: 'status', value: 'todo', label: T('待办', 'Todo'), limit: 0 },
        { id: 'doing', type: 'status', value: 'doing', label: T('进行中', 'In progress'), limit: 0 },
        { id: 'done', type: 'status', value: 'done', label: T('已完成', 'Done'), limit: 0 }
      ]
    }];
  }

  function boardConfigs() {
    var raw = String(settings.boardJson || '').trim();
    if (!raw) return defaultBoards();
    try {
      var v = JSON.parse(raw);
      var arr = Array.isArray(v) ? v : (v && Array.isArray(v.boards) ? v.boards : null);
      if (!arr || !arr.length) return defaultBoards();
      return arr.filter(function (b) { return b && b.id; });
    } catch (_) { return defaultBoards(); }
  }

  function saveBoards(list) {
    settings.boardJson = JSON.stringify(list);
    if (ctxRef.settings && ctxRef.settings.set) {
      var p = ctxRef.settings.set({ boardJson: settings.boardJson });
      if (p && p.catch) p.catch(report);
    }
  }

  function boardActive() {
    var list = boardConfigs();
    for (var i = 0; i < list.length; i++) if (list[i].id === boardState.active) return list[i];
    boardState.active = list[0].id;
    return list[0];
  }

  function boardList(v) { return String(v || '').split(/[,，\s]+/).map(function (s) { return s.replace(/^#/, '').trim(); }).filter(Boolean); }

  function boardTagsOf(ev) {
    var out = [];
    var re = /(^|\s)#([^\s#]+)/g;
    var m;
    var s = String((ev && (ev.title || ev.raw)) || '');
    while ((m = re.exec(s))) out.push(m[2]);
    return out;
  }

  function boardFilter(ev) {
    if (!ev) return false;
    var hiddenSources = calState.hiddenSources || {};
    if (hiddenSources[ev.source]) return false;
    if (!settings.showCompleted && ev.status === 'done') return false;
    var hidden = String(settings.hiddenStatuses || '').split(/[,，\s]+/).filter(Boolean);
    if (hidden.indexOf(ev.statusRaw) >= 0) return false;
    var path = String(ev.path || '');
    var inc = boardList(settings.boardIncludePaths);
    var exc = boardList(settings.boardExcludePaths);
    if (exc.some(function (p) { return path.indexOf(p) === 0; })) return false;
    if (inc.length && !inc.some(function (p) { return path.indexOf(p) === 0; })) return false;
    var tags = boardTagsOf(ev);
    var incTags = boardList(settings.boardIncludeTags);
    var excTags = boardList(settings.boardExcludeTags);
    if (excTags.some(function (t) { return tags.indexOf(t) >= 0; })) return false;
    if (incTags.length && !incTags.some(function (t) { return tags.indexOf(t) >= 0; })) return false;
    var scope = settings.boardScope || 'all';
    if (scope === 'top' && (ev.indent || 0) > 0) return false;
    if (scope === 'sub' && !(ev.indent > 0)) return false;
    return true;
  }

  function boardEvents() {
    var seen = new Set();
    var out = [];
    store.base.concat(store.periodTasks, store.backlog).forEach(function (ev) {
      if (!ev || seen.has(ev.id)) return;
      seen.add(ev.id);
      if (boardFilter(ev)) out.push(ev);
    });
    return out;
  }

  function boardColumnValue(ev, type) {
    if (type === 'status') {
      var s = ev.status || '';
      if (s === '/') return 'doing';
      if (s === '-') return 'cancelled';
      if (s === 'x') return 'done';
      return s;
    }
    if (type === 'date') {
      if (!ev.date) return 'undated';
      var k = dateKey(new Date());
      return ev.date < k ? 'overdue' : (ev.date === k ? 'today' : 'upcoming');
    }
    if (type === 'tag') return boardTagsOf(ev)[0] || '';
    if (type === 'priority') return ev.priority || '';
    if (type === 'source') return ev.source || '';
    return '';
  }

  function boardColumns(board, events) {
    var cols = (board.columns || []).map(function (c) { return Object.assign({}, c); });
    var known = {};
    cols.forEach(function (c) { known[c.type + '|' + c.value] = 1; });
    var derived = [];
    var types = ['status', 'tag', 'priority', 'source'];
    events.forEach(function (ev) {
      types.forEach(function (type) {
        var v = boardColumnValue(ev, type);
        if (!v || known[type + '|' + v] || derived.length >= 6) return;
        derived.push({ id: type + ':' + v, type: type, value: v, label: (type === 'tag' ? '#' : '') + v, limit: 0, derived: true });
        known[type + '|' + v] = 1;
      });
    });
    cols = cols.concat(derived);
    var order = board.order || [];
    if (order.length) {
      cols.sort(function (a, b) {
        var ia = order.indexOf(a.id), ib = order.indexOf(b.id);
        return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
      });
    }
    // 「无值」列恒存在，且永远排在最后
    cols.push({ id: '__none', type: 'none', value: '', label: T('未分组', 'Unsorted'), limit: 0 });
    return cols;
  }

  function boardColumnFor(ev, cols) {
    for (var i = 0; i < cols.length; i++) {
      var c = cols[i];
      if (c.type === 'none') continue;
      if (boardColumnValue(ev, c.type) === c.value) return c;
    }
    return cols[cols.length - 1];
  }

  async function boardWriteLine(ev, newLine) {
    var base = await baseRawOf(ev);
    if (!newLine || newLine === base) return false;
    ev.raw = newLine;
    rememberPatch(ev, newLine, ev.start, ev.end, ev.timeToken, ev.date);
    refreshAll();
    try {
      await applyLinePatch(ev, newLine, null);
      return true;
    } catch (err) {
      ev.raw = base;
      pendingPatches.delete(patchKeyOf(ev));
      report(err);
      refreshAll();
      return false;
    }
  }

  async function boardDrop(id, col) {
    var ev = findEvent(id);
    if (!ev || !col) return;
    if (ev.virtual || ev.writable === false) { toast(T('只读来源的卡片不能拖动', 'Read-only cards cannot be moved')); return; }
    if (col.type === 'date') {
      var k = dateKey(new Date());
      var key = col.value === 'today' ? k : (col.value === 'overdue' ? dateKey(addDays(new Date(), -1))
        : (col.value === 'upcoming' ? dateKey(addDays(new Date(), 1)) : ''));
      if (key) await reschedule(ev.id, key);
      else toast(T('「未排期」列请用右侧菜单改期', 'Use the row menu to date an undated card'));
      return;
    }
    var base = await baseRawOf(ev);
    var next = base;
    if (col.type === 'status') {
      var ch = col.value === 'done' ? 'x' : (col.value === 'todo' ? ' ' : (col.value === 'cancelled' ? '-' : (col.value === 'doing' ? '/' : col.value)));
      next = patchRaw(ev, { status: ch }, base);
      if (next !== base) {
        ev.statusRaw = ch;
        ev.status = ch === 'x' ? 'done' : (ch === '-' ? 'cancelled' : (ch === ' ' ? 'todo' : ch));
      }
    } else if (col.type === 'tag') {
      var wanted = '#' + col.value;
      var tags = [], m2, re2 = /(^|\s)#([^\s#]+)/g;
      while ((m2 = re2.exec(base))) tags.push(m2[2]);
      tags.forEach(function (t) { next = next.replace(' #' + t, ''); });
      next = next.replace(/\s+/g, ' ').trim() + ' ' + wanted;
    } else if (col.type === 'priority') {
      next = base.replace(/([\uD83D\uDD3A\u23EB\uD83D\uDD3C\uD83D\uDD3D\u23EC])/g, '').replace(/\s+/g, ' ').trim();
      if (col.value) next += ' ' + col.value;
    } else {
      toast(T('该列由来源类型派生，不能拖入', 'This column derives from the source type and is not writable'));
      return;
    }
    await boardWriteLine(ev, next);
  }

  async function boardAddCard(col, title) {
    if (!title || !title.trim()) return;
    var q = parseQuickEntry(title);
    if (!q) return;
    if (col.type === 'tag' && col.value) q.line += ' #' + col.value;
    if (col.type === 'priority' && col.value) q.line += ' ' + col.value;
    if (col.type === 'status') {
      var ch = col.value === 'done' ? 'x' : (col.value === 'doing' ? '/' : (col.value === 'cancelled' ? '-' : ' '));
      q.line = q.line.replace('- [ ]', '- [' + ch + ']');
    }
    await appendToDaily(q.date, q.line);
    invalidateDaily();
    await rebuild();
    toast(T('已新建卡片', 'Card created'));
  }

  function boardAddColumn(board) {
    var events = boardEvents();
    var known = {};
    (board.columns || []).forEach(function (c) { known[c.type + '|' + c.value] = 1; });
    var pick = null;
    events.forEach(function (ev) {
      if (pick) return;
      ['tag', 'status', 'priority'].forEach(function (type) {
        if (pick) return;
        var v = boardColumnValue(ev, type);
        if (v && !known[type + '|' + v] && !(type === 'status' && v.length > 1)) {
          pick = { id: type + ':' + v, type: type, value: v, label: (type === 'tag' ? '#' : '') + v, limit: 0 };
        }
      });
    });
    if (!pick) pick = { id: 'date:overdue', type: 'date', value: 'overdue', label: T('逾期', 'Overdue'), limit: 0 };
    var list = boardConfigs();
    for (var i = 0; i < list.length; i++) {
      if (list[i].id !== board.id) continue;
      list[i].columns = (list[i].columns || []).concat([pick]);
    }
    saveBoards(list);
    drawCalendar();
  }

  function boardRemoveColumn(board, colId) {
    var list = boardConfigs();
    for (var i = 0; i < list.length; i++) {
      if (list[i].id !== board.id) continue;
      list[i].columns = (list[i].columns || []).filter(function (c) { return c.id !== colId; });
    }
    saveBoards(list);
    drawCalendar();
  }

  function boardReorder(board, fromId, toId) {
    if (!fromId || fromId === toId) return;
    var list = boardConfigs();
    for (var i = 0; i < list.length; i++) {
      if (list[i].id !== board.id) continue;
      var ids = (list[i].columns || []).map(function (c) { return c.id; });
      ids = ids.filter(function (id) { return id !== fromId; });
      var atIdx = ids.indexOf(toId);
      ids.splice(atIdx < 0 ? ids.length : atIdx, 0, fromId);
      list[i].order = ids;
    }
    saveBoards(list);
    drawCalendar();
  }

  function boardCard(ev) {
    var card = el('div', 'mc-bd-card' + (ev.status === 'done' ? ' is-done' : '') + (ev.virtual || !ev.writable ? ' is-readonly' : ''));
    decorateColor(card, ev);
    card.setAttribute('data-event-id', ev.id);
    var head = el('div', 'mc-bd-card-head');
    if (ev.source === 'task' || ev.source === 'daily') head.append(makeCheckBox(ev, 'mc-bd-check'));
    else head.append(el('span', 'mc-bd-dot'));
    var text = el('button', 'mc-bd-text', coreTitleOf(ev) || ev.title || T('未命名任务', 'Untitled task'));
    text.type = 'button';
    text.addEventListener('click', function (e) { e.stopPropagation(); if (clicksGuarded()) return; void openEvent(ev); });
    head.append(text);
    card.append(head);
    var meta = el('div', 'mc-bd-meta');
    if (ev.date) meta.append(el('span', 'mc-bd-chip', ev.date));
    if (ev.priority) meta.append(el('span', 'mc-bd-chip', ev.priority));
    boardTagsOf(ev).slice(0, 3).forEach(function (t) { meta.append(el('span', 'mc-bd-chip', '#' + t)); });
    if (ev.path) {
      var parts = String(ev.path).split('/');
      meta.append(el('span', 'mc-bd-chip mc-bd-file', parts[parts.length - 1].replace(/\.md$/, '')));
    }
    card.append(meta);
    if (ev.writable && !ev.virtual) {
      card.draggable = true;
      card.addEventListener('dragstart', function (e) {
        e.dataTransfer.setData('text/plain', ev.id);
        e.dataTransfer.effectAllowed = 'move';
        card.classList.add('is-dragging');
        guardClicks(300);
      });
      card.addEventListener('dragend', function () { card.classList.remove('is-dragging'); });
    }
    return card;
  }

  function boardColumnNode(board, col, list) {
    var colEl = el('div', 'mc-bd-col');
    colEl.setAttribute('data-col-id', col.id);
    var head = el('div', 'mc-bd-col-head');
    var titleSec = el('div', 'mc-bd-col-title-sec');
    titleSec.append(el('span', 'mc-bd-col-title', col.label || col.value || T('未命名列', 'Untitled')));
    var count = el('span', 'mc-bd-count', String(list.length));
    count.title = T('双击设置 WIP 上限', 'Double-click to set a WIP limit');
    count.addEventListener('dblclick', async function (e) {
      e.stopPropagation();
      if (!ctxRef.ui || !ctxRef.ui.input) return;
      var v = await ctxRef.ui.input({ prompt: T('WIP 上限（0 = 不限）', 'WIP limit (0 = unlimited)'), value: String(col.limit || 0) });
      if (v == null) return;
      var n = parseInt(v, 10);
      if (isNaN(n) || n < 0) return;
      var all = boardConfigs();
      all.forEach(function (b) {
        if (b.id !== board.id) return;
        (b.columns || []).forEach(function (c) { if (c.id === col.id) c.limit = n; });
      });
      saveBoards(all);
      drawCalendar();
    });
    titleSec.append(count);
    if (col.limit > 0 && list.length > col.limit) titleSec.append(el('span', 'mc-bd-wip', T('超出 ' + (list.length - col.limit), 'Over by ' + (list.length - col.limit))));
    head.append(titleSec);
    var acts = el('div', 'mc-bd-col-acts');
    var add = el('button', 'mc-bd-icon', '+');
    add.type = 'button';
    add.title = T('在这一列新建卡片', 'New card in this column');
    add.addEventListener('click', function () {
      var old = colEl.querySelector('.mc-bd-new');
      if (old) { old.remove(); return; }
      var row = el('div', 'mc-bd-new');
      var input = el('input', 'mc-bd-new-input');
      input.type = 'text';
      input.placeholder = T('任务标题，回车创建', 'Task title, Enter to create');
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); void boardAddCard(col, input.value); }
        else if (e.key === 'Escape') { e.stopPropagation(); row.remove(); }
      });
      row.append(input);
      colEl.querySelector('.mc-bd-body').append(row);
      input.focus();
    });
    acts.append(add);
    if (col.type !== 'none') {
      var del = el('button', 'mc-bd-icon', '\u00D7');
      del.type = 'button';
      del.title = T('删除这一列', 'Remove this column');
      del.addEventListener('click', function () { boardRemoveColumn(board, col.id); });
      acts.append(del);
      head.draggable = true;
      head.addEventListener('dragstart', function (e) {
        boardState.dragCol = col.id;
        if (e.dataTransfer) e.dataTransfer.setData('text/col-id', col.id);
      });
      head.addEventListener('dragover', function (e) { e.preventDefault(); });
      head.addEventListener('drop', function (e) {
        e.preventDefault();
        e.stopPropagation();
        var from = boardState.dragCol || (e.dataTransfer && e.dataTransfer.getData('text/col-id'));
        boardState.dragCol = '';
        boardReorder(board, from, col.id);
      });
    }
    head.append(acts);
    colEl.append(head);
    var body = el('div', 'mc-bd-body');
    list.forEach(function (ev) { body.append(boardCard(ev)); });
    if (!list.length) body.append(el('div', 'mc-bd-empty', T('暂无卡片', 'No cards')));
    body.addEventListener('dragover', function (e) {
      if (e.dataTransfer && e.dataTransfer.types && Array.prototype.indexOf.call(e.dataTransfer.types, 'text/col-id') >= 0) return;
      e.preventDefault();
      colEl.classList.add('is-over');
    });
    body.addEventListener('dragleave', function () { colEl.classList.remove('is-over'); });
    body.addEventListener('drop', function (e) {
      e.preventDefault();
      e.stopPropagation();
      colEl.classList.remove('is-over');
      var id = e.dataTransfer && e.dataTransfer.getData('text/plain');
      if (id) void boardDrop(id, col);
    });
    colEl.append(body);
    return colEl;
  }

  function renderBoardView(host) {
    var board = boardActive();
    var events = boardEvents();
    var cols = boardColumns(board, events);
    var wrap = el('div', 'mc-bd');
    var bar = el('div', 'mc-bd-bar');
    var titles = el('div', 'mc-bd-titles');
    boardConfigs().forEach(function (b) {
      var t = el('button', 'mc-bd-title' + (b.id === board.id ? ' is-on' : ''), b.name || b.id);
      t.type = 'button';
      t.addEventListener('click', function () { boardState.active = b.id; drawCalendar(); });
      titles.append(t);
    });
    bar.append(titles);
    var info = el('span', 'mc-bd-info', T(events.length + ' 项 · ' + cols.length + ' 列', events.length + ' items · ' + cols.length + ' columns'));
    bar.append(info);
    var addCol = el('button', 'mc-bd-addcol', T('＋ 列', '+ Column'));
    addCol.type = 'button';
    addCol.title = T('按数据中出现的标签 / 状态 / 优先级补一列', 'Add a column derived from tags / statuses / priorities in the data');
    addCol.addEventListener('click', function () { boardAddColumn(board); });
    bar.append(addCol);
    wrap.append(bar);

    var row = el('div', 'mc-bd-cols');
    var buckets = {};
    cols.forEach(function (c) { buckets[c.id] = []; });
    events.forEach(function (ev) {
      var c = boardColumnFor(ev, cols);
      buckets[c.id].push(ev);
    });
    cols.forEach(function (c) { row.append(boardColumnNode(board, c, buckets[c.id] || [])); });
    wrap.append(row);
    host.append(wrap);
  }

  // ---------------------------------------------------------------------------
  // 0.5.0 看板增强（后置覆写层 1/3）：视图定义模型 / 规则列归类 / 拖卡切状态 / 列内排序
  // 前面的同名函数声明由本段覆盖；旧文本保留以兼容后续版本的锚点。
  // ---------------------------------------------------------------------------
  var BOARD_PALETTE = { blue:'#60a5fa', purple:'#a78bfa', cyan:'#22d3ee', green:'#4ade80', orange:'#fb923c', pink:'#f472b6', yellow:'#facc15', red:'#f87171' };
  var BOARD_COLOR_NAMES = Object.keys(BOARD_PALETTE);
  var BOARD_GROUP_TYPES = ['status','date','tag','priority','source','path'];
  var BOARD_SORT_KEYS = ['date','priority','title','source'];
  var BOARD_STATUSES = ['todo','doing','done','cancelled'];
  var BOARD_STATUS_LABELS = { todo:['待办','Todo'], doing:['进行中','In progress'], done:['已完成','Done'], cancelled:['已取消','Cancelled'] };

  function boardColor(name) { return BOARD_PALETTE[String(name || '')] || ''; }
  function boardAutoColor(key) {
    var s = String(key || ''), h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return BOARD_PALETTE[BOARD_COLOR_NAMES[h % BOARD_COLOR_NAMES.length]];
  }
  function boardHexRgb(hex) {
    var m = /^#([0-9a-f]{6})$/i.exec(String(hex || ''));
    if (!m) return '96,165,250';
    var n = parseInt(m[1], 16);
    return ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255);
  }
  function boardColorTagOf(ev) {
    var m = /(?:^|\s)#color-([a-z]+)(?=\s|$)/.exec(String((ev && (ev.raw || ev.title)) || ''));
    return m && BOARD_PALETTE[m[1]] ? m[1] : '';
  }
  function boardStatusChar(v) {
    return v === 'done' ? 'x' : (v === 'doing' ? '/' : (v === 'cancelled' ? '-' : ' '));
  }
  function boardRule(type, value, opt) {
    var o = opt || {};
    var v = String(value == null ? '' : value);
    var label = o.label || (type === 'tag' ? '#' + v : (BOARD_STATUSES.indexOf(v) >= 0 && BOARD_STATUS_LABELS[v] ? T(BOARD_STATUS_LABELS[v][0], BOARD_STATUS_LABELS[v][1]) : v));
    return {
      id: String(o.id || (type + ':' + v)), label: label, color: o.color || '', limit: o.limit || 0,
      match: { type: type, value: v },
      write: (type === 'source' || type === 'path') ? null : { type: type, value: v },
      status: (type === 'status' && BOARD_STATUSES.indexOf(v) >= 0) ? v : null,
      sort: null, hidden: false, derived: !!o.derived
    };
  }
  function boardStatusTemplate() {
    return [
      Object.assign(boardRule('status','todo'), { color:'blue' }),
      Object.assign(boardRule('status','doing'), { color:'orange' }),
      Object.assign(boardRule('status','done'), { color:'green' })
    ];
  }
  function defaultBoards() {
    return [{ id:'default', name:T('任务看板','Tasks'), groupBy:'status', scope:{},
      sort:{ key:'date', order:'asc' }, columnOverrides:{}, columns:boardStatusTemplate(), order:[] }];
  }
  function boardNormalizeBoard(b) {
    var out = {
      id: String(b.id || ('b' + Date.now())), name: String(b.name || b.id || 'Board'),
      groupBy: BOARD_GROUP_TYPES.indexOf(b.groupBy) >= 0 ? b.groupBy : '',
      scope: (b.scope && typeof b.scope === 'object') ? b.scope : {},
      sort: (b.sort && BOARD_SORT_KEYS.indexOf(b.sort.key) >= 0) ? { key:b.sort.key, order:b.sort.order === 'desc' ? 'desc' : 'asc' } : { key:'date', order:'asc' },
      columnOverrides: (b.columnOverrides && typeof b.columnOverrides === 'object') ? b.columnOverrides : {},
      columns: [], order: Array.isArray(b.order) ? b.order.slice() : []
    };
    (Array.isArray(b.columns) ? b.columns : []).forEach(function (c) {
      if (!c || c.type === 'none' || (c.match && c.match.type === 'none')) return;
      var type = c.match ? c.match.type : (c.type || 'status');
      var value = c.match ? c.match.value : (c.value || '');
      if (BOARD_GROUP_TYPES.indexOf(type) < 0) return;
      var r = boardRule(type, value, { id:c.id, label:c.label, color:c.color, limit:c.limit, derived:!!c.derived });
      if (c.status !== undefined) r.status = c.status || null;
      if (c.write !== undefined) r.write = c.write || null;
      if (c.sort !== undefined) r.sort = c.sort;
      r.hidden = !!c.hidden;
      out.columns.push(r);
    });
    return out;
  }
  function boardConfigs() {
    var raw = String(settings.boardJson || '').trim();
    if (!raw) return defaultBoards();
    try {
      var v = JSON.parse(raw);
      var arr = Array.isArray(v) ? v : (v && Array.isArray(v.boards) ? v.boards : null);
      if (!arr || !arr.length) return defaultBoards();
      return arr.filter(function (b) { return b && b.id; }).map(boardNormalizeBoard);
    } catch (_) { return defaultBoards(); }
  }
  function boardSaveBoard(board) {
    var list = boardConfigs();
    for (var i = 0; i < list.length; i++) if (list[i].id === board.id) list[i] = board;
    saveBoards(list);
  }
  function boardSetOverride(board, colId, patch) {
    var b = board;
    b.columnOverrides = b.columnOverrides || {};
    var ov = b.columnOverrides[colId] || {};
    Object.keys(patch).forEach(function (k) { ov[k] = patch[k]; });
    b.columnOverrides[colId] = ov;
    boardSaveBoard(b);
    drawCalendar();
  }
  function boardScopeOf(board) {
    var s = (board && board.scope) || {}, g = settings;
    function pick(k, gk) { return (s[k] !== undefined && s[k] !== '') ? s[k] : (g[gk] || ''); }
    return {
      inc: boardList(pick('includePaths','boardIncludePaths')),
      exc: boardList(pick('excludePaths','boardExcludePaths')),
      incTags: boardList(pick('includeTags','boardIncludeTags')),
      excTags: boardList(pick('excludeTags','boardExcludeTags')),
      level: s.level || g.boardScope || 'all'
    };
  }
  function boardFilter(ev) {
    if (!ev) return false;
    var hiddenSources = calState.hiddenSources || {};
    if (hiddenSources[ev.source]) return false;
    if (!settings.showCompleted && ev.status === 'done') return false;
    var hidden = String(settings.hiddenStatuses || '').split(/[,，\s]+/).filter(Boolean);
    if (hidden.indexOf(ev.statusRaw) >= 0) return false;
    var sc = boardScopeOf(boardActive());
    var path = String(ev.path || '');
    if (sc.exc.some(function (p) { return path.indexOf(p) === 0; })) return false;
    if (sc.inc.length && !sc.inc.some(function (p) { return path.indexOf(p) === 0; })) return false;
    var tags = boardTagsOf(ev);
    if (sc.excTags.some(function (t) { return tags.indexOf(t) >= 0; })) return false;
    if (sc.incTags.length && !sc.incTags.some(function (t) { return tags.indexOf(t) >= 0; })) return false;
    if (sc.level === 'top' && (ev.indent || 0) > 0) return false;
    if (sc.level === 'sub' && !(ev.indent > 0)) return false;
    return true;
  }
  function boardColumnValue(ev, type) {
    if (type === 'status') { var s = ev.status || ''; if (s === '/') return 'doing'; if (s === '-') return 'cancelled'; if (s === 'x') return 'done'; return s; }
    if (type === 'date') { if (!ev.date) return 'undated'; var k = dateKey(new Date()); return ev.date < k ? 'overdue' : (ev.date === k ? 'today' : 'upcoming'); }
    if (type === 'tag') return boardTagsOf(ev)[0] || '';
    if (type === 'priority') return ev.priority || '';
    if (type === 'source') return ev.source || '';
    if (type === 'path') { var p = String(ev.path || ''), i = p.lastIndexOf('/'); return i < 0 ? p : p.slice(0, i); }
    return '';
  }
  function boardColumns(board, events) {
    var cols = (board.columns || []).map(function (c) { return Object.assign({}, c); });
    var known = {};
    cols.forEach(function (c) { known[c.match.type + '|' + c.match.value] = 1; });
    var gb = board.groupBy;
    if (gb) events.forEach(function (ev) {
      var v = boardColumnValue(ev, gb);
      if (!v || String(v).length > 40 || known[gb + '|' + v]) return;
      if (gb === 'status' && BOARD_STATUSES.indexOf(v) < 0) return;
      known[gb + '|' + v] = 1;
      cols.push(boardRule(gb, v, { derived:true }));
    });
    cols = cols.map(function (c) {
      var ov = (board.columnOverrides || {})[c.id] || {};
      var x = Object.assign({}, c);
      if (ov.label !== undefined) x.label = ov.label;
      if (ov.color !== undefined) x.color = ov.color;
      if (ov.limit !== undefined) x.limit = ov.limit;
      if (ov.hidden !== undefined) x.hidden = !!ov.hidden;
      if (ov.sort !== undefined) x.sort = ov.sort;
      return x;
    }).filter(function (c) { return !c.hidden; });
    var order = board.order || [];
    if (order.length) cols.sort(function (a,b) { var ia=order.indexOf(a.id), ib=order.indexOf(b.id); return (ia<0?999:ia)-(ib<0?999:ib); });
    cols.push({ id:'__none', label:T('未分组','Unsorted'), color:'', limit:0,
      match:{type:'none',value:''}, write:null, status:null, sort:null, hidden:false, derived:false });
    return cols;
  }
  function boardColumnFor(ev, cols) {
    for (var i = 0; i < cols.length; i++) {
      var c = cols[i], m = c.match;
      if (!m || m.type === 'none') continue;
      if (boardColumnValue(ev, m.type) === m.value) return c;
    }
    return cols[cols.length - 1];
  }

  // ---------------------------------------------------------------------------
  // 0.5.0 看板增强（后置覆写层 2/3）：列内排序 / 拖卡切状态 / 列维护
  // ---------------------------------------------------------------------------
  function boardPriorityWeight(ev) {
    var p = String(ev.priority || '');
    if (p.indexOf('\uD83D\uDD3A') >= 0 || p.indexOf('\u23EB') >= 0) return 3;
    if (p.indexOf('\uD83D\uDD3C') >= 0) return 2;
    if (p.indexOf('\uD83D\uDD3D') >= 0 || p.indexOf('\u23EC') >= 0) return 1;
    return 0;
  }
  function boardSortEvents(list, board, col) {
    var s = (col && col.sort) || (board && board.sort) || { key:'date', order:'asc' };
    var key = BOARD_SORT_KEYS.indexOf(s.key) >= 0 ? s.key : 'date';
    var dir = s.order === 'desc' ? -1 : 1;
    function loc(a,b) { return (String(a.path||'')+':'+(a.line||a.start||0)).localeCompare(String(b.path||'')+':'+(b.line||b.start||0)); }
    return list.slice().sort(function (a,b) {
      var r = 0;
      if (key === 'date') {
        var da = String(a.date || ''), db = String(b.date || '');
        if (!da && db) return 1;
        if (da && !db) return -1;
        r = da.localeCompare(db) * dir;
      } else if (key === 'priority') r = (boardPriorityWeight(a) - boardPriorityWeight(b)) * dir;
      else if (key === 'title') r = String(coreTitleOf(a)||a.title||'').localeCompare(String(coreTitleOf(b)||b.title||'')) * dir;
      else r = loc(a,b) * dir;
      if (r) return r;
      r = boardPriorityWeight(b) - boardPriorityWeight(a);
      return r || loc(a,b);
    });
  }
  async function boardDrop(id, col) {
    var ev = findEvent(id);
    if (!ev || !col) return;
    if (ev.virtual || ev.writable === false) { toast(T('只读来源的卡片不能拖动','Read-only cards cannot be moved')); return; }
    if (col.status) {
      var b0 = await baseRawOf(ev);
      var ch = boardStatusChar(col.status);
      ev.statusRaw = ch;
      ev.status = ch === 'x' ? 'done' : (ch === '-' ? 'cancelled' : (ch === ' ' ? 'todo' : ch));
      await boardWriteLine(ev, patchRaw(ev, { status: ch }, b0));
      return;
    }
    var w = col.write;
    if (!w) { toast(T('该列由归类规则派生，不能拖入','This column is a read-only rule column')); return; }
    var type = w.type, value = w.value;
    if (type === 'date') {
      var k = dateKey(new Date());
      var key = value === 'today' ? k : (value === 'overdue' ? dateKey(addDays(new Date(), -1)) : (value === 'upcoming' ? dateKey(addDays(new Date(), 1)) : ''));
      if (key) await reschedule(ev.id, key);
      else toast(T('「未排期」列请用菜单改期','Use the card menu to date an undated card'));
      return;
    }
    var base = await baseRawOf(ev), next = base;
    if (type === 'status') {
      var c2 = boardStatusChar(value);
      next = patchRaw(ev, { status: c2 }, base);
      if (next !== base) { ev.statusRaw = c2; ev.status = c2 === 'x' ? 'done' : (c2 === '-' ? 'cancelled' : (c2 === ' ' ? 'todo' : c2)); }
    } else if (type === 'tag') {
      var wanted = '#' + value, tags = [], m2, re2 = /(^|\s)#([^\s#]+)/g;
      while ((m2 = re2.exec(base))) tags.push(m2[2]);
      tags.forEach(function (t) { next = next.replace(' #' + t, ''); });
      next = next.replace(/\s+/g, ' ').trim() + ' ' + wanted;
    } else if (type === 'priority') {
      next = base.replace(/([\uD83D\uDD3A\u23EB\uD83D\uDD3C\uD83D\uDD3D\u23EC])/g, '').replace(/\s+/g, ' ').trim();
      if (value) next += ' ' + value;
    } else { toast(T('该列由归类规则派生，不能拖入','This column is a read-only rule column')); return; }
    await boardWriteLine(ev, next);
  }
  async function boardAddCard(col, title) {
    if (!title || !title.trim()) return;
    var q = parseQuickEntry(title);
    if (!q) return;
    var m = col && col.match || {};
    if (m.type === 'tag' && m.value) q.line += ' #' + m.value;
    if (m.type === 'priority' && m.value) q.line += ' ' + m.value;
    var st = col && col.status || (m.type === 'status' ? m.value : '');
    if (st && BOARD_STATUSES.indexOf(st) >= 0) q.line = q.line.replace('- [ ]', '- [' + boardStatusChar(st) + ']');
    await appendToDaily(q.date, q.line);
    invalidateDaily();
    await rebuild();
    toast(T('已新建卡片','Card created'));
  }
  function boardAddColumn(board, type, value) {
    if (!type || value == null || value === '') return;
    var r = boardRule(type, value);
    if ((board.columns || []).some(function (c) { return c.id === r.id; })) return;
    board.columns = (board.columns || []).concat([r]);
    boardSaveBoard(board);
    drawCalendar();
  }
  function boardRemoveColumn(board, colId) {
    var c = (board.columns || []).filter(function (x) { return x.id === colId; })[0];
    if (c) { board.columns = board.columns.filter(function (x) { return x.id !== colId; }); boardSaveBoard(board); }
    else boardSetOverride(board, colId, { hidden: true });
    drawCalendar();
  }
  function boardReorder(board, fromId, toId) {
    if (!fromId || fromId === toId) return;
    var ids = boardColumns(board, boardEvents()).map(function (c) { return c.id; }).filter(function (id) { return id !== '__none'; });
    ids = ids.filter(function (id) { return id !== fromId; });
    var atIdx = ids.indexOf(toId);
    ids.splice(atIdx < 0 ? ids.length : atIdx, 0, fromId);
    board.order = ids;
    boardSaveBoard(board);
    drawCalendar();
  }
  function boardCandidateColumns(board) {
    var events = boardEvents(), seen = {}, out = [];
    var known = {};
    (board.columns || []).forEach(function (c) { known[c.id] = 1; });
    events.forEach(function (ev) {
      BOARD_GROUP_TYPES.forEach(function (type) {
        var v = boardColumnValue(ev, type);
        if (!v || String(v).length > 40) return;
        if (type === 'status' && BOARD_STATUSES.indexOf(v) < 0) return;
        var id = type + ':' + v;
        if (known[id] || seen[id] || out.length >= 24) return;
        seen[id] = 1;
        out.push({ type: type, value: v, label: boardRule(type, v).label });
      });
    });
    return out;
  }
  async function boardSetCardColor(ev, name) {
    if (ev.virtual || ev.writable === false) { toast(T('只读来源的卡片不能改颜色','Read-only cards cannot be recolored')); return; }
    var base = await baseRawOf(ev);
    var next = base.replace(/(^|\s)#color-[a-z]+/g, '').replace(/\s+/g, ' ').trim();
    if (name) next += ' #color-' + name;
    await boardWriteLine(ev, next);
  }
  function boardCardColor(ev, col) {
    var manual = boardColorTagOf(ev);
    if (manual) return BOARD_PALETTE[manual];
    if (ev.status === 'done') return BOARD_PALETTE.green;
    if (ev.status === 'doing') return BOARD_PALETTE.orange;
    var tag = boardTagsOf(ev)[0];
    if (tag) return boardAutoColor('tag:' + tag);
    if (col && col.color) return boardColor(col.color);
    return boardAutoColor(String(ev.id || ev.title || ''));
  }

  // ---------------------------------------------------------------------------
  // 0.5.0 看板增强（后置覆写层 3/4）：视图 / 列 / 卡片 UI
  // ---------------------------------------------------------------------------
  var BOARD_SORT_LABELS = { date:['日期','Date'], priority:['优先级','Priority'], title:['标题','Title'], source:['来源','Source'] };
  var BOARD_GROUP_LABELS = { status:['状态','Status'], date:['日期','Date'], tag:['标签','Tag'], priority:['优先级','Priority'], source:['来源','Source'], path:['路径','Path'] };

  function boardPopup(btn, fill) {
    if (typeof document === 'undefined' || !document.body) return null;
    var old = document.body.querySelector('.mc-bd-popup');
    if (old) old.remove();
    var p = el('div','mc-bd-popup');
    fill(p);
    document.body.append(p);
    var r = btn && btn.getBoundingClientRect ? btn.getBoundingClientRect() : { left:0, right:0, bottom:0, top:0 };
    var vw = (typeof window !== 'undefined' && window.innerWidth) || 9999;
    var vh = (typeof window !== 'undefined' && window.innerHeight) || 9999;
    p.style.left = Math.max(8, Math.min(r.left, vw - p.offsetWidth - 8)) + 'px';
    var top = r.bottom + 4;
    if (top + p.offsetHeight > vh - 8) top = Math.max(8, r.top - p.offsetHeight - 4);
    p.style.top = top + 'px';
    var closeNow = function () { p.remove(); document.removeEventListener('click', closeOutside, true); };
    var closeOutside = function (e) { if (!p.contains(e.target)) closeNow(); };
    document.addEventListener('click', closeOutside, true);
    p.__mcClose = closeNow;
    return p;
  }
  function boardColorPicker(onPick, current) {
    var row = el('div','mc-bd-swatches');
    BOARD_COLOR_NAMES.forEach(function (n) {
      var b = el('button','mc-bd-swatch' + (current === n ? ' is-on' : ''));
      b.type = 'button';
      b.style.background = BOARD_PALETTE[n];
      b.title = n;
      b.addEventListener('click', function (e) { e.stopPropagation(); onPick(n); });
      row.append(b);
    });
    var none = el('button','mc-bd-swatch-clear', T('自动','Auto'));
    none.type = 'button';
    none.addEventListener('click', function (e) { e.stopPropagation(); onPick(''); });
    row.append(none);
    return row;
  }
  function boardPopTitle(text) { return el('div','mc-bd-pop-title', text); }
  function boardPopRow(label, node) {
    var r = el('div','mc-bd-pop-row');
    r.append(el('span','mc-bd-pop-label', label), node);
    return r;
  }
  function boardInput(value, placeholder) {
    var i = el('input','mc-bd-input');
    i.type = 'text'; i.value = String(value == null ? '' : value);
    if (placeholder) i.placeholder = placeholder;
    return i;
  }
  function boardSelect(options, value) {
    var s = el('select','mc-bd-select');
    options.forEach(function (o) {
      var op = el('option', null, o[1]);
      op.value = o[0];
      if (o[0] === value) op.selected = true;
      s.append(op);
    });
    return s;
  }
  function boardCard(ev, col) {
    var readonly = ev.virtual || ev.writable === false;
    var card = el('div', 'mc-bd-card' + (ev.status === 'done' ? ' is-done' : '') + (readonly ? ' is-readonly' : ''));
    decorateColor(card, ev);
    card.style.setProperty('--mc-bd-accent', boardCardColor(ev, col));
    card.style.setProperty('--mc-bd-tint-rgb', boardHexRgb(boardColor(col && col.color) || boardAutoColor((col && col.id) || 'col')));
    card.setAttribute('data-event-id', ev.id);
    var head = el('div','mc-bd-card-head');
    if (ev.source === 'task' || ev.source === 'daily') head.append(makeCheckBox(ev, 'mc-bd-check'));
    else head.append(el('span','mc-bd-dot'));
    var text = el('button','mc-bd-text', coreTitleOf(ev) || ev.title || T('未命名任务','Untitled task'));
    text.type = 'button';
    text.addEventListener('click', function (e) { e.stopPropagation(); if (clicksGuarded()) return; void openEvent(ev); });
    head.append(text);
    card.append(head);
    var meta = el('div','mc-bd-meta');
    if (ev.date) meta.append(el('span','mc-bd-chip', ev.date));
    if (ev.priority) meta.append(el('span','mc-bd-chip', ev.priority));
    boardTagsOf(ev).slice(0,3).forEach(function (t) { meta.append(el('span','mc-bd-chip', '#' + t)); });
    if (ev.path) {
      var parts = String(ev.path).split('/');
      meta.append(el('span','mc-bd-chip mc-bd-file', parts[parts.length-1].replace(/\.md$/,'')));
    }
    card.append(meta);
    if (ev.writable && !ev.virtual) {
      card.draggable = true;
      card.addEventListener('dragstart', function (e) {
        e.dataTransfer.setData('text/plain', ev.id);
        e.dataTransfer.effectAllowed = 'move';
        card.classList.add('is-dragging');
        guardClicks(300);
      });
      card.addEventListener('dragend', function () { card.classList.remove('is-dragging'); });
    }
    card.addEventListener('contextmenu', function (e) {
      e.preventDefault();
      if (readonly) return;
      boardPopup(card, function (p) {
        p.append(boardPopTitle(T('卡片颜色','Card color')));
        p.append(boardColorPicker(function (n) { void boardSetCardColor(ev, n); if (p.__mcClose) p.__mcClose(); }, boardColorTagOf(ev)));
      });
    });
    return card;
  }
  function boardColumnNode(board, col, list) {
    var colEl = el('div','mc-bd-col' + (col.status ? ' is-status' : '') + (col.match.type === 'none' ? ' is-none' : ''));
    colEl.setAttribute('data-col-id', col.id);
    colEl.style.setProperty('--mc-bd-col-rgb', boardHexRgb(boardColor(col.color) || boardAutoColor(col.id)));
    var head = el('div','mc-bd-col-head');
    var titleSec = el('div','mc-bd-col-title-sec');
    titleSec.append(el('span','mc-bd-col-title', col.label || col.match.value || T('未命名列','Untitled')));
    var count = el('span','mc-bd-count', String(list.length));
    count.title = T('双击设置 WIP 上限','Double-click to set a WIP limit');
    count.addEventListener('dblclick', function (e) {
      e.stopPropagation();
      if (!ctxRef.ui || !ctxRef.ui.input) return;
      Promise.resolve(ctxRef.ui.input({ prompt:T('WIP 上限（0 = 不限）','WIP limit (0 = unlimited)'), value:String(col.limit || 0) })).then(function (v) {
        if (v == null) return;
        var n = parseInt(v, 10);
        if (isNaN(n) || n < 0) return;
        boardSetOverride(board, col.id, { limit:n });
      }).catch(report);
    });
    titleSec.append(count);
    if (col.limit > 0 && list.length > col.limit) titleSec.append(el('span','mc-bd-wip', T('超出 ' + (list.length - col.limit), 'Over by ' + (list.length - col.limit))));
    head.append(titleSec);
    var acts = el('div','mc-bd-col-acts');
    var sortBtn = el('button','mc-bd-icon','\u21C5');
    sortBtn.type = 'button';
    sortBtn.title = T('列内排序','Sort cards in this column');
    sortBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      boardPopup(sortBtn, function (p) {
        p.append(boardPopTitle(T('列内排序','Sort cards')));
        var cur = col.sort || board.sort || { key:'date', order:'asc' };
        var keyOpts = BOARD_SORT_KEYS.map(function (k) { return [k, T(BOARD_SORT_LABELS[k][0], BOARD_SORT_LABELS[k][1])]; });
        var sk = boardSelect(keyOpts, cur.key);
        var so = boardSelect([['asc',T('升序','Ascending')],['desc',T('降序','Descending')]], cur.order);
        p.append(boardPopRow(T('排序键','Sort by'), sk));
        p.append(boardPopRow(T('方向','Direction'), so));
        var all = el('label','mc-bd-checkline');
        var cb = el('input'); cb.type = 'checkbox';
        all.append(cb, el('span', null, T('应用到本视图所有列','Apply to all columns in this view')));
        p.append(all);
        var ok = el('button','mc-bd-pop-save', T('保存','Save'));
        ok.type = 'button';
        ok.addEventListener('click', function (e2) {
          e2.stopPropagation();
          var s = { key:sk.value, order:so.value };
          if (cb.checked) {
            board.sort = s;
            var ovs = board.columnOverrides || {};
            Object.keys(ovs).forEach(function (id) { if (ovs[id]) delete ovs[id].sort; });
            boardSaveBoard(board); drawCalendar();
          } else boardSetOverride(board, col.id, { sort:s });
          if (p.__mcClose) p.__mcClose();
        });
        p.append(ok);
      });
    });
    acts.append(sortBtn);
    var gear = el('button','mc-bd-icon','\u22EF');
    gear.type = 'button';
    gear.title = T('列设置','Column settings');
    gear.addEventListener('click', function (e) {
      e.stopPropagation();
      boardPopup(gear, function (p) {
        p.append(boardPopTitle(T('列设置','Column settings')));
        if (col.match.type !== 'none') p.append(boardPopRow(T('规则','Rule'), el('span','mc-bd-rule', col.match.type + ' = ' + col.match.value)));
        p.append(boardPopTitle(T('列颜色','Column color')));
        p.append(boardColorPicker(function (n) { boardSetOverride(board, col.id, { color:n }); }, col.color || ''));
        var nameIn = boardInput(col.label || col.match.value || '');
        p.append(boardPopRow(T('列名','Name'), nameIn));
        var ok2 = el('button','mc-bd-pop-save', T('保存','Save'));
        ok2.type = 'button';
        ok2.addEventListener('click', function (e2) {
          e2.stopPropagation();
          boardSetOverride(board, col.id, { label:nameIn.value });
          if (p.__mcClose) p.__mcClose();
        });
        p.append(ok2);
      });
    });
    acts.append(gear);
    var add = el('button','mc-bd-icon','+');
    add.type = 'button';
    add.title = T('在这一列新建卡片','New card in this column');
    add.addEventListener('click', function (e) {
      e.stopPropagation();
      var old = colEl.querySelector('.mc-bd-new');
      if (old) { old.remove(); return; }
      var row = el('div','mc-bd-new');
      var input = el('input','mc-bd-new-input');
      input.type = 'text';
      input.placeholder = T('任务标题，回车创建','Task title, Enter to create');
      input.addEventListener('keydown', function (e2) {
        if (e2.key === 'Enter') { e2.preventDefault(); void boardAddCard(col, input.value); }
        else if (e2.key === 'Escape') { e2.stopPropagation(); row.remove(); }
      });
      row.append(input);
      colEl.querySelector('.mc-bd-body').append(row);
      input.focus();
    });
    acts.append(add);
    if (col.match.type !== 'none') {
      var del = el('button','mc-bd-icon','\u00D7');
      del.type = 'button';
      del.title = T('隐藏这一列','Hide this column');
      del.addEventListener('click', function (e) { e.stopPropagation(); boardRemoveColumn(board, col.id); });
      acts.append(del);
      head.draggable = true;
      head.addEventListener('dragstart', function (e) {
        boardState.dragCol = col.id;
        if (e.dataTransfer) e.dataTransfer.setData('text/col-id', col.id);
      });
      head.addEventListener('dragover', function (e) { e.preventDefault(); });
      head.addEventListener('drop', function (e) {
        e.preventDefault(); e.stopPropagation();
        var from = boardState.dragCol || (e.dataTransfer && e.dataTransfer.getData('text/col-id'));
        boardState.dragCol = '';
        boardReorder(board, from, col.id);
      });
    }
    head.append(acts);
    colEl.append(head);
    var body = el('div','mc-bd-body');
    list.forEach(function (ev) { body.append(boardCard(ev, col)); });
    if (!list.length) body.append(el('div','mc-bd-empty', T('暂无卡片','No cards')));
    body.addEventListener('dragover', function (e) {
      if (e.dataTransfer && e.dataTransfer.types && Array.prototype.indexOf.call(e.dataTransfer.types, 'text/col-id') >= 0) return;
      e.preventDefault();
      colEl.classList.add('is-over');
    });
    body.addEventListener('dragleave', function () { colEl.classList.remove('is-over'); });
    body.addEventListener('drop', function (e) {
      e.preventDefault(); e.stopPropagation();
      colEl.classList.remove('is-over');
      var id = e.dataTransfer && e.dataTransfer.getData('text/plain');
      if (id) void boardDrop(id, col);
    });
    colEl.append(body);
    return colEl;
  }
  function renderBoardView(host) {
    var board = boardActive();
    var events = boardEvents();
    var cols = boardColumns(board, events);
    var wrap = el('div','mc-bd');
    var bar = el('div','mc-bd-bar');
    var titles = el('div','mc-bd-titles');
    boardConfigs().forEach(function (b) {
      var t = el('button','mc-bd-title' + (b.id === board.id ? ' is-on' : ''), b.name || b.id);
      t.type = 'button';
      t.addEventListener('click', function () { boardState.active = b.id; drawCalendar(); });
      titles.append(t);
    });
    var newView = el('button','mc-bd-title mc-bd-title-add','+');
    newView.type = 'button';
    newView.title = T('新建看板视图','New board view');
    newView.addEventListener('click', function (e) {
      e.stopPropagation();
      boardPopup(newView, function (p) {
        p.append(boardPopTitle(T('新建看板视图','New board view')));
        var nameIn = boardInput('', T('视图名称','View name'));
        var gbOpts = [['',T('不自动分列','No auto columns')]].concat(BOARD_GROUP_TYPES.map(function (k) { return [k, T(BOARD_GROUP_LABELS[k][0], BOARD_GROUP_LABELS[k][1])]; }));
        var gb = boardSelect(gbOpts, 'status');
        p.append(boardPopRow(T('名称','Name'), nameIn));
        p.append(boardPopRow(T('分栏维度','Group by'), gb));
        var ok = el('button','mc-bd-pop-save', T('创建','Create'));
        ok.type = 'button';
        ok.addEventListener('click', function (e2) {
          e2.stopPropagation();
          var list = boardConfigs();
          var nb = { id:'b' + Date.now(), name:nameIn.value.trim() || T('新视图','New view'), groupBy:gb.value, scope:{},
            sort:{ key:'date', order:'asc' }, columnOverrides:{},
            columns: gb.value === 'status' ? boardStatusTemplate() : [], order:[] };
          list.push(boardNormalizeBoard(nb));
          saveBoards(list);
          boardState.active = nb.id;
          drawCalendar();
          if (p.__mcClose) p.__mcClose();
        });
        p.append(ok);
      });
    });
    titles.append(newView);
    bar.append(titles);
    bar.append(el('span','mc-bd-info', T(events.length + ' 项 · ' + cols.length + ' 列', events.length + ' items · ' + cols.length + ' columns')));
    var scopeBtn = el('button','mc-bd-addcol', T('筛选','Filter'));
    scopeBtn.type = 'button';
    scopeBtn.title = T('本视图的过滤规则','Filter rules for this view');
    scopeBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      boardPopup(scopeBtn, function (p) {
        var s = board.scope || {};
        p.append(boardPopTitle(T('本视图筛选','View filter')));
        var a = boardInput(s.includePaths, T('包含路径前缀','Include path prefixes'));
        var b = boardInput(s.excludePaths, T('排除路径前缀','Exclude path prefixes'));
        var c = boardInput(s.includeTags, 'work, urgent');
        var d = boardInput(s.excludeTags, 'archived');
        var lv = boardSelect([['all',T('顶层与子任务','Top level and subtasks')],['top',T('仅顶层','Top level only')],['sub',T('仅子任务','Subtasks only')]], s.level || '');
        p.append(boardPopRow(T('包含路径','Include paths'), a));
        p.append(boardPopRow(T('排除路径','Exclude paths'), b));
        p.append(boardPopRow(T('包含 #tag','Include #tags'), c));
        p.append(boardPopRow(T('排除 #tag','Exclude #tags'), d));
        p.append(boardPopRow(T('任务层级','Task level'), lv));
        var ok = el('button','mc-bd-pop-save', T('保存','Save'));
        ok.type = 'button';
        ok.addEventListener('click', function (e2) {
          e2.stopPropagation();
          board.scope = { includePaths:a.value, excludePaths:b.value, includeTags:c.value, excludeTags:d.value, level:lv.value === 'all' ? '' : lv.value };
          boardSaveBoard(board); drawCalendar();
          if (p.__mcClose) p.__mcClose();
        });
        p.append(ok);
      });
    });
    bar.append(scopeBtn);
    var addCol = el('button','mc-bd-addcol', T('＋ 列','+ Column'));
    addCol.type = 'button';
    addCol.title = T('按数据中出现的规则值补一列','Add a column from rule values found in the data');
    addCol.addEventListener('click', function (e) {
      e.stopPropagation();
      boardPopup(addCol, function (p) {
        p.append(boardPopTitle(T('按规则值补一列','Add a rule column')));
        var cands = boardCandidateColumns(board);
        if (!cands.length) p.append(el('div','mc-bd-pop-hint', T('没有可用的新规则值','No new rule values available')));
        cands.forEach(function (c) {
          var b = el('button','mc-bd-pop-item', (T(BOARD_GROUP_LABELS[c.type][0], BOARD_GROUP_LABELS[c.type][1])) + ' · ' + c.label);
          b.type = 'button';
          b.addEventListener('click', function (e2) {
            e2.stopPropagation();
            boardAddColumn(board, c.type, c.value);
            if (p.__mcClose) p.__mcClose();
          });
          p.append(b);
        });
      });
    });
    bar.append(addCol);
    wrap.append(bar);
    var row = el('div','mc-bd-cols');
    var buckets = {};
    cols.forEach(function (c) { buckets[c.id] = []; });
    events.forEach(function (ev) {
      var c = boardColumnFor(ev, cols);
      buckets[c.id].push(ev);
    });
    cols.forEach(function (c) { row.append(boardColumnNode(board, c, boardSortEvents(buckets[c.id] || [], board, c))); });
    wrap.append(row);
    host.append(wrap);
  }

  // ---------------------------------------------------------------------------
  // 0.5.0 后置覆写（4/4）：今日工作台子任务显示层继承 / 菜单文案
  // 派生字段只用于分组与显示，绝不写回笔记源行。
  // ---------------------------------------------------------------------------
  function wbEvents() {
    var today = dateKey(new Date());
    var hidden = String(settings.hiddenStatuses || '').split(/[,，\s]+/).filter(Boolean);
    var hiddenSources = calState.hiddenSources || {};
    var all = store.base.concat(store.backlog).filter(function (ev) {
      if (!ev || hiddenSources[ev.source]) return false;
      if (!settings.showCompleted && ev.status === 'done') return false;
      if (hidden.indexOf(ev.statusRaw) >= 0) return false;
      return true;
    });
    all.sort(function (a,b) {
      return String(a.path || '').localeCompare(String(b.path || '')) || ((a.line || a.start || 0) - (b.line || b.start || 0));
    });
    var lastTop = null;
    all.forEach(function (ev) {
      var ind = Number(ev.indent || 0);
      ev.__wbIndent = ind;
      if (ind > 0 && lastTop && String(ev.path || '') === String(lastTop.path || '')) {
        ev.__wbParent = lastTop;
        ev.__wbDate = ev.date || lastTop.date || '';
      } else {
        lastTop = ev;
        ev.__wbParent = null;
        ev.__wbDate = ev.date || '';
      }
    });
    var groups = { today:[], overdue:[], unplanned:[], upcoming:[] };
    all.forEach(function (ev) {
      var d = ev.__wbDate;
      if (!d) { if (ev.status !== 'done') groups.unplanned.push(ev); return; }
      if (d < today) { if (ev.status !== 'done') groups.overdue.push(ev); }
      else if (d === today) groups.today.push(ev);
      else groups.upcoming.push(ev);
    });
    var cmp = function (a,b) {
      return String(a.__wbDate || '').localeCompare(String(b.__wbDate || '')) || String(a.title || '').localeCompare(String(b.title || ''));
    };
    Object.keys(groups).forEach(function (k) { groups[k].sort(cmp); });
    var counts = { all:0, today:0, overdue:0, unplanned:0 };
    all.forEach(function (ev) {
      if ((ev.__wbIndent || 0) > 0) return;
      counts.all++;
      var d = ev.__wbDate;
      if (!d) { if (ev.status !== 'done') counts.unplanned++; return; }
      if (d < today) { if (ev.status !== 'done') counts.overdue++; }
      else if (d === today) counts.today++;
    });
    groups.all = all;
    groups.counts = counts;
    groups.key = today;
    return groups;
  }
  function wbDateMenu(ev, anchor, btn) {
    var old = anchor.querySelector('.mc-wb-menu');
    if (old) { if (old.__mcClose) old.__mcClose(); return; }
    var menu = el('div','mc-wb-menu');
    var anchorRect = null;
    if (btn && btn.getBoundingClientRect) {
      var r = btn.getBoundingClientRect();
      var vw = (typeof window !== 'undefined' && window.innerWidth) || 9999;
      anchorRect = r;
      menu.style.left = Math.max(8, Math.min(r.right - 168, vw - 176)) + 'px';
      menu.style.top = (r.bottom + 4) + 'px';
    }
    var closeMenu = function () {
      menu.remove();
      if (typeof document !== 'undefined') document.removeEventListener('click', closeOutside, true);
    };
    var closeOutside = function (e) { if (!menu.contains(e.target)) closeMenu(); };
    menu.__mcClose = closeMenu;
    if (typeof document !== 'undefined') document.addEventListener('click', closeOutside, true);
    var today = dateKey(new Date());
    var opts = [
      [T('改到今天','Move to today'), today],
      [T('改到明天','Move to tomorrow'), dateKey(addDays(new Date(), 1))],
      [T('顺延 7 天','Postpone 7 days'), dateKey(addDays(new Date(), 7))],
      [T('按原日期 +7 天','Shift original date +7 days'), ev.date ? dateKey(addDays(fromKey(ev.date), 7)) : '']
    ];
    opts.forEach(function (o) {
      if (!o[1]) return;
      var b = el('button','mc-wb-menu-item', o[0]);
      b.type = 'button';
      b.addEventListener('click', function (e) {
        e.stopPropagation(); closeMenu();
        if (!ev.writable || ev.virtual) { toast(T('该来源不支持改期','This source cannot be rescheduled')); return; }
        void reschedule(ev.id, o[1]);
      });
      menu.append(b);
    });
    var jump = el('button','mc-wb-menu-item mc-wb-menu-jump', T('来源','Source'));
    jump.type = 'button';
    jump.addEventListener('click', function (e) { e.stopPropagation(); closeMenu(); void openEvent(ev); });
    menu.append(jump);
    anchor.append(menu);
    if (anchorRect) {
      var mh = menu.offsetHeight || 150;
      var vh = (typeof window !== 'undefined' && window.innerHeight) || 9999;
      if (anchorRect.bottom + 4 + mh > vh - 8) menu.style.top = Math.max(8, anchorRect.top - mh - 4) + 'px';
    }
  }
  function wbRow(ev, group) {
    var ind = Math.min(4, Number(ev.__wbIndent || ev.indent || 0));
    var isOverdue = ev.status !== 'done' && ev.__wbDate && ev.__wbDate < dateKey(new Date());
    var row = el('div','mc-wb-row' + (ev.status === 'done' ? ' is-done' : '') + (isOverdue ? ' is-overdue' : '') + (ev.virtual || !ev.writable ? ' is-readonly' : '') + (ind > 0 ? ' is-sub' : '') + (group ? ' is-' + group : ''));
    row.style.paddingLeft = (6 + ind * 12) + 'px';
    row.tabIndex = 0;
    row.setAttribute('data-event-id', ev.id);
    decorateColor(row, ev);
    row.append(makeCheckBox(ev, 'mc-wb-check'));
    var main = el('div','mc-wb-main');
    var text = el('button','mc-wb-text', coreTitleOf(ev) || ev.title || T('未命名任务','Untitled task'));
    text.type = 'button';
    text.addEventListener('click', function (e) { e.stopPropagation(); void openEvent(ev); });
    main.append(text);
    var meta = el('div','mc-wb-meta');
    if (ev.date) meta.append(el('span','mc-wb-chip', ev.date + (group === 'overdue' ? ' · ' + T('逾期','Overdue') : '')));
    else if (ev.__wbDate) meta.append(el('span','mc-wb-chip mc-wb-sub-chip', T('无独立日期','No own date')));
    if (ev.priority) meta.append(el('span','mc-wb-chip', ev.priority));
    var tag = tagOf(ev);
    if (tag) meta.append(el('span','mc-wb-chip', '#' + tag));
    if (ev.path) {
      var parts = String(ev.path).split('/');
      meta.append(el('span','mc-wb-chip mc-wb-file', parts[parts.length-1].replace(/\.md$/,'')));
    }
    main.append(meta);
    row.append(main);
    var more = el('button','mc-wb-more','\u22EF');
    more.type = 'button';
    more.title = T('改期 / 来源','Reschedule / source');
    more.addEventListener('click', function (e) { e.stopPropagation(); wbDateMenu(ev, row, more); });
    row.append(more);
    row.addEventListener('keydown', function (e) {
      if (e.key === ' ' || e.key === 'Spacebar') {
        e.preventDefault();
        if (ev.virtual || !ev.writable) { toast(T('该来源不支持直接勾选','This source cannot be checked directly')); return; }
        void toggleTask(ev.id);
      }
    });
    return row;
  }
  function renderWorkbench(host) {
    host.replaceChildren();
    applySurface(host);
    if (!panelState.wbInited) {
      panelState.wbInited = true;
      panelState.wbFilter = settings.panelFocusTodayOnLoad ? 'today' : 'all';
    }
    var g = wbEvents();
    var box = el('div','mc-wb');
    var head = el('div','mc-wb-head');
    head.append(el('span','mc-wb-title', T('今日工作台','Today Workbench')));
    var todayBtn = el('button','mc-wb-today', T('今天','Today'));
    todayBtn.type = 'button';
    todayBtn.addEventListener('click', function () { panelState.wbFilter = 'today'; renderWorkbench(host); });
    head.append(todayBtn);
    head.append(el('span','mc-wb-date', g.key));
    var sub = el('div','mc-wb-sub');
    sub.append(el('span','mc-wb-weekday', weekdayLabel(new Date().getDay())));
    if (settings.showLunar) sub.append(el('span','mc-lunar mc-wb-lunar', lunarLabel(new Date())));
    head.append(sub);
    box.append(head);
    if (settings.panelQuickEntry !== false) {
      var entry = el('div','mc-wb-entry');
      var input = el('input','mc-wb-input');
      input.type = 'text';
      input.placeholder = T('添加任务… 支持 due:明天 #标签 ⏫','Add a task… try due:tomorrow #tag ⏫');
      var add = el('button','mc-wb-add','+');
      add.type = 'button';
      add.title = T('添加任务（Enter）','Add task (Enter)');
      add.setAttribute('aria-label', T('添加任务','Add task'));
      var submit = async function () {
        if (!input.value.trim()) return;
        var okDone = await submitQuickEntry(input.value);
        if (okDone) { input.value = ''; renderWorkbench(host); var again = host.querySelector('.mc-wb-input'); if (again) again.focus(); }
      };
      add.addEventListener('click', function () { void submit(); });
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); void submit(); }
        else if (e.key === 'Escape') { e.stopPropagation(); input.value = ''; input.blur(); }
      });
      entry.append(input, add);
      box.append(entry);
      var hint = el('div','mc-wb-hint', T('due: / start: / scheduled: · 今天 / 明天 / 昨天 · 优先级与 #标签原样保留','due: / start: / scheduled: · today / tomorrow / yesterday · priority and #tags kept verbatim'));
      hint.title = hint.textContent;
      box.append(hint);
    }
    if (settings.panelShowCounters !== false) {
      var bar = el('div','mc-wb-counters');
      var items = [
        ['all', T('全部','All'), g.counts.all],
        ['today', T('今天','Today'), g.counts.today],
        ['overdue', T('逾期','Overdue'), g.counts.overdue],
        ['unplanned', T('未排期','Unplanned'), g.counts.unplanned]
      ];
      items.forEach(function (it) {
        var b = el('button','mc-wb-counter' + (panelState.wbFilter === it[0] ? ' is-on' : ''));
        b.append(el('span','mc-wb-counter-num', String(it[2])), el('span','mc-wb-counter-label', it[1]));
        b.type = 'button';
        b.addEventListener('click', function () { panelState.wbFilter = it[0]; renderWorkbench(host); });
        bar.append(b);
      });
      box.append(bar);
    }
    var body = el('div','mc-wb-body');
    var f = panelState.wbFilter || 'all';
    var forward = settings.panelForwardOverdue !== false;
    var todayList = g.today.slice();
    if (forward && (f === 'all' || f === 'today')) todayList = todayList.concat(g.overdue);
    if (f === 'all' || f === 'today') wbGroup(body, T('今天','Today'), todayList, 'today');
    if (f === 'all' || f === 'overdue') wbGroup(body, T('逾期（原日期仍在笔记里）','Overdue (original date kept)'), g.overdue, 'overdue');
    if (f === 'all' || f === 'unplanned') wbGroup(body, T('未排期','Unplanned'), g.unplanned, 'unplanned');
    if (f === 'all') wbGroup(body, T('接下来','Upcoming'), g.upcoming, 'upcoming');
    if (!body.children.length) body.append(el('div','mc-wb-empty', T('这里暂时没有任务','Nothing here right now')));
    box.append(body);
    host.append(box);
  }

  // ---------------------------------------------------------------------------
  // 5.1.1 后置覆写（5/5）：拖放加固 / 卡片分区右键菜单 / 看板视图导航收敛（方案 A）
  // 只覆写本文本中已有的同名函数声明，不改 0.4.0 / 0.6.0 的任何锚点。
  // ---------------------------------------------------------------------------
  var BOARD_PRIORITY_OPTS = [
    ['', T('无','None')],
    ['\u23EB', T('高','High')],
    ['\uD83D\uDD3C', T('中','Medium')],
    ['\uD83D\uDD3D', T('低','Low')]
  ];
  var BOARD_PRIORITY_CHARS = '[\uD83D\uDD3A\u23EB\uD83D\uDD3C\uD83D\uDD3D\u23EC]';

  function boardPriorityMarkOf(ev) {
    var m = new RegExp(BOARD_PRIORITY_CHARS).exec(String((ev && (ev.raw || ev.title)) || ''));
    return m ? m[0] : '';
  }
  async function boardSetStatus(ev, st) {
    if (!ev || BOARD_STATUSES.indexOf(st) < 0) return;
    if (ev.virtual || ev.writable === false) { toast(T('只读来源的卡片不能改状态','Read-only cards cannot change status')); return; }
    var ch = boardStatusChar(st);
    var base = await baseRawOf(ev);
    var next = patchRaw(ev, { status: ch }, base);
    if (next === base) return;
    ev.statusRaw = ch;
    ev.status = st === 'doing' ? '/' : st;
    await boardWriteLine(ev, next);
  }
  async function boardSetPriority(ev, mark) {
    if (!ev) return;
    if (ev.virtual || ev.writable === false) { toast(T('只读来源的卡片不能改优先级','Read-only cards cannot change priority')); return; }
    var base = await baseRawOf(ev);
    // 行首缩进属于子任务结构，清理空格时不能 trim 掉
    var lead = /^\s*/.exec(base)[0];
    var body = base.slice(lead.length).replace(new RegExp(BOARD_PRIORITY_CHARS, 'g'), '').replace(/\s+/g, ' ').trim();
    var next = lead + body + (mark ? ' ' + mark : '');
    if (next !== base) await boardWriteLine(ev, next);
  }

  // 支持传入鼠标坐标：右键菜单应贴着指针出现，而不是贴着整张卡片的下沿
  function boardPopup(btn, fill, point) {
    if (typeof document === 'undefined' || !document.body) return null;
    var old = document.body.querySelector('.mc-bd-popup');
    if (old) old.remove();
    var p = el('div','mc-bd-popup');
    fill(p);
    document.body.append(p);
    var r = point ? { left:point.x, right:point.x, bottom:point.y, top:point.y }
      : (btn && btn.getBoundingClientRect ? btn.getBoundingClientRect() : { left:0, right:0, bottom:0, top:0 });
    var vw = (typeof window !== 'undefined' && window.innerWidth) || 9999;
    var vh = (typeof window !== 'undefined' && window.innerHeight) || 9999;
    p.style.left = Math.max(8, Math.min(r.left, vw - p.offsetWidth - 8)) + 'px';
    var top = r.bottom + 4;
    if (top + p.offsetHeight > vh - 8) top = Math.max(8, r.top - p.offsetHeight - 4);
    p.style.top = top + 'px';
    var closeNow = function () { p.remove(); document.removeEventListener('click', closeOutside, true); };
    var closeOutside = function (e) { if (!p.contains(e.target)) closeNow(); };
    document.addEventListener('click', closeOutside, true);
    p.__mcClose = closeNow;
    return p;
  }
  function boardPopSec(text) { return el('div','mc-bd-pop-sec', text); }
  function boardCardMenu(ev, card, e) {
    var readonly = ev.virtual || ev.writable === false;
    boardPopup(card, function (p) {
      p.append(boardPopTitle(T('卡片操作','Card actions')));
      if (!readonly) {
        p.append(boardPopSec(T('状态 · 与拖卡等价','Status · same as drag')));
        var grid = el('div','mc-bd-pop-grid');
        var cur = boardColumnValue(ev, 'status');
        BOARD_STATUSES.forEach(function (s) {
          var b = el('button', 'mc-bd-pop-opt' + (cur === s ? ' is-on' : ''), T(BOARD_STATUS_LABELS[s][0], BOARD_STATUS_LABELS[s][1]));
          b.type = 'button';
          b.addEventListener('click', function (e2) {
            e2.stopPropagation();
            void boardSetStatus(ev, s);
            if (p.__mcClose) p.__mcClose();
          });
          grid.append(b);
        });
        p.append(grid);
        p.append(boardPopSec(T('优先级','Priority')));
        var pg = el('div','mc-bd-pop-grid');
        var mark = boardPriorityMarkOf(ev);
        BOARD_PRIORITY_OPTS.forEach(function (o) {
          var b = el('button','mc-bd-pop-opt' + (mark === o[0] ? ' is-on' : ''), (o[0] ? o[0] + ' ' : '') + o[1]);
          b.type = 'button';
          b.addEventListener('click', function (e2) {
            e2.stopPropagation();
            void boardSetPriority(ev, o[0]);
            if (p.__mcClose) p.__mcClose();
          });
          pg.append(b);
        });
        p.append(pg);
        p.append(boardPopSec(T('卡片颜色','Card color')));
        p.append(boardColorPicker(function (n) {
          void boardSetCardColor(ev, n);
          if (p.__mcClose) p.__mcClose();
        }, boardColorTagOf(ev)));
      }
      p.append(boardPopSec(T('来源','Source')));
      var src = el('button','mc-bd-pop-item mc-bd-pop-src', T('打开原笔记','Open source note'));
      src.type = 'button';
      src.addEventListener('click', function (e2) {
        e2.stopPropagation();
        if (p.__mcClose) p.__mcClose();
        if (clicksGuarded()) return;
        void openEvent(ev);
      });
      p.append(src);
      if (ev.path) p.append(el('div','mc-bd-pop-hint', ev.path + (ev.line != null ? ':' + ev.line : '')));
    }, { x: e.clientX, y: e.clientY });
  }

  function boardCard(ev, col) {
    var readonly = ev.virtual || ev.writable === false;
    var card = el('div', 'mc-bd-card' + (ev.status === 'done' ? ' is-done' : '') + (readonly ? ' is-readonly' : ''));
    decorateColor(card, ev);
    card.style.setProperty('--mc-bd-accent', boardCardColor(ev, col));
    card.style.setProperty('--mc-bd-tint-rgb', boardHexRgb(boardColor(col && col.color) || boardAutoColor((col && col.id) || 'col')));
    card.setAttribute('data-event-id', ev.id);
    var head = el('div','mc-bd-card-head');
    if (ev.source === 'task' || ev.source === 'daily') head.append(makeCheckBox(ev, 'mc-bd-check'));
    else head.append(el('span','mc-bd-dot'));
    var text = el('button','mc-bd-text', coreTitleOf(ev) || ev.title || T('未命名任务','Untitled task'));
    text.type = 'button';
    text.addEventListener('click', function (e) { e.stopPropagation(); if (clicksGuarded()) return; void openEvent(ev); });
    head.append(text);
    card.append(head);
    var meta = el('div','mc-bd-meta');
    if (ev.date) meta.append(el('span','mc-bd-chip', ev.date));
    if (ev.priority) meta.append(el('span','mc-bd-chip', ev.priority));
    boardTagsOf(ev).slice(0,3).forEach(function (t) { meta.append(el('span','mc-bd-chip', '#' + t)); });
    if (ev.path) {
      var parts = String(ev.path).split('/');
      meta.append(el('span','mc-bd-chip mc-bd-file', parts[parts.length-1].replace(/\.md$/,'')));
    }
    card.append(meta);
    if (ev.writable && !ev.virtual) {
      card.draggable = true;
      card.addEventListener('dragstart', function (e) {
        boardState.dragCard = ev.id;
        boardState.dragCol = '';
        if (e.dataTransfer) {
          e.dataTransfer.setData('text/plain', ev.id);
          try { e.dataTransfer.setData('application/x-morz-task', ev.id); } catch (_) { /* 宿主可能限制自定义 MIME */ }
          e.dataTransfer.effectAllowed = 'move';
          try { e.dataTransfer.dropEffect = 'move'; } catch (_) { /* noop */ }
        }
        card.classList.add('is-dragging');
        guardClicks(300);
      });
      card.addEventListener('dragend', function () {
        card.classList.remove('is-dragging');
        boardState.dragCard = '';
        if (typeof document !== 'undefined') {
          var over = document.querySelectorAll('.mc-bd-col.is-over');
          for (var i = 0; i < over.length; i++) over[i].classList.remove('is-over');
        }
      });
    }
    card.addEventListener('contextmenu', function (e) {
      e.preventDefault();
      e.stopPropagation();
      boardCardMenu(ev, card, e);
    });
    return card;
  }

  // 方案 A：board 视图不再显示周期面包屑与 ◀/今天/▶/新建，改为一个常驻的显式切换入口。
  // 另外给列容器加一层 drop 委托，覆盖落点在列头 / 列内间隙 / 空列上的真实拖放。
  function boardChromeSync(host) {
    var on = calState.view === 'board';
    if (host) host.classList.toggle('mc-board-active', on);
    var bar = calState.toolbar;
    if (!bar) return;
    bar.classList.toggle('is-board', on);
    if (!bar.__mcBdChrome) {
      bar.__mcBdChrome = true;
      var btns = [];
      for (var i = 0; i < bar.children.length; i++) {
        var c = bar.children[i];
        if (c.classList && c.classList.contains('toolbar-button')) btns.push(c);
      }
      // buildToolbar 的构造顺序固定：◀ / 今天 / ▶ / 新建 / 设置
      btns.slice(0, 4).forEach(function (b) { b.classList.add('mc-bd-nav-hide'); });
      var sel = bar.querySelector('.mc-view-select');
      var sw = el('button', 'toolbar-button mc-bd-switch', T('看板','Board'));
      sw.type = 'button';
      if (sel && sel.nextSibling) bar.insertBefore(sw, sel.nextSibling);
      else bar.append(sw);
      sw.addEventListener('click', function () {
        calState.view = calState.view === 'board' ? (boardState.returnView || 'month') : 'board';
        if (typeof syncViewSelect === 'function') syncViewSelect();
        if (calendarApi && calendarApi.refresh) void calendarApi.refresh();
      });
      if (sel && !sel.__mcBdChrome) {
        sel.__mcBdChrome = true;
        sel.addEventListener('change', function () { if (sel.value !== 'board') boardState.returnView = sel.value; });
      }
      bar.__mcBdSwitch = sw;
    }
    if (bar.__mcBdSwitch) {
      bar.__mcBdSwitch.textContent = on ? T('日历','Calendar') : T('看板','Board');
      bar.__mcBdSwitch.classList.toggle('is-on', on);
      bar.__mcBdSwitch.title = on ? T('回到日历视图','Back to calendar') : T('打开任务看板','Open task board');
    }
    var cols = host && host.querySelector ? host.querySelector('.mc-bd-cols') : null;
    if (!cols || cols.__mcBdDnd || !on) return;
    cols.__mcBdDnd = true;
    function clearOver() {
      var over = cols.querySelectorAll('.mc-bd-col.is-over');
      for (var i = 0; i < over.length; i++) over[i].classList.remove('is-over');
    }
    function isColDrag(e) {
      return !!(e.dataTransfer && e.dataTransfer.types &&
        Array.prototype.indexOf.call(e.dataTransfer.types, 'text/col-id') >= 0);
    }
    cols.addEventListener('dragover', function (e) {
      if (!e.dataTransfer || isColDrag(e)) return;
      var colEl = e.target && e.target.closest ? e.target.closest('.mc-bd-col') : null;
      if (!colEl) return;
      e.preventDefault();                       // 没有它，Chromium 不会派发 drop
      try { e.dataTransfer.dropEffect = 'move'; } catch (_) { /* noop */ }
      var over = cols.querySelectorAll('.mc-bd-col.is-over');
      for (var i = 0; i < over.length; i++) if (over[i] !== colEl) over[i].classList.remove('is-over');
      colEl.classList.add('is-over');
    });
    cols.addEventListener('dragleave', function (e) {
      if (!e.relatedTarget || !cols.contains(e.relatedTarget)) clearOver();
    });
    cols.addEventListener('drop', function (e) {
      if (!e.dataTransfer || isColDrag(e)) return;
      e.preventDefault();
      clearOver();
      var colEl = e.target && e.target.closest ? e.target.closest('.mc-bd-col') : null;
      if (!colEl) return;
      var id = '';
      try { id = e.dataTransfer.getData('application/x-morz-task') || ''; } catch (_) { /* noop */ }
      if (!id) id = e.dataTransfer.getData('text/plain') || '';
      if (!id) id = boardState.dragCard || '';
      boardState.dragCard = '';
      if (!id) return;
      var cid = colEl.getAttribute('data-col-id');
      var col = boardColumns(boardActive(), boardEvents()).filter(function (c) { return c.id === cid; })[0];
      if (col) void boardDrop(id, col);
    });
  }

  // ---- 5.2 后置覆写（6/6）：统一视图工具行 / 视图预设 / 显示层控件 / 任务级快捷键 ----
  // 本节只做显示层：不改写笔记源行、不改 store / settings 的数据模型结构。
  // 只有用户主动按快捷键（X / S / P / D）时才复用已有的写回函数。
  // ---------------------------------------------------------------------------
  var viewState = {
    search: '',
    sort: { key: 'date', order: 'asc' },
    props: { date: true, priority: true, tag: true, file: true, status: false, count: false },
    filters: { sources: {}, statuses: '', tags: '', level: '' },
    active: '',
    focusId: ''
  };
  var TN_PROP_KEYS = ['date', 'priority', 'tag', 'file', 'status', 'count'];
  var TN_PROP_LABELS = {
    date: ['日期', 'Date'],
    priority: ['优先级', 'Priority'],
    tag: ['标签', 'Tag'],
    file: ['文件', 'File'],
    status: ['状态', 'Status'],
    count: ['子任务', 'Subtasks']
  };
  var TN_VIEW_LABELS = {
    month: ['月', 'Month'],
    week: ['周', 'Week'],
    day: ['日', 'Day'],
    '3day': ['3日', '3 days'],
    agenda: ['议程', 'Agenda'],
    list: ['列表', 'List'],
    gantt: ['甘特', 'Gantt'],
    board: ['看板', 'Board']
  };
  var TN_VIEW_KEYS = ['month', 'week', 'day', '3day', 'agenda', 'list', 'gantt', 'board'];
  var TN_STATUS_CYCLE = ['todo', 'doing', 'done', 'cancelled'];
  // 与 BOARD_PRIORITY_CHARS 同一套优先级符号：无 → ⏫ → 🔼 → 🔽 → 无
  var TN_PRIO_CYCLE = ['', '⏫', '🔼', '🔽'];

  function tnDefaultProps() {
    return { date: true, priority: true, tag: true, file: true, status: false, count: false };
  }
  function tnDefaultFilters() {
    return { sources: {}, statuses: '', tags: '', level: '' };
  }
  function tnViewLabel(v) {
    var pair = TN_VIEW_LABELS[v];
    return pair ? T(pair[0], pair[1]) : String(v || '');
  }

  // ---- 视图预设：settings.viewPresets 存 JSON 字符串，空或非法时回落到内置默认 ----
  function tnNormPreset(p, i) {
    var src = (p && typeof p === 'object') ? p : {};
    var props = tnDefaultProps();
    if (src.props && typeof src.props === 'object') {
      TN_PROP_KEYS.forEach(function (k) {
        if (src.props[k] !== undefined) props[k] = !!src.props[k];
      });
    }
    var filters = tnDefaultFilters();
    if (src.filters && typeof src.filters === 'object') {
      if (src.filters.sources && typeof src.filters.sources === 'object') {
        Object.keys(src.filters.sources).forEach(function (k) { filters.sources[k] = !!src.filters.sources[k]; });
      }
      if (src.filters.statuses !== undefined) filters.statuses = String(src.filters.statuses || '');
      if (src.filters.tags !== undefined) filters.tags = String(src.filters.tags || '');
      if (src.filters.level !== undefined) filters.level = String(src.filters.level || '');
    }
    var sortSrc = (src.sort && typeof src.sort === 'object') ? src.sort : {};
    return {
      id: String(src.id || ('preset-' + (i == null ? 0 : i))),
      name: String(src.name || T('未命名视图', 'Untitled view')),
      view: TN_VIEW_KEYS.indexOf(src.view) >= 0 ? src.view : 'month',
      sort: {
        key: BOARD_SORT_KEYS.indexOf(sortSrc.key) >= 0 ? sortSrc.key : 'date',
        order: sortSrc.order === 'desc' ? 'desc' : 'asc'
      },
      props: props,
      filters: filters,
      boardId: src.boardId ? String(src.boardId) : ''
    };
  }

  function tnPresets() {
    var arr = null;
    var raw = settings.viewPresets;
    if (Array.isArray(raw)) arr = raw;
    else {
      var s = String(raw == null ? '' : raw).trim();
      if (s) {
        try {
          var v = JSON.parse(s);
          if (Array.isArray(v)) arr = v;
          else if (v && Array.isArray(v.presets)) arr = v.presets;
        } catch (_) { arr = null; }
      }
    }
    var out = [];
    if (arr) {
      for (var i = 0; i < arr.length; i++) {
        if (!arr[i] || typeof arr[i] !== 'object') continue;
        out.push(tnNormPreset(arr[i], i));
      }
    }
    if (!out.length) out.push(tnNormPreset({ id: 'default', name: T('默认视图', 'Default'), view: 'month' }, 0));
    return out;
  }

  function tnSavePresets(list) {
    var json = JSON.stringify(list || []);
    settings.viewPresets = json;
    if (ctxRef && ctxRef.settings && ctxRef.settings.set) {
      var p = ctxRef.settings.set({ viewPresets: json });
      if (p && p.catch) p.catch(report);
    }
  }

  function tnPreset() {
    var list = tnPresets();
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === viewState.active) return list[i];
    }
    viewState.active = list[0].id;
    return list[0];
  }

  // 只切换显示状态并刷新，不写盘
  function tnApplyPreset(p) {
    if (!p) return;
    var preset = tnNormPreset(p);
    calState.view = preset.view;
    viewState.sort = { key: preset.sort.key, order: preset.sort.order };
    viewState.props = tnDefaultProps();
    TN_PROP_KEYS.forEach(function (k) { viewState.props[k] = !!preset.props[k]; });
    viewState.filters = {
      sources: Object.assign({}, preset.filters.sources || {}),
      statuses: preset.filters.statuses || '',
      tags: preset.filters.tags || '',
      level: preset.filters.level || ''
    };
    if (preset.boardId) boardState.active = preset.boardId;
    viewState.active = preset.id;
    if (typeof syncViewSelect === 'function') syncViewSelect();
    if (calendarApi && calendarApi.refresh) void calendarApi.refresh();
  }

  // ---- 显示层过滤：搜索 + 标签 / 状态 / 层级 / 来源，只影响显示，不改数据 ----
  function tnFilterTagTerms() {
    return String((viewState.filters && viewState.filters.tags) || '').split(/[,，\s]+/)
      .map(function (s) { return s.replace(/^#/, '').trim().toLowerCase(); })
      .filter(Boolean);
  }
  function tnMatchSearch(ev, q) {
    if (!q) return true;
    if (String(coreTitleOf(ev) || '').toLowerCase().indexOf(q) >= 0) return true;
    if (String(ev.title || '').toLowerCase().indexOf(q) >= 0) return true;
    if (String(ev.raw || '').toLowerCase().indexOf(q) >= 0) return true;
    if (String(ev.path || '').toLowerCase().indexOf(q) >= 0) return true;
    var tags = boardTagsOf(ev);
    for (var i = 0; i < tags.length; i++) {
      if (String(tags[i]).toLowerCase().indexOf(q) >= 0) return true;
    }
    return false;
  }
  function tnMatches(ev) {
    if (!ev) return false;
    var f = viewState.filters || {};
    if (!tnMatchSearch(ev, String(viewState.search || '').trim().toLowerCase())) return false;
    // sources 里为真的来源视为「隐藏」，与 calState.hiddenSources 口径一致
    if (f.sources && typeof f.sources === 'object' && f.sources[ev.source]) return false;
    var level = String(f.level || '');
    if (level === 'top' && (ev.indent || 0) > 0) return false;
    if (level === 'sub' && !(ev.indent > 0)) return false;
    var wantTags = tnFilterTagTerms();
    if (wantTags.length) {
      var evTags = boardTagsOf(ev).map(function (t) { return String(t).toLowerCase(); });
      var hitTag = false;
      for (var i = 0; i < wantTags.length; i++) {
        if (evTags.indexOf(wantTags[i]) >= 0) { hitTag = true; break; }
      }
      if (!hitTag) return false;
    }
    var sts = String(f.statuses || '').split(/[,，\s]+/)
      .map(function (s) { return s.trim().toLowerCase(); })
      .filter(Boolean);
    if (sts.length) {
      // 原始字符（x / - / / / 空格）、语义状态（done…）与归一化状态（boardColumnValue）都算命中
      var cands = [
        String(ev.statusRaw == null ? '' : ev.statusRaw).toLowerCase(),
        String(ev.status || '').toLowerCase(),
        String(boardColumnValue(ev, 'status') || '').toLowerCase()
      ];
      for (var j = 0; j < sts.length; j++) {
        if (cands.indexOf(sts[j]) >= 0) return false;
      }
    }
    return true;
  }
  function tnVisibleEvents() {
    return boardEvents().filter(function (ev) { return tnMatches(ev); });
  }

  // ---- 工具行控件 ----
  function tnAddPresetPopup(btn) {
    boardPopup(btn, function (p) {
      p.append(boardPopTitle(T('新建视图预设', 'New view preset')));
      var nameIn = boardInput('', T('预设名称', 'Preset name'));
      p.append(boardPopRow(T('名称', 'Name'), nameIn));
      var viewSel = boardSelect(TN_VIEW_KEYS.map(function (v) { return [v, tnViewLabel(v)]; }), calState.view || 'month');
      p.append(boardPopRow(T('视图', 'View'), viewSel));
      var ok = el('button', 'mc-bd-pop-save', T('保存', 'Save'));
      ok.type = 'button';
      ok.addEventListener('click', function (e) {
        e.stopPropagation();
        var name = String(nameIn.value || '').trim() || T('新视图', 'New view');
        var list = tnPresets();
        var np = tnNormPreset({
          id: 'p' + Date.now() + Math.floor(Math.random() * 1000),
          name: name,
          view: viewSel.value,
          boardId: viewSel.value === 'board' ? (boardState.active || '') : ''
        }, list.length);
        list.push(np);
        tnSavePresets(list);
        if (p.__mcClose) p.__mcClose();
        tnApplyPreset(np);
      });
      p.append(ok);
      nameIn.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); ok.click(); }
        else if (e.key === 'Escape') { e.stopPropagation(); if (p.__mcClose) p.__mcClose(); }
      });
    });
  }
  function tnSortPopup(btn) {
    boardPopup(btn, function (p) {
      p.append(boardPopTitle(T('排序', 'Sort')));
      var keyOpts = BOARD_SORT_KEYS.map(function (k) { return [k, T(BOARD_SORT_LABELS[k][0], BOARD_SORT_LABELS[k][1])]; });
      var keySel = boardSelect(keyOpts, viewState.sort.key);
      p.append(boardPopRow(T('排序键', 'Sort by'), keySel));
      var dirSel = boardSelect([['asc', T('升序', 'Ascending')], ['desc', T('降序', 'Descending')]], viewState.sort.order);
      p.append(boardPopRow(T('方向', 'Direction'), dirSel));
      var ok = el('button', 'mc-bd-pop-save', T('保存', 'Save'));
      ok.type = 'button';
      ok.addEventListener('click', function (e) {
        e.stopPropagation();
        viewState.sort = { key: keySel.value, order: dirSel.value === 'desc' ? 'desc' : 'asc' };
        if (p.__mcClose) p.__mcClose();
        drawCalendar();
      });
      p.append(ok);
    });
  }
  function tnFilterPopup(btn) {
    boardPopup(btn, function (p) {
      p.append(boardPopTitle(T('筛选', 'Filter')));
      var f = viewState.filters || {};
      var tagsIn = boardInput(f.tags || '', 'work, urgent');
      p.append(boardPopRow(T('标签（任一）', 'Tags (any)'), tagsIn));
      var stIn = boardInput(f.statuses || '', 'done, cancelled');
      p.append(boardPopRow(T('排除状态', 'Hide statuses'), stIn));
      var lvSel = boardSelect([
        ['all', T('全部', 'All')],
        ['top', T('仅顶层', 'Top level only')],
        ['sub', T('仅子任务', 'Subtasks only')]
      ], f.level || 'all');
      p.append(boardPopRow(T('层级', 'Level'), lvSel));
      var qIn = boardInput(viewState.search || '', T('关键词', 'Keyword'));
      p.append(boardPopRow(T('搜索', 'Search'), qIn));
      var ok = el('button', 'mc-bd-pop-save', T('保存', 'Save'));
      ok.type = 'button';
      ok.addEventListener('click', function (e) {
        e.stopPropagation();
        viewState.filters.tags = String(tagsIn.value || '').trim();
        viewState.filters.statuses = String(stIn.value || '').trim();
        viewState.filters.level = lvSel.value === 'top' || lvSel.value === 'sub' ? lvSel.value : 'all';
        if (!viewState.filters.sources || typeof viewState.filters.sources !== 'object') viewState.filters.sources = {};
        viewState.search = String(qIn.value || '').trim();
        if (p.__mcClose) p.__mcClose();
        drawCalendar();
      });
      p.append(ok);
      [tagsIn, stIn, qIn].forEach(function (inp) {
        inp.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); ok.click(); }
          else if (e.key === 'Escape') { e.stopPropagation(); if (p.__mcClose) p.__mcClose(); }
        });
      });
    });
  }
  function tnPropsPopup(btn) {
    boardPopup(btn, function (p) {
      p.append(boardPopTitle(T('显示的属性', 'Visible properties')));
      TN_PROP_KEYS.forEach(function (k) {
        var line = el('label', 'mc-bd-checkline');
        var cb = el('input');
        cb.type = 'checkbox';
        cb.checked = !!viewState.props[k];
        cb.addEventListener('change', function () {
          viewState.props[k] = !!cb.checked;
          drawCalendar();
        });
        line.append(cb, el('span', null, T(TN_PROP_LABELS[k][0], TN_PROP_LABELS[k][1])));
        p.append(line);
      });
    });
  }

  function renderViewBar(host) {
    var bar = el('div', 'mc-viewbar');
    var cur = tnPreset();
    var tabs = el('div', 'mc-tn-tabs');
    tnPresets().forEach(function (p) {
      var b = el('button', 'mc-tn-tab' + (p.id === cur.id ? ' is-on' : ''), p.name);
      b.type = 'button';
      b.title = T('切换到这个视图预设', 'Switch to this view preset');
      b.addEventListener('click', function (e) { e.stopPropagation(); tnApplyPreset(p); });
      tabs.append(b);
    });
    var add = el('button', 'mc-tn-tab-add', '+');
    add.type = 'button';
    add.title = T('新建视图预设', 'New view preset');
    add.addEventListener('click', function (e) { e.stopPropagation(); tnAddPresetPopup(add); });
    tabs.append(add);
    bar.append(tabs);

    var row = el('div', 'mc-tn-bar');
    var count = tnVisibleEvents().length;
    row.append(el('span', 'mc-tn-state', '✓ ' + tnViewLabel(calState.view) + ' ⇅ ' + count + T(' 项', ' results')));

    var acts = el('div', 'mc-tn-acts');
    var sortBtn = el('button', 'mc-tn-act', '↕ Sort');
    sortBtn.type = 'button';
    sortBtn.title = T('排序（仅影响显示）', 'Sort (display only)');
    sortBtn.addEventListener('click', function (e) { e.stopPropagation(); tnSortPopup(sortBtn); });
    acts.append(sortBtn);

    var filterBtn = el('button', 'mc-tn-act', '▽ Filter');
    filterBtn.type = 'button';
    filterBtn.title = T('筛选（仅影响显示）', 'Filter (display only)');
    filterBtn.addEventListener('click', function (e) { e.stopPropagation(); tnFilterPopup(filterBtn); });
    acts.append(filterBtn);

    var propsBtn = el('button', 'mc-tn-act', '☰ Properties');
    propsBtn.type = 'button';
    propsBtn.title = T('显示哪些属性', 'Choose visible properties');
    propsBtn.addEventListener('click', function (e) { e.stopPropagation(); tnPropsPopup(propsBtn); });
    acts.append(propsBtn);

    var search = el('input', 'mc-tn-search');
    search.type = 'text';
    search.placeholder = T('搜索', 'Search');
    search.value = viewState.search || '';
    // 只做局部重新装饰，不触发全量 refresh
    search.addEventListener('input', function () {
      viewState.search = search.value;
      tnDecorate(calState.container);
    });
    acts.append(search);

    var newBtn = el('button', 'mc-tn-act', '+ New');
    newBtn.type = 'button';
    newBtn.title = T('在当前定位日期新建日程', 'Create an event on the anchored date');
    newBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      showCreateBar(calState.container, dateKey(calState.anchor), null);
    });
    acts.append(newBtn);

    row.append(acts);
    bar.append(row);
    return bar;
  }

  // 议程 / 列表视图顶部的周历条：一周 7 天 + 每天的任务密度点，点击某天把锚点移到当天
  function tnWeekStrip(host) {
    if (calState.view !== 'agenda' && calState.view !== 'list') return null;
    var week = el('div', 'mc-tn-week');
    // 周历条固定显示「本周」（含今天）：按 settings.weekStart 起算
    var start = startOfWeek(new Date(), weekStartNum());
    var todayKey = dateKey(new Date());
    var counts = {};
    boardEvents().forEach(function (ev) {
      if (!ev || !ev.date) return;
      counts[ev.date] = (counts[ev.date] || 0) + 1;
    });
    for (var i = 0; i < 7; i++) {
      var day = addDays(start, i);
      var key = dateKey(day);
      var n = counts[key] || 0;
      var cell = el('div', 'mc-tn-day' + (key === todayKey ? ' is-today' : ''));
      cell.append(el('span', 'mc-tn-dow', weekdayLabel(day.getDay())));
      cell.append(el('span', 'mc-tn-num', String(day.getDate())));
      // 1~3 个密度点：>0 黄（默认）、>3 橙（is-warn）、>6 红（is-hot）
      var dots = n > 0 ? Math.min(3, n) : 0;
      var dotCls = n > 6 ? ' is-hot' : (n > 3 ? ' is-warn' : '');
      for (var d = 0; d < dots; d++) cell.append(el('span', 'mc-tn-dot' + dotCls));
      (function (dayDate) {
        cell.addEventListener('click', function () {
          calState.anchor = new Date(dayDate.getFullYear(), dayDate.getMonth(), dayDate.getDate(), 12);
          if (calendarApi && calendarApi.refresh) void calendarApi.refresh();
        });
      })(day);
      week.append(cell);
    }
    return week;
  }

  // ---- 行尾属性条：纯显示，按 viewState.props 组装 ----
  function tnBuildProps(ev) {
    var on = viewState.props || {};
    var box = el('div', 'mc-tn-props');
    function add(kind, text, title) {
      var s = el('span', 'mc-tn-prop mc-tn-prop-' + kind, text);
      if (title) s.title = title;
      box.append(s);
    }
    if (on.date && ev.date) add('date', ev.date, T('日期', 'Date'));
    if (on.priority) {
      var mark = boardPriorityMarkOf(ev) || ev.priority || '';
      if (mark) add('priority', mark, T('优先级', 'Priority'));
    }
    if (on.tag) {
      var tag = boardTagsOf(ev)[0];
      if (tag) add('tag', '#' + tag, T('标签', 'Tag'));
    }
    if (on.file && ev.path) {
      var parts = String(ev.path).split('/');
      var fname = parts[parts.length - 1].replace(/\.md$/i, '');
      if (fname) add('file', fname, T('来源文件', 'Source file'));
    }
    if (on.status) {
      var st = boardColumnValue(ev, 'status') || 'todo';
      var lab = BOARD_STATUS_LABELS[st];
      add('status', lab ? T(lab[0], lab[1]) : st, T('状态', 'Status'));
    }
    if (on.count) {
      // 子任务信息只来自嵌套行（ev.children），没有可用信息时省略
      var kids = Array.isArray(ev.children) ? ev.children : [];
      var total = 0, done = 0;
      for (var i = 0; i < kids.length; i++) {
        var line = String(kids[i] || '');
        if (!/^\s*[-*+]\s*\[[^\]]\]/.test(line)) continue;
        total++;
        if (/^\s*[-*+]\s*\[[xX]\]/.test(line)) done++;
      }
      if (total > 0) add('count', done + '/' + total, T('子任务完成数', 'Completed subtasks'));
    }
    return box.children.length ? box : null;
  }

  // 由 drawCalendar() 末尾调用；必须幂等：搜索框每敲一个字都会走这里
  function tnDecorate(host) {
    tnResolveFocus();
    if (!host) return;
    // 记下搜索框焦点与光标，重建工具行后恢复，避免边输入边失焦
    var keepFocus = false;
    var selA = null, selB = null;
    try {
      var ae = document.activeElement;
      if (ae && ae.classList && ae.classList.contains('mc-tn-search') && host.contains(ae)) {
        keepFocus = true;
        selA = ae.selectionStart;
        selB = ae.selectionEnd;
      }
    } catch (_) { keepFocus = false; }

    // 1) 工具行与周历条：先删旧节点再插新节点
    var oldBars = host.querySelectorAll('.mc-viewbar, .mc-tn-week');
    for (var i = 0; i < oldBars.length; i++) oldBars[i].remove();
    var bar = renderViewBar(host);
    if (bar) {
      host.insertBefore(bar, host.firstChild);
      var week = tnWeekStrip(host);
      if (week) host.insertBefore(week, bar.nextSibling);
    }
    if (keepFocus && bar) {
      var newSearch = bar.querySelector('.mc-tn-search');
      if (newSearch) {
        try {
          newSearch.focus();
          if (typeof selA === 'number' && newSearch.setSelectionRange) newSearch.setSelectionRange(selA, typeof selB === 'number' ? selB : selA);
        } catch (_) { /* noop */ }
      }
    }

    // 2) 紧凑行（列表 / 议程 / 列表内事件）：加类名、行尾补属性条、按过滤结果加 is-hidden
    //    嵌套在已处理行里的节点（.mc-list-event 位于 .mc-list-row 内）只补类名，不重复加属性条
    var rowNodes = host.querySelectorAll('.mc-list-row, .mc-agenda-day [data-event-id], .mc-list-event');
    var outerRows = [];
    for (var r = 0; r < rowNodes.length; r++) {
      var row = rowNodes[r];
      row.classList.add('mc-tn-row');
      var nested = false;
      for (var o = 0; o < outerRows.length; o++) {
        if (outerRows[o].contains(row)) { nested = true; break; }
      }
      if (nested) continue;
      outerRows.push(row);
      // 清掉上一次装饰追加的属性条，重复装饰不叠加
      for (var c = row.children.length - 1; c >= 0; c--) {
        var ch = row.children[c];
        if (ch.classList && ch.classList.contains('mc-tn-props')) row.removeChild(ch);
      }
      var idNode = row.hasAttribute('data-event-id') ? row : row.querySelector('[data-event-id]');
      var id = idNode ? String(idNode.getAttribute('data-event-id') || '') : '';
      var ev = id ? findEvent(id) : null;
      if (!ev) continue;
      var propsBox = tnBuildProps(ev);
      if (propsBox) row.append(propsBox);
      var hide = !tnMatches(ev);
      if (hide) {
        row.classList.add('is-hidden');
        if (idNode && idNode !== row) idNode.classList.add('is-hidden');
      } else {
        row.classList.remove('is-hidden');
        if (idNode && idNode !== row) idNode.classList.remove('is-hidden');
      }
    }

    // 3) 议程日头
    var heads = host.querySelectorAll('.mc-agenda-head');
    for (var h = 0; h < heads.length; h++) heads[h].classList.add('mc-tn-dayhead');

    // 4) 时间轴当前时刻线：只在今天位于时间轴可见日期范围内时追加一条
    var oldNow = host.querySelectorAll('.mc-tn-nowline');
    for (var n = 0; n < oldNow.length; n++) oldNow[n].remove();
    var grid = host.querySelector('.mc-time-grid');
    if (grid) {
      var todayKey = dateKey(new Date());
      var cols = grid.querySelectorAll('.mc-time-col[data-date]');
      var todayInRange = false;
      if (cols.length) {
        for (var k = 0; k < cols.length; k++) {
          if (cols[k].getAttribute('data-date') === todayKey) { todayInRange = true; break; }
        }
      } else {
        // 拿不到列时退回范围判断（周 / 日 / 3 日视图与 rangeForView 一致）
        var rg = rangeForView();
        todayInRange = todayKey >= dateKey(rg[0]) && todayKey <= dateKey(rg[1]);
      }
      if (todayInRange) {
        var startHour = clamp(settings.dayStartHour || 7, 0, 22);
        var endHour = clamp(settings.dayEndHour || 22, startHour + 1, 24);
        var now = new Date();
        var nowMin = now.getHours() * 60 + now.getMinutes();
        var pct = (nowMin - startHour * 60) / ((endHour - startHour) * 60) * 100;
        var nowLine = el('div', 'mc-tn-nowline');
        nowLine.style.top = pct.toFixed(2) + '%';
        grid.append(nowLine);
      }
    }

    // 5) 焦点高亮：id 匹配的加 is-focused，其余移除
    var focusId = viewState.focusId || '';
    var focusNodes = host.querySelectorAll('[data-event-id]');
    for (var f = 0; f < focusNodes.length; f++) {
      if (focusId && focusNodes[f].getAttribute('data-event-id') === focusId) focusNodes[f].classList.add('is-focused');
      else focusNodes[f].classList.remove('is-focused');
    }

    // 6) 键盘只注册一次（捕获阶段）
    if (typeof window !== 'undefined' && !window.__mcTnKeyWired) {
      window.__mcTnKeyWired = true;
      document.addEventListener('keydown', tnKeyHandler, true);
    }
  }

  // ---- 任务级键盘焦点 ----
  function tnFocusNodes() {
    var host = calState.container;
    if (!host) return [];
    var all = host.querySelectorAll('[data-event-id]');
    var out = [];
    for (var i = 0; i < all.length; i++) {
      var n = all[i];
      if (n.classList.contains('is-hidden')) continue;
      // 外层行（如 .mc-list-row）被过滤隐藏时，内部事件节点同样不可聚焦
      var hidden = false;
      var p = n.parentElement;
      while (p && p !== host) {
        if (p.classList && p.classList.contains('is-hidden')) { hidden = true; break; }
        p = p.parentElement;
      }
      if (hidden) continue;
      out.push(n);
    }
    return out;
  }
  function tnFocusedNode() {
    var host = calState.container;
    if (!host || !viewState.focusId) return null;
    var all = host.querySelectorAll('[data-event-id]');
    for (var i = 0; i < all.length; i++) {
      if (all[i].getAttribute('data-event-id') === viewState.focusId) return all[i];
    }
    return null;
  }
  function tnFocusedEvent() {
    return findEvent(viewState.focusId);
  }
  function tnFocusMove(delta) {
    var nodes = tnFocusNodes();
    if (!nodes.length) return;
    var idx = -1;
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].getAttribute('data-event-id') === viewState.focusId) { idx = i; break; }
    }
    var next;
    if (idx < 0) next = delta < 0 ? nodes.length - 1 : 0;
    else next = Math.max(0, Math.min(nodes.length - 1, idx + delta));
    var id = nodes[next].getAttribute('data-event-id') || '';
    if (!id) return;
    viewState.focusId = id;
    var newEv = findEvent(id);
    viewState.focusOrigin = newEv ? (newEv.origin || (String(newEv.path || '') + ':' + (newEv.line == null ? 0 : newEv.line))) : '';
    tnDecorate(calState.container);
    var target = tnFocusedNode();
    try { if (target && target.scrollIntoView) target.scrollIntoView({ block: 'nearest' }); } catch (_) { /* noop */ }
  }

  // ---- 快捷键帮助 / 快捷改期弹层 ----
  function tnHelp() {
    var rows = [
      ['?', T('打开快捷键帮助', 'Open this shortcut help')],
      ['J/K', T('下一个 / 上一个任务', 'Next / previous task')],
      ['X', T('切换完成状态（同步笔记）', 'Toggle done (syncs note)')],
      ['S', T('循环状态：待办 → 进行中 → 已完成 → 已取消', 'Cycle status: todo → doing → done → cancelled')],
      ['P', T('循环优先级：无 → 高 → 中 → 低', 'Cycle priority: none → high → medium → low')],
      ['D', T('改期：今天 / 明天 / 顺延 1 天 / 下周', 'Reschedule: today / tomorrow / +1 day / next week')],
      ['Enter', T('打开焦点任务的来源笔记', 'Open the focused task\'s source note')],
      ['Escape', T('关闭弹层 / 清除焦点', 'Close popup / clear focus')]
    ];
    var vw = (typeof window !== 'undefined' && window.innerWidth) || 1024;
    var vh = (typeof window !== 'undefined' && window.innerHeight) || 768;
    boardPopup(null, function (p) {
      p.append(boardPopTitle(T('快捷键', 'Keyboard shortcuts')));
      rows.forEach(function (r) {
        var line = el('div', 'mc-bd-pop-row');
        line.append(el('span', 'mc-bd-pop-label', r[0]), el('span', 'mc-tn-help-desc', r[1]));
        p.append(line);
      });
    }, { x: Math.max(12, Math.round((vw - 260) / 2)), y: Math.max(60, Math.round(vh / 2 - 170)) });
  }
  function tnReschedulePopup() {
    var now = new Date();
    var ev = tnFocusedEvent();
    var base = now;
    if (ev && ev.date) {
      var bd = fromKey(ev.date);
      if (!isNaN(bd.getTime())) base = bd;
    }
    var opts = [
      [T('今天', 'Today'), dateKey(now)],
      [T('明天', 'Tomorrow'), dateKey(addDays(now, 1))],
      [T('顺延 1 天', 'Postpone 1 day'), dateKey(addDays(base, 1))],
      [T('下周', 'Next week'), dateKey(addDays(now, 7))]
    ];
    var anchor = tnFocusedNode() || calState.container || null;
    boardPopup(anchor, function (p) {
      p.append(boardPopTitle(T('改期', 'Reschedule')));
      var grid = el('div', 'mc-bd-pop-grid');
      opts.forEach(function (o) {
        var b = el('button', 'mc-bd-pop-opt', o[0]);
        b.type = 'button';
        b.addEventListener('click', function (e) {
          e.stopPropagation();
          if (p.__mcClose) p.__mcClose();
          if (!viewState.focusId) return;
          void reschedule(viewState.focusId, o[1]);
        });
        grid.append(b);
      });
      p.append(grid);
    });
  }

  // 捕获阶段的全局快捷键：输入控件内不拦截；有看板浮层时只响应 ? 与 Escape
  function tnKeyHandler(e) {
    if (!e || !e.key) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var t = e.target;
    if (t) {
      var tag = String(t.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable) return;
    }
    if (!calState.container) return;
    var popup = (typeof document !== 'undefined' && document.body) ? document.body.querySelector('.mc-bd-popup') : null;
    var raw = String(e.key);
    var k = raw.length === 1 ? raw.toLowerCase() : raw;
    function hit() { e.preventDefault(); e.stopPropagation(); }
    if (popup) {
      if (raw === 'Escape' || raw === 'Esc') {
        hit();
        if (popup.__mcClose) popup.__mcClose(); else popup.remove();
      } else if (raw === '?') {
        hit();
        tnHelp();
      }
      return;
    }
    if (raw === '?') { hit(); tnHelp(); return; }
    if (k === 'j' || raw === 'ArrowDown') { hit(); tnFocusMove(1); return; }
    if (k === 'k' || raw === 'ArrowUp') { hit(); tnFocusMove(-1); return; }
    if (k === 'x') {
      hit();
      if (viewState.focusId) void toggleTask(viewState.focusId);
      return;
    }
    if (k === 's') {
      hit();
      var evS = tnFocusedEvent();
      if (evS) {
        var curS = boardColumnValue(evS, 'status') || 'todo';
        var idxS = TN_STATUS_CYCLE.indexOf(curS);
        void boardSetStatus(evS, TN_STATUS_CYCLE[(idxS + 1) % TN_STATUS_CYCLE.length]);
      }
      return;
    }
    if (k === 'p') {
      hit();
      var evP = tnFocusedEvent();
      if (evP) {
        var curP = boardPriorityMarkOf(evP) || '';
        var idxP = TN_PRIO_CYCLE.indexOf(curP);
        void boardSetPriority(evP, TN_PRIO_CYCLE[(idxP + 1) % TN_PRIO_CYCLE.length]);
      }
      return;
    }
    if (k === 'd') { hit(); tnReschedulePopup(); return; }
    if (raw === 'Enter') {
      hit();
      var evE = tnFocusedEvent();
      if (evE) void openEvent(evE);
      return;
    }
    if (raw === 'Escape' || raw === 'Esc') {
      hit();
      viewState.focusId = '';
      tnDecorate(calState.container);
      return;
    }
  }

  // 焦点稳定：写回后 rebuild 会让 ev.id 变化，用稳定字段 origin 把焦点重新贴回同一源行
  function tnResolveFocus() {
    try {
      if (!viewState.focusId) return;
      var ev = findEvent(viewState.focusId);
      if (ev) {
        viewState.focusOrigin = ev.origin || (String(ev.path || '') + ':' + (ev.line == null ? 0 : ev.line));
        return;
      }
      // 旧 id 已失效：按上次记录的 origin 在最新事件列表里找同一源行
      var origin = viewState.focusOrigin;
      if (origin) {
        var list = (typeof store !== 'undefined' && store && store.all && store.all.length) ? store.all : boardEvents();
        if (list && list.length) {
          for (var i = 0; i < list.length; i++) {
            var item = list[i];
            if (!item) continue;
            var itemOrigin = item.origin || (String(item.path || '') + ':' + (item.line == null ? 0 : item.line));
            if (itemOrigin === origin) {
              viewState.focusId = item.id;
              return;
            }
          }
        }
      }
      // 源行已不存在：清空焦点状态
      viewState.focusId = '';
      viewState.focusOrigin = '';
    } catch (_) {
      viewState.focusId = '';
    }
  }

  // 后置覆写：先按 origin 校准焦点 id，再取当前焦点事件
  function tnFocusedEvent() {
    tnResolveFocus();
    if (!viewState.focusId) return null;
    return findEvent(viewState.focusId);
  }

  // ---- 5.3 后置覆写（7/7）：单一工具行 / 浮层锚定 / 工作台修复 / 任务视图增强 ----
  // 只改显示层：不改写笔记源行，不改 store / settings 数据模型（除用户主动操作写入 viewPresets）。
  // 需要保留原实现的函数一律用赋值包装，避免同名 function 提升导致递归；其余同名 function 直接覆盖。
  // ---------------------------------------------------------------------------

  // 工具行：状态 / 预设标签（看板态附加看板标签）/ 操作按钮 收敛为单行
  function renderViewBar(host) {
    var bar = el('div', 'mc-viewbar');
    var cur = tnPreset();
    var boardMode = calState.view === 'board';
    var count = tnVisibleEvents().length;
    var state = el('span', 'mc-tn-state', '✓ ' + cur.name + ' ⇅ ' + count + T(' 项', ' results'));
    state.title = T('当前视图预设与筛选 / 搜索后的结果数', 'Current view preset and results after filter / search');
    bar.append(state);

    var tabs = el('div', 'mc-tn-tabs');
    tnPresets().forEach(function (p) {
      // 看板态由看板标签承担高亮，保证 .mc-tn-tab.is-on 始终唯一
      var b = el('button', 'mc-tn-tab' + (!boardMode && p.id === cur.id ? ' is-on' : ''), p.name);
      b.type = 'button';
      b.title = T('切换到这个视图预设', 'Switch to this view preset');
      b.addEventListener('click', function (e) { e.stopPropagation(); tnApplyPreset(p); });
      tabs.append(b);
    });
    var add = el('button', 'mc-tn-tab-add', '+');
    add.type = 'button';
    add.title = T('新建视图预设', 'New view preset');
    add.addEventListener('click', function (e) { e.stopPropagation(); tnAddPresetPopup(add); });
    tabs.append(add);

    if (boardMode) {
      var cfgs = boardConfigs();
      var activeB = boardState.active;
      var hasActive = false;
      for (var i = 0; i < cfgs.length; i++) {
        if (cfgs[i].id === activeB) { hasActive = true; break; }
      }
      if (!hasActive && cfgs.length) {
        activeB = cfgs[0].id;
        boardState.active = activeB;
      }
      cfgs.forEach(function (b) {
        var tb = el('button', 'mc-tn-tab mc-tn-tab-board' + (b.id === activeB ? ' is-on' : ''), b.name || b.id);
        tb.type = 'button';
        tb.title = T('切换到这个看板视图', 'Switch to this board view');
        tb.addEventListener('click', function (e) {
          e.stopPropagation();
          boardState.active = b.id;
          tnSyncBoardPreset(b.id);
          drawCalendar();
        });
        tabs.append(tb);
      });
      var badd = el('button', 'mc-tn-tab-add mc-tn-tab-boardadd', '+');
      badd.type = 'button';
      badd.title = T('新建看板视图', 'New board view');
      badd.addEventListener('click', function (e) { e.stopPropagation(); tnBoardNewPopup(badd); });
      tabs.append(badd);
    }
    bar.append(tabs);

    var acts = el('div', 'mc-tn-acts');
    var sortBtn = el('button', 'mc-tn-act', '↕ Sort');
    sortBtn.type = 'button';
    sortBtn.title = T('排序（仅影响显示）', 'Sort (display only)');
    sortBtn.addEventListener('click', function (e) { e.stopPropagation(); tnSortPopup(sortBtn); });
    acts.append(sortBtn);

    var filterBtn = el('button', 'mc-tn-act', '▽ Filter');
    filterBtn.type = 'button';
    filterBtn.title = T('筛选（仅影响显示）', 'Filter (display only)');
    filterBtn.addEventListener('click', function (e) { e.stopPropagation(); tnFilterPopup(filterBtn); });
    acts.append(filterBtn);

    var propsBtn = el('button', 'mc-tn-act', '☰ Properties');
    propsBtn.type = 'button';
    propsBtn.title = T('显示哪些属性', 'Choose visible properties');
    propsBtn.addEventListener('click', function (e) { e.stopPropagation(); tnPropsPopup(propsBtn); });
    acts.append(propsBtn);

    var search = el('input', 'mc-tn-search');
    search.type = 'text';
    search.placeholder = T('搜索', 'Search');
    search.value = viewState.search || '';
    // 只做局部重新装饰，不触发全量 refresh；焦点 / 光标由 tnDecorate 恢复
    search.addEventListener('input', function () {
      viewState.search = search.value;
      tnDecorate(calState.container);
    });
    acts.append(search);

    var newBtn = el('button', 'mc-tn-act', '+ New');
    newBtn.type = 'button';
    newBtn.title = T('在当前定位日期新建日程', 'Create an event on the anchored date');
    newBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      showCreateBar(calState.container, dateKey(calState.anchor), null);
    });
    acts.append(newBtn);

    bar.append(acts);
    return bar;
  }

  // 看板标签与当前视图预设绑定：把预设的 boardId 指向选中的看板并把视图切到 board
  function tnSyncBoardPreset(bId) {
    try {
      var list = tnPresets();
      var activeId = viewState.active;
      if (!activeId) activeId = tnPreset().id;
      var target = String(bId || '');
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === activeId) {
          list[i].boardId = target;
          list[i].view = 'board';
          break;
        }
      }
      tnSavePresets(list);
    } catch (e) {
      report(e);
    }
  }

  // 新建看板视图弹层（从 .mc-bd-bar 的旧入口迁移到工具行 tabs 的 '+'）
  function tnBoardNewPopup(btn) {
    boardPopup(btn, function (p) {
      p.append(boardPopTitle(T('新建看板视图', 'New view preset')));
      var nameIn = boardInput('', T('视图名称', 'View name'));
      var gbOpts = [['', T('不自动分列', 'No auto columns')]].concat(BOARD_GROUP_TYPES.map(function (k) {
        return [k, T(BOARD_GROUP_LABELS[k][0], BOARD_GROUP_LABELS[k][1])];
      }));
      var gb = boardSelect(gbOpts, 'status');
      p.append(boardPopRow(T('名称', 'Name'), nameIn));
      p.append(boardPopRow(T('分栏维度', 'Group by'), gb));
      var ok = el('button', 'mc-bd-pop-save', T('创建', 'Create'));
      ok.type = 'button';
      ok.addEventListener('click', function (e) {
        e.stopPropagation();
        var list = boardConfigs();
        var nb = {
          id: 'b' + Date.now(),
          name: nameIn.value.trim() || T('新视图', 'New view'),
          groupBy: gb.value,
          scope: {},
          sort: { key: 'date', order: 'asc' },
          columnOverrides: {},
          columns: gb.value === 'status' ? boardStatusTemplate() : [],
          order: []
        };
        list.push(boardNormalizeBoard(nb));
        saveBoards(list);
        boardState.active = nb.id;
        tnSyncBoardPreset(nb.id);
        drawCalendar();
        if (p.__mcClose) p.__mcClose();
      });
      p.append(ok);
    });
  }

  // 看板旧工具条并入统一工具行：只做类名与节点搬移，幂等
  function tnMergeChrome(host) {
    if (!host) return;
    var bar = host.querySelector('.mc-bd-bar');
    if (bar) {
      var titles = bar.querySelectorAll('.mc-bd-titles');
      for (var i = 0; i < titles.length; i++) titles[i].classList.add('mc-tn-legacy');
      var infos = bar.querySelectorAll('.mc-bd-info');
      for (var j = 0; j < infos.length; j++) infos[j].classList.add('mc-tn-legacy');
      bar.classList.add('mc-tn-legacy-bar');
      var acts = host.querySelector('.mc-viewbar .mc-tn-acts');
      if (acts && !acts.querySelector('.mc-tn-boardact')) {
        // 本次渲染出来的按钮优先；工具行局部重建时用上次搬移的节点补回
        var fresh = [];
        var btns = bar.querySelectorAll('button');
        for (var k = 0; k < btns.length; k++) {
          var b = btns[k];
          if (b.closest && b.closest('.mc-bd-titles')) continue;
          fresh.push(b);
        }
        var use = fresh.length ? fresh : (host.__mcTnBoardActs || []);
        if (fresh.length) host.__mcTnBoardActs = fresh;
        for (var m = 0; m < use.length; m++) {
          use[m].classList.add('mc-tn-boardact');
          acts.append(use[m]);
        }
      }
    } else if (host.__mcTnBoardActs) {
      host.__mcTnBoardActs = null;
    }
    // 看板态隐藏宿主视图下拉，避免与看板标签重复；非看板态恢复
    if (calState.toolbar) {
      var sel = calState.toolbar.querySelector('.mc-view-select');
      if (sel) {
        if (calState.view === 'board') sel.classList.add('mc-tn-sel-hide');
        else sel.classList.remove('mc-tn-sel-hide');
      }
    }
  }

  // 浮层定位：优先贴在触发点 / 触发按钮下方，但不许上翻压住工具行或列头
  function boardPopup(btn, fill, point) {
    if (typeof document === 'undefined' || !document.body) return null;
    var old = document.body.querySelector('.mc-bd-popup');
    if (old) old.remove();
    var p = el('div', 'mc-bd-popup');
    fill(p);
    document.body.append(p);
    var r = point ? { left: point.x, right: point.x, bottom: point.y, top: point.y }
      : (btn && btn.getBoundingClientRect ? btn.getBoundingClientRect() : { left: 0, right: 0, bottom: 0, top: 0 });
    var vw = (typeof window !== 'undefined' && window.innerWidth) || 9999;
    var vh = (typeof window !== 'undefined' && window.innerHeight) || 9999;
    var vbar = document.querySelector('.mc-viewbar');
    var floorTop = vbar && vbar.getBoundingClientRect ? vbar.getBoundingClientRect().bottom + 4 : 0;
    p.classList.add('is-anchored');
    p.style.left = Math.max(8, Math.min(point ? point.x : r.left, vw - p.offsetWidth - 8)) + 'px';
    var top = Math.max(r.bottom + 4, floorTop);
    if (top + p.offsetHeight > vh - 8) {
      top = Math.max(floorTop, vh - p.offsetHeight - 8);
    }
    if (top + p.offsetHeight > vh - 8) {
      p.style.maxHeight = Math.max(120, vh - top - 8) + 'px';
      p.style.overflowY = 'auto';
    }
    p.style.top = top + 'px';
    var closeNow = function () { p.remove(); document.removeEventListener('click', closeOutside, true); };
    var closeOutside = function (e) { if (!p.contains(e.target)) closeNow(); };
    document.addEventListener('click', closeOutside, true);
    p.__mcClose = closeNow;
    return p;
  }

  // 工作台行：记录层级参考线位置，并从显示文本里剥离 #color-xxx 标记（不改源行）
  var __wbRowBase = wbRow;
  wbRow = function (ev, group) {
    var row = __wbRowBase(ev, group);
    try {
      if (!row || !ev) return row;
      var ind = Math.min(4, Number(ev.__wbIndent || ev.indent || 0));
      if (isNaN(ind)) ind = 0;
      row.style.setProperty('--mc-wb-line', '16px');
      row.style.paddingLeft = (28 + ind * 12) + 'px';
      var txt = row.querySelector ? row.querySelector('.mc-wb-text') : null;
      if (txt) {
        var rawText = String(txt.textContent || '');
        var clean = rawText.replace(/#color-[a-z-]+/g, '').replace(/\s+/g, ' ').trim();
        if (clean && clean !== rawText) txt.textContent = clean;
      }
    } catch (e) {
      report(e);
    }
    return row;
  };

  // 工作台计数：逾期顺延进「今天」时，让「今天」计数与顺延后的列表长度一致
  var __wbEventsBase = wbEvents;
  wbEvents = function () {
    var g = __wbEventsBase();
    try {
      if (g && settings.panelForwardOverdue !== false && g.counts && g.overdue) {
        g.counts.today = (g.counts.today || 0) + g.overdue.length;
      }
    } catch (e) {
      report(e);
    }
    return g;
  };

  // 议程 / 列表视图顶部的周历条：可翻周 + 按天过滤（只影响显示，不改锚点）
  function tnWeekStrip(host) {
    if (calState.view !== 'agenda' && calState.view !== 'list') return null;
    if (typeof viewState.weekOffset !== 'number') viewState.weekOffset = 0;
    var off = Number(viewState.weekOffset) || 0;
    var week = el('div', 'mc-tn-week');
    var start = addDays(startOfWeek(new Date(), weekStartNum()), 7 * off);
    var todayKey = dateKey(new Date());
    var dayFilter = viewState.dayFilter || '';
    var counts = {};
    boardEvents().forEach(function (ev) {
      if (!ev || !ev.date) return;
      counts[ev.date] = (counts[ev.date] || 0) + 1;
    });
    // 周导航条：月份/年 + 上一周 / 下一周 / 回到本周
    var wkbar = el('div', 'mc-tn-weekbar');
    wkbar.style.gridColumn = '1 / -1';
    wkbar.append(el('span', 'mc-tn-weeklabel', start.getFullYear() + '/' + (start.getMonth() + 1)));
    var prevBtn = el('button', 'mc-tn-weekbtn', '‹');
    prevBtn.type = 'button';
    prevBtn.title = T('上一周', 'Previous week');
    prevBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      viewState.weekOffset = off - 1;
      tnDecorate(calState.container);
    });
    var nextBtn = el('button', 'mc-tn-weekbtn', '›');
    nextBtn.type = 'button';
    nextBtn.title = T('下一周', 'Next week');
    nextBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      viewState.weekOffset = off + 1;
      tnDecorate(calState.container);
    });
    var todayBtn = el('button', 'mc-tn-weekbtn mc-tn-weekbtn-today', T('今天', 'Today'));
    todayBtn.type = 'button';
    todayBtn.title = T('回到本周', 'Back to this week');
    todayBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      viewState.weekOffset = 0;
      tnDecorate(calState.container);
    });
    wkbar.append(prevBtn, nextBtn, todayBtn);
    week.append(wkbar);

    for (var i = 0; i < 7; i++) {
      var day = addDays(start, i);
      var key = dateKey(day);
      var n = counts[key] || 0;
      var cell = el('div', 'mc-tn-day' + (key === todayKey ? ' is-today' : '') + (dayFilter === key ? ' is-filtered' : ''));
      cell.append(el('span', 'mc-tn-dow', weekdayLabel(day.getDay())));
      cell.append(el('span', 'mc-tn-num', String(day.getDate())));
      // 1~3 个密度点：>0 黄（默认）、>3 橙（is-warn）、>6 红（is-hot）
      var dots = n > 0 ? Math.min(3, n) : 0;
      var dotCls = n > 6 ? ' is-hot' : (n > 3 ? ' is-warn' : '');
      for (var d = 0; d < dots; d++) cell.append(el('span', 'mc-tn-dot' + dotCls));
      (function (dayK) {
        cell.addEventListener('click', function () {
          viewState.dayFilter = viewState.dayFilter === dayK ? '' : dayK;
          tnDecorate(calState.container);
        });
      })(key);
      week.append(cell);
    }
    return week;
  }

  // tnDecorate 之后的第 7 层增强：全部幂等，只动显示层类名与展示节点
  function tnUpgrade(host) {
    if (!host) return;
    tnMergeChrome(host);

    // 1) 列对齐：给属性条与每个属性 chip 打上列标记
    var propBoxes = host.querySelectorAll('.mc-tn-props');
    for (var p = 0; p < propBoxes.length; p++) {
      var pb = propBoxes[p];
      pb.classList.add('is-aligned');
      var chips = pb.querySelectorAll('.mc-tn-prop');
      for (var c = 0; c < chips.length; c++) {
        var m = /mc-tn-prop-([a-z]+)/.exec(String(chips[c].className || ''));
        if (m) chips[c].setAttribute('data-col', m[1]);
      }
    }
    // 列表视图按表格行对齐
    if (calState.view === 'list') {
      var tableRows = host.querySelectorAll('.mc-tn-row');
      for (var t = 0; t < tableRows.length; t++) tableRows[t].classList.add('is-table');
    }

    // 2) 日过滤：只作用于带周历条的议程 / 列表视图；用 is-dayhidden 与 tnMatches 的 is-hidden 区分
    var df = viewState.dayFilter || '';
    var dayView = calState.view === 'agenda' || calState.view === 'list';
    var evNodes = host.querySelectorAll('[data-event-id]');
    for (var e = 0; e < evNodes.length; e++) {
      var node = evNodes[e];
      var rowNode = node;
      if (node.parentElement && node.parentElement.classList && node.parentElement.classList.contains('mc-list-row')) rowNode = node.parentElement;
      var hideDay = false;
      if (df && dayView) {
        var eid = String(node.getAttribute('data-event-id') || '');
        var dev = eid ? findEvent(eid) : null;
        hideDay = !!(dev && dev.date !== df);
      }
      if (hideDay) {
        rowNode.classList.add('is-dayhidden');
        if (rowNode !== node) node.classList.add('is-dayhidden');
      } else {
        rowNode.classList.remove('is-dayhidden');
        if (rowNode !== node) node.classList.remove('is-dayhidden');
      }
    }

    // 3) 议程：日头补日期徽标；含描述 / 多行原文的行尾补信息图标
    var heads = host.querySelectorAll('.mc-agenda-head');
    for (var h = 0; h < heads.length; h++) {
      var hd = heads[h];
      if (hd.querySelector('.mc-tn-daybadge')) continue;
      var dm = /(\d+)/.exec(String(hd.textContent || ''));
      if (dm) hd.append(el('span', 'mc-tn-daybadge', dm[1]));
    }
    var agRows = host.querySelectorAll('.mc-agenda-day [data-event-id]');
    for (var a = 0; a < agRows.length; a++) {
      var ar = agRows[a];
      if (ar.querySelector('.mc-tn-info')) continue;
      var aid = String(ar.getAttribute('data-event-id') || '');
      var aev = aid ? findEvent(aid) : null;
      if (!aev) continue;
      var hasDesc = !!(aev.description && String(aev.description).trim()) || String(aev.raw || '').indexOf('\n') >= 0;
      if (hasDesc) {
        var info = el('span', 'mc-tn-info', 'ⓘ');
        info.title = T('含描述信息', 'Has description');
        ar.append(info);
      }
    }

    // 4) 时间轴：常驻全天行 + 当前时刻圆点
    var grid = host.querySelector('.mc-time-grid');
    if (grid) {
      if (!grid.querySelector('.mc-time-allday')) {
        var thead = grid.querySelector('.mc-time-head');
        if (thead && thead.parentNode) {
          var ad = el('div', 'mc-time-allday');
          ad.append(el('div', 'mc-allday-gutter', T('全天', 'All day')));
          var adCells = el('div', 'mc-allday-cells');
          var nCols = grid.querySelectorAll('.mc-time-col[data-date]').length ||
            grid.querySelectorAll('.mc-time-dayhead').length || 7;
          adCells.style.setProperty('--n', String(nCols));
          ad.append(adCells);
          thead.parentNode.insertBefore(ad, thead.nextSibling);
        }
      }
      var nowLines = grid.querySelectorAll('.mc-tn-nowline');
      for (var nl = 0; nl < nowLines.length; nl++) {
        if (!nowLines[nl].querySelector('.mc-tn-nowdot')) nowLines[nl].append(el('span', 'mc-tn-nowdot'));
      }
    }
  }

  // tnDecorate 之后追加第 7 层增强（幂等）
  var __tnDecorateBase = tnDecorate;
  tnDecorate = function (host) {
    __tnDecorateBase(host);
    try { tnUpgrade(host); } catch (e) { report(e); }
  };

  // 行尾属性条：在已有 6 类 chip 之后追加 项目 / 优先级圆点 / 子任务完成数（纯显示）
  var __tnBuildPropsBase = tnBuildProps;
  tnBuildProps = function (ev) {
    var box = __tnBuildPropsBase(ev);
    try {
      if (!box || !ev) return box;
      // project：ev.folder 或来源路径的父目录名，有才加
      var folder = '';
      if (ev.folder) folder = String(ev.folder);
      else if (ev.path) {
        var parts = String(ev.path).split('/');
        if (parts.length > 1) folder = String(parts[parts.length - 2] || '');
      }
      if (folder) {
        var pj = el('span', 'mc-tn-prop mc-tn-prop-project', folder);
        pj.title = T('项目目录', 'Project folder');
        box.append(pj);
      }
      // prio：优先级符号映射为彩色圆点（⏫=high、🔼=mid、🔽=low）
      var mark = boardPriorityMarkOf(ev);
      var prioCls = mark === '⏫' ? 'is-high' : (mark === '🔼' ? 'is-mid' : (mark === '🔽' ? 'is-low' : ''));
      if (prioCls) {
        var pc = el('span', 'mc-tn-prop mc-tn-prop-prio');
        pc.title = T('优先级', 'Priority');
        pc.append(el('span', 'mc-tn-prio-dot ' + prioCls));
        box.append(pc);
      }
      // done：子任务完成数，只在有子任务行时加
      var kids = Array.isArray(ev.children) ? ev.children : [];
      var total = 0;
      var done = 0;
      for (var i = 0; i < kids.length; i++) {
        var line = String(kids[i] || '');
        if (!/^\s*[-*+]\s*\[[^\]]\]/.test(line)) continue;
        total++;
        if (/^\s*[-*+]\s*\[[xX]\]/.test(line)) done++;
      }
      if (total > 0) {
        var dn = el('span', 'mc-tn-prop mc-tn-prop-done', T('✓' + done + ' 已完成', '✓' + done + ' completed'));
        dn.title = T('子任务完成数', 'Completed subtasks');
        box.append(dn);
      }
    } catch (e) {
      report(e);
    }
    return box;
  };

  // 新建视图预设：视图选看板时额外提供「看板视图」下拉，保存时写入 boardId
  function tnAddPresetPopup(btn) {
    boardPopup(btn, function (p) {
      p.append(boardPopTitle(T('新建视图预设', 'New view preset')));
      var nameIn = boardInput('', T('预设名称', 'Preset name'));
      p.append(boardPopRow(T('名称', 'Name'), nameIn));
      var viewSel = boardSelect(TN_VIEW_KEYS.map(function (v) { return [v, tnViewLabel(v)]; }), calState.view || 'month');
      var viewRow = boardPopRow(T('视图', 'View'), viewSel);
      p.append(viewRow);
      var boards = boardConfigs();
      var boardSel = boardSelect(boards.map(function (b) { return [b.id, b.name || b.id]; }), boardState.active || (boards[0] ? boards[0].id : ''));
      var boardRow = boardPopRow(T('看板视图', 'Board view'), boardSel);
      var syncBoardRow = function () {
        if (viewSel.value === 'board') {
          if (!boardRow.parentNode) {
            if (viewRow.nextSibling) p.insertBefore(boardRow, viewRow.nextSibling);
            else p.append(boardRow);
          }
        } else if (boardRow.parentNode) {
          boardRow.parentNode.removeChild(boardRow);
        }
      };
      viewSel.addEventListener('change', syncBoardRow);
      syncBoardRow();
      var ok = el('button', 'mc-bd-pop-save', T('保存', 'Save'));
      ok.type = 'button';
      ok.addEventListener('click', function (e) {
        e.stopPropagation();
        var name = String(nameIn.value || '').trim() || T('新视图', 'New view');
        var list = tnPresets();
        var np = tnNormPreset({
          id: 'p' + Date.now() + Math.floor(Math.random() * 1000),
          name: name,
          view: viewSel.value,
          boardId: viewSel.value === 'board' ? (boardSel.value || boardState.active || '') : ''
        }, list.length);
        list.push(np);
        tnSavePresets(list);
        if (p.__mcClose) p.__mcClose();
        tnApplyPreset(np);
      });
      p.append(ok);
      nameIn.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); ok.click(); }
        else if (e.key === 'Escape') { e.stopPropagation(); if (p.__mcClose) p.__mcClose(); }
      });
    });
  }

  // ---- 5.4 后置覆写（8/8-A）：拖放主通道 / 派生列写回 / 捕获阶段统一 drop ----
  // 1) 捕获阶段统一 drop：在 .mc-bd-cols 上以 capture 监听 dragover / drop / dragend，
  //    抢在列体（.mc-bd-body 的 stopPropagation）之前短路，所有落点统一走 boardDrop。
  // 2) Pointer Events 自绘拖拽：宿主不发原生 dragstart 时仍可拖卡，与原生 HTML5 DnD 互斥。
  // 3) 派生规则列（match 有值、status/write 为空）按 match 推导写回；__none 仍拒绝。
  // 4) 卡片右键菜单追加「移动到列」，与拖卡等价。

  // 给当前看板列容器挂上捕获阶段的拖放监听（幂等，节点重建后重新挂载）
  function tnDndCapture(host) {
    try {
      if (!host || !host.querySelector) return;
      if (calState.view !== 'board') return;
      var cols = host.querySelector('.mc-bd-cols');
      if (!cols || cols.__mcTnDnd) return;
      cols.__mcTnDnd = true;

      // 列头拖动（dataTransfer 带 text/col-id）走列头自己的重排逻辑，这里一律放行
      function tnIsColDrag(e) {
        try {
          var types = e && e.dataTransfer && e.dataTransfer.types;
          if (!types) return false;
          for (var i = 0; i < types.length; i++) if (types[i] === 'text/col-id') return true;
          return false;
        } catch (_) { return false; }
      }
      function tnClearOver() {
        try {
          var over = cols.querySelectorAll('.mc-bd-col.is-over');
          for (var i = 0; i < over.length; i++) over[i].classList.remove('is-over');
        } catch (_) { /* noop */ }
      }

      // a) dragover（捕获）：阻止默认行为并给出 dropEffect，高亮命中的列
      cols.addEventListener('dragover', function (e) {
        try {
          if (tnIsColDrag(e)) return;
          e.preventDefault();
          try { if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'; } catch (_) { /* noop */ }
          var colEl = e.target && e.target.closest ? e.target.closest('.mc-bd-col') : null;
          if (!colEl) return;
          var over = cols.querySelectorAll('.mc-bd-col.is-over');
          for (var i = 0; i < over.length; i++) if (over[i] !== colEl) over[i].classList.remove('is-over');
          colEl.classList.add('is-over');
        } catch (_) { /* noop */ }
      }, true);

      // b) drop（捕获）：先 stopPropagation 短路后续所有 drop 监听（含列体上的原实现），避免重复写回
      cols.addEventListener('drop', function (e) {
        try {
          if (tnIsColDrag(e)) return;
          e.preventDefault();
          e.stopPropagation();
          var colEl = e.target && e.target.closest ? e.target.closest('.mc-bd-col') : null;
          var id = tnDropId(e);
          var col = null;
          if (colEl && id) {
            var cid = colEl.getAttribute('data-col-id');
            var list = boardColumns(boardActive(), boardEvents());
            for (var i = 0; i < list.length; i++) {
              if (list[i] && list[i].id === cid) { col = list[i]; break; }
            }
          }
          tnClearOver();
          boardState.dragCard = '';
          if (id && col) void boardDrop(id, col);
        } catch (err) { report(err); }
      }, true);

      // c) dragend（捕获）：无论落在哪里都清掉高亮与拖拽态
      cols.addEventListener('dragend', function () {
        try {
          tnClearOver();
          boardState.dragCard = '';
        } catch (_) { /* noop */ }
      }, true);
    } catch (err) {
      report(err);
    }
  }

  // 按优先级取拖拽中的事件 id；每一项都必须能被 findEvent 命中，无效则继续尝试下一项
  function tnDropId(e) {
    try {
      var selfMode = false;
      try { selfMode = !!(tnPointerDrag && tnPointerDrag.self); } catch (_) { selfMode = false; }
      var list = [];
      // 自绘通道进行中时，自绘 id 强制优先
      if (selfMode && tnPointerDrag.id) list.push(tnPointerDrag.id);
      try { if (boardState && boardState.dragCard) list.push(boardState.dragCard); } catch (_) { /* noop */ }
      try {
        if (e && e.dataTransfer) {
          var custom = e.dataTransfer.getData('application/x-morz-task') || '';
          if (custom) list.push(custom);
        }
      } catch (_) { /* 宿主可能限制自定义 MIME */ }
      try {
        if (e && e.dataTransfer) {
          var plain = e.dataTransfer.getData('text/plain') || '';
          if (plain) list.push(plain);
        }
      } catch (_) { /* noop */ }
      try { if (viewState && viewState.focusId) list.push(viewState.focusId); } catch (_) { /* noop */ }
      for (var i = 0; i < list.length; i++) {
        var id = String(list[i] || '');
        if (!id) continue;
        try { if (findEvent(id)) return id; } catch (_) { /* noop */ }
      }
      return '';
    } catch (_) {
      return '';
    }
  }

  // ---- Pointer Events 自绘拖拽（主通道），原生 HTML5 DnD 保留为副通道 ----
  var tnPointerDrag = { id: '', x: 0, y: 0, native: false, self: false, ghost: null, col: null };
  function tnPointerDragEmpty() {
    return { id: '', x: 0, y: 0, native: false, self: false, ghost: null, col: null };
  }
  function tnPointerDragInit() {
    try {
      if (typeof window === 'undefined' || typeof document === 'undefined') return;
      if (window.__mcTnPointerWired) return;
      window.__mcTnPointerWired = true;

      function tnClearColOver() {
        try {
          var over = document.querySelectorAll('.mc-bd-col.is-over');
          for (var i = 0; i < over.length; i++) over[i].classList.remove('is-over');
        } catch (_) { /* noop */ }
      }
      function tnKillGhost(d) {
        try {
          if (d && d.ghost && d.ghost.parentNode) d.ghost.parentNode.removeChild(d.ghost);
        } catch (_) { /* noop */ }
        if (d) d.ghost = null;
      }
      function tnColAt(x, y) {
        try {
          if (typeof document.elementFromPoint !== 'function') return null;
          var under = document.elementFromPoint(x, y);
          return under && under.closest ? under.closest('.mc-bd-col') : null;
        } catch (_) { return null; }
      }
      function tnGhostText(id) {
        try {
          var cards = document.querySelectorAll('.mc-bd-card');
          for (var i = 0; i < cards.length; i++) {
            if (String(cards[i].getAttribute('data-event-id') || '') !== id) continue;
            var tx = cards[i].querySelector('.mc-bd-text');
            return String((tx && tx.textContent) || '').slice(0, 30);
          }
        } catch (_) { /* noop */ }
        return '';
      }

      // 1) pointerdown：只记录起点，不阻止默认（点击 / 勾选 / 选字保持原样）
      document.addEventListener('pointerdown', function (e) {
        try {
          if (e.button && e.button !== 0) return;
          var t = e.target;
          var card = t && t.closest ? t.closest('.mc-bd-card') : null;
          var id = card ? String(card.getAttribute('data-event-id') || '') : '';
          if (!id) { tnKillGhost(tnPointerDrag); tnPointerDrag = tnPointerDragEmpty(); return; }
          // 勾选框 / 标题按钮 / 输入框上的按下同样记录，松手前靠 6px 位移阈值区分点击与拖拽
          var fromCtrl = !!(t.closest && t.closest('.mc-bd-check,.mc-bd-text,button,input'));
          tnPointerDrag = { id: id, x: e.clientX, y: e.clientY, native: false, self: false, ghost: null, col: null, fromCtrl: fromCtrl };
        } catch (_) { /* noop */ }
      }, true);

      // 2) dragstart：原生 DnD 一旦接管，自绘通道立即让位，二者不会重复写回
      document.addEventListener('dragstart', function (e) {
        try {
          var d = tnPointerDrag;
          if (!d.id) return;
          var t = e.target;
          var card = t && t.closest ? t.closest('.mc-bd-card') : null;
          if (!card) return; // 列头拖动等不归自绘通道管
          if (String(card.getAttribute('data-event-id') || '') !== d.id) return;
          d.native = true;
        } catch (_) { /* noop */ }
      }, true);

      // 3) pointermove：位移超过 6px 才进入自绘拖拽
      document.addEventListener('pointermove', function (e) {
        try {
          var d = tnPointerDrag;
          if (!d.id || d.native) return;
          if (!d.self) {
            var dx = e.clientX - d.x, dy = e.clientY - d.y;
            if (dx * dx + dy * dy < 36) return;
            d.self = true;
            var text = tnGhostText(d.id) || T('移动卡片', 'Move card');
            var g = el('div', 'mc-tn-dragghost', text);
            g.style.position = 'fixed';
            g.style.pointerEvents = 'none';
            g.style.zIndex = '2147483000';
            g.style.left = (e.clientX + 12) + 'px';
            g.style.top = (e.clientY + 12) + 'px';
            g.style.maxWidth = '220px';
            g.style.padding = '4px 10px';
            g.style.borderRadius = '8px';
            g.style.background = 'rgba(37,99,235,0.92)';
            g.style.color = '#fff';
            g.style.fontSize = '12px';
            g.style.lineHeight = '1.4';
            g.style.whiteSpace = 'nowrap';
            g.style.overflow = 'hidden';
            g.style.textOverflow = 'ellipsis';
            g.style.boxShadow = '0 6px 18px rgba(0,0,0,0.28)';
            g.style.opacity = '0.94';
            if (document.body) document.body.append(g);
            d.ghost = g;
          }
          if (d.ghost) {
            d.ghost.style.left = (e.clientX + 12) + 'px';
            d.ghost.style.top = (e.clientY + 12) + 'px';
          }
          var colEl = tnColAt(e.clientX, e.clientY);
          var over = document.querySelectorAll('.mc-bd-col.is-over');
          for (var i = 0; i < over.length; i++) if (over[i] !== colEl) over[i].classList.remove('is-over');
          if (colEl) colEl.classList.add('is-over');
          d.col = colEl || null;
          try { e.preventDefault(); } catch (_) { /* noop */ }
        } catch (_) { /* 异常不抛到宿主 */ }
      }, true);

      // 4) pointerup：自绘拖拽在此写回；点击 / 原生 DnD 只清状态
      document.addEventListener('pointerup', function (e) {
        try {
          var d = tnPointerDrag;
          if (!d.id) return;
          if (!d.self) { tnPointerDrag = tnPointerDragEmpty(); return; }
          var id = d.id;
          var colEl = d.col || tnColAt(e.clientX, e.clientY);
          tnKillGhost(d);
          tnClearColOver();
          tnPointerDrag = tnPointerDragEmpty();
          try { e.preventDefault(); } catch (_) { /* noop */ }
          guardClicks(300); // 防止松手后补发的 click 打开笔记 / 误触勾选
          if (!colEl) return;
          var cid = colEl.getAttribute('data-col-id');
          var col = null;
          var list = boardColumns(boardActive(), boardEvents());
          for (var i = 0; i < list.length; i++) {
            if (list[i] && list[i].id === cid) { col = list[i]; break; }
          }
          if (col) void boardDrop(id, col);
        } catch (err) {
          try { tnPointerDrag = tnPointerDragEmpty(); } catch (_) { /* noop */ }
          report(err);
        }
      }, true);

      // 5) pointercancel：清理 ghost 与状态，不写回
      document.addEventListener('pointercancel', function () {
        try {
          tnKillGhost(tnPointerDrag);
          tnClearColOver();
          tnPointerDrag = tnPointerDragEmpty();
        } catch (_) { /* noop */ }
      }, true);
    } catch (err) {
      report(err);
    }
  }

  // 拖放写回（第 8 层覆写）：保留第 3 层的 status / write 逻辑，新增派生规则列（match 有值但 status/write 为空）的推导写回
  async function boardDrop(id, col) {
    try {
      var ev = findEvent(id);
      if (!ev && boardState.dragCard) ev = findEvent(boardState.dragCard);
      if (!ev || !col) return;
      if (ev.virtual || ev.writable === false) { toast(T('只读来源的卡片不能拖动', 'Read-only cards cannot be moved')); return; }

      // 派生规则列：status / write 都为空，按 match 推导要写的字段
      var w = col.write || null;
      if (!col.status && !w) {
        var mt = col.match || null;
        if (!mt || !mt.type || mt.type === 'none') {
          // __none 未分组列：保持原拒绝提示
          toast(T('该列由归类规则派生，不能拖入', 'This column is a read-only rule column'));
          return;
        }
        var mv = String(mt.value == null ? '' : mt.value);
        if (mt.type === 'status') {
          if (BOARD_STATUSES.indexOf(mv) >= 0) void boardSetStatus(ev, mv);
          else toast(T('该列由归类规则派生，不能拖入', 'This column is a read-only rule column'));
          return;
        }
        if (mt.type === 'date') {
          var dk = dateKey(new Date());
          var dkey = mv === 'today' ? dk : (mv === 'overdue' ? dateKey(addDays(new Date(), -1)) : (mv === 'upcoming' ? dateKey(addDays(new Date(), 1)) : ''));
          if (dkey) await reschedule(ev.id, dkey);
          else toast(T('「未排期」列请用菜单改期', 'Use the card menu to date an undated card'));
          return;
        }
        if (mt.type === 'tag') {
          if (!mv) { toast(T('该列只用于归类，不能拖入', 'This column is for grouping only and cannot be dropped into')); return; }
          var dBase = await baseRawOf(ev);
          var dLead = /^\s*/.exec(dBase)[0];
          var dRest = dBase.slice(dLead.length);
          var dWanted = '#' + mv, dTags = [], dM, dRe = /(^|\s)#([^\s#]+)/g;
          while ((dM = dRe.exec(dRest))) dTags.push(dM[2]);
          dTags.forEach(function (t) { dRest = dRest.replace(' #' + t, ''); });
          var dNext = dLead + dRest.replace(/\s+/g, ' ').trim() + ' ' + dWanted;
          await boardWriteLine(ev, dNext);
          return;
        }
        if (mt.type === 'priority') {
          if (['⏫', '🔼', '🔽', '⏬'].indexOf(mv) >= 0) void boardSetPriority(ev, mv);
          else toast(T('该列只用于归类，不能拖入', 'This column is for grouping only and cannot be dropped into'));
          return;
        }
        // source / path 等只读归类列
        toast(T('该列只用于归类，不能拖入', 'This column is for grouping only and cannot be dropped into'));
        return;
      }

      // 以下与第 3 层 boardDrop 完全一致：col.status 分支（patchRaw + boardWriteLine）
      if (col.status) {
        var b0 = await baseRawOf(ev);
        var ch = boardStatusChar(col.status);
        ev.statusRaw = ch;
        ev.status = ch === 'x' ? 'done' : (ch === '-' ? 'cancelled' : (ch === ' ' ? 'todo' : ch));
        await boardWriteLine(ev, patchRaw(ev, { status: ch }, b0));
        return;
      }
      if (!w) { toast(T('该列由归类规则派生，不能拖入', 'This column is a read-only rule column')); return; }
      var type = w.type, value = w.value;
      if (type === 'date') {
        var k = dateKey(new Date());
        var key = value === 'today' ? k : (value === 'overdue' ? dateKey(addDays(new Date(), -1)) : (value === 'upcoming' ? dateKey(addDays(new Date(), 1)) : ''));
        if (key) await reschedule(ev.id, key);
        else toast(T('「未排期」列请用菜单改期', 'Use the card menu to date an undated card'));
        return;
      }
      var base = await baseRawOf(ev), next = base;
      if (type === 'status') {
        var c2 = boardStatusChar(value);
        next = patchRaw(ev, { status: c2 }, base);
        if (next !== base) { ev.statusRaw = c2; ev.status = c2 === 'x' ? 'done' : (c2 === '-' ? 'cancelled' : (c2 === ' ' ? 'todo' : c2)); }
      } else if (type === 'tag') {
        var wanted = '#' + value, tags = [], m2, re2 = /(^|\s)#([^\s#]+)/g;
        while ((m2 = re2.exec(base))) tags.push(m2[2]);
        tags.forEach(function (t) { next = next.replace(' #' + t, ''); });
        next = next.replace(/\s+/g, ' ').trim() + ' ' + wanted;
      } else if (type === 'priority') {
        next = base.replace(/([🔺⏫🔼🔽⏬])/g, '').replace(/\s+/g, ' ').trim();
        if (value) next += ' ' + value;
      } else { toast(T('该列由归类规则派生，不能拖入', 'This column is a read-only rule column')); return; }
      await boardWriteLine(ev, next);
    } catch (err) {
      report(err);
    }
  }

  // 每次重绘后由 tnDecorate → tnUpgrade 触发：给新生成的列容器挂上捕获阶段的拖放监听
  var __tnUpgradeBase = tnUpgrade;
  tnUpgrade = function (host) {
    __tnUpgradeBase(host);
    try { tnDndCapture(host); } catch (e) { report(e); }
  };

  // 卡片右键菜单追加「移动到列」，与拖卡走同一个 boardDrop
  var __boardCardMenuBase = boardCardMenu;
  boardCardMenu = function (ev, card, e) {
    __boardCardMenuBase(ev, card, e);
    try {
      if (typeof document === 'undefined') return;
      if (!ev || ev.virtual || ev.writable === false) return;
      var p = document.querySelector('.mc-bd-popup.is-anchored') || document.querySelector('.mc-bd-popup');
      if (!p) return;
      var all = boardColumns(boardActive(), boardEvents());
      var cols = [];
      for (var i = 0; i < all.length && cols.length < 8; i++) {
        var c = all[i];
        if (!c || c.id === '__none') continue;
        if (c.match && c.match.type === 'none') continue;
        cols.push(c);
      }
      if (!cols.length) return;
      p.append(boardPopSec(T('移动到列', 'Move to column')));
      var grid = el('div', 'mc-bd-pop-grid');
      cols.forEach(function (col) {
        var label = col.label || (col.match && col.match.value) || col.id || '';
        var b = el('button', 'mc-bd-pop-opt', String(label));
        b.type = 'button';
        b.addEventListener('click', function (e2) {
          e2.stopPropagation();
          void boardDrop(ev.id, col);
          if (p.__mcClose) p.__mcClose();
        });
        grid.append(b);
      });
      p.append(grid);
      // 追加内容后浮层可能超出视口下沿，向上挪回可见范围
      try {
        var r = p.getBoundingClientRect ? p.getBoundingClientRect() : null;
        var vh = (typeof window !== 'undefined' && window.innerHeight) || 0;
        if (r && vh && r.bottom > vh - 8) {
          var top = parseFloat(p.style.top);
          if (isNaN(top)) top = r.top;
          p.style.top = Math.max(8, top - (r.bottom - vh + 8)) + 'px';
        }
      } catch (_) { /* noop */ }
    } catch (err) {
      report(err);
    }
  };

  // 自绘拖拽的 document 级监听只挂一次（内部用 window.__mcTnPointerWired 幂等）
  tnPointerDragInit();

  // ---- 5.4 后置覆写（8/8-B1）：创建入口作用域分层 / list 模式对齐 ----
  // 设计依据（IA）：创建类操作不再压平到同一条工具行的相邻位置，按作用域分层：
  //   配置层：视图预设 / 看板视图定义的创建入口留在导航段（tabs），用组标签 + 分隔线分组，
  //           与内容创建物理隔开（不同段、不相邻）；
  //   内容层：+ New 是唯一主创建，固定在工具行最右的创建段（.mc-tn-create）；
  //   结构层：列创建（＋ 列）与看板范围「筛选」由 tnMergeChrome 包装移回 .mc-bd-cols 尾部；
  //   单元格层：列内加卡保留在列头，不变。
  // 约定：renderViewBar 用同名 function 声明覆盖第 7 层；其余保留原实现的函数一律赋值包装。
  // ---------------------------------------------------------------------------

  // 工具行：状态（+ 筛选徽标）/ 预设与看板分组标签 / 显示段与创建段分离
  function renderViewBar(host) {
    var bar = el('div', 'mc-viewbar');
    var cur = tnPreset();
    var boardMode = calState.view === 'board';
    var count = tnVisibleEvents().length;
    var state = el('span', 'mc-tn-state', '✓ ' + cur.name + ' ⇅ ' + count + T(' 项', ' results'));
    state.title = T('当前视图预设与筛选 / 搜索后的结果数', 'Current view preset and results after filter / search');

    // 筛选徽标：只追加在主文本之后，不改「✓ 名 ⇅ N 项」主文本本身
    var fst = viewState.filters || {};
    var kw = String(viewState.search || '').trim();
    var tagsTxt = String(fst.tags || '').trim();
    var stsTxt = String(fst.statuses || '').trim();
    if (kw || tagsTxt || stsTxt) {
      var sumParts = [];
      if (kw) sumParts.push(T('搜索: ', 'Search: ') + kw);
      if (tagsTxt) sumParts.push(T('标签: ', 'Tags: ') + tagsTxt);
      if (stsTxt) sumParts.push(T('状态: ', 'Status: ') + stsTxt);
      var summary = sumParts.join(' · ');
      // 有关键词显示关键词前 8 字，否则显示「已筛选」
      var badge = el('span', 'mc-tn-filterbadge', kw ? kw.slice(0, 8) : T('已筛选', 'Filtered'));
      badge.title = summary;
      badge.style.cssText = 'display:inline-block;margin-left:4px;padding:0 5px;border-radius:999px;font-size:.82em;line-height:1.5;vertical-align:middle;max-width:72px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:rgba(var(--mc-rgb,96,165,250),.16);color:var(--primary-color,inherit);';
      state.append(badge);
      state.title = state.title + ' · ' + summary;
    }
    bar.append(state);

    // 导航段：配置层（视图预设 + 看板视图定义），与内容创建分属不同段
    var tabs = el('div', 'mc-tn-tabs');
    var groupLabelStyle = 'font-size:.78em;opacity:.6;white-space:nowrap;flex:none;padding:0 2px;user-select:none;';
    var glPreset = el('span', 'mc-tn-grouplabel', T('视图', 'Views'));
    glPreset.setAttribute('data-scope', 'preset');
    glPreset.style.cssText = groupLabelStyle;
    tabs.append(glPreset);

    tnPresets().forEach(function (p) {
      // 看板态由看板标签承担高亮，保证 .mc-tn-tab.is-on 始终唯一
      var b = el('button', 'mc-tn-tab' + (!boardMode && p.id === cur.id ? ' is-on' : ''), p.name);
      b.type = 'button';
      b.title = T('切换到这个视图预设', 'Switch to this view preset');
      b.setAttribute('data-scope', 'preset');
      b.addEventListener('click', function (e) { e.stopPropagation(); tnApplyPreset(p); });
      tabs.append(b);
    });
    var add = el('button', 'mc-tn-tab-add', '+');
    add.type = 'button';
    add.title = T('新建视图预设', 'New view preset');
    add.setAttribute('data-scope', 'preset');
    add.addEventListener('click', function (e) { e.stopPropagation(); tnAddPresetPopup(add); });
    tabs.append(add);

    if (boardMode) {
      // 看板组：分隔线 + 组标签，只在 board 态插入，把配置层的两组创建入口显式分开
      var groupSep = el('span', 'mc-tn-groupsep');
      groupSep.setAttribute('data-scope', 'board');
      groupSep.setAttribute('aria-hidden', 'true');
      groupSep.style.cssText = 'display:inline-block;flex:none;width:1px;height:14px;margin:0 2px;background:var(--mc-line-strong,rgba(148,163,184,.45));';
      tabs.append(groupSep);
      var glBoard = el('span', 'mc-tn-grouplabel', T('看板', 'Boards'));
      glBoard.setAttribute('data-scope', 'board');
      glBoard.style.cssText = groupLabelStyle;
      tabs.append(glBoard);

      var cfgs = boardConfigs();
      var activeB = boardState.active;
      var hasActive = false;
      for (var i = 0; i < cfgs.length; i++) {
        if (cfgs[i].id === activeB) { hasActive = true; break; }
      }
      if (!hasActive && cfgs.length) {
        activeB = cfgs[0].id;
        boardState.active = activeB;
      }
      cfgs.forEach(function (b) {
        var tb = el('button', 'mc-tn-tab mc-tn-tab-board' + (b.id === activeB ? ' is-on' : ''), b.name || b.id);
        tb.type = 'button';
        tb.title = T('切换到这个看板视图', 'Switch to this board view');
        tb.setAttribute('data-scope', 'board');
        tb.addEventListener('click', function (e) {
          e.stopPropagation();
          boardState.active = b.id;
          tnSyncBoardPreset(b.id);
          drawCalendar();
        });
        tabs.append(tb);
      });
      var badd = el('button', 'mc-tn-tab-add mc-tn-tab-boardadd', '+');
      badd.type = 'button';
      badd.title = T('新建看板视图', 'New board view');
      badd.setAttribute('data-scope', 'board');
      badd.addEventListener('click', function (e) { e.stopPropagation(); tnBoardNewPopup(badd); });
      tabs.append(badd);
    }
    bar.append(tabs);

    // 工具段：显示段（排序 / 筛选 / 属性 / 搜索） → 分隔线 → 创建段（唯一主创建 + New）
    var acts = el('div', 'mc-tn-acts');
    var segStyle = 'font-size:.78em;opacity:.6;white-space:nowrap;flex:none;padding:0 2px;user-select:none;';
    var sepStyle = 'display:inline-block;flex:none;width:1px;height:14px;margin:0 4px;background:var(--mc-line-strong,rgba(148,163,184,.45));';

    var segDisplay = el('span', 'mc-tn-seg', T('显示', 'Display'));
    segDisplay.setAttribute('data-scope', 'display');
    segDisplay.style.cssText = segStyle;
    acts.append(segDisplay);

    var sortBtn = el('button', 'mc-tn-act', '↕ ' + T('排序', 'Sort'));
    sortBtn.type = 'button';
    sortBtn.setAttribute('data-tn-act', 'sort');
    sortBtn.title = T('排序（仅影响显示）', 'Sort (display only)');
    sortBtn.addEventListener('click', function (e) { e.stopPropagation(); tnSortPopup(sortBtn); });
    acts.append(sortBtn);

    var filterBtn = el('button', 'mc-tn-act', '▽ ' + T('筛选', 'Filter'));
    filterBtn.type = 'button';
    filterBtn.setAttribute('data-tn-act', 'filter');
    filterBtn.title = T('筛选（仅影响显示）', 'Filter (display only)');
    filterBtn.addEventListener('click', function (e) { e.stopPropagation(); tnFilterPopup(filterBtn); });
    acts.append(filterBtn);

    var propsBtn = el('button', 'mc-tn-act', '☰ ' + T('属性', 'Properties'));
    propsBtn.type = 'button';
    propsBtn.setAttribute('data-tn-act', 'props');
    propsBtn.title = T('显示哪些属性', 'Choose visible properties');
    propsBtn.addEventListener('click', function (e) { e.stopPropagation(); tnPropsPopup(propsBtn); });
    acts.append(propsBtn);

    var search = el('input', 'mc-tn-search');
    search.type = 'text';
    search.placeholder = T('搜索', 'Search');
    search.value = viewState.search || '';
    // 只做局部重新装饰，不触发全量 refresh；焦点 / 光标由 tnDecorate 恢复
    search.addEventListener('input', function () {
      viewState.search = search.value;
      tnDecorate(calState.container);
    });
    acts.append(search);

    // 显示段与创建段之间的分隔线
    var sep = el('span', 'mc-tn-sep');
    sep.setAttribute('aria-hidden', 'true');
    sep.style.cssText = sepStyle;
    acts.append(sep);

    // 内容层唯一主创建：+ New（仍保留 mc-tn-act，数量与顺序不变）
    var newBtn = el('button', 'mc-tn-act mc-tn-create', '+ ' + T('新建', 'New'));
    newBtn.type = 'button';
    newBtn.setAttribute('data-scope', 'content');
    newBtn.setAttribute('data-tn-act', 'new');
    newBtn.title = T('在当前定位日期新建日程', 'Create an event on the anchored date');
    newBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      showCreateBar(calState.container, dateKey(calState.anchor), null);
    });
    acts.append(newBtn);

    bar.append(acts);
    return bar;
  }

  // 结构层：列创建（＋ 列）与看板范围「筛选」从全局工具行移回 .mc-bd-cols 尾部（列区），就近于被创建对象
  // 保留原实现（mc-tn-legacy 隐藏 / mc-tn-sel-hide / 视图下拉）再扩展；幂等，异常只 report
  var __tnMergeChromeBase = tnMergeChrome;
  tnMergeChrome = function (host) {
    __tnMergeChromeBase(host);
    try {
      if (!host || !host.querySelector) return;
      var cols = host.querySelector('.mc-bd-cols');
      if (!cols) return;
      var acts = host.querySelector('.mc-viewbar .mc-tn-acts');
      var box = cols.querySelector('.mc-tn-coltools');
      var btns = acts ? acts.querySelectorAll('.mc-tn-boardact') : [];
      // 幂等：列区容器已存在且工具行内已无待搬移按钮时直接返回
      if (box && !btns.length) return;
      if (!box) {
        box = el('div', 'mc-tn-coltools');
        box.setAttribute('data-scope', 'structure');
        box.style.cssText = 'flex:0 0 auto;display:flex;flex-direction:column;gap:4px;align-items:stretch;align-self:flex-start;padding:2px;';
        var colLabel = el('span', 'mc-tn-coltools-label', T('列', 'Columns'));
        colLabel.style.cssText = 'font-size:.78em;opacity:.62;white-space:nowrap;padding:2px 2px 0;user-select:none;';
        box.append(colLabel);
        cols.append(box);
      }
      // append 会移动 DOM 节点：只补齐尚未移入列区的按钮，不重复创建容器
      for (var i = 0; i < btns.length; i++) box.append(btns[i]);
    } catch (e) {
      report(e);
    }
  };

  // 作用域标记：给工具行打 is-scoped，补全内容层创建按钮与配置层 '+' 的作用域语义（幂等）
  function tnIaUpgrade(host) {
    if (!host || !host.querySelector) return;
    var bar = host.querySelector('.mc-viewbar');
    if (bar) bar.classList.add('is-scoped');
    var createBtn = host.querySelector('.mc-tn-create');
    if (createBtn) createBtn.title = T('新建任务（内容层）', 'New task (content)');
    var adds = host.querySelectorAll('.mc-tn-tab-add');
    for (var i = 0; i < adds.length; i++) {
      var isBoardAdd = adds[i].classList.contains('mc-tn-tab-boardadd');
      adds[i].setAttribute('data-scope', isBoardAdd ? 'board' : 'preset');
    }
  }

  // tnUpgrade 追加第 8 层 B1 增强：原始 → 8/8-A(tnDndCapture) → 8/8-B1(tnIaUpgrade)，三层均生效
  var __tnUpgradeIaBase = tnUpgrade;
  tnUpgrade = function (host) {
    __tnUpgradeIaBase(host);
    try { tnIaUpgrade(host); } catch (e) { report(e); }
  };

  // list 模式对齐（纯显示层）：优先级 chip 只留圆点 / 计数与完成数改徽标 / 项目补完整路径 / 描述补信息点
  var __tnBuildPropsIaBase = tnBuildProps;
  tnBuildProps = function (ev) {
    var box = __tnBuildPropsIaBase(ev);
    try {
      if (!box || !ev) return box;
      // 优先级：清空文本只留按优先级着色的圆点，类名与 data-col=priority 保持不变
      var prioChip = box.querySelector('.mc-tn-prop-priority');
      if (prioChip) {
        var mark = boardPriorityMarkOf(ev);
        var prioCls = mark === '⏫' ? 'is-high' : (mark === '🔼' ? 'is-mid' : (mark === '🔽' ? 'is-low' : ''));
        if (prioCls && !prioChip.querySelector('.mc-tn-prio-dot')) {
          prioChip.textContent = '';
          prioChip.append(el('span', 'mc-tn-prio-dot ' + prioCls));
        }
      }
      // 计数 / 完成数：追加徽标类名
      var countChip = box.querySelector('.mc-tn-prop-count');
      if (countChip) countChip.classList.add('is-badge');
      var doneChip = box.querySelector('.mc-tn-prop-done');
      if (doneChip) doneChip.classList.add('is-badge');
      // 项目：title 改为完整路径
      var projChip = box.querySelector('.mc-tn-prop-project');
      if (projChip) projChip.title = String(ev.path || ev.folder || '');
      // 描述 / 多行原文：复用 tag 列位追加信息点（最多一个，不新增 data-col 值）
      // 注意类名顺序：mc-tn-prop-tag 在前，tnUpgrade 的 /mc-tn-prop-([a-z]+)/ 才会推导出 data-col=tag
      var hasDesc = !!(ev.description && String(ev.description).trim()) || String(ev.raw || '').indexOf('\n') >= 0;
      if (hasDesc && !box.querySelector('.mc-tn-prop-info')) {
        var infoChip = el('span', 'mc-tn-prop mc-tn-prop-tag mc-tn-prop-info', 'ⓘ');
        infoChip.title = T('有描述', 'Has description');
        box.append(infoChip);
      }
    } catch (e) {
      report(e);
    }
    return box;
  };

  // ---- 5.4 后置覆写（8/8-B2）：容器级双栏并排 / 按栏作用域 ----
  // 设计依据：SDK 的 views.register 只限制「注册多个视图」，不阻止在单个视图容器内做左右两栏渲染。
  // 本层只在 calState.container 内部做容器级双栏（左：扁平任务清单 / 右：7 天日历），不新增视图注册。
  // 实现要点：
  //   基线 drawCalendar() 会 host.replaceChildren() 后把 renderHeader / renderAgenda / renderTimeGrid 的结果
  //   直接 append 到 calState.container；tnDecorate 再把 .mc-viewbar 插到第一个子节点之前、.mc-tn-week 插到其后。
  //   因此双栏采用「排除法」隐藏其余直接子节点（类名含 mc-viewbar / mc-tn-week 的保留），
  //   并把 .mc-tn-splitwrap 追加到 host 末尾；关闭双栏或非日历 / 列表 / 议程视图时原样恢复单列。
  // 纯显示层：不改写笔记源行，不改 store / settings 数据模型（仅用 viewState 会话态）。
  // 保留原实现的函数一律赋值包装 var __xxxBase = xxx; xxx = function(){}，不写同名 function 声明。
  // ---------------------------------------------------------------------------

  // 1) 双栏会话态（仅初始化一次，已有值不覆盖）
  if (viewState.split === undefined) viewState.split = false;
  if (viewState.splitW === undefined) viewState.splitW = 46;
  if (viewState.splitOffset === undefined) viewState.splitOffset = 0;

  // 2) 双栏只在日历 / 列表 / 议程类视图开放（看板、甘特保持单列）
  function tnSplitAvailable() {
    return calState.view !== 'board' && calState.view !== 'gantt';
  }

  // 当前视图预设名：viewState.active 对应 tnPresets() 项的 name，找不到回落「任务」
  function tnPresetSafeName() {
    try {
      var list = tnPresets();
      var id = viewState.active;
      for (var i = 0; i < list.length; i++) {
        if (list[i] && list[i].id === id) return String(list[i].name || '');
      }
    } catch (_) { /* noop */ }
    return T('任务', 'Tasks');
  }

  // 3) 工具行 tabs 末尾追加「双列」切换按钮（幂等；每次调用按 viewState.split 同步高亮）
  function tnSplitBtn(host) {
    if (!host || !host.querySelector) return;
    var tabs = host.querySelector('.mc-tn-tabs');
    if (!tabs) return;
    var btn = tabs.querySelector('.mc-tn-splitbtn');
    if (!btn) {
      btn = el('button', 'mc-tn-splitbtn', '◧');
      btn.type = 'button';
      btn.title = T('双列：任务清单 + 日历', 'Split: task list + calendar');
      btn.style.cssText = 'flex:none;border:0;background:transparent;color:inherit;cursor:pointer;padding:0 5px;border-radius:4px;font:inherit;line-height:1.6;opacity:.85;';
      btn.addEventListener('click', function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        viewState.split = !viewState.split;
        drawCalendar();
      });
      tabs.append(btn);
    }
    if (viewState.split) btn.classList.add('is-on');
    else btn.classList.remove('is-on');
  }

  // 4) 左栏单行：空心圆 / 标题 / 属性列（is-aligned 与单列视图共用九列对齐）
  function tnSplitRow(ev) {
    var row = el('div', 'mc-tn-splitrow mc-tn-row');
    var id = ev && ev.id != null ? String(ev.id) : '';
    row.setAttribute('data-event-id', id);
    if (calState.view === 'list') row.classList.add('is-table');
    row.style.cssText = 'display:flex;align-items:center;gap:6px;flex-wrap:nowrap;min-width:0;padding:2px 4px;border-radius:4px;font-size:.86em;line-height:1.5;white-space:nowrap;';

    // 完成态：沿用看板状态口径
    var done = false;
    try {
      var st = String(boardColumnValue(ev, 'status') || (ev && ev.status) || '');
      done = st === 'done' || st === 'x';
    } catch (_) {
      done = !!(ev && (ev.done || ev.status === 'done'));
    }
    var mark = el('span', 'mc-tn-hollow' + (done ? ' is-done' : ''), done ? '✓' : '○');
    mark.title = done ? T('已完成', 'Done') : T('未完成', 'Not done');
    mark.style.cssText = 'flex:none;width:1.1em;text-align:center;opacity:.85;';
    row.append(mark);

    var title = '';
    try { title = String(coreTitleOf(ev) || ''); } catch (_) { title = ''; }
    if (!title) title = String((ev && ev.title) || '');
    var tt = el('span', 'mc-tn-splittitle', title);
    tt.title = title;
    tt.style.cssText = 'flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
    row.append(tt);

    try {
      var props = tnBuildProps(ev);
      if (props) {
        props.classList.add('is-aligned');
        // 与 tnUpgrade 第 7 层一致：按类名推导 data-col，九列网格才能落到对应列位
        var chips = props.querySelectorAll('.mc-tn-prop');
        for (var c = 0; c < chips.length; c++) {
          var m = /mc-tn-prop-([a-z]+)/.exec(String(chips[c].className || ''));
          if (m) chips[c].setAttribute('data-col', m[1]);
        }
        row.append(props);
      }
    } catch (_) { /* 属性列失败不影响行渲染 */ }
    return row;
  }

  // 5) 右栏：7 天迷你日历（全天行 + 7 列日期 + 每列至多 4 个任务块 + 今日当前时刻圆点）
  function tnSplitCal() {
    var cal = el('div', 'mc-tn-splitcal');
    cal.style.cssText = 'display:flex;flex-direction:column;flex:1 1 auto;min-height:0;';

    var allday = el('div', 'mc-tn-splitallday');
    allday.style.cssText = 'display:flex;align-items:center;gap:6px;padding:2px 6px;font-size:.78em;opacity:.72;border-bottom:1px solid var(--mc-line,rgba(148,163,184,.22));';
    allday.append(el('span', 'mc-tn-splitalldaylabel', T('全天', 'All day')));
    cal.append(allday);

    // 基线日期：本周起点 + 7 * splitOffset 天
    var start = addDays(startOfWeek(new Date(), weekStartNum()), 7 * (Number(viewState.splitOffset) || 0));
    var todayKey = dateKey(new Date());
    var now = new Date();
    var hh = now.getHours();
    var mm = now.getMinutes();
    var nowText = (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
    var events = [];
    try { events = tnVisibleEvents() || []; } catch (_) { events = []; }

    var grid = el('div', 'mc-tn-splitgrid');
    grid.style.cssText = 'display:flex;align-items:stretch;gap:2px;flex:1 1 auto;min-height:0;overflow:auto;';

    // 单个任务块：点击打开来源事件
    function makeBlk(ev) {
      var label = '';
      try { label = String(coreTitleOf(ev) || ''); } catch (_) { label = ''; }
      if (!label) label = String((ev && ev.title) || '');
      var blk = el('div', 'mc-tn-splitblk', label);
      blk.setAttribute('data-event-id', ev && ev.id != null ? String(ev.id) : '');
      blk.title = label;
      blk.style.cssText = 'display:block;width:100%;box-sizing:border-box;padding:1px 4px;border-radius:4px;font-size:.76em;line-height:1.45;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer;background:rgba(var(--mc-rgb,96,165,250),.16);color:inherit;';
      blk.addEventListener('click', function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        void openEvent(findEvent(ev.id) || ev);
      });
      return blk;
    }

    for (var i = 0; i < 7; i++) {
      var d = addDays(start, i);
      var key = dateKey(d);
      var isToday = key === todayKey;
      var col = el('div', 'mc-tn-splitday' + (isToday ? ' is-today' : ''));
      col.setAttribute('data-date', key);
      col.style.cssText = 'flex:1 1 0;min-width:0;display:flex;flex-direction:column;padding:2px;border-radius:6px;box-sizing:border-box;border:1px solid ' +
        (isToday ? 'var(--primary-color,rgba(96,165,250,.55))' : 'var(--mc-line,rgba(148,163,184,.22))') + ';';

      var head = el('div', 'mc-tn-splitdayhead');
      head.style.cssText = 'display:flex;justify-content:space-between;gap:4px;font-size:.74em;padding:1px 2px;white-space:nowrap;opacity:.82;';
      head.append(el('span', 'mc-tn-splitdow', weekdayLabel(d.getDay())));
      head.append(el('span', 'mc-tn-splitmd', mdNumeric(d)));
      col.append(head);

      var body = el('div', 'mc-tn-splitdaybody');
      body.style.cssText = 'position:relative;display:flex;flex-direction:column;gap:2px;flex:1 1 auto;min-height:96px;';

      var dayEvs = [];
      for (var j = 0; j < events.length; j++) {
        if (events[j] && events[j].date === key) dayEvs.push(events[j]);
      }
      var max = 4;
      for (var k = 0; k < dayEvs.length && k < max; k++) {
        body.append(makeBlk(dayEvs[k]));
      }
      if (dayEvs.length > max) {
        var more = el('span', 'mc-tn-splitmore', '+' + (dayEvs.length - max));
        more.style.cssText = 'font-size:.72em;opacity:.7;padding:0 2px;';
        body.append(more);
      }
      if (isToday) {
        // 当前时刻圆点：按一天内分钟占比用 CSS top 定位，title 为当前时间文本
        var dot = el('span', 'mc-tn-splitnowdot');
        dot.title = nowText;
        dot.style.cssText = 'position:absolute;right:2px;width:6px;height:6px;border-radius:50%;pointer-events:none;z-index:2;background:var(--mc-now-color,var(--primary-color,#f87171));';
        dot.style.top = (Math.round((hh * 60 + mm) / 1440 * 10000) / 100) + '%';
        body.append(dot);
      }
      col.append(body);
      grid.append(col);
    }
    cal.append(grid);
    return cal;
  }

  // 6) 容器级双栏渲染（幂等、可逆）：先补按钮 / 清旧双栏，再按开关隐藏原单列并构建左右两栏
  function tnSplitRender(host) {
    if (!host || !host.children) return;
    try { tnSplitBtn(host); } catch (e) { report(e); }

    // 每次重绘重建双栏，保证数据新鲜
    var oldWrap = host.querySelector ? host.querySelector('.mc-tn-splitwrap') : null;
    if (oldWrap && oldWrap.parentNode) oldWrap.parentNode.removeChild(oldWrap);

    // 工具行 / 周历条不参与隐藏
    function isChrome(node) {
      var cls = String((node && node.className) || '');
      return cls.indexOf('mc-viewbar') >= 0 || cls.indexOf('mc-tn-week') >= 0;
    }
    // 恢复显示：移 hidden 类并还原被隐藏前的内联 display
    function showChild(node) {
      if (!node || isChrome(node)) return;
      node.classList.remove('mc-tn-split-hidden');
      if (node.__mcTnSplitPrevDisplay !== undefined) {
        node.style.display = node.__mcTnSplitPrevDisplay;
        node.__mcTnSplitPrevDisplay = undefined;
      }
    }
    // 隐藏：加 hidden 类（调用方 CSS 会 display:none），同时写内联 display 兜底
    function hideChild(node) {
      if (!node || isChrome(node)) return;
      if (!node.classList.contains('mc-tn-split-hidden')) {
        node.__mcTnSplitPrevDisplay = node.style.display || '';
        node.classList.add('mc-tn-split-hidden');
        node.style.display = 'none';
      }
    }

    // 收集当前直接子节点快照
    var kids = host.children;
    var direct = [];
    for (var i = 0; i < kids.length; i++) direct.push(kids[i]);
    // 先全部恢复为单列显示
    for (var s = 0; s < direct.length; s++) showChild(direct[s]);
    if (!viewState.split || !tnSplitAvailable()) return;

    try {
      for (var h = 0; h < direct.length; h++) hideChild(direct[h]);

      var list = [];
      try { list = tnVisibleEvents() || []; } catch (_) { list = []; }
      var w = Number(viewState.splitW);
      if (!isFinite(w) || w < 30 || w > 70) w = 46;

      var wrap = el('div', 'mc-tn-splitwrap');
      wrap.style.cssText = 'display:flex;flex-direction:row;align-items:stretch;gap:0;width:100%;flex:1 1 auto;min-height:0;box-sizing:border-box;';
      try { wrap.style.setProperty('--mc-tn-splitw', w + '%'); } catch (_) { wrap.style.cssText += '--mc-tn-splitw:' + w + '%;'; }

      // ---- 左栏：扁平任务清单 ----
      var left = el('div', 'mc-tn-pane');
      left.setAttribute('data-pane', 'left');
      left.style.cssText = 'flex:0 0 var(--mc-tn-splitw,46%);max-width:var(--mc-tn-splitw,46%);min-width:0;display:flex;flex-direction:column;overflow:auto;box-sizing:border-box;padding-right:4px;';

      var lbar = el('div', 'mc-tn-splitbar');
      lbar.style.cssText = 'display:flex;align-items:center;gap:4px;padding:2px 4px;margin-bottom:4px;font-size:.82em;border-bottom:1px solid var(--mc-line,rgba(148,163,184,.22));';
      var lstate = el('span', 'mc-tn-splitstate', '✓ ' + tnPresetSafeName() + ' ⇅ ' + list.length + T(' 项', ' results'));
      lstate.title = T('左栏：当前视图预设与筛选 / 搜索后的任务数', 'Left pane: tasks after the current preset / filter / search');
      lstate.style.cssText = 'flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;opacity:.85;';
      lbar.append(lstate);

      var closeBtn = el('button', 'mc-tn-splitclose', '×');
      closeBtn.type = 'button';
      closeBtn.title = T('关闭双列', 'Close split view');
      closeBtn.style.cssText = 'flex:none;border:0;background:transparent;color:inherit;cursor:pointer;padding:0 5px;border-radius:4px;font:inherit;line-height:1.6;';
      closeBtn.addEventListener('click', function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        viewState.split = false;
        drawCalendar();
      });
      lbar.append(closeBtn);
      left.append(lbar);

      var listBox = el('div', 'mc-tn-splitlist');
      listBox.style.cssText = 'display:flex;flex-direction:column;gap:2px;flex:1 1 auto;min-height:0;overflow:auto;';
      var limit = Math.min(list.length, 60);
      for (var r = 0; r < limit; r++) {
        try {
          listBox.append(tnSplitRow(list[r]));
        } catch (_) { /* 单行失败跳过，不影响其余行 */ }
      }
      left.append(listBox);
      wrap.append(left);

      // ---- 分隔条：拖动调整左右比例（钳制 30% ~ 70%） ----
      var divider = el('div', 'mc-tn-splitdivider');
      divider.setAttribute('data-scope', 'structure');
      divider.title = T('拖动调整左右宽度', 'Drag to resize panes');
      divider.style.cssText = 'flex:0 0 6px;cursor:col-resize;align-self:stretch;border-radius:3px;background:var(--mc-line-strong,rgba(148,163,184,.35));touch-action:none;';
      try {
        if (divider.addEventListener) {
          divider.addEventListener('pointerdown', function (e) {
            try {
              if (e && e.preventDefault) e.preventDefault();
              var hostW = host.getBoundingClientRect ? host.getBoundingClientRect().width : 0;
              if (!hostW) hostW = host.clientWidth || 0;
              if (!hostW) return;
              var startX = e && typeof e.clientX === 'number' ? e.clientX : 0;
              var startW = Number(viewState.splitW);
              if (!isFinite(startW)) startW = 46;
              // document 级临时监听：pointermove 换算百分比，pointerup / pointercancel 结束
              var onMove = function (e2) {
                try {
                  var x = e2 && typeof e2.clientX === 'number' ? e2.clientX : startX;
                  var pct = startW + (x - startX) / hostW * 100;
                  if (pct < 30) pct = 30;
                  if (pct > 70) pct = 70;
                  pct = Math.round(pct * 10) / 10;
                  viewState.splitW = pct;
                  try { wrap.style.setProperty('--mc-tn-splitw', pct + '%'); } catch (_) { wrap.style.cssText += '--mc-tn-splitw:' + pct + '%;'; }
                } catch (_) { /* noop */ }
              };
              var onUp = function () {
                try {
                  document.removeEventListener('pointermove', onMove, false);
                  document.removeEventListener('pointerup', onUp, false);
                  document.removeEventListener('pointercancel', onUp, false);
                } catch (_) { /* noop */ }
              };
              document.addEventListener('pointermove', onMove, false);
              document.addEventListener('pointerup', onUp, false);
              document.addEventListener('pointercancel', onUp, false);
            } catch (_) { /* noop */ }
          });
        }
      } catch (_) { /* noop */ }
      wrap.append(divider);

      // ---- 右栏：7 天日历 ----
      var right = el('div', 'mc-tn-pane');
      right.setAttribute('data-pane', 'right');
      right.style.cssText = 'flex:1 1 0;min-width:0;display:flex;flex-direction:column;overflow:hidden;box-sizing:border-box;padding-left:4px;';

      var rbar = el('div', 'mc-tn-splitbar');
      rbar.style.cssText = 'display:flex;align-items:center;gap:4px;padding:2px 4px;margin-bottom:4px;font-size:.82em;border-bottom:1px solid var(--mc-line,rgba(148,163,184,.22));';
      // 当前偏移周的可见任务数
      var weekStart = addDays(startOfWeek(new Date(), weekStartNum()), 7 * (Number(viewState.splitOffset) || 0));
      var fromKey = dateKey(weekStart);
      var toKey = dateKey(addDays(weekStart, 6));
      var weekCount = 0;
      for (var wc = 0; wc < list.length; wc++) {
        var wk = String((list[wc] && list[wc].date) || '');
        if (wk && wk >= fromKey && wk <= toKey) weekCount++;
      }
      var rstate = el('span', 'mc-tn-splitstate', '✓ ' + T('日历', 'Calendar') + ' ⇅ ' + weekCount + T(' 项', ' results'));
      rstate.title = T('右栏：当前周内的任务数', 'Right pane: tasks in the displayed week');
      rstate.style.cssText = 'flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;opacity:.85;';
      rbar.append(rstate);

      var navStyle = 'flex:none;border:0;background:transparent;color:inherit;cursor:pointer;padding:0 5px;border-radius:4px;font:inherit;line-height:1.6;';
      var prevBtn = el('button', 'mc-tn-splitprev', '‹');
      prevBtn.type = 'button';
      prevBtn.title = T('上一周', 'Previous week');
      prevBtn.style.cssText = navStyle;
      prevBtn.addEventListener('click', function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        viewState.splitOffset = (Number(viewState.splitOffset) || 0) - 1;
        drawCalendar();
      });
      rbar.append(prevBtn);

      var nextBtn = el('button', 'mc-tn-splitnext', '›');
      nextBtn.type = 'button';
      nextBtn.title = T('下一周', 'Next week');
      nextBtn.style.cssText = navStyle;
      nextBtn.addEventListener('click', function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        viewState.splitOffset = (Number(viewState.splitOffset) || 0) + 1;
        drawCalendar();
      });
      rbar.append(nextBtn);

      var todayBtn = el('button', 'mc-tn-splittoday', T('今天', 'Today'));
      todayBtn.type = 'button';
      todayBtn.title = T('回到本周', 'Back to this week');
      todayBtn.style.cssText = navStyle;
      todayBtn.addEventListener('click', function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        viewState.splitOffset = 0;
        drawCalendar();
      });
      rbar.append(todayBtn);
      right.append(rbar);
      right.append(tnSplitCal());

      wrap.append(right);
      host.append(wrap);
    } catch (e) {
      report(e);
      // 异常兜底：保证恢复单列
      try {
        for (var x = 0; x < direct.length; x++) showChild(direct[x]);
      } catch (_) { /* noop */ }
      try {
        var bad = host.querySelector ? host.querySelector('.mc-tn-splitwrap') : null;
        if (bad && bad.parentNode) bad.parentNode.removeChild(bad);
      } catch (_) { /* noop */ }
    }
  }

  // 7) tnUpgrade 追加第 8 层 B2 增强：原始 → 8/8-A(tnDndCapture) → 8/8-B1(tnIaUpgrade) → 8/8-B2(tnSplitRender)
  var __tnUpgradeSplitBase = tnUpgrade;
  tnUpgrade = function (host) {
    __tnUpgradeSplitBase(host);
    try { tnSplitRender(host); } catch (e) { report(e); }
  };

  // 8) 焦点上下文按栏作用域：双栏时只保留左栏（.mc-tn-pane[data-pane=left]）内的节点
  var __tnFocusNodesSplitBase = tnFocusNodes;
  tnFocusNodes = function () {
    var arr = __tnFocusNodesSplitBase();
    try {
      if (!viewState.split) return arr;
      var host = calState.container;
      if (!host || !host.querySelector) return arr;
      var left = host.querySelector('.mc-tn-pane[data-pane="left"]');
      if (!left) return arr;
      var out = [];
      for (var i = 0; i < arr.length; i++) {
        var n = arr[i];
        if (!n) continue;
        var inLeft = false;
        if (n.closest) inLeft = n.closest('.mc-tn-pane[data-pane="left"]') === left;
        else inLeft = left.contains ? left.contains(n) : false;
        if (inLeft) out.push(n);
      }
      if (!out.length) {
        // 过滤后为空：回退到左栏 [data-event-id] 的 DOM 顺序
        var rows = left.querySelectorAll('[data-event-id]');
        for (var j = 0; j < rows.length; j++) {
          if (rows[j].classList && rows[j].classList.contains('is-hidden')) continue;
          out.push(rows[j]);
        }
      }
      return out;
    } catch (_) {
      return arr;
    }
  };

  // 9) 双栏快捷键：Shift+S 切换双栏；其余按键（含 '\' 与 Tab）一律交给原实现，不抢宿主 Tab
  var __tnKeyHandlerSplitBase = tnKeyHandler;
  tnKeyHandler = function (e) {
    try {
      if (e && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'S' || e.key === 's')) {
        var t = e.target;
        var tag = t ? String(t.tagName || '').toUpperCase() : '';
        var typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!(t && t.isContentEditable);
        if (!typing && calState.container && tnSplitAvailable()) {
          if (e.preventDefault) e.preventDefault();
          if (e.stopPropagation) e.stopPropagation();
          viewState.split = !viewState.split;
          drawCalendar();
          return;
        }
      }
    } catch (_) { /* 异常交给原实现 */ }
    return __tnKeyHandlerSplitBase(e);
  };

  // ---- 5.4.0 实测修复：Pointer 自绘拖拽半启动 / 双栏快捷键（仅追加，不改动已有实现） ----
  // 两个 init 均用 window 标记幂等，只注册一次监听；所有回调 try/catch，异常不抛到宿主。
  function tnPointerDragFix() {
    try {
      if (typeof window === 'undefined' || typeof document === 'undefined') return;
      if (window.__mcTnPointerFix) return;
      window.__mcTnPointerFix = true;

      function tnFixGhostKill() {
        try {
          if (tnPointerDrag && tnPointerDrag.ghost && tnPointerDrag.ghost.parentNode) {
            tnPointerDrag.ghost.parentNode.removeChild(tnPointerDrag.ghost);
          }
        } catch (_) { /* noop */ }
        if (tnPointerDrag) tnPointerDrag.ghost = null;
        try {
          var ghosts = document.querySelectorAll('.mc-tn-dragghost');
          for (var i = 0; i < ghosts.length; i++) {
            if (ghosts[i] && ghosts[i].parentNode) ghosts[i].parentNode.removeChild(ghosts[i]);
          }
        } catch (_) { /* noop */ }
      }
      function tnFixClearOver() {
        try {
          var over = document.querySelectorAll('.mc-bd-col.is-over');
          for (var i = 0; i < over.length; i++) over[i].classList.remove('is-over');
        } catch (_) { /* noop */ }
      }

      // 1) dragover：浏览器真的在推进原生 DnD 时才让位给原生（Electron 宿主不发 dragover 时保持自绘通道）
      document.addEventListener('dragover', function () {
        try {
          var d = tnPointerDrag;
          if (!d || !d.self) return;
          d.native = true;
          d.col = null;
          tnFixGhostKill();
          tnFixClearOver();
        } catch (_) { /* 异常不抛到宿主 */ }
      }, true);

      // 2) dragstart：原生 dragstart 被阻止（defaultPrevented）或没有 dataTransfer 时原生并未接管，撤销 native 标记
      document.addEventListener('dragstart', function (e) {
        try {
          var d = tnPointerDrag;
          if (!d || !d.self) return;
          if (!e || e.defaultPrevented || !e.dataTransfer) {
            d.native = false;
            // 若 preventDefault 发生在目标阶段，捕获阶段读不到 defaultPrevented；派发结束后再复核一次
            try {
              window.setTimeout(function () {
                try {
                  if (e && e.defaultPrevented && tnPointerDrag && tnPointerDrag.self) tnPointerDrag.native = false;
                } catch (_) { /* noop */ }
              }, 0);
            } catch (_) { /* noop */ }
          }
        } catch (_) { /* 异常不抛到宿主 */ }
      }, true);

      // 3) pointermove 补偿：自绘通道下按指针位置直接更新列命中与 is-over，不受 native 误判影响
      document.addEventListener('pointermove', function (e) {
        try {
          var d = tnPointerDrag;
          if (!d || !d.self || d.native) return;
          if (d.ghost) {
            d.ghost.style.left = (e.clientX + 12) + 'px';
            d.ghost.style.top = (e.clientY + 12) + 'px';
          }
          var colEl = null;
          try {
            var under = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(e.clientX, e.clientY) : null;
            colEl = under && under.closest ? under.closest('.mc-bd-col') : null;
          } catch (_) { colEl = null; }
          try {
            var over = document.querySelectorAll('.mc-bd-col.is-over');
            for (var i = 0; i < over.length; i++) if (over[i] !== colEl) over[i].classList.remove('is-over');
            if (colEl) colEl.classList.add('is-over');
          } catch (_) { /* noop */ }
          d.col = colEl || null;
        } catch (_) { /* 异常不抛到宿主 */ }
      }, true);

      // 4) pointerup 兜底：自绘通道下若恰好只有一个列处于 is-over，补记为 col 供已有监听读取；不重复调用 boardDrop
      document.addEventListener('pointerup', function () {
        try {
          var d = tnPointerDrag;
          if (!d || !d.self || d.native) return;
          if (d.col) return;
          var over = document.querySelectorAll('.mc-bd-col.is-over');
          if (over.length === 1) d.col = over[0];
        } catch (_) { /* 异常不抛到宿主 */ }
      }, true);
    } catch (_) { /* 异常不抛到宿主 */ }
  }

  // 双栏快捷键独立监听：第 6 层注册的是当时的函数引用，赋值包装对已注册监听无效，这里单独注册 Shift+S
  function tnSplitKeyFix() {
    try {
      if (typeof window === 'undefined' || typeof document === 'undefined') return;
      if (window.__mcTnSplitKeyWired) return;
      window.__mcTnSplitKeyWired = true;
      document.addEventListener('keydown', function (e) {
        try {
          if (!e) return;
          if (e.ctrlKey || e.metaKey || e.altKey) return;
          var t = e.target;
          var tag = t ? String(t.tagName || '').toUpperCase() : '';
          if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!(t && t.isContentEditable)) return;
          if (e.shiftKey && String(e.key).toUpperCase() === 'S' && tnSplitAvailable()) {
            viewState.split = !viewState.split;
            drawCalendar();
            e.preventDefault();
            e.stopPropagation();
            // stopPropagation 拦不住同一节点（document 捕获）上后注册的监听，用 stopImmediatePropagation 防止其它 Shift+S 逻辑再触发
            if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
          }
        } catch (_) { /* 异常不抛到宿主 */ }
      }, true);
    } catch (_) { /* 异常不抛到宿主 */ }
  }

  tnPointerDragFix();
  tnSplitKeyFix();

  // ---- 5.4.0 第二轮修复：Pointer 自绘拖拽写回 / Shift+S 与 Alt+S 双栏快捷键（仅追加，不改动已有实现） ----
  // 缺陷 1：dragstart 被派发不代表原生 DnD 真正推进，以 dragover 是否到达作为让位原生的唯一依据
  function tnPointerDragFix2() {
    try {
      if (typeof window === 'undefined' || typeof document === 'undefined') return;
      if (window.__mcTnPointerFix2) return;
      window.__mcTnPointerFix2 = true;

      // 1) dragstart：自绘会话中无条件撤销 native 标记并复位 sawDragOver；派发结束后再复核一次
      document.addEventListener('dragstart', function () {
        try {
          var d = tnPointerDrag;
          if (!d || !d.self) return;
          d.native = false;
          d.sawDragOver = false;
          try {
            window.setTimeout(function () {
              try {
                var cur = tnPointerDrag;
                if (cur && cur.self && !cur.sawDragOver) cur.native = false;
              } catch (_) { /* noop */ }
            }, 0);
          } catch (_) { /* noop */ }
        } catch (_) { /* 异常不抛到宿主 */ }
      }, true);

      // 2) dragover：真正收到 dragover 才说明原生 DnD 在推进，此时让位原生并清理自绘 ghost / 列高亮
      document.addEventListener('dragover', function () {
        try {
          var d = tnPointerDrag;
          if (!d || !d.self) return;
          d.sawDragOver = true;
          d.native = true;
          d.col = null;
          try {
            var ghosts = document.querySelectorAll('.mc-tn-dragghost');
            for (var i = 0; i < ghosts.length; i++) {
              if (ghosts[i] && ghosts[i].parentNode) ghosts[i].parentNode.removeChild(ghosts[i]);
            }
          } catch (_) { /* noop */ }
          if (d.ghost) d.ghost = null;
          try {
            var over = document.querySelectorAll('.mc-bd-col.is-over');
            for (var j = 0; j < over.length; j++) over[j].classList.remove('is-over');
          } catch (_) { /* noop */ }
        } catch (_) { /* 异常不抛到宿主 */ }
      }, true);

      // 3) pointermove 补偿：不再判断 native，仅以 !sawDragOver 作为自绘通道条件，持续跟踪列命中
      document.addEventListener('pointermove', function (e) {
        try {
          var d = tnPointerDrag;
          if (!d || !d.self || d.sawDragOver) return;
          if (d.ghost) {
            d.ghost.style.left = (e.clientX + 12) + 'px';
            d.ghost.style.top = (e.clientY + 12) + 'px';
          }
          var colEl = null;
          try {
            var under = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(e.clientX, e.clientY) : null;
            colEl = under && under.closest ? under.closest('.mc-bd-col') : null;
          } catch (_) { colEl = null; }
          try {
            var over = document.querySelectorAll('.mc-bd-col.is-over');
            for (var i = 0; i < over.length; i++) if (over[i] !== colEl) over[i].classList.remove('is-over');
            if (colEl) colEl.classList.add('is-over');
          } catch (_) { /* noop */ }
          d.col = colEl || null;
        } catch (_) { /* 异常不抛到宿主 */ }
      }, true);

      // 4) pointerup 兜底：只补写 col，不调用 boardDrop（已有 pointerup 监听负责写回，避免双重写回）
      document.addEventListener('pointerup', function () {
        try {
          var d = tnPointerDrag;
          if (!d || !d.self || d.sawDragOver) return;
          if (d.col) return;
          var over = document.querySelectorAll('.mc-bd-col.is-over');
          if (over.length === 1) d.col = over[0];
        } catch (_) { /* 异常不抛到宿主 */ }
      }, true);
    } catch (_) { /* 异常不抛到宿主 */ }
  }

  // 缺陷 2：window 捕获阶段早于 document 捕获，先于第 6 层 tnKeyHandler 执行，统一处理 Shift+S 与 Alt+S
  function tnSplitKeyFix2() {
    try {
      if (typeof window === 'undefined' || typeof document === 'undefined') return;
      if (window.__mcTnSplitKeyWired2) return;
      window.__mcTnSplitKeyWired2 = true;
      window.addEventListener('keydown', function (e) {
        try {
          if (!e) return;
          if (e.ctrlKey || e.metaKey) return;
          var t = e.target;
          var tag = t ? String(t.tagName || '').toUpperCase() : '';
          if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!(t && t.isContentEditable)) return;
          var keyUp = String(e.key || '').toUpperCase();
          var isShiftS = keyUp === 'S' && e.shiftKey && !e.altKey;
          var isAltS = keyUp === 'S' && e.altKey && !e.shiftKey;
          if (!isShiftS && !isAltS) return;
          viewState.split = !viewState.split;
          drawCalendar();
          if (e.preventDefault) e.preventDefault();
          if (e.stopPropagation) e.stopPropagation();
          if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        } catch (_) { /* 异常不抛到宿主 */ }
      }, true);
    } catch (_) { /* 异常不抛到宿主 */ }
  }

  tnPointerDragFix2();
  tnSplitKeyFix2();

  // ---- 5.4.0 双栏焦点上下文修复：tnSplitRender 重建左栏行后，把焦点态从被隐藏的原单列节点同步到左栏行 ----
  function tnSplitFocusSync(host) {
    try {
      if (!viewState.split) return;
      if (!host) return;
      if (!host.querySelector || !host.querySelectorAll) return;
      var left = host.querySelector('.mc-tn-pane[data-pane="left"]');
      if (!left) return;
      // 1) 清理被 .mc-tn-split-hidden 隐藏的原单列节点上的焦点态
      var stale = host.querySelectorAll('.mc-tn-split-hidden .is-focused');
      for (var i = 0; i < stale.length; i++) {
        if (stale[i] && stale[i].classList) stale[i].classList.remove('is-focused');
      }
      // 2) 按 viewState.focusId 同步左栏 [data-event-id] 节点的焦点态；
      //    focusId 非空但左栏无匹配节点时不做任何事，也不清空 focusId（避免影响 tnResolveFocus）
      var focusId = viewState.focusId || '';
      var rows = left.querySelectorAll('[data-event-id]');
      for (var j = 0; j < rows.length; j++) {
        var row = rows[j];
        if (!row || !row.classList) continue;
        if (focusId && row.getAttribute('data-event-id') === focusId) row.classList.add('is-focused');
        else row.classList.remove('is-focused');
      }
    } catch (e) {
      report(e);
    }
  }

  // 第 4 层 tnUpgrade 包装：前置链路 8A(tnDndCapture) → 8B1(tnIaUpgrade) → 8B2(tnSplitRender) 执行完后同步焦点
  var __tnUpgradeSplitFocusBase = tnUpgrade;
  tnUpgrade = function (host) {
    __tnUpgradeSplitFocusBase(host);
    try { tnSplitFocusSync(host); } catch (e) { report(e); }
  };

  // ---------------------------------------------------------------------------
  // 5.4.1 第 10 层后置覆写（A 状态段精简 + B 视图改名 / 复制 / 删除）
  //   A：只赋值包装第 9 层 renderViewBar，不整段重写；状态段仅保留「N 项 / N results」，
  //      去掉 ✓ / 预设名 / ⇅；筛选激活态改挂在 Filter 按钮上（is-on + .mc-tn-filterbadge）。
  //   B：视图预设标签 / 看板标签支持右键或双击打开管理浮层：改名 / 复制 / 删除。
  //   契约：四个 .mc-tn-act 数量与顺序不变；三段仍是 .mc-viewbar 直接子元素；
  //         首个 .mc-tn-tab-add 文本仍为 +；.mc-viewbar.is-scoped 与组标签 / 分隔线不变。
  //   约束：ES5 风格；try/catch 包裹且异常只 report；幂等；不改数据模型结构。
  // ---------------------------------------------------------------------------

  // 深拷贝：只用于可 JSON 序列化的预设 / 看板配置
  function tnViewTabDeepCopy(obj) {
    try { return JSON.parse(JSON.stringify(obj)); } catch (_) { return null; }
  }

  // 新 id：p（预设）/ b（看板）+ 时间戳 + 随机数
  function tnViewTabNewId(kind) {
    return (kind === 'board' ? 'b' : 'p') + Date.now() + Math.floor(Math.random() * 1000);
  }

  // 视图管理浮层（kind: 'preset' | 'board'）：改名（保存）/ 复制 / 删除
  function tnViewTabMenu(kind, id, point) {
    try {
      if (kind !== 'preset' && kind !== 'board') return;
      var sid = String(id == null ? '' : id);
      if (!sid) return;
      var isPreset = kind === 'preset';
      var list = isPreset ? tnPresets() : boardConfigs();
      var cur = null;
      for (var i = 0; i < list.length; i++) {
        if (String(list[i].id) === sid) { cur = list[i]; break; }
      }
      if (!cur) return;

      boardPopup(null, function (p) {
        p.classList.add('mc-tn-tabmenu');
        var titleEl = boardPopTitle(isPreset ? T('管理视图预设', 'Manage view preset') : T('管理看板视图', 'Manage board view'));
        titleEl.classList.add('mc-tn-tabmenu-title');
        p.append(titleEl);

        // 名称输入：预填当前名称
        var nameIn = boardInput(cur.name || '', T('名称', 'Name'));
        nameIn.classList.add('mc-tn-tabmenu-input');
        var nameRow = boardPopRow(T('名称', 'Name'), nameIn);
        nameRow.classList.add('mc-tn-tabmenu-row');
        p.append(nameRow);

        var closePop = function () { if (p && p.__mcClose) p.__mcClose(); };

        // 改名（保存）：preset 走 tnPresets + tnSavePresets，board 走 boardConfigs + saveBoards，id 不变
        var doRename = function () {
          try {
            var name = String(nameIn.value || '').trim();
            if (!name) { toast(T('名称不能为空', 'Name cannot be empty')); return; }
            if (isPreset) {
              var plist = tnPresets();
              var hitP = false;
              for (var j = 0; j < plist.length; j++) {
                if (String(plist[j].id) === sid) { plist[j].name = name; hitP = true; break; }
              }
              if (!hitP) return;
              tnSavePresets(plist);
            } else {
              var blist = boardConfigs();
              var hitB = false;
              for (var k = 0; k < blist.length; k++) {
                if (String(blist[k].id) === sid) { blist[k].name = name; hitB = true; break; }
              }
              if (!hitB) return;
              saveBoards(blist);
            }
            closePop();
            drawCalendar();
          } catch (e) { report(e); }
        };

        // 复制：深拷贝当前项 + 新 id + 名称追加「 副本 / Copy」+ 规整后保存
        var doCopy = function () {
          try {
            if (isPreset) {
              var plist = tnPresets();
              var baseP = null;
              for (var j = 0; j < plist.length; j++) if (String(plist[j].id) === sid) { baseP = plist[j]; break; }
              if (!baseP) return;
              var pCopy = tnViewTabDeepCopy(baseP);
              if (!pCopy) return;
              pCopy.id = tnViewTabNewId('preset');
              pCopy.name = String(baseP.name || '') + T(' 副本', ' Copy');
              plist.push(tnNormPreset(pCopy, plist.length));
              tnSavePresets(plist);
            } else {
              var blist = boardConfigs();
              var baseB = null;
              for (var k = 0; k < blist.length; k++) if (String(blist[k].id) === sid) { baseB = blist[k]; break; }
              if (!baseB) return;
              var bCopy = tnViewTabDeepCopy(baseB);
              if (!bCopy) return;
              bCopy.id = tnViewTabNewId('board');
              bCopy.name = String(baseB.name || '') + T(' 副本', ' Copy');
              blist.push(boardNormalizeBoard(bCopy));
              saveBoards(blist);
            }
            closePop();
            drawCalendar();
          } catch (e) { report(e); }
        };

        // 删除：预设至少保留 1 项、看板至少保留 1 项；关联清理见各分支
        var doDelete = function () {
          try {
            if (isPreset) {
              var plist = tnPresets();
              if (plist.length <= 1) { toast(T('至少保留一个视图预设', 'Keep at least one view preset')); return; }
              var pNext = [];
              for (var j = 0; j < plist.length; j++) if (String(plist[j].id) !== sid) pNext.push(plist[j]);
              if (!pNext.length) return;
              tnSavePresets(pNext);
              // 当前激活预设被删：切到剩余第一项
              if (String(viewState.active) === sid) {
                viewState.active = pNext[0].id;
                tnApplyPreset(pNext[0]);
              }
            } else {
              var blist = boardConfigs();
              if (blist.length <= 1) { toast(T('至少保留一个看板视图', 'Keep at least one board view')); return; }
              var bNext = [];
              for (var k = 0; k < blist.length; k++) if (String(blist[k].id) !== sid) bNext.push(blist[k]);
              if (!bNext.length) return;
              saveBoards(bNext);
              // 预设引用清理：boardId 指向被删看板的预设清空 boardId 并回到 month 视图
              var presets = tnPresets();
              for (var m = 0; m < presets.length; m++) {
                if (String(presets[m].boardId || '') === sid) {
                  presets[m].boardId = '';
                  presets[m].view = 'month';
                }
              }
              tnSavePresets(presets);
              boardState.active = bNext[0].id;
            }
            closePop();
            drawCalendar();
          } catch (e) { report(e); }
        };

        var renameBtn = el('button', 'mc-tn-tabmenu-btn mc-tn-tabmenu-rename', T('改名', 'Rename'));
        renameBtn.type = 'button';
        renameBtn.title = T('保存名称', 'Save name');
        renameBtn.addEventListener('click', function (e) { if (e && e.stopPropagation) e.stopPropagation(); doRename(); });
        var copyBtn = el('button', 'mc-tn-tabmenu-btn mc-tn-tabmenu-copy', T('复制', 'Copy'));
        copyBtn.type = 'button';
        copyBtn.title = T('复制一份并保存', 'Duplicate and save');
        copyBtn.addEventListener('click', function (e) { if (e && e.stopPropagation) e.stopPropagation(); doCopy(); });
        var delBtn = el('button', 'mc-tn-tabmenu-btn mc-tn-tabmenu-del', T('删除', 'Delete'));
        delBtn.type = 'button';
        delBtn.title = T('删除（至少保留一项）', 'Delete (at least one must remain)');
        delBtn.addEventListener('click', function (e) { if (e && e.stopPropagation) e.stopPropagation(); doDelete(); });

        var acts = el('div', 'mc-tn-tabmenu-actions');
        acts.append(renameBtn, copyBtn, delBtn);
        p.append(acts);

        // 输入框：Enter 触发保存改名，Escape 关闭浮层
        nameIn.addEventListener('keydown', function (e) {
          try {
            if (!e) return;
            if (e.key === 'Enter') { if (e.preventDefault) e.preventDefault(); if (e.stopPropagation) e.stopPropagation(); doRename(); }
            else if (e.key === 'Escape') { if (e.stopPropagation) e.stopPropagation(); closePop(); }
          } catch (err) { report(err); }
        });
      }, point);
    } catch (e) {
      report(e);
    }
  }

  // 给单个视图标签绑定右键 / 双击入口（同一节点只绑一次，幂等；id 以 data-view-id 为准）
  function tnViewTabBind(tab, kind, id) {
    if (!tab || !tab.addEventListener || tab.__mcTnViewMenuBound) return;
    tab.__mcTnViewMenuBound = true;
    var resolveId = function () { return String(tab.getAttribute('data-view-id') || id || ''); };
    tab.addEventListener('contextmenu', function (e) {
      try {
        if (e.preventDefault) e.preventDefault();
        if (e.stopPropagation) e.stopPropagation();
        tnViewTabMenu(kind, resolveId(), { x: e.clientX, y: e.clientY });
      } catch (err) { report(err); }
    });
    tab.addEventListener('dblclick', function (e) {
      try {
        if (e.stopPropagation) e.stopPropagation();
        tnViewTabMenu(kind, resolveId(), { x: e.clientX, y: e.clientY });
      } catch (err) { report(err); }
    });
  }

  // A + B 入口：赋值包装第 9 层 renderViewBar（只包一次，幂等）
  if (!renderViewBar.__mcTnLayer541) {
    var __tnRenderBase541 = renderViewBar;
    renderViewBar = function (host) {
      var bar = __tnRenderBase541(host);
      try {
        if (!bar || !bar.querySelector) return bar;

        // ---- 统计筛选 / 搜索条件（状态段 title、Filter 按钮激活态与徽标共用） ----
        var fst = viewState.filters || {};
        var kw = String(viewState.search || '').trim();
        var tagsTxt = String(fst.tags || '').trim();
        var stsTxt = String(fst.statuses || '').trim();
        var filtered = !!(kw || tagsTxt || stsTxt);
        var sumParts = [];
        if (kw) sumParts.push(T('搜索: ', 'Search: ') + kw);
        if (tagsTxt) sumParts.push(T('标签: ', 'Tags: ') + tagsTxt);
        if (stsTxt) sumParts.push(T('状态: ', 'Status: ') + stsTxt);
        var summary = sumParts.join(' · ');

        // ---- A1 状态段精简：仅「N 项 / N results」，去掉 ✓ / 预设名 / ⇅，清掉旧的 .mc-tn-filterbadge ----
        var state = bar.querySelector('.mc-tn-state');
        if (state) {
          var oldBadges = state.querySelectorAll('.mc-tn-filterbadge');
          for (var i = 0; i < oldBadges.length; i++) {
            if (oldBadges[i].parentNode) oldBadges[i].parentNode.removeChild(oldBadges[i]);
          }
          var count = 0;
          try { count = tnVisibleEvents().length; } catch (_) { count = 0; }
          state.textContent = count + T(' 项', ' results');
          state.classList.add('is-compact');
          state.title = T('筛选 / 搜索后的结果数', 'Results after filter / search');
        }

        // ---- A2 Filter 按钮：有筛选时 is-on + 徽标（关键词前 8 字或「已筛选」）；无筛选不加 ----
        var actBtns = bar.querySelectorAll('.mc-tn-act');
        for (var a = 0; a < actBtns.length; a++) {
          var actBtn = actBtns[a];
          var isFilterAct = actBtn.getAttribute('data-tn-act') === 'filter' ||
            String(actBtn.textContent || '').indexOf('Filter') >= 0 ||
            String(actBtn.textContent || '').indexOf('筛选') >= 0;
          if (!isFilterAct) continue;
          // 先清掉旧徽标（重复包装 / 重复渲染时不叠加）
          var stale = actBtn.querySelectorAll('.mc-tn-filterbadge');
          for (var s = 0; s < stale.length; s++) {
            if (stale[s].parentNode) stale[s].parentNode.removeChild(stale[s]);
          }
          if (!filtered) {
            actBtn.classList.remove('is-on');
            break;
          }
          actBtn.classList.add('is-on');
          var badge = el('span', 'mc-tn-filterbadge', kw ? kw.slice(0, 8) : T('已筛选', 'Filtered'));
          badge.title = summary;
          badge.setAttribute('data-scope', 'filter');
          actBtn.append(badge);
          break;
        }

        // ---- B 绑定入口：data-view-id + title 提示 + 右键 / 双击 ----
        var tabs = bar.querySelector('.mc-tn-tabs');
        if (tabs) {
          var hint = T('右键或双击：改名 / 复制 / 删除', 'Right-click or double-click: rename / copy / delete');
          var markTab = function (tab, kind, item) {
            if (!tab || !item) return;
            var vid = String(item.id || '');
            if (!vid) return;
            tab.setAttribute('data-view-id', vid);
            var t = String(tab.title || '');
            if (t.indexOf(hint) < 0) tab.title = t ? t + ' · ' + hint : hint;
            tnViewTabBind(tab, kind, vid);
          };
          // 预设标签：DOM 顺序与 tnPresets() 顺序一致，按序对应取 id；数量对不上时按文本匹配 name 兜底
          var presets = tnPresets();
          var pTabs = tabs.querySelectorAll('.mc-tn-tab[data-scope="preset"]');
          for (var pi = 0; pi < pTabs.length; pi++) {
            var pItem = presets[pi] || null;
            if (!pItem) {
              var pName = String(pTabs[pi].textContent || '').trim();
              for (var pj = 0; pj < presets.length; pj++) {
                if (String(presets[pj].name || '') === pName) { pItem = presets[pj]; break; }
              }
            }
            markTab(pTabs[pi], 'preset', pItem);
          }
          // 看板标签：同样按序对应 boardConfigs()，兜底按 name / id 匹配
          var cfgs = boardConfigs();
          var bTabs = tabs.querySelectorAll('.mc-tn-tab-board');
          for (var bi = 0; bi < bTabs.length; bi++) {
            var bItem = cfgs[bi] || null;
            if (!bItem) {
              var bName = String(bTabs[bi].textContent || '').trim();
              for (var bj = 0; bj < cfgs.length; bj++) {
                if (String(cfgs[bj].name || cfgs[bj].id || '') === bName) { bItem = cfgs[bj]; break; }
              }
            }
            markTab(bTabs[bi], 'board', bItem);
          }
        }
      } catch (e) {
        report(e);
      }
      return bar;
    };
    renderViewBar.__mcTnLayer541 = true;
  }

  // ---------------------------------------------------------------------------
  // 5.4.1 第 11 层后置覆写（C 纯 Pointer 拖放主通道 + D 宿主内可观测诊断探针）
  //   C：window 捕获阶段拦截卡片 dragstart（早于 document 捕获，阻止 tnPointerDragInit
  //      把 d.native 置 true，也阻止 Electron/宿主接管原生 DnD）；boardCard 关闭 draggable
  //      并在卡片头部最前插入拖拽手柄（纯视觉入口）；window 捕获 pointerdown 为空会话补起点。
  //      关键：修复「宿主不发 dragover 但 dragstart 已置 native，导致自绘通道饿死」。
  //   D：window.__mcDndProbe 开关 + window.__mcDndLog 数组（最多 200 条），
  //      window 捕获阶段纯观察探针；卡片右键菜单末尾追加「拖放诊断」入口。
  //   约束：ES5 风格；try/catch 包裹且异常只 report；幂等；不改数据模型；
  //         原生 DnD 副通道监听保留但不再触发（有意为之）。
  // ---------------------------------------------------------------------------

  // ---- C1 纯 Pointer 唯一主通道：window 捕获阶段拦截卡片 dragstart ----
  function tnDndPointerOnly() {
    try {
      if (typeof window === 'undefined' || typeof document === 'undefined') return;
      if (window.__mcTnPointerOnly) return;
      window.__mcTnPointerOnly = true;
      // window 捕获早于 document 捕获：在这里 preventDefault + stopPropagation 后，
      // 既不会让 document 捕获的 dragstart 把 tnPointerDrag.native 置 true，
      // 也不会让 Electron/宿主接管原生拖拽。
      // 关键：宿主不发 dragover 但 dragstart 已置 native 时，自绘通道会被饿死，这里从源头阻断。
      window.addEventListener('dragstart', function (e) {
        try {
          if (!e) return;
          var t = e.target;
          if (!t || !t.closest) return;
          // 列头拖动必须放行：.mc-bd-col-head 命中，或 dataTransfer.types 含 text/col-id
          if (t.closest('.mc-bd-col-head')) return;
          var card = t.closest('.mc-bd-card');
          if (!card) return;
          var dt = e.dataTransfer || null;
          var types = dt && dt.types ? dt.types : null;
          if (types) {
            for (var i = 0; i < types.length; i++) {
              if (String(types[i]) === 'text/col-id') return;
            }
          }
          if (e.preventDefault) e.preventDefault();
          if (e.stopPropagation) e.stopPropagation();
          if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        } catch (_) { /* 异常不抛到宿主 */ }
      }, true);
    } catch (err) {
      report(err);
    }
  }
  tnDndPointerOnly();

  // ---- C2 boardCard 赋值包装：关闭原生 draggable + 卡片头部最前插入拖拽手柄 ----
  if (!boardCard.__mcTnPointerOnly541) {
    var __tnBoardCardBase541 = boardCard;
    boardCard = function (ev, col) {
      var card = __tnBoardCardBase541(ev, col);
      try {
        if (!card) return card;
        // 卡片不再声明原生可拖拽：拖拽只走 Pointer 自绘通道
        card.draggable = false;
        // 只读卡片（.is-readonly）不加手柄
        if (card.classList && card.classList.contains('is-readonly')) return card;
        var head = card.querySelector ? card.querySelector('.mc-bd-card-head') : null;
        if (!head) return card;
        if (head.querySelector('.mc-bd-grip')) return card;
        var grip = el('span', 'mc-bd-grip', '⠿');
        grip.setAttribute('aria-hidden', 'true');
        grip.title = T('按住拖动到其他列改状态', 'Drag to another column to change status');
        // 手柄不绑定事件：自绘通道以 closest('.mc-bd-card') 捕获整卡，手柄只是可发现的视觉入口
        if (head.firstChild) head.insertBefore(grip, head.firstChild);
        else head.append(grip);
      } catch (err) {
        report(err);
      }
      return card;
    };
    boardCard.__mcTnPointerOnly541 = true;
  }

  // ---- C3 自绘通道兜底：window 捕获 pointerdown 为空会话补齐起点 ----
  // 不重复实现 pointermove / pointerup 写回逻辑（现有 document 捕获监听已完整）。
  function tnDndPointerDownFix() {
    try {
      if (typeof window === 'undefined' || typeof document === 'undefined') return;
      if (window.__mcTnPointerDownFix541) return;
      window.__mcTnPointerDownFix541 = true;
      window.addEventListener('pointerdown', function (e) {
        try {
          if (!e) return;
          if (e.button && e.button !== 0) return;
          var t = e.target;
          var card = t && t.closest ? t.closest('.mc-bd-card') : null;
          if (!card) return;
          var id = String(card.getAttribute('data-event-id') || '');
          if (!id) return;
          // 仅当会话为空时兜底补齐；已有有效会话（document 捕获监听已写入）不覆盖
          if (tnPointerDrag && tnPointerDrag.id) return;
          var d = tnPointerDragEmpty();
          d.id = id;
          d.x = e.clientX;
          d.y = e.clientY;
          d.self = false;
          d.native = false;
          d.sawDragOver = false;
          d.fromCtrl = !!(t.closest && t.closest('.mc-bd-check,.mc-bd-text,button,input'));
          tnPointerDrag = d;
        } catch (_) { /* 异常不抛到宿主 */ }
      }, true);
    } catch (err) {
      report(err);
    }
  }
  tnDndPointerDownFix();

  // ---- D1 宿主内可观测诊断探针：window.__mcDndProbe / window.__mcDndLog ----
  // 探针监听 window 捕获阶段，纯观察：不 preventDefault，不 stopPropagation
  function tnDndProbeInit() {
    try {
      if (typeof window === 'undefined' || typeof document === 'undefined') return;
      if (Object.prototype.toString.call(window.__mcDndLog) !== '[object Array]') window.__mcDndLog = [];
      if (window.__mcTnProbeWired) return;
      window.__mcTnProbeWired = true;

      // 从 tnPointerDrag 安全读取快照，不修改任何状态
      function snap() {
        try {
          var d = tnPointerDrag || {};
          return { self: !!d.self, native: !!d.native, sawDragOver: !!d.sawDragOver };
        } catch (_) {
          return { self: false, native: false, sawDragOver: false };
        }
      }
      // 命中 .mc-bd-col 时取 data-col-id，未命中返回空串
      function colOf(e) {
        try {
          var t = e && e.target;
          var colEl = t && t.closest ? t.closest('.mc-bd-col') : null;
          if (!colEl && e && typeof e.clientX === 'number' && typeof document.elementFromPoint === 'function') {
            var under = document.elementFromPoint(e.clientX, e.clientY);
            colEl = under && under.closest ? under.closest('.mc-bd-col') : null;
          }
          return colEl ? String(colEl.getAttribute('data-col-id') || '') : '';
        } catch (_) { return ''; }
      }
      // className 摘要（截断 80 字符）
      function clsOf(t) {
        try {
          var s = '';
          if (t && typeof t.className === 'string') s = t.className;
          else if (t && t.classList && typeof t.classList.value === 'string') s = t.classList.value;
          return String(s || '').replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '').slice(0, 80);
        } catch (_) { return ''; }
      }
      function rec(e) {
        try {
          if (!window.__mcDndProbe) return; // 仅在开关开启时记录
          var log = window.__mcDndLog;
          if (Object.prototype.toString.call(log) !== '[object Array]') { log = []; window.__mcDndLog = log; }
          if (!window.__mcDndT0) window.__mcDndT0 = Date.now();
          var t = e && e.target;
          var s = snap();
          var ent = {
            t: Date.now() - window.__mcDndT0,
            type: String((e && e.type) || ''),
            tag: t && t.tagName ? String(t.tagName).toLowerCase() : '',
            cls: clsOf(t),
            x: e && typeof e.clientX === 'number' ? Math.round(e.clientX) : 0,
            y: e && typeof e.clientY === 'number' ? Math.round(e.clientY) : 0,
            col: colOf(e),
            self: s.self,
            native: s.native,
            sawDragOver: s.sawDragOver
          };
          log.push(ent);
          // 最多保留 200 条：超出后从头部丢弃
          while (log.length > 200) log.shift();
        } catch (_) { /* 探针异常不抛到宿主 */ }
      }
      var probeTypes = ['pointerdown', 'pointermove', 'dragstart', 'dragover', 'drop', 'pointerup', 'pointercancel'];
      for (var i = 0; i < probeTypes.length; i++) {
        window.addEventListener(probeTypes[i], rec, true);
      }
    } catch (err) {
      report(err);
    }
  }

  // 探针开关：on 省略时取反；返回当前开关值
  function tnDndProbe(on) {
    try {
      if (typeof window === 'undefined') return false;
      var v = (typeof on === 'undefined') ? !window.__mcDndProbe : !!on;
      window.__mcDndProbe = v;
      // 每次开启重置相对计时起点，日志时间戳相对本次开启
      window.__mcDndT0 = v ? Date.now() : 0;
      if (Object.prototype.toString.call(window.__mcDndLog) !== '[object Array]') window.__mcDndLog = [];
      return v;
    } catch (err) {
      report(err);
      return false;
    }
  }

  // 读取日志数组（未初始化时返回空数组）
  function tnDndProbeLog() {
    try {
      if (typeof window === 'undefined') return [];
      if (Object.prototype.toString.call(window.__mcDndLog) !== '[object Array]') window.__mcDndLog = [];
      return window.__mcDndLog;
    } catch (err) {
      report(err);
      return [];
    }
  }

  // 单条日志的展示格式
  function tnDndProbeLine(ent) {
    try {
      if (!ent) return '';
      var s = '[' + String(ent.t) + 'ms] ' + String(ent.type || '?');
      s += ' <' + String(ent.tag || '?') + (ent.cls ? '.' + ent.cls : '') + '>';
      s += ' (' + String(ent.x) + ',' + String(ent.y) + ')';
      if (ent.col) s += ' col=' + String(ent.col);
      s += ' self=' + (ent.self ? 1 : 0) + ' native=' + (ent.native ? 1 : 0) + ' saw=' + (ent.sawDragOver ? 1 : 0);
      return s;
    } catch (_) { return ''; }
  }

  // D2 诊断浮层：标题 / 开关状态 / 开启关闭切换 / 清空 / 最近 40 条日志 / 说明
  function tnDndProbePopup(point) {
    try {
      if (typeof document === 'undefined') return;
      var pt = point && typeof point.x === 'number' ? { x: point.x, y: point.y } : { x: 8, y: 8 };
      boardPopup(null, function (p) {
        p.classList.add('mc-tn-probe-pop');
        var stop = function (e) { if (e && e.stopPropagation) e.stopPropagation(); };
        // 浮层内所有交互都不冒泡到 document，避免被 boardPopup 的 closeOutside 关掉
        p.addEventListener('click', stop);
        p.addEventListener('pointerdown', stop);
        p.addEventListener('mousedown', stop);
        p.addEventListener('contextmenu', stop);

        var render = function () {
          try {
            while (p.firstChild) p.removeChild(p.firstChild);
            var on = !!(typeof window !== 'undefined' && window.__mcDndProbe);
            var logs = tnDndProbeLog();
            p.append(boardPopTitle(T('拖放诊断', 'DnD probe')));
            p.append(el('div', 'mc-bd-pop-hint mc-tn-probe-state',
              (on ? T('记录：已开启', 'Recording: ON') : T('记录：已关闭', 'Recording: OFF')) +
              T(' · 已记录 ', ' · ') + String(logs.length) + T(' 条（最多 200 条）', ' entries (max 200)')));

            var actions = el('div', 'mc-tn-probe-actions');
            var toggle = el('button', 'mc-bd-pop-opt mc-tn-probe-toggle', on ? T('关闭记录', 'Stop recording') : T('开启记录', 'Start recording'));
            toggle.type = 'button';
            toggle.addEventListener('click', function (e) {
              stop(e);
              try { tnDndProbe(!(typeof window !== 'undefined' && window.__mcDndProbe)); } catch (err) { report(err); }
              render();
            });
            var clear = el('button', 'mc-bd-pop-opt mc-tn-probe-clear', T('清空', 'Clear'));
            clear.type = 'button';
            clear.addEventListener('click', function (e) {
              stop(e);
              try { tnDndProbeLog().length = 0; } catch (err) { report(err); }
              render();
            });
            actions.append(toggle, clear);
            p.append(actions);

            // 最近 40 条日志：只读等宽文本块
            var tail = logs.slice(-40);
            var lines = [];
            for (var i = 0; i < tail.length; i++) {
              var ln = tnDndProbeLine(tail[i]);
              if (ln) lines.push(ln);
            }
            var box = el('pre', 'mc-tn-probe-log', lines.length ? lines.join('\n') : T('（暂无记录）', '(no entries yet)'));
            box.setAttribute('aria-readonly', 'true');
            box.setAttribute('readonly', 'readonly');
            p.append(box);
            p.append(el('div', 'mc-bd-pop-hint mc-tn-probe-hint',
              T('开启后拖一次卡片，再打开本浮层查看事件序列', 'Turn recording on, drag a card once, then reopen this popup to inspect the event sequence')));
          } catch (err) {
            report(err);
          }
        };
        render();
      }, pt);
    } catch (err) {
      report(err);
    }
  }

  // D2 卡片右键菜单末尾追加「拖放诊断」入口（赋值包装当前有效的 boardCardMenu，幂等）
  if (!boardCardMenu.__mcTnProbeMenu541) {
    var __tnCardMenuBase541 = boardCardMenu;
    boardCardMenu = function (ev, card, e) {
      try { __tnCardMenuBase541(ev, card, e); } catch (err) { report(err); }
      try {
        if (typeof document === 'undefined') return;
        var p = document.querySelector('.mc-bd-popup.is-anchored') || document.querySelector('.mc-bd-popup');
        if (!p) return;
        if (p.querySelector('.mc-tn-probe-open')) return; // 幂等：同一浮层只追加一次
        var diag = el('button', 'mc-bd-pop-item mc-tn-probe-open', T('拖放诊断', 'DnD probe'));
        diag.type = 'button';
        diag.addEventListener('click', function (e2) {
          if (e2 && e2.stopPropagation) e2.stopPropagation();
          if (e2 && e2.preventDefault) e2.preventDefault();
          var px = e2 && typeof e2.clientX === 'number' ? e2.clientX : (e && typeof e.clientX === 'number' ? e.clientX : 8);
          var py = e2 && typeof e2.clientY === 'number' ? e2.clientY : (e && typeof e.clientY === 'number' ? e.clientY : 8);
          tnDndProbePopup({ x: px, y: py });
        });
        p.append(diag);
        // 追加后浮层可能超出视口下沿，向上挪回可见范围（与第 9 层 wrapper 相同策略）
        try {
          var r = p.getBoundingClientRect ? p.getBoundingClientRect() : null;
          var vh = (typeof window !== 'undefined' && window.innerHeight) || 0;
          if (r && vh && r.bottom > vh - 8) {
            var top = parseFloat(p.style.top);
            if (isNaN(top)) top = r.top;
            p.style.top = Math.max(8, top - (r.bottom - vh + 8)) + 'px';
          }
        } catch (_) { /* noop */ }
      } catch (err) {
        report(err);
      }
    };
    boardCardMenu.__mcTnProbeMenu541 = true;
  }

  // 探针初始化（内部用 window.__mcTnProbeWired 保证只注册一次）
  tnDndProbeInit();

  // ---------------------------------------------------------------------------
  // 5.4.2 第 12 层：看板新建 / 管理补齐 tag 与目录范围设置（仅追加，不修改既有规则）
  //   F1：完全覆盖 tnBoardNewPopup（不复用原实现）：复刻「名称 / 分栏维度 / 创建」，
  //       分栏维度之后、创建按钮之前追加 5 个范围行 + 提示行；创建时把 scope 一并写入 nb，
  //       再 boardNormalizeBoard / saveBoards / 激活 / 绑定预设 / 重绘 / 关闭浮层。
  //   F2：赋值包装 tnViewTabMenu：kind=board 的管理浮层在操作按钮之前插入同样的 5 行
  //       + 提示行；输入 180ms 防抖保存、change 立即保存；不新增按钮、不关闭 / 重建浮层。
  //   数据模型不变：只写已有 board.scope，过滤仍由 boardScopeOf / boardFilter 回落处理。
  //   约束：ES5 风格；try/catch 包裹且异常只 report；幂等（函数属性标记）。
  // ---------------------------------------------------------------------------

  // 读取浮层内 5 个范围输入（原始字符串；level 缺省回 'all'）
  function tnScopeRead(host) {
    var get = function (k) {
      var node = host && host.querySelector ? host.querySelector('[data-scope-key="' + k + '"]') : null;
      return node && node.value != null ? String(node.value) : '';
    };
    return {
      includePaths: get('includePaths'),
      excludePaths: get('excludePaths'),
      includeTags: get('includeTags'),
      excludeTags: get('excludeTags'),
      level: get('level') || 'all'
    };
  }

  // 构造 5 个范围行（顺序固定：includePaths / excludePaths / includeTags / excludeTags / level）+ 提示行
  function tnScopeRows(prefill) {
    var v = prefill || {};
    var rows = [];
    var defs = [
      ['includePaths', T('包含目录', 'Include paths'), T('项目/, 日记/ · 留空=全库', 'Project/, Daily/ · empty = all')],
      ['excludePaths', T('排除目录', 'Exclude paths'), T('模板/, 归档/', 'Templates/, Archive/')],
      ['includeTags', T('包含 #tag', 'Include #tags'), T('work, urgent', 'work, urgent')],
      ['excludeTags', T('排除 #tag', 'Exclude #tags'), T('archived', 'archived')]
    ];
    for (var i = 0; i < defs.length; i++) {
      var d = defs[i];
      var inp = boardInput(v[d[0]] || '', d[2]);
      inp.classList.add('mc-tn-scope-input');
      inp.setAttribute('data-scope-key', d[0]);
      var row = boardPopRow(d[1], inp);
      row.classList.add('mc-tn-scope-row');
      rows.push(row);
    }
    var sel = boardSelect([
      ['all', T('顶层与子任务', 'Top level and subtasks')],
      ['top', T('仅顶层', 'Top level only')],
      ['sub', T('仅子任务', 'Subtasks only')]
    ], v.level || 'all');
    sel.classList.add('mc-tn-scope-input');
    sel.setAttribute('data-scope-key', 'level');
    var lrow = boardPopRow(T('任务层级', 'Task level'), sel);
    lrow.classList.add('mc-tn-scope-row');
    rows.push(lrow);
    rows.push(el('div', 'mc-bd-pop-hint mc-tn-scope-hint',
      T('目录按相对路径前缀匹配；目录与 #tag 留空则跟随全局回落值', 'Paths match relative prefixes; empty fields fall back to global settings')));
    return rows;
  }

  // 把范围行 + 提示行挂到浮层：有 beforeNode 则按序插到其前，否则按序追加到末尾
  function tnScopeAttach(p, prefill, beforeNode) {
    var rows = tnScopeRows(prefill);
    for (var i = 0; i < rows.length; i++) {
      if (beforeNode) p.insertBefore(rows[i], beforeNode);
      else p.append(rows[i]);
    }
  }

  // ---- F1：新建看板浮层（完全覆盖原实现，幂等标记 __mcTnBoardScope542） ----
  if (!tnBoardNewPopup.__mcTnBoardScope542) {
    tnBoardNewPopup = function (btn) {
      try {
        boardPopup(btn, function (p) {
          try {
            p.append(boardPopTitle(T('新建看板视图', 'New view preset')));
            var nameIn = boardInput('', T('视图名称', 'View name'));
            var gbOpts = [['', T('不自动分列', 'No auto columns')]].concat(BOARD_GROUP_TYPES.map(function (k) {
              return [k, T(BOARD_GROUP_LABELS[k][0], BOARD_GROUP_LABELS[k][1])];
            }));
            var gb = boardSelect(gbOpts, 'status');
            p.append(boardPopRow(T('名称', 'Name'), nameIn));
            p.append(boardPopRow(T('分栏维度', 'Group by'), gb));

            // 5 个范围行 + 提示行：位于「分栏维度」之后、「创建」按钮之前
            tnScopeAttach(p, null, null);

            var ok = el('button', 'mc-bd-pop-save', T('创建', 'Create'));
            ok.type = 'button';

            var done = false;
            var submit = function (e) {
              try {
                if (e && e.stopPropagation) e.stopPropagation();
                if (done) return;
                var raw = tnScopeRead(p);
                var nb = {
                  id: 'b' + Date.now(),
                  name: nameIn.value.trim() || T('新视图', 'New view'),
                  groupBy: gb.value,
                  scope: {
                    includePaths: raw.includePaths,
                    excludePaths: raw.excludePaths,
                    includeTags: raw.includeTags,
                    excludeTags: raw.excludeTags,
                    // 'all' 存为空串：交给 boardScopeOf 回落到全局层级设置
                    level: raw.level === 'all' ? '' : raw.level
                  },
                  sort: { key: 'date', order: 'asc' },
                  columnOverrides: {},
                  columns: gb.value === 'status' ? boardStatusTemplate() : [],
                  order: []
                };
                var list = boardConfigs();
                list.push(boardNormalizeBoard(nb));
                saveBoards(list);
                done = true;
                boardState.active = nb.id;
                tnSyncBoardPreset(nb.id);
                drawCalendar();
                if (p.__mcClose) p.__mcClose();
              } catch (err) { report(err); }
            };
            ok.addEventListener('click', submit);

            // Enter 创建 / Escape 关闭（下拉框只响应 Escape，避免展开选择时误建）
            var onKey = function (e) {
              try {
                if (!e) return;
                if (e.key === 'Escape') {
                  if (e.stopPropagation) e.stopPropagation();
                  if (p.__mcClose) p.__mcClose();
                  return;
                }
                if (e.key === 'Enter' && e.target && String(e.target.tagName || '').toUpperCase() !== 'SELECT') {
                  if (e.preventDefault) e.preventDefault();
                  if (e.stopPropagation) e.stopPropagation();
                  submit(e);
                }
              } catch (err) { report(err); }
            };
            nameIn.addEventListener('keydown', onKey);
            var fields = p.querySelectorAll('.mc-tn-scope-input');
            for (var i = 0; i < fields.length; i++) fields[i].addEventListener('keydown', onKey);

            p.append(ok);
          } catch (err) {
            report(err);
          }
        });
      } catch (err) {
        report(err);
      }
    };
    tnBoardNewPopup.__mcTnBoardScope542 = true;
  }

  // ---- F2：管理浮层（kind=board）追加范围设置（赋值包装，幂等标记 __mcTnViewTabMenuScope542） ----
  if (!tnViewTabMenu.__mcTnViewTabMenuScope542) {
    var __tnViewTabMenuBase542 = tnViewTabMenu;
    tnViewTabMenu = function (kind, id, point) {
      try {
        __tnViewTabMenuBase542(kind, id, point);
      } catch (e) {
        report(e);
      }
      try {
        if (kind !== 'board') return;
        if (typeof document === 'undefined' || !document.body) return;
        var sid = String(id == null ? '' : id);
        if (!sid) return;
        var list = boardConfigs();
        var cur = null;
        for (var i = 0; i < list.length; i++) {
          if (String(list[i].id) === sid) { cur = list[i]; break; }
        }
        // 与原实现一致：找不到看板时不会生成浮层，这里直接返回，避免误伤其它浮层（如预设菜单）
        if (!cur) return;
        var p = document.body.querySelector('.mc-bd-popup.mc-tn-tabmenu');
        if (!p) return;
        if (p.querySelector('.mc-tn-scope-row')) return; // 幂等：同一浮层只插一次
        var acts = p.querySelector('.mc-tn-tabmenu-actions');
        if (!acts || acts.parentNode !== p) return;

        // 预填：boardScopeOf 已做「看板 scope → 全局 settings」回落
        var sc = boardScopeOf(cur);
        var prefill = {
          includePaths: (sc.inc || []).join(', '),
          excludePaths: (sc.exc || []).join(', '),
          includeTags: (sc.incTags || []).join(', '),
          excludeTags: (sc.excTags || []).join(', '),
          level: sc.level || 'all'
        };
        // 5 个范围行 + 提示行插在「改名 / 复制 / 删除」按钮之前
        tnScopeAttach(p, prefill, acts);

        var timer = 0;
        // 保存：读取同浮层 5 个输入 → 写入 board.scope → boardSaveBoard + drawCalendar；不关闭、不重建浮层
        var saveScope = function () {
          try {
            var raw = tnScopeRead(p);
            var scope = {
              includePaths: raw.includePaths,
              excludePaths: raw.excludePaths,
              includeTags: raw.includeTags,
              excludeTags: raw.excludeTags,
              level: raw.level
            };
            var sig = JSON.stringify(scope);
            if (p.__mcTnScopeSaved === sig) return; // 同一次输入不重复写（input + change 连续触发时只写一次）
            var blist = boardConfigs();
            var hit = null;
            for (var k = 0; k < blist.length; k++) {
              if (String(blist[k].id) === sid) { hit = blist[k]; break; }
            }
            if (!hit) return;
            hit.scope = scope;
            boardSaveBoard(hit);
            p.__mcTnScopeSaved = sig;
            drawCalendar();
          } catch (err) { report(err); }
        };
        // change：取消防抖计时器并立即保存
        var flushNow = function () {
          try {
            if (timer) { clearTimeout(timer); timer = 0; }
            saveScope();
          } catch (err) { report(err); }
        };
        // input：180ms 防抖保存
        var scheduleSave = function () {
          try {
            if (timer) clearTimeout(timer);
            timer = setTimeout(function () { timer = 0; saveScope(); }, 180);
          } catch (err) { report(err); }
        };

        var inputs = p.querySelectorAll('.mc-tn-scope-input');
        for (var n = 0; n < inputs.length; n++) {
          inputs[n].addEventListener('input', scheduleSave);
          inputs[n].addEventListener('change', flushNow);
          inputs[n].addEventListener('keydown', function (e) {
            try {
              if (e && e.key === 'Escape') {
                if (e.stopPropagation) e.stopPropagation();
                if (p.__mcClose) p.__mcClose();
              }
            } catch (err) { report(err); }
          });
        }
      } catch (e) {
        report(e);
      }
    };
    tnViewTabMenu.__mcTnViewTabMenuScope542 = true;
  }

  // ---------------------------------------------------------------------------
  // 5.4.2 第 13 层：工作台 A 对齐 / B 勾选加固 / C 计数与已完成分组（仅追加，不修改既有规则）
  //   A：wbRow 赋值包装（__mcWbAlign542）—— 行左列对齐 34px 条带；参考线 12px 与勾选圈同轴且从圈下起画；
  //      仍经 5.3 包装调用，保留 #color- 文本剥离。
  //   B：tnWbCheckFix542（window.__mcWbCheck542）—— window 捕获阶段 mouseup 直接 toggleTask，
  //      随后的 click 只做去重拦截；脚本直接 .click()（无 mouseup）时在 click 中勾选；
  //      只读来源（.is-readonly）不调 toggleTask，仅 toast；非勾选框点击不拦截。
  //   C：wbEvents 完整覆盖（__mcWbEvents542）—— 工作台独立可见已完成（不再按 showCompleted 过滤），
  //      已完成只进 completed；计数按实际渲染行数同源计算；renderWorkbench 赋值包装（__mcWbRender542）——
  //      all 模式去重「今天」组里的顺延逾期行 + 末尾追加独立已完成分组 + 同步 4 个计数。
  //      约束：ES5 风格；try/catch 异常只 report；幂等；不新增 settings 字段；不写回笔记源行。
  // ---------------------------------------------------------------------------

  // ---- A：工作台行对齐（赋值包装当前 wbRow，即 5.3 包装之上；幂等标记 __mcWbAlign542） ----
  if (!wbRow.__mcWbAlign542) {
    var __tnWbRowBase542 = wbRow;
    wbRow = function (ev, group) {
      var row = __tnWbRowBase542(ev, group);
      try {
        if (!row || !ev) return row;
        var ind = Math.min(4, Number(ev.__wbIndent || ev.indent || 0)) || 0;
        row.style.setProperty('--mc-wb-line', '12px');
        row.style.paddingLeft = (34 + ind * 12) + 'px';
        row.classList.add('is-aligned-542');
      } catch (e) {
        report(e);
      }
      return row;
    };
    wbRow.__mcWbAlign542 = true;
  }

  // ---- B：勾选加固（window 捕获阶段；幂等标记 window.__mcWbCheck542） ----
  function tnWbCheckFix542() {
    try {
      if (typeof window === 'undefined' || !window.addEventListener) return;
      if (window.__mcWbCheck542) return;
      window.__mcWbCheck542 = true;
      var last = 0;

      // 从事件目标向上找勾选框（只认 .mc-wb-check，不拦截其它点击）
      var findCheck = function (t) {
        var n = t;
        while (n && n !== window && n !== document) {
          if (n.classList && n.classList.contains && n.classList.contains('mc-wb-check')) return n;
          n = n.parentElement || n.parentNode;
        }
        return null;
      };
      // 找所属行并执行勾选：只读来源只 toast（与 makeCheckBox 一致），不调 toggleTask
      var fire = function (check) {
        try {
          var row = check ? check.parentElement : null;
          while (row && !(row.classList && row.classList.contains('mc-wb-row'))) row = row.parentElement;
          if (!row) return;
          var id = row.getAttribute ? row.getAttribute('data-event-id') : '';
          if (!id) return;
          if (row.classList.contains('is-readonly')) {
            toast(T('该来源不支持直接勾选', 'This source cannot be checked directly'));
            return;
          }
          void toggleTask(id);
        } catch (err) {
          report(err);
        }
      };

      // mouseup：真实鼠标按下后在捕获阶段直接勾选，并阻止后续 click 再走一遍 makeCheckBox
      window.addEventListener('mouseup', function (e) {
        try {
          if (!e) return;
          if (e.button && e.button !== 0) return;
          var check = findCheck(e.target);
          if (!check) return;
          last = Date.now();
          if (e.stopImmediatePropagation) e.stopImmediatePropagation();
          if (e.preventDefault) e.preventDefault();
          fire(check);
        } catch (err) {
          report(err);
        }
      }, true);

      // click：mouseup 刚处理过则只拦截；脚本直接 .click()（无 mouseup）则在这里勾选
      window.addEventListener('click', function (e) {
        try {
          if (!e) return;
          var check = findCheck(e.target);
          if (!check) return;
          var recent = Date.now() - last < 500;
          if (e.stopImmediatePropagation) e.stopImmediatePropagation();
          if (recent) return;
          if (e.preventDefault) e.preventDefault();
          fire(check);
        } catch (err) {
          report(err);
        }
      }, true);
    } catch (e) {
      report(e);
    }
  }
  tnWbCheckFix542();

  // ---- C1：wbEvents 完整覆盖（不调用 5.3 包装；幂等标记 __mcWbEvents542） ----
  if (!wbEvents.__mcWbEvents542) {
    wbEvents = function () {
      var today = dateKey(new Date());
      var hidden = String(settings.hiddenStatuses || '').split(/[,，\s]+/).filter(Boolean);
      var hiddenSources = calState.hiddenSources || {};
      // 工作台独立可见已完成：不再按 settings.showCompleted 过滤 done
      var all = store.base.concat(store.backlog).filter(function (ev) {
        if (!ev || hiddenSources[ev.source]) return false;
        if (hidden.indexOf(ev.statusRaw) >= 0) return false;
        return true;
      });
      all.sort(function (a, b) {
        return String(a.path || '').localeCompare(String(b.path || '')) || ((a.line || a.start || 0) - (b.line || b.start || 0));
      });
      // 子任务继承：只用于分组与显示，绝不写回笔记源行
      var lastTop = null;
      all.forEach(function (ev) {
        var ind = Number(ev.indent || 0);
        ev.__wbIndent = ind;
        if (ind > 0 && lastTop && String(ev.path || '') === String(lastTop.path || '')) {
          ev.__wbParent = lastTop;
          ev.__wbDate = ev.date || lastTop.date || '';
        } else {
          lastTop = ev;
          ev.__wbParent = null;
          ev.__wbDate = ev.date || '';
        }
      });
      var groups = { today: [], overdue: [], unplanned: [], upcoming: [], completed: [] };
      all.forEach(function (ev) {
        var d = ev.__wbDate;
        // 已完成任务只进 completed，不进 today / overdue / upcoming / unplanned
        if (ev.status === 'done') groups.completed.push(ev);
        else if (!d) groups.unplanned.push(ev);
        else if (d < today) groups.overdue.push(ev);
        else if (d === today) groups.today.push(ev);
        else groups.upcoming.push(ev);
      });
      var cmp = function (a, b) {
        return String(a.__wbDate || '').localeCompare(String(b.__wbDate || '')) || String(a.title || '').localeCompare(String(b.title || ''));
      };
      Object.keys(groups).forEach(function (k) { groups[k].sort(cmp); });
      // 计数与实际渲染行数同源：今天 === 今天分组行数；全部 === 全部模式所有分组行数之和
      var counts = {
        today: groups.today.length,
        overdue: groups.overdue.length,
        unplanned: groups.unplanned.length,
        all: 0
      };
      counts.all = groups.today.length + groups.overdue.length + groups.unplanned.length + groups.upcoming.length + groups.completed.length;
      groups.all = all;
      groups.counts = counts;
      groups.key = today;
      return groups;
    };
    wbEvents.__mcWbEvents542 = true;
  }

  // ---- C2：renderWorkbench 赋值包装（幂等标记 __mcWbRender542） ----
  if (!renderWorkbench.__mcWbRender542) {
    var __tnWbRenderBase542 = renderWorkbench;
    renderWorkbench = function (host) {
      try { __tnWbRenderBase542(host); } catch (e) { report(e); }
      try {
        if (!host || !host.querySelector) return;
        var g = wbEvents();
        if (!g || !g.counts) return;
        var f = panelState.wbFilter || 'all';
        if (f === 'all') {
          var body = host.querySelector('.mc-wb-body');
          if (body) {
            // a) 去重：「今天」组里属于 overdue 的顺延行移除，避免与「逾期」组重复；计数改为剩余行数
            var overdueIds = {};
            var od = g.overdue || [];
            for (var i = 0; i < od.length; i++) {
              if (od[i] && od[i].id != null) overdueIds[String(od[i].id)] = true;
            }
            var todayTitle = T('今天', 'Today');
            var groups = body.querySelectorAll('.mc-wb-group');
            for (var gi = 0; gi < groups.length; gi++) {
              var grp = groups[gi];
              var titleNode = grp.querySelector ? grp.querySelector('.mc-wb-group-title') : null;
              var titleTxt = titleNode ? String(titleNode.textContent || '') : '';
              if (titleTxt.indexOf(todayTitle) < 0) continue;
              var rows = grp.querySelectorAll('.mc-wb-row[data-event-id]');
              for (var ri = 0; ri < rows.length; ri++) {
                var rid = String(rows[ri].getAttribute('data-event-id') || '');
                if (rid && overdueIds[rid] && rows[ri].parentNode) rows[ri].parentNode.removeChild(rows[ri]);
              }
              var cnt = grp.querySelector ? grp.querySelector('.mc-wb-group-count') : null;
              if (cnt) cnt.textContent = String(grp.querySelectorAll('.mc-wb-row').length);
            }
            // b) 独立已完成分组：带 is-done 勾选态与删除线；无已完成项时不追加
            if (g.completed && g.completed.length) {
              wbGroup(body, T('已完成', 'Completed'), g.completed, 'completed');
            }
          }
        }
        // 同步 4 个计数数字（顺序不变，仍恰好 4 个：全部 / 今天 / 逾期 / 未排期）
        var counters = host.querySelectorAll('.mc-wb-counter');
        var vals = [g.counts.all, g.counts.today, g.counts.overdue, g.counts.unplanned];
        for (var ci = 0; ci < counters.length && ci < vals.length; ci++) {
          var num = counters[ci].querySelector ? counters[ci].querySelector('.mc-wb-counter-num') : null;
          if (num) num.textContent = String(vals[ci] == null ? 0 : vals[ci]);
        }
      } catch (e) {
        report(e);
      }
    };
    renderWorkbench.__mcWbRender542 = true;
  }

  // ---------------------------------------------------------------------------
  // 5.4.2 第 14 层：D 双栏左栏交互 + E 看板首卡拖放锁列头 + today 模式计数去重补丁（仅追加）
  //   D1：tnSplitRow 赋值包装（__mcTnSplitInteract542）—— 左栏完成态符号 .mc-tn-hollow 可点击 / 键盘
  //       切换完成态（经 toggleTask 同步笔记）；标题 .mc-tn-splittitle 可点击 / 回车跳转源笔记对应行。
  //   D2：tnSplitRender 赋值包装（__mcTnSplitState542）—— 左右栏 .mc-tn-splitstate 统一精简为
  //       「N 项 / N results」并加 is-compact（5.4.1 只覆盖了 .mc-tn-state，未覆盖 .mc-tn-splitstate）。
  //   E ：tnHeadDragLock542（window.__mcTnHeadLock542）—— 自绘拖拽会话期间锁住 .mc-bd-col-head 的
  //       draggable（pointerdown 命中卡片才锁），pointerup / pointercancel 恢复；
  //       dragstart 兜底拦截自绘会话中列头发起的原生 DnD。
  //   today 去重：renderWorkbench 赋值包装（__mcWbTodayDedup542）—— today 模式移除「今天」组里
  //       的顺延逾期行，同步组计数与 4 个计数（全部 / 今天 / 逾期 / 未排期）。
  //   约束：ES5 风格；try/catch 包裹且异常只 report；幂等；不改数据模型与设置。
  // ---------------------------------------------------------------------------

  // ---- D1：双栏左栏行交互（赋值包装 tnSplitRow；幂等标记 __mcTnSplitInteract542） ----
  if (!tnSplitRow.__mcTnSplitInteract542) {
    var __tnSplitRowBase542 = tnSplitRow;
    tnSplitRow = function (ev) {
      var row = __tnSplitRowBase542(ev);
      try {
        if (!row || !row.querySelector) return row;
        // 完成态口径与原实现一致
        var st = String(boardColumnValue(ev, 'status') || (ev && ev.status) || '');
        var done = st === 'done' || st === 'x';

        // 完成态符号：点击 / Enter / Space 切换完成态
        var mark = row.querySelector('.mc-tn-hollow');
        if (mark) {
          mark.classList.add('mc-tn-hollow-btn');
          mark.setAttribute('role', 'checkbox');
          mark.setAttribute('aria-checked', done ? 'true' : 'false');
          mark.tabIndex = 0;
          mark.title = done
            ? T('点击取消完成', 'Click to mark undone')
            : T('点击标记完成（同步笔记）', 'Click to mark done (syncs note)');
          var toggleMark = function (e) {
            try {
              if (e && e.stopPropagation) e.stopPropagation();
              if (e && e.preventDefault) e.preventDefault();
              if (!ev) return;
              // 只读 / 虚拟来源不支持直接勾选，只提示不改数据
              if (ev.virtual || ev.writable === false) {
                toast(T('该来源不支持直接勾选', 'This source cannot be checked directly'));
                return;
              }
              void toggleTask(ev.id);
            } catch (err) {
              report(err);
            }
          };
          mark.addEventListener('click', function (e) { toggleMark(e); });
          mark.addEventListener('keydown', function (e) {
            try {
              if (!e) return;
              var k = String(e.key || '');
              if (k === 'Enter' || k === ' ' || k === 'Spacebar') toggleMark(e);
            } catch (err) {
              report(err);
            }
          });
        }

        // 标题：点击 / Enter 跳转到源笔记对应行
        var tt = row.querySelector('.mc-tn-splittitle');
        if (tt) {
          tt.classList.add('mc-tn-splittitle-btn');
          tt.tabIndex = 0;
          tt.title = T('点击跳转到源笔记对应行', 'Click to open source line');
          var jumpTitle = function (e) {
            try {
              if (e && e.stopPropagation) e.stopPropagation();
              if (e && e.preventDefault) e.preventDefault();
              if (!ev) return;
              void openEvent(ev);
            } catch (err) {
              report(err);
            }
          };
          tt.addEventListener('click', function (e) { jumpTitle(e); });
          tt.addEventListener('keydown', function (e) {
            try {
              if (!e) return;
              if (String(e.key || '') === 'Enter') jumpTitle(e);
            } catch (err) {
              report(err);
            }
          });
        }
      } catch (err) {
        report(err);
      }
      return row;
    };
    tnSplitRow.__mcTnSplitInteract542 = true;
  }

  // ---- D2：双栏 splitstate 口径统一（赋值包装 tnSplitRender；幂等标记 __mcTnSplitState542） ----
  if (!tnSplitRender.__mcTnSplitState542) {
    var __tnSplitRenderBase542 = tnSplitRender;
    tnSplitRender = function (host) {
      var ret = __tnSplitRenderBase542(host);
      try {
        if (!host || !host.querySelectorAll) return ret;
        var states = host.querySelectorAll('.mc-tn-splitstate');
        for (var i = 0; i < states.length; i++) {
          var stEl = states[i];
          // 找到所属栏（优先 closest，旧环境退化为向上遍历 data-pane）
          var pane = stEl.closest ? stEl.closest('.mc-tn-pane[data-pane]') : null;
          if (!pane) {
            var n = stEl.parentNode;
            while (n && n.nodeType === 1) {
              if (n.getAttribute && n.getAttribute('data-pane')) { pane = n; break; }
              n = n.parentNode;
            }
          }
          if (!pane || !pane.getAttribute) continue;
          var side = String(pane.getAttribute('data-pane') || '');
          var num = 0;
          if (side === 'left') {
            // 左栏：按实际渲染的行数计
            num = pane.querySelectorAll('.mc-tn-splitrow').length;
            stEl.textContent = String(num) + T(' 项', ' results');
            stEl.classList.add('is-compact');
            stEl.title = T('筛选 / 搜索后的结果数', 'Results after filter / search');
          } else if (side === 'right') {
            // 右栏：优先取原文本中的数字（当前周任务数），取不到再数实际任务块
            var m = /(\d+)/.exec(String(stEl.textContent || ''));
            if (m) num = parseInt(m[1], 10) || 0;
            else num = pane.querySelectorAll('.mc-tn-splitblk').length;
            stEl.textContent = String(num) + T(' 项', ' results');
            stEl.classList.add('is-compact');
          }
        }
      } catch (err) {
        report(err);
      }
      return ret;
    };
    tnSplitRender.__mcTnSplitState542 = true;
  }

  // ---- E：看板首卡拖放锁列头（window 捕获阶段；幂等标记 window.__mcTnHeadLock542） ----
  function tnHeadDragLock542() {
    try {
      if (typeof window === 'undefined' || typeof document === 'undefined') return;
      if (window.__mcTnHeadLock542) return;
      window.__mcTnHeadLock542 = true;

      // 1) pointerdown：仅当按在卡片上（自绘拖拽可能开始）才锁列头，正常列头拖动不受影响
      window.addEventListener('pointerdown', function (e) {
        try {
          if (!e) return;
          if (e.button && e.button !== 0) return;
          var t = e.target;
          if (!t || !t.closest) return;
          if (!t.closest('.mc-bd-card')) return;
          var heads = document.querySelectorAll('.mc-bd-col-head');
          for (var i = 0; i < heads.length; i++) {
            var head = heads[i];
            // 仅第一次记录原始 draggable，避免重复 pointerdown 把 false 记成原值
            if (head.__mcOrigDraggable542 === undefined) head.__mcOrigDraggable542 = head.draggable;
            head.draggable = false;
            if (head.classList) head.classList.add('is-draglock');
          }
        } catch (err) {
          report(err);
        }
      }, true);

      // 2) pointerup / pointercancel：恢复列头 draggable 并移除 is-draglock（ghost 与 is-over 由已有监听清理）
      var unlockHeads = function () {
        try {
          var locked = document.querySelectorAll('.mc-bd-col-head.is-draglock');
          for (var i = 0; i < locked.length; i++) {
            var head = locked[i];
            head.draggable = head.__mcOrigDraggable542 !== undefined ? head.__mcOrigDraggable542 : true;
            if (head.classList) head.classList.remove('is-draglock');
          }
        } catch (err) {
          report(err);
        }
      };
      window.addEventListener('pointerup', function () { unlockHeads(); }, true);
      window.addEventListener('pointercancel', function () { unlockHeads(); }, true);

      // 3) dragstart：自绘会话（tnPointerDrag.self）中列头试图发起原生 DnD 时直接拦截；其余放行
      window.addEventListener('dragstart', function (e) {
        try {
          if (!e) return;
          var d = tnPointerDrag;
          if (!d || !d.self) return;
          var t = e.target;
          if (!t || !t.closest) return;
          if (!t.closest('.mc-bd-col-head')) return;
          if (e.preventDefault) e.preventDefault();
          if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        } catch (err) {
          report(err);
        }
      }, true);
    } catch (err) {
      report(err);
    }
  }
  tnHeadDragLock542();

  // ---- today 模式计数去重补丁：renderWorkbench 赋值包装（幂等标记 __mcWbTodayDedup542） ----
  if (!renderWorkbench.__mcWbTodayDedup542) {
    var __tnWbRenderBase542d = renderWorkbench;
    renderWorkbench = function (host) {
      try { __tnWbRenderBase542d(host); } catch (e) { report(e); }
      try {
        if (!host || !host.querySelector) return;
        if ((panelState.wbFilter || 'all') !== 'today') return;
        var g = wbEvents();
        if (!g || !g.counts) return;

        // 逾期 id 集合
        var overdueIds = {};
        var od = g.overdue || [];
        for (var i = 0; i < od.length; i++) {
          if (od[i] && od[i].id != null) overdueIds[String(od[i].id)] = true;
        }

        // 移除「今天」组里的顺延逾期行，并把组计数改为剩余行数
        var body = host.querySelector('.mc-wb-body');
        if (body) {
          var todayTitle = T('今天', 'Today');
          var groups = body.querySelectorAll('.mc-wb-group');
          for (var gi = 0; gi < groups.length; gi++) {
            var grp = groups[gi];
            var titleNode = grp.querySelector ? grp.querySelector('.mc-wb-group-title') : null;
            var titleTxt = titleNode ? String(titleNode.textContent || '') : '';
            if (titleTxt.indexOf(todayTitle) < 0) continue;
            var rows = grp.querySelectorAll('.mc-wb-row[data-event-id]');
            for (var ri = 0; ri < rows.length; ri++) {
              var rid = String(rows[ri].getAttribute('data-event-id') || '');
              if (rid && overdueIds[rid] && rows[ri].parentNode) rows[ri].parentNode.removeChild(rows[ri]);
            }
            var cnt = grp.querySelector ? grp.querySelector('.mc-wb-group-count') : null;
            if (cnt) cnt.textContent = String(grp.querySelectorAll('.mc-wb-row').length);
          }
        }

        // 同步四个计数：全部 / 今天 / 逾期 / 未排期
        var counters = host.querySelectorAll('.mc-wb-counter');
        var vals = [g.counts.all, g.counts.today, g.counts.overdue, g.counts.unplanned];
        for (var ci = 0; ci < counters.length && ci < vals.length; ci++) {
          var num = counters[ci].querySelector ? counters[ci].querySelector('.mc-wb-counter-num') : null;
          if (num) num.textContent = String(vals[ci] == null ? 0 : vals[ci]);
        }
      } catch (e) {
        report(e);
      }
    };
    renderWorkbench.__mcWbTodayDedup542 = true;
  }

  // 5.4.3 第 15 层：对齐 Morz 原生任务语法识别（仅追加；全部赋值包装 / 覆盖，幂等）
  //   1) parseLine 赋值包装（__mcParseLine543）：识别 SCHEDULED / START / DEADLINE 的 <...> 与裸日期、
  //      priority:: X / priority: X / [priority:: X] / (priority:: X)，剥离 REMINDER 与孤立 key，
  //      按 parserSettings.dateField 选主日期，绝不修改 ev.raw（写回依赖原文）。
  //   2) applyHostTaskState 赋值包装（__mcApplyHostState543）：把 TaskEntry.state 映射为
  //      doing / cancelled / todo / done；doing 必须覆盖「行内自带勾选框时以文本为准」的早退，
  //      因为 Morz 的 doing 在源码里仍是 - [ ]，只有 TaskEntry.state 能区分。
  //   3) loadMetaTasks 覆盖（__mcLoadMetaTasks543）：保持 0.4.0 原有双通道，回填宿主结构化字段
  //      scheduled / deadline / priority / indent / state / checked。

  // 原生日期 key → 插件既有 dateField 口径（DEADLINE 即 📅 due）
  function __mcNativeKey543(k) {
    var v = String(k || '').toLowerCase();
    if (v === 'scheduled') return 'scheduled';
    if (v === 'start') return 'start';
    if (v === 'deadline' || v === 'due') return 'due';
    return '';
  }

  // 行内优先级：只认 A/B/C、高/中/低、high/medium/low、1/2/3（允许 # 前缀，忽略大小写）
  function __mcInlinePriority543(v) {
    var x = String(v === undefined || v === null ? '' : v).replace(/^#+/, '').trim().toLowerCase();
    if (x === 'a' || x === '高' || x === 'high' || x === '1') return 'high';
    if (x === 'b' || x === '中' || x === 'medium' || x === '2') return 'medium';
    if (x === 'c' || x === '低' || x === 'low' || x === '3') return 'low';
    return '';
  }

  // 宿主 TaskEntry.priority：在行内口径基础上加 p1/p2/p3，其他非空字符串保留小写原值
  function __mcHostPriority543(v) {
    var x = String(v === undefined || v === null ? '' : v).replace(/^#+/, '').trim().toLowerCase();
    if (!x) return '';
    if (x === 'p1') return 'high';
    if (x === 'p2') return 'medium';
    if (x === 'p3') return 'low';
    return __mcInlinePriority543(x) || x;
  }

  // 主日期变化后：把已有的时间块平移到新日期；原本没有时间块则保持全天（绝不制造时间块）
  function __mcRebaseTime543(ev, newDate) {
    try {
      if (!ev) return;
      if (!ev.start || typeof ev.start.getTime !== 'function' || isNaN(ev.start.getTime())) {
        ev.start = null;
        ev.end = null;
        ev.allDay = true;
        return;
      }
      var nd = fromKey(newDate);
      if (!nd || isNaN(nd.getTime())) return;
      var dur = (ev.end && typeof ev.end.getTime === 'function') ? ev.end.getTime() - ev.start.getTime() : 0;
      if (!(dur > 0)) dur = ((settings && settings.defaultDuration) || 30) * 60000;
      var ns = new Date(nd.getFullYear(), nd.getMonth(), nd.getDate(), ev.start.getHours(), ev.start.getMinutes(), 0, 0);
      ev.start = ns;
      ev.end = new Date(ns.getTime() + dur);
    } catch (e) { report(e); }
  }

  // ---- 1) parseLine 赋值包装（幂等标记 __mcParseLine543） ----
  if (!parseLine.__mcParseLine543) {
    var __mcParseLineBase543 = parseLine;
    parseLine = function (raw, fallbackKey, path, lineNo, fromDaily) {
      var ev = __mcParseLineBase543(raw, fallbackKey, path, lineNo, fromDaily);
      if (!ev) return null;
      try {
        var s = String(ev.title || '');
        var origTitle = s;
        var found = {};

        // ① 尖括号形式：SCHEDULED: <YYYY-MM-DD 周X> / START: <...> / DEADLINE: <...>
        s = s.replace(/\b(SCHEDULED|START|DEADLINE)\s*:\s*<([^>]+)>/gi, function (full, k, v) {
          var f = __mcNativeKey543(k);
          if (f && !found[f]) found[f] = { value: String(v || '').trim(), token: full };
          return ' ';
        });
        // ② 裸日期形式：SCHEDULED: YYYY-MM-DD（可选携带的时分 / 周X 一律忽略，不制造时间块）
        s = s.replace(/\b(SCHEDULED|START|DEADLINE)\s*:\s*(\d{4}-\d{2}-\d{2})(?:[T ]\d{1,2}:\d{2}(?::\d{2})?)?(?:\s*[（(]?周[一二三四五六日天][）)]?)?/gi, function (full, k, v) {
          var f = __mcNativeKey543(k);
          if (f && !found[f]) found[f] = { value: v, token: full };
          return ' ';
        });

        // 主日期：按 parserSettings.dateField 选字段（同名字段 > scheduled > deadline > start）
        var df = (parserSettings && parserSettings.dateField) || 'scheduled';
        if (df === 'deadline') df = 'due';
        var order = df === 'due' ? ['due', 'scheduled', 'start']
          : df === 'start' ? ['start', 'scheduled', 'due']
          : ['scheduled', 'due', 'start'];
        for (var oi = 0; oi < order.length; oi++) {
          var fk = order[oi];
          if (!found[fk]) continue;
          var dv = normalizeDateValue(found[fk].value);
          if (!dv) continue;
          var prevDate = ev.date || null;
          ev.date = dv.date;
          ev.explicitDate = true;
          ev.dateField = fk;
          // 原 parseLine 已给出 dateToken（emoji / 既有 inline）则保留，不覆盖
          if (!ev.dateToken) {
            ev.dateToken = found[fk].token;
            ev.dateTokenKind = 'inline';
          }
          if (prevDate !== dv.date) __mcRebaseTime543(ev, dv.date);
          break;
        }

        // 优先级：行内 Dataview / 括号 / 裸 key 三种形态；仅当 ev.priority 为空时写入
        var prioHit = '';
        s = s.replace(/\[\s*priority\s*::?\s*#?\s*([^\]\s]+)\s*\]/gi, function (full, v) {
          var mp = __mcInlinePriority543(v);
          if (mp && !prioHit) prioHit = mp;
          return ' ';
        });
        s = s.replace(/\(\s*priority\s*::?\s*#?\s*([^)\s]+)\s*\)/gi, function (full, v) {
          var mp = __mcInlinePriority543(v);
          if (mp && !prioHit) prioHit = mp;
          return ' ';
        });
        s = s.replace(/(^|[^A-Za-z0-9_])priority\s*::?\s*#?\s*(high|medium|low|[abc]|[123]|高|中|低)(?![A-Za-z0-9])/gi, function (full, pre, v) {
          var mp = __mcInlinePriority543(v);
          if (mp && !prioHit) prioHit = mp;
          return pre;
        });
        // 基础 parseLine 会先把 [priority:: A] 连同括号从 title 剥掉，这里只读回原文补齐（绝不改 ev.raw）
        if (!prioHit && ev.raw) {
          var rawTxt = String(ev.raw);
          var rp = rawTxt.match(/\[\s*priority\s*::?\s*#?\s*([^\]\s]+)\s*\]/i)
            || rawTxt.match(/\(\s*priority\s*::?\s*#?\s*([^)\s]+)\s*\)/i)
            || rawTxt.match(/(?:^|[^A-Za-z0-9_])priority\s*::?\s*#?\s*(high|medium|low|[abc]|[123]|高|中|低)(?![A-Za-z0-9])/i);
          if (rp) prioHit = __mcInlinePriority543(rp[1]);
        }
        if (!ev.priority && prioHit) ev.priority = prioHit;

        // 剥离 REMINDER 与残留的孤立元数据 key（要求带冒号，避免误伤正文里的普通英文单词）
        s = s.replace(/\bREMINDER\s*:\s*<[^>]*>/gi, ' ');
        s = s.replace(/\bREMINDER\s*:\s*\d{4}-\d{2}-\d{2}(?:[T ]\d{1,2}:\d{2}(?::\d{2})?)?/gi, ' ');
        s = s.replace(/\bREMINDER\s*:/gi, ' ');
        s = s.replace(/\b(?:SCHEDULED|DEADLINE|START)\s*:/gi, ' ');

        // title 折叠空白；若被剥空则回落原 title，再回落未命名兜底
        s = s.replace(/\s+/g, ' ').trim();
        ev.title = s || origTitle.trim() || T('未命名日程', 'Untitled event');
      } catch (e) {
        report(e);
      }
      return ev;
    };
    parseLine.__mcParseLine543 = true;
  }

  // ---- 2) applyHostTaskState 赋值包装（幂等标记 __mcApplyHostState543） ----
  if (!applyHostTaskState.__mcApplyHostState543) {
    var __mcApplyHostStateBase543 = applyHostTaskState;
    applyHostTaskState = function (ev, t) {
      try {
        __mcApplyHostStateBase543(ev, t);
        if (!ev || !t) return;
        var st = t.state !== undefined && t.state !== null ? String(t.state).trim() : '';
        // doing 覆盖原函数「行内自带勾选框时以文本为准」的早退：Morz 源码里 doing 仍是 - [ ]
        if (st === 'doing') { ev.isTask = true; ev.statusRaw = '/'; ev.status = 'doing'; }
        else if (st === 'cancelled') { ev.isTask = true; ev.statusRaw = '-'; ev.status = 'cancelled'; }
        else if (st === 'open' || st === 'todo') { ev.isTask = true; ev.statusRaw = ' '; ev.status = 'todo'; }
        else if (st === 'done' || st === 'x' || st === 'X') { ev.isTask = true; ev.statusRaw = 'x'; ev.status = 'done'; }
      } catch (e) {
        report(e);
      }
    };
    applyHostTaskState.__mcApplyHostState543 = true;
  }

  // ---- 3) 宿主结构化字段回填（仅当字段有值，且尊重源码行已解析出的显式结果） ----
  function __mcApplyHostFields543(ev, t) {
    try {
      if (!ev || !t) return;
      // 日期：scheduled / deadline（dateField 为 due 时 deadline 优先，否则 scheduled 优先；另一个不作覆盖）
      if (!ev.date || !ev.explicitDate) {
        var df = (parserSettings && parserSettings.dateField) || 'scheduled';
        if (df === 'deadline') df = 'due';
        var cands = df === 'due'
          ? [['due', t.deadline], ['scheduled', t.scheduled]]
          : [['scheduled', t.scheduled], ['due', t.deadline]];
        for (var i = 0; i < cands.length; i++) {
          var hv = cands[i][1];
          if (hv === undefined || hv === null || String(hv).trim() === '') continue;
          var dv = normalizeDateValue(hv);
          if (!dv) continue;
          var prevDate = ev.date || null;
          ev.date = dv.date;
          ev.explicitDate = true;
          ev.dateField = cands[i][0];
          // 结构化字段来自宿主索引，源行没有可替换 token：置空避免写回时误替换；dv.minutes 忽略
          ev.dateToken = null;
          ev.dateTokenKind = 'host';
          if (prevDate !== dv.date) __mcRebaseTime543(ev, dv.date);
          break;
        }
      }
      // 优先级：仅当源码行没解析出优先级
      if (!ev.priority && t.priority !== undefined && t.priority !== null && String(t.priority).trim() !== '') {
        var mp = __mcHostPriority543(t.priority);
        if (mp) ev.priority = mp;
      }
      // 缩进：供子任务层级使用；不改 origin / lineBase
      if (typeof t.indent === 'number' && t.indent >= 0) ev.indent = t.indent;
      // checked 兜底：仅在 t.state 为空且源码行无勾选框时补充（原函数已覆盖，防止覆盖实现后遗漏）
      var st = (t.state !== undefined && t.state !== null) ? String(t.state).trim() : '';
      if (!st && typeof t.checked === 'boolean' && !/^\s*(?:[-*+]\s+)?\[[^\]]\]/.test(ev.raw || '')) {
        ev.isTask = true;
        ev.statusRaw = t.checked ? 'x' : ' ';
        ev.status = t.checked ? 'done' : 'todo';
      }
    } catch (e) {
      report(e);
    }
  }

  // ---- 3) loadMetaTasks 覆盖（async 赋值，不调用原实现但保持原语义；幂等标记 __mcLoadMetaTasks543） ----
  if (!loadMetaTasks.__mcLoadMetaTasks543) {
    loadMetaTasks = async function (seen) {
      var out = [];
      try {
        if (!ctxRef || !ctxRef.meta || !ctxRef.meta.tasks) return out;
        var tasks = await ctxRef.meta.tasks({});
        var list = tasks || [];
        for (var i = 0; i < list.length; i++) {
          try {
            var t = list[i];
            if (!t) continue;
            var path = t.path || (t.file && t.file.path) || null;
            var line = (t.line !== undefined && t.line !== null && t.line !== '') ? t.line : ((t.lineNumber !== undefined && t.lineNumber !== null && t.lineNumber !== '') ? t.lineNumber : null);
            var raw = t.text || t.title || '';
            // 此时 parseLine 已含第 1 层原生语法剥离
            var ev = parseLine(raw, null, path, line, false);
            if (!ev) continue;
            // 此时 applyHostTaskState 已含 doing 映射
            applyHostTaskState(ev, t);
            __mcApplyHostFields543(ev, t);
            var key = path + ':' + line;
            if (seen && typeof seen.has === 'function' && typeof seen.add === 'function') {
              if (seen.has(key)) continue;
              seen.add(key);
            }
            // 0.4.0 原有双通道：有日期进返回值（store.base），无日期进 store.backlog；origin 身份不变
            if (ev.date) out.push(ev); else store.backlog.push(ev);
          } catch (e) {
            report(e);
          }
        }
      } catch (e) {
        report(e);
      }
      return out;
    };
    loadMetaTasks.__mcLoadMetaTasks543 = true;
  }

  // 5.4.3 第 16 层：B 工作台分组标题 12px 对齐 + C 双列按钮在 board/gantt 自动切到 list 并开双栏（仅追加，不修改既有规则）
  //   C 设计：
  //   1) tnSplitToggle543()：board/gantt 下点 ◧ 直接落到 list 并开启双栏，消除「按钮亮起但无双栏」；
  //      其余视图（month / list / agenda / day / 3day / week）保持原翻转行为。
  //   2) tnSplitAuto543()（幂等标记 __mcTnSplitAuto543）：
  //      a) window 捕获 click 代理 .mc-tn-splitbtn：先 preventDefault + stopImmediatePropagation 再调
  //         tnSplitToggle543()，覆盖按钮自身已绑定的旧闭包，无需改动按钮创建代码；
  //      b) window 捕获 click 命中 .mc-bd-switch 且即将进入看板时仅重置 viewState.split = false，不阻断原切换；
  //      c) window 捕获 change 命中 .mc-view-select 切到 board/gantt 时仅重置 viewState.split = false，不阻断原 change。
  //   3) drawCalendar 赋值包装（幂等标记 __mcDrawCalendarSplit543）：tnSplitKeyFix / tnSplitKeyFix2 的
  //      Shift+S、Alt+S 先翻转 viewState.split 再调 drawCalendar 后 stopImmediatePropagation，
  //      本包装在重绘入口把「split 为真且处于 board/gantt」自动落到 list 并同步下拉，一次重绘完成双栏；
  //      若 split 由真翻假则不干预（保持单列，即取消 board/gantt 下的假态）。
  //      本层位于所有已有 drawCalendar 包装之后，对之后所有调用生效。

  // 1) 双列切换统一入口
  function tnSplitToggle543() {
    try {
      var unsupported = (calState.view === 'board' || calState.view === 'gantt');
      if (unsupported) {
        calState.view = 'list';
        viewState.split = true;
        if (typeof syncViewSelect === 'function') syncViewSelect();
        if (boardState && typeof boardState === 'object') boardState.returnView = 'list';
      } else {
        viewState.split = !viewState.split;
      }
      drawCalendar();
    } catch (e) {
      report(e);
    }
  }

  // 2) window 捕获阶段事件代理（只注册一次）
  function tnSplitAuto543() {
    try {
      if (typeof window === 'undefined' || typeof document === 'undefined') return;
      if (window.__mcTnSplitAuto543) return;
      window.__mcTnSplitAuto543 = true;

      // a) ◧ 双列按钮：window 捕获早于按钮自身监听，stopImmediatePropagation 覆盖旧闭包
      window.addEventListener('click', function (e) {
        try {
          if (!e || !e.target || !e.target.closest) return;
          if (!e.target.closest('.mc-tn-splitbtn')) return;
          if (e.preventDefault) e.preventDefault();
          if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
          else if (e.stopPropagation) e.stopPropagation();
          tnSplitToggle543();
        } catch (err) {
          report(err);
        }
      }, true);

      // b) 看板入口按钮：即将进入看板时清掉 split，不阻断原切换
      window.addEventListener('click', function (e) {
        try {
          if (!e || !e.target || !e.target.closest) return;
          if (!e.target.closest('.mc-bd-switch')) return;
          if (calState.view !== 'board') viewState.split = false;
        } catch (err) {
          report(err);
        }
      }, true);

      // c) 视图下拉：切到 board / gantt 前清掉 split，不阻断原 change
      window.addEventListener('change', function (e) {
        try {
          var t = e && e.target;
          if (!t || !t.closest || !t.closest('.mc-view-select')) return;
          var v = String(t.value || '');
          if (v === 'board' || v === 'gantt') viewState.split = false;
        } catch (err) {
          report(err);
        }
      }, true);
    } catch (e) {
      report(e);
    }
  }

  tnSplitAuto543();

  // 3) drawCalendar 赋值包装（幂等标记 __mcDrawCalendarSplit543）
  if (!drawCalendar.__mcDrawCalendarSplit543) {
    var __mcDrawCalendarBase543 = drawCalendar;
    drawCalendar = function () {
      try {
        if (viewState.split === true && (calState.view === 'board' || calState.view === 'gantt')) {
          calState.view = 'list';
          if (typeof syncViewSelect === 'function') syncViewSelect();
        }
      } catch (e) { report(e); }
      return __mcDrawCalendarBase543.apply(this, arguments);
    };
    drawCalendar.__mcDrawCalendarSplit543 = true;
  }

  // 5.4.3 第 17 层：宿主 state 优先于 checked 的进行中状态补丁（仅追加，不修改既有规则）
  //   背景：0.4.0 的 applyHostTaskState 先按 checked 写 ch，而 Morz TaskEntry 对 doing 任务仍给
  //   checked:false + state:"doing"（宿主测试桩对 - [/] 给 checked:false + state:"/"），ch 被短路为 ' '，
  //   status 变成 todo，导致「进行中」任务全部落到「待办」列。本层在既有包装之后按宿主 state 覆写
  //   isTask / statusRaw / status，与内部约定一致（boardColumnValue 把 '/' 映射为 'doing'，
  //   boardStatusChar('doing') 写回 '/'）。
  var __mcApplyHostStateBase543p = applyHostTaskState;
  applyHostTaskState = function (ev, t) {
    try {
      __mcApplyHostStateBase543p(ev, t);
      if (!ev || !t) return;
      var st = (t.state !== undefined && t.state !== null) ? String(t.state).trim() : '';
      if (st === '/' || st === 'doing') { ev.isTask = true; ev.statusRaw = '/'; ev.status = 'doing'; }
      else if (st === 'cancelled') { ev.isTask = true; ev.statusRaw = '-'; ev.status = 'cancelled'; }
      else if (st === 'done' || st === 'x' || st === 'X') { ev.isTask = true; ev.statusRaw = 'x'; ev.status = 'done'; }
      else if (st === 'open' || st === 'todo' || st === ' ') { ev.isTask = true; ev.statusRaw = ' '; ev.status = 'todo'; }
    } catch (e) { report(e); }
  };
  applyHostTaskState.__mcStatePriority543 = true;

  // ---------------------------------------------------------------------------
  // 5.5.0 第 18 层：手柄唯一 Pointer 拖放状态机（仅追加，不修改既有行）
  //   1) window 捕获 dragstart：命中卡片即阻断原生 DnD，列头放行（保留 tnHeadDragLock542）
  //   2) boardCard 赋值包装：draggable=false + webkitUserDrag=none + 唯一手柄（data-grip="1"）
  //   3) 会话只由 .mc-bd-grip 的 pointerdown 发起（window 捕获），主动清空旧 tnPointerDrag
  //   4) pointermove 位移平方 >= 9 才激活；rAF 每帧更新幽灵坐标；elementFromPoint 命中列
  //   5) pointerup 以 g.col / elementFromPoint 命中列调 boardDrop；最后 __mcGrip = null
  //   6) pointercancel / lostpointercapture 只清理状态，不写回
  //   7) window.__mcGripLog 观测探针：仅 window.__mcDndProbe 为真时记录，最多 60 条
  // ---------------------------------------------------------------------------
  function tnGripLog550(type, x, y, col, active) {
    try {
      if (typeof window === 'undefined') return;
      if (!window.__mcDndProbe) return;
      var log = window.__mcGripLog;
      if (Object.prototype.toString.call(log) !== '[object Array]') { log = []; window.__mcGripLog = log; }
      log.push({
        t: Date.now(),
        type: String(type || ''),
        x: typeof x === 'number' ? Math.round(x) : 0,
        y: typeof y === 'number' ? Math.round(y) : 0,
        col: String(col || ''),
        active: !!active
      });
      while (log.length > 60) log.shift();
    } catch (e) { report(e); }
  }

  function tnGripColAt550(x, y) {
    try {
      if (typeof document === 'undefined' || typeof document.elementFromPoint !== 'function') return null;
      var under = document.elementFromPoint(x, y);
      return under && under.closest ? under.closest('.mc-bd-col') : null;
    } catch (e) { report(e); return null; }
  }

  function tnGripColId550(colEl) {
    try {
      return colEl && colEl.getAttribute ? String(colEl.getAttribute('data-col-id') || '') : '';
    } catch (e) { report(e); return ''; }
  }

  // 清理会话：幽灵 / 列高亮 / 拖拽类 / 指针捕获（不写回）
  function tnGripCleanup550(g) {
    try {
      if (!g || g.closing) return;
      g.closing = true;
      try { if (g.raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(g.raf); } catch (e) { report(e); }
      g.raf = 0;
      try { if (g.ghost && g.ghost.parentNode) g.ghost.parentNode.removeChild(g.ghost); } catch (e) { report(e); }
      g.ghost = null;
      try {
        var over = document.querySelectorAll('.mc-bd-col.is-over');
        for (var i = 0; i < over.length; i++) over[i].classList.remove('is-over');
      } catch (e) { report(e); }
      try { if (g.card && g.card.classList) g.card.classList.remove('is-dragging'); } catch (e) { report(e); }
      try { if (document.body && document.body.classList) document.body.classList.remove('mc-tn-grip-dragging'); } catch (e) { report(e); }
      try {
        // 捕获可能从未成功（setPointerCapture 失败已静默降级），释放失败同样静默忽略
        if (g.grip && g.grip.releasePointerCapture && g.pointerId !== undefined && g.pointerId !== null) {
          if (!g.grip.hasPointerCapture || g.grip.hasPointerCapture(g.pointerId)) g.grip.releasePointerCapture(g.pointerId);
        }
      } catch (_) { /* 静默降级 */ }
    } catch (e) { report(e); }
  }

  function tnGripDrag550() {
    try {
      if (typeof window === 'undefined' || typeof document === 'undefined') return;
      if (window.__mcTnGripDrag550) return;
      window.__mcTnGripDrag550 = true;
      if (Object.prototype.toString.call(window.__mcGripLog) !== '[object Array]') window.__mcGripLog = [];

      // 1) dragstart（window 捕获）：命中 .mc-bd-card 且非 .mc-bd-col-head 一律阻断
      window.addEventListener('dragstart', function (e) {
        try {
          if (!e) return;
          var t = e.target;
          if (!t || !t.closest) return;
          if (t.closest('.mc-bd-col-head')) return; // 列头放行（保留 tnHeadDragLock542）
          var card = t.closest('.mc-bd-card');
          if (!card) return;
          if (e.preventDefault) e.preventDefault();
          if (e.stopPropagation) e.stopPropagation();
          if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
          tnGripLog550('dragstart-blocked', e.clientX, e.clientY, '', false);
        } catch (err) { report(err); }
      }, true);

      // 2) pointerdown（window 捕获）：只认手柄，建立唯一会话
      window.addEventListener('pointerdown', function (e) {
        try {
          if (!e) return;
          if (e.button && e.button !== 0) return; // 仅左键
          var t = e.target;
          var grip = t && t.closest ? t.closest('.mc-bd-grip') : null;
          if (!grip) return;
          var card = grip.closest('.mc-bd-card');
          if (!card) return;
          if (card.classList && card.classList.contains('is-readonly')) return;
          var id = String(card.getAttribute('data-event-id') || '');
          if (!id) return;
          var ev = null;
          try { ev = findEvent(id); } catch (errFind) { report(errFind); }
          if (!ev || ev.virtual || ev.writable === false) return; // 只读卡不可拖
          // 先于旧 tnPointerDragInit / tnDndPointerDownFix 生效：阻断传播并主动清空旧会话
          if (e.preventDefault) e.preventDefault();
          if (e.stopPropagation) e.stopPropagation();
          if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
          try { tnPointerDrag = tnPointerDragEmpty(); } catch (errClr) { report(errClr); }
          try { if (window.__mcGrip) tnGripCleanup550(window.__mcGrip); } catch (errOld) { report(errOld); }
          window.__mcGrip = {
            id: id, pointerId: e.pointerId, x: e.clientX, y: e.clientY,
            active: false, ghost: null, col: null, grip: grip, card: card,
            px: e.clientX, py: e.clientY, raf: 0, closing: false
          };
          try {
            if (grip.setPointerCapture && e.pointerId !== undefined && e.pointerId !== null) grip.setPointerCapture(e.pointerId);
          } catch (_) { /* 捕获失败静默降级：仍靠 window 捕获阶段收 move / up */ }
          tnGripLog550('pointerdown', e.clientX, e.clientY, '', false);
        } catch (err) { report(err); }
      }, true);

      // 3) pointermove（window 捕获）：位移平方 >= 9 才激活；每帧更新幽灵；命中列高亮
      window.addEventListener('pointermove', function (e) {
        try {
          if (!e) return;
          var g = window.__mcGrip;
          if (!g) return;
          if (e.pointerId !== g.pointerId) return;
          g.px = e.clientX;
          g.py = e.clientY;
          if (!g.active) {
            var dx = e.clientX - g.x;
            var dy = e.clientY - g.y;
            if (dx * dx + dy * dy < 9) return;
            g.active = true;
            guardClicks(400);
            try { if (g.card && g.card.classList) g.card.classList.add('is-dragging'); } catch (errC1) { report(errC1); }
            try { if (document.body && document.body.classList) document.body.classList.add('mc-tn-grip-dragging'); } catch (errC2) { report(errC2); }
            var text = '';
            try {
              var tx = g.card && g.card.querySelector ? g.card.querySelector('.mc-bd-text') : null;
              text = String((tx && tx.textContent) || '').slice(0, 30);
            } catch (errT) { report(errT); }
            if (!text) text = T('移动卡片', 'Move card');
            var ghost = el('div', 'mc-tn-dragghost', text);
            ghost.style.position = 'fixed';
            ghost.style.pointerEvents = 'none';
            ghost.style.zIndex = '2147483000';
            ghost.style.left = (e.clientX + 12) + 'px';
            ghost.style.top = (e.clientY + 12) + 'px';
            if (document.body) document.body.append(ghost);
            g.ghost = ghost;
            tnGripLog550('activate', e.clientX, e.clientY, '', true);
          }
          // 每帧更新幽灵坐标（rAF 合并高频 pointermove）
          if (!g.raf && g.ghost) {
            if (typeof requestAnimationFrame === 'function') {
              g.raf = requestAnimationFrame(function () {
                try {
                  g.raf = 0;
                  var gg = window.__mcGrip;
                  if (!gg || gg !== g || !gg.ghost) return;
                  gg.ghost.style.left = (gg.px + 12) + 'px';
                  gg.ghost.style.top = (gg.py + 12) + 'px';
                } catch (errR) { report(errR); }
              });
            } else {
              g.ghost.style.left = (e.clientX + 12) + 'px';
              g.ghost.style.top = (e.clientY + 12) + 'px';
            }
          }
          // 命中列：更新高亮并写 g.col
          var colEl = tnGripColAt550(e.clientX, e.clientY);
          try {
            var over = document.querySelectorAll('.mc-bd-col.is-over');
            for (var i = 0; i < over.length; i++) if (over[i] !== colEl) over[i].classList.remove('is-over');
            if (colEl && colEl.classList) colEl.classList.add('is-over');
          } catch (errO) { report(errO); }
          g.col = colEl || null;
          tnGripLog550('pointermove', e.clientX, e.clientY, tnGripColId550(colEl), g.active);
          try { e.preventDefault(); } catch (errP) { report(errP); }
        } catch (err) { report(err); }
      }, true);

      // 4) pointerup（window 捕获）：清理 + 命中列则 boardDrop 写回
      window.addEventListener('pointerup', function (e) {
        try {
          if (!e) return;
          var g = window.__mcGrip;
          if (!g) return;
          if (e.pointerId !== g.pointerId) return;
          var id = g.id;
          var active = !!g.active;
          var colEl = g.col || tnGripColAt550(e.clientX, e.clientY);
          tnGripLog550('pointerup', e.clientX, e.clientY, tnGripColId550(colEl), active);
          tnGripCleanup550(g);
          if (active) guardClicks(400); // 防止松手补发的 click 打开笔记 / 误触勾选
          window.__mcGrip = null;
          if (e.preventDefault) e.preventDefault();
          if (e.stopPropagation) e.stopPropagation();
          if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
          if (!active || !colEl) return;
          var cid = tnGripColId550(colEl);
          if (!cid) return;
          var col = null;
          var list = boardColumns(boardActive(), boardEvents());
          for (var i = 0; i < list.length; i++) {
            if (list[i] && list[i].id === cid) { col = list[i]; break; }
          }
          if (!col) return;
          tnGripLog550('drop', e.clientX, e.clientY, cid, true);
          void boardDrop(id, col);
        } catch (err) {
          try { tnGripCleanup550(window.__mcGrip); } catch (err2) { report(err2); }
          window.__mcGrip = null;
          report(err);
        }
      }, true);

      // 5) pointercancel / lostpointercapture：仅清理状态，不写回
      function tnGripAbort550(e, type) {
        try {
          if (!e) return;
          var g = window.__mcGrip;
          if (!g) return;
          if (e.pointerId !== g.pointerId) return;
          tnGripLog550(type, e.clientX, e.clientY, tnGripColId550(g.col), g.active);
          tnGripCleanup550(g);
          window.__mcGrip = null;
        } catch (err) { report(err); }
      }
      window.addEventListener('pointercancel', function (e) { tnGripAbort550(e, 'pointercancel'); }, true);
      window.addEventListener('lostpointercapture', function (e) { tnGripAbort550(e, 'lostpointercapture'); }, true);
    } catch (err) {
      report(err);
    }
  }

  // 6) boardCard 赋值包装（幂等标记 __mcTnGrip550）：关闭原生 draggable，确保唯一手柄
  if (!boardCard.__mcTnGrip550) {
    var __mcBoardCardBase550 = boardCard;
    boardCard = function (ev, col) {
      var card = __mcBoardCardBase550(ev, col);
      try {
        if (!card) return card;
        card.draggable = false;
        if (card.style) card.style.webkitUserDrag = 'none';
        // 只读卡不加手柄、不参与手柄拖放
        if (card.classList && card.classList.contains('is-readonly')) return card;
        if (ev && (ev.virtual || ev.writable === false)) return card;
        var head = card.querySelector ? card.querySelector('.mc-bd-card-head') : null;
        if (!head) return card;
        var grips = head.querySelectorAll ? head.querySelectorAll('.mc-bd-grip') : null;
        var grip = grips && grips.length ? grips[0] : null;
        // 唯一性：多余手柄移除
        if (grips && grips.length > 1) {
          for (var i = 1; i < grips.length; i++) {
            if (grips[i].parentNode) grips[i].parentNode.removeChild(grips[i]);
          }
        }
        if (!grip) {
          // 既有 541 包装已插入 '⠿' 文本；缺失时补建并保留同一文本作为无障碍回退
          grip = el('span', 'mc-bd-grip', '⠿');
          grip.setAttribute('aria-hidden', 'true');
        }
        grip.setAttribute('data-grip', '1');
        grip.title = T('按住手柄拖动到其他列改状态', 'Drag by this handle to another column');
        if (head.firstChild !== grip) {
          if (head.firstChild) head.insertBefore(grip, head.firstChild);
          else head.append(grip);
        }
      } catch (err) { report(err); }
      return card;
    };
    boardCard.__mcTnGrip550 = true;
  }

  // 注册 window 捕获阶段监听（内部用 window.__mcTnGripDrag550 保证只注册一次）
  tnGripDrag550();

  // ---------------------------------------------------------------------------
  // 5.5.0 第 19 层：右键状态 / 优先级 / 颜色写回加固（仅追加，不修改既有行）
  //   1) boardWriteLine 完全替代：vault.read 定位源行 -> vault.write 整文件写回（无 write 回落 writeLines）
  //   2) patchRaw 包装：原生任务行（无复选框）也能写入状态字符，仅 ev.isTask 为真时启用
  //   3) boardSetStatus / boardSetPriority / boardSetCardColor 包装：未抛错但源行未变时明确 toast
  //   4) boardCardMenu 包装：只读来源末尾追加锁定提示；可写时确保状态 / 优先级 / 颜色分区存在
  // ---------------------------------------------------------------------------
  if (!boardWriteLine.__mcBoardWrite550) {
    boardWriteLine = async function (ev, newLine) {
      try {
        if (!ev || !ev.path) { toast(T('未找到源行，无法写回', 'Source line not found')); return false; }
        var text = '';
        var readOk = false;
        try {
          if (ctxRef && ctxRef.vault && typeof ctxRef.vault.read === 'function') {
            var t0 = await ctxRef.vault.read(ev.path);
            if (typeof t0 === 'string') { text = t0; readOk = true; }
          }
        } catch (_) { readOk = false; }
        if (!readOk || !text) {
          // vault.read 失败或无内容时回落编辑器文本
          try {
            var t1 = await readTextOf(ev.path);
            if (typeof t1 === 'string' && t1) { text = t1; readOk = true; }
          } catch (errR) { report(errR); }
        }
        if (!readOk) { toast(T('未找到源行，无法写回', 'Source line not found')); return false; }
        var arr = String(text).split('\n');
        var idx = lineIndex0(ev);
        if (idx == null || idx < 0 || idx >= arr.length || !lineMatches(arr[idx], ev)) {
          idx = -1;
          for (var i = 0; i < arr.length; i++) {
            if (lineMatches(arr[i], ev)) { idx = i; break; }
          }
        }
        if (idx < 0) { toast(T('未找到源行，无法写回', 'Source line not found')); return false; }
        var line = String(newLine == null ? '' : newLine);
        arr[idx] = line;
        if (ctxRef && ctxRef.vault && typeof ctxRef.vault.write === 'function') {
          await ctxRef.vault.write(ev.path, arr.join('\n'));
        } else {
          await writeLines(ev.path, arr);
        }
        ev.raw = line;
        ev.line = idx + 1;
        ev.lineBase = 1;
        rememberPatch(ev, line, ev.start, ev.end, ev.timeToken, ev.date);
        invalidateDaily();
        await rebuild();
        return true;
      } catch (err) {
        try {
          toast(T('写回失败：', 'Write-back failed: ') + String((err && err.message) || err), 'error');
        } catch (_) { /* noop */ }
        report(err);
        return false;
      }
    };
    boardWriteLine.__mcBoardWrite550 = true;
  }

  if (!patchRaw.__mcPatchRaw550) {
    var __mcPatchRawBase550 = patchRaw;
    patchRaw = function (ev, changes, baseRaw) {
      var out = __mcPatchRawBase550(ev, changes, baseRaw);
      try {
        if (!changes || !changes.status) return out;
        var inRaw = String(baseRaw === undefined || baseRaw === null ? ((ev && ev.raw) || '') : baseRaw);
        // 结果与入参相同 = 原状态正则未命中；仅原生任务行（ev.isTask）补写，避免误改普通笔记行
        if (out !== inRaw) return out;
        if (!ev || !ev.isTask) return out;
        var m = /^(\s*(?:[-*+]\s+)?)(\[[^\]]\]\s+)?(.*)$/.exec(out);
        if (!m) return out;
        return m[1] + '[' + String(changes.status) + '] ' + m[3];
      } catch (err) {
        report(err);
        return out;
      }
    };
    patchRaw.__mcPatchRaw550 = true;
  }

  // 读取源文件中对应行的实时内容（写回前后对比用）；读不到返回空串
  async function tnSourceLine550(ev) {
    try {
      if (!ev || !ev.path) return '';
      var text = '';
      try {
        if (ctxRef && ctxRef.vault && typeof ctxRef.vault.read === 'function') {
          text = String(await ctxRef.vault.read(ev.path) || '');
        }
      } catch (_) { text = ''; }
      if (!text) {
        try { text = String(await readTextOf(ev.path) || ''); } catch (errR) { report(errR); }
      }
      var arr = text ? text.split('\n') : [];
      var idx = lineIndex0(ev);
      var picked = -1;
      if (idx != null && idx >= 0 && idx < arr.length && lineMatches(arr[idx], ev)) picked = idx;
      else {
        for (var i = 0; i < arr.length; i++) {
          if (lineMatches(arr[i], ev)) { picked = i; break; }
        }
      }
      return picked >= 0 ? String(arr[picked] || '') : '';
    } catch (err) {
      report(err);
      return '';
    }
  }

  if (!boardSetStatus.__mcSetStatus550) {
    var __mcSetStatusBase550 = boardSetStatus;
    boardSetStatus = async function (ev, st) {
      var before = '';
      var skipped = true;
      try {
        if (ev && !(ev.virtual || ev.writable === false) && BOARD_STATUSES.indexOf(st) >= 0) {
          before = await baseRawOf(ev);
          // 已是目标状态：原实现静默返回，不写盘也不算失败
          var sm = /^\s*(?:[-*+]\s+)?\[([^\]])\]/.exec(String(before || ''));
          if (sm && sm[1] === boardStatusChar(st)) skipped = true;
          else skipped = false;
        }
      } catch (err) { report(err); }
      var threw = false;
      try {
        var r = __mcSetStatusBase550(ev, st);
        if (r && typeof r.then === 'function') await r;
      } catch (err2) { threw = true; report(err2); }
      if (threw || skipped) return;
      try {
        var after = await tnSourceLine550(ev);
        if (before && after === String(before)) {
          toast(T('状态未写回：源行内容没有变化，请检查文件是否可写', 'Status not saved: the source line did not change; check whether the file is writable'), 'error');
        }
      } catch (err3) { report(err3); }
    };
    boardSetStatus.__mcSetStatus550 = true;
  }

  if (!boardSetPriority.__mcSetPriority550) {
    var __mcSetPriorityBase550 = boardSetPriority;
    boardSetPriority = async function (ev, mark) {
      var before = '';
      var skipped = true;
      try {
        if (ev && !(ev.virtual || ev.writable === false)) {
          before = await baseRawOf(ev);
          var pm = new RegExp(BOARD_PRIORITY_CHARS).exec(String(before || ''));
          var curMark = pm ? pm[0] : '';
          // 已是目标优先级：原实现 next === base 不写盘，不算失败
          skipped = curMark === String(mark || '');
        }
      } catch (err) { report(err); }
      var threw = false;
      try {
        var r = __mcSetPriorityBase550(ev, mark);
        if (r && typeof r.then === 'function') await r;
      } catch (err2) { threw = true; report(err2); }
      if (threw || skipped) return;
      try {
        var after = await tnSourceLine550(ev);
        if (before && after === String(before)) {
          toast(T('优先级未写回：源行内容没有变化，请检查文件是否可写', 'Priority not saved: the source line did not change; check whether the file is writable'), 'error');
        }
      } catch (err3) { report(err3); }
    };
    boardSetPriority.__mcSetPriority550 = true;
  }

  if (!boardSetCardColor.__mcSetColor550) {
    var __mcSetCardColorBase550 = boardSetCardColor;
    boardSetCardColor = async function (ev, name) {
      var before = '';
      var skipped = true;
      try {
        if (ev && !(ev.virtual || ev.writable === false)) {
          before = await baseRawOf(ev);
          var cm = /(?:^|\s)#color-([a-z]+)(?=\s|$)/.exec(String(before || ''));
          var curColor = cm && BOARD_PALETTE[cm[1]] ? cm[1] : '';
          // 已是目标颜色：无需写盘，也不算失败
          skipped = curColor === String(name || '');
        }
      } catch (err) { report(err); }
      var threw = false;
      try {
        var r = __mcSetCardColorBase550(ev, name);
        if (r && typeof r.then === 'function') await r;
      } catch (err2) { threw = true; report(err2); }
      if (threw || skipped) return;
      try {
        var after = await tnSourceLine550(ev);
        if (before && after === String(before)) {
          toast(T('颜色未写回：源行内容没有变化，请检查文件是否可写', 'Color not saved: the source line did not change; check whether the file is writable'), 'error');
        }
      } catch (err3) { report(err3); }
    };
    boardSetCardColor.__mcSetColor550 = true;
  }

  // 右键菜单：只读来源追加锁定提示；可写时兜底补齐状态 / 优先级 / 颜色三个分区
  function tnMenuHasSec550(p, title) {
    try {
      var secs = p && p.querySelectorAll ? p.querySelectorAll('.mc-bd-pop-sec') : null;
      if (!secs) return false;
      for (var i = 0; i < secs.length; i++) {
        if (String(secs[i].textContent || '') === title) return true;
      }
      return false;
    } catch (e) { report(e); return false; }
  }

  function tnMenuReposition550(p) {
    try {
      var r = p && p.getBoundingClientRect ? p.getBoundingClientRect() : null;
      var vh = (typeof window !== 'undefined' && window.innerHeight) || 0;
      if (r && vh && r.bottom > vh - 8) {
        var top = parseFloat(p.style.top);
        if (isNaN(top)) top = r.top;
        p.style.top = Math.max(8, top - (r.bottom - vh + 8)) + 'px';
      }
    } catch (e) { report(e); }
  }

  function tnEnsureMenuSections550(ev, p) {
    try {
      var statusTitle = T('状态 · 与拖卡等价', 'Status · same as drag');
      var prioTitle = T('优先级', 'Priority');
      var hasStatus = tnMenuHasSec550(p, statusTitle);
      var hasPrio = tnMenuHasSec550(p, prioTitle);
      var hasColor = !!(p.querySelector && p.querySelector('.mc-bd-swatches'));
      if (hasStatus && hasPrio && hasColor) return;
      if (!hasStatus) {
        p.append(boardPopSec(statusTitle));
        var grid = el('div', 'mc-bd-pop-grid mc-bd-pop-grid550');
        var cur = boardColumnValue(ev, 'status');
        BOARD_STATUSES.forEach(function (s) {
          var b = el('button', 'mc-bd-pop-opt' + (cur === s ? ' is-on' : ''), T(BOARD_STATUS_LABELS[s][0], BOARD_STATUS_LABELS[s][1]));
          b.type = 'button';
          b.addEventListener('click', function (e2) {
            e2.stopPropagation();
            void boardSetStatus(ev, s);
            if (p.__mcClose) p.__mcClose();
          });
          grid.append(b);
        });
        p.append(grid);
      }
      if (!hasPrio) {
        p.append(boardPopSec(prioTitle));
        var pg = el('div', 'mc-bd-pop-grid mc-bd-pop-grid550');
        var mark = boardPriorityMarkOf(ev);
        BOARD_PRIORITY_OPTS.forEach(function (o) {
          var b = el('button', 'mc-bd-pop-opt' + (mark === o[0] ? ' is-on' : ''), (o[0] ? o[0] + ' ' : '') + o[1]);
          b.type = 'button';
          b.addEventListener('click', function (e2) {
            e2.stopPropagation();
            void boardSetPriority(ev, o[0]);
            if (p.__mcClose) p.__mcClose();
          });
          pg.append(b);
        });
        p.append(pg);
      }
      if (!hasColor) {
        p.append(boardPopSec(T('卡片颜色', 'Card color')));
        p.append(boardColorPicker(function (n) {
          void boardSetCardColor(ev, n);
          if (p.__mcClose) p.__mcClose();
        }, boardColorTagOf(ev)));
      }
      tnMenuReposition550(p);
    } catch (err) { report(err); }
  }

  if (!boardCardMenu.__mcMenuWrite550) {
    var __mcMenuWriteBase550 = boardCardMenu;
    boardCardMenu = function (ev, card, e) {
      try { __mcMenuWriteBase550(ev, card, e); } catch (err) { report(err); }
      try {
        if (typeof document === 'undefined') return;
        var p = document.querySelector('.mc-bd-popup.is-anchored') || document.querySelector('.mc-bd-popup');
        if (!p) return;
        var readonly = !ev || ev.virtual || ev.writable === false;
        if (readonly) {
          if (!p.querySelector('.mc-bd-pop-ro550')) {
            p.append(el('div', 'mc-bd-pop-hint mc-bd-pop-ro550', T('只读来源：状态、优先级、颜色不可修改', 'Read-only source: status, priority and color are locked')));
            tnMenuReposition550(p);
          }
          return;
        }
        tnEnsureMenuSections550(ev, p);
      } catch (err) { report(err); }
    };
    boardCardMenu.__mcMenuWrite550 = true;
  }

  // ---------------------------------------------------------------------------
  // 5.5.0 第 20 层：全插件配色系统向 tasknotes 靠拢（仅显示层，不动数据模型 / 列规则 / 写回逻辑）
  // ---------------------------------------------------------------------------
  // 1) 卡片色板改为宿主语义变量字符串：键名与顺序保持不变（BOARD_COLOR_NAMES 已按旧顺序快照）
  if (!BOARD_PALETTE.__mcTnPalette550) {
    BOARD_PALETTE = {
      blue: 'var(--mc-tn-c-blue,var(--color-blue,#2563eb))',
      purple: 'var(--mc-tn-c-purple,var(--color-purple,#7c3aed))',
      cyan: 'var(--mc-tn-c-cyan,var(--color-cyan,#0891b2))',
      green: 'var(--mc-tn-c-green,var(--color-green,#16a34a))',
      orange: 'var(--mc-tn-c-orange,var(--color-orange,#ea580c))',
      pink: 'var(--mc-tn-c-pink,var(--color-pink,#db2777))',
      yellow: 'var(--mc-tn-c-yellow,var(--color-yellow,#ca8a04))',
      red: 'var(--mc-tn-c-red,var(--color-red,#e05252))'
    };
    BOARD_PALETTE.__mcTnPalette550 = true;
  }

  // 2) 状态 → 宿主语义色变量；兼容 'status:xxx' 形式的派生列 id
  function tnStatusVar550(name) {
    var n = String(name || '');
    if (n.indexOf('status:') === 0) n = n.slice(7);
    if (n === 'todo') return 'var(--mc-tn-c-blue,var(--color-blue,#2563eb))';
    if (n === 'doing') return 'var(--mc-tn-c-orange,var(--color-orange,#ea580c))';
    if (n === 'done') return 'var(--mc-tn-c-green,var(--color-green,#16a34a))';
    if (n === 'cancelled') return 'var(--mc-tn-faint)';
    if (BOARD_PALETTE[n]) return BOARD_PALETTE[n];
    return 'var(--mc-tn-accent)';
  }

  // 3) tnDecorate 赋值包装：为每个看板列写入 --tn-kanban-status-color，并按分组方式切换 is-status-colored
  if (!tnDecorate.__mcTnDecorate550) {
    var __tnDecorateBase550 = tnDecorate;
    tnDecorate = function (host) {
      __tnDecorateBase550(host);
      try {
        if (!host || !host.querySelectorAll) return;
        var colEls = host.querySelectorAll('.mc-bd-col');
        if (!colEls.length) return;
        var board = boardActive();
        if (!board) return;
        var cols = boardColumns(board, boardEvents());
        var byId = {};
        for (var i = 0; i < cols.length; i++) {
          if (cols[i] && cols[i].id) byId[cols[i].id] = cols[i];
        }
        var statusColored = board.groupBy === 'status';
        for (var j = 0; j < colEls.length; j++) {
          var colEl = colEls[j];
          var cid = String(colEl.getAttribute('data-col-id') || '');
          var col = cid ? byId[cid] : null;
          if (col) {
            colEl.style.setProperty('--tn-kanban-status-color', tnStatusVar550(col.color || col.id || (col.match && col.match.value)));
          }
          if (statusColored) colEl.classList.add('is-status-colored');
          else colEl.classList.remove('is-status-colored');
        }
      } catch (e) { report(e); }
    };
    tnDecorate.__mcTnDecorate550 = true;
  }

  // ---------------------------------------------------------------------------
  // 5.5.0 第 21 层：每看板设置进入插件自建设置页「看板」标签 + 多路径 / 多 #tag / 任一·全部匹配 + 新建看板浮层加宽
  //   A：boardScopeOf 赋值包装（__mcScopeTagMode550）补 tagMode；boardFilter 完整覆盖（__mcFilterTagMode550）
  //      支持 includeTags 的 any / all 两种命中模式；tnScopeRead / tnScopeAttach 赋值包装（__mcScopeRead550 /
  //      __mcScopeAttach550）追加「标签匹配」行；tnViewTabMenu 再包一层（__mcViewTabMenuTag550）在 5.4.2 保存之后
  //      把 tagMode 补写回 board.scope（5.4.2 的保存只取 5 个字段）。
  //   B：设置页「看板」标签注入逐看板管理区块（.mc-set-boards550）。__CODE_ANCHOR__ 在模块顶层，拿不到 activate
  //      作用域里的 renderSettingsPage / setTab，所以在宿主调用 ctx.views.register 之前包住 views.register
  //      （activate 首调 refreshHostDaily 时打补丁），对 id === 'calendar-settings' 的 render 做赋值包装
  //      （__mcSetBoards550）；「当前是否看板标签」按 .mc-set-tab.is-on 在标签序列里的下标判断 + MutationObserver
  //      补注入；openSettingsView 包装与 .mc-set-tab 捕获 click 作为兜底。
  //   C：完全覆盖 tnBoardNewPopup（__mcBoardNewWide550），不复用 5.4.2 的窄浮层实现。
  //   约束：ES5 风格；try/catch 包裹且异常只 report；幂等标记；不引入依赖。
  // ---------------------------------------------------------------------------

  // ---- A1：boardScopeOf 赋值包装：追加 tagMode（仅显式 'all' 生效，其余一律 'any'）----
  if (!boardScopeOf.__mcScopeTagMode550) {
    var __mcBoardScopeOfBase550 = boardScopeOf;
    boardScopeOf = function (board) {
      var out = __mcBoardScopeOfBase550(board);
      try {
        var s = (board && board.scope) || {};
        out.tagMode = (s.tagMode === 'all') ? 'all' : 'any';
      } catch (e) { report(e); }
      return out;
    };
    boardScopeOf.__mcScopeTagMode550 = true;
  }

  // ---- A2：boardFilter 完整覆盖：原语义全部保留，仅 includeTags 命中判断区分 any / all ----
  if (!boardFilter.__mcFilterTagMode550) {
    boardFilter = function (ev) {
      if (!ev) return false;
      var hiddenSources = calState.hiddenSources || {};
      if (hiddenSources[ev.source]) return false;
      if (!settings.showCompleted && ev.status === 'done') return false;
      var hidden = String(settings.hiddenStatuses || '').split(/[,，\s]+/).filter(Boolean);
      if (hidden.indexOf(ev.statusRaw) >= 0) return false;
      var sc = boardScopeOf(boardActive());
      var path = String(ev.path || '');
      // 排除目录：前缀任一命中即排除；包含目录：非空时前缀任一命中才保留
      if (sc.exc.some(function (p) { return path.indexOf(p) === 0; })) return false;
      if (sc.inc.length && !sc.inc.some(function (p) { return path.indexOf(p) === 0; })) return false;
      var tags = boardTagsOf(ev);
      // 排除 #tag：仍是任一命中即排除
      if (sc.excTags.some(function (t) { return tags.indexOf(t) >= 0; })) return false;
      if (sc.incTags.length) {
        var hasTag = function (t) { return tags.indexOf(t) >= 0; };
        var hitTag = (sc.tagMode === 'all') ? sc.incTags.every(hasTag) : sc.incTags.some(hasTag);
        if (!hitTag) return false;
      }
      // 层级 scope 仍生效
      if (sc.level === 'top' && (ev.indent || 0) > 0) return false;
      if (sc.level === 'sub' && !(ev.indent > 0)) return false;
      return true;
    };
    boardFilter.__mcFilterTagMode550 = true;
  }

  // ---- A3：tnScopeRead 赋值包装：在既有 5 项之外读取 tagMode（缺省 'any'）----
  if (!tnScopeRead.__mcScopeRead550) {
    var __mcTnScopeReadBase550 = tnScopeRead;
    tnScopeRead = function (host) {
      var out = __mcTnScopeReadBase550(host);
      try {
        var node = host && host.querySelector ? host.querySelector('[data-scope-key="tagMode"]') : null;
        out.tagMode = (node && String(node.value) === 'all') ? 'all' : 'any';
      } catch (e) { report(e); }
      return out;
    };
    tnScopeRead.__mcScopeRead550 = true;
  }

  // ---- A3：tnScopeAttach 赋值包装：既有 5 行 + 提示行之后统一追加「标签匹配」行 ----
  if (!tnScopeAttach.__mcScopeAttach550) {
    var __mcTnScopeAttachBase550 = tnScopeAttach;
    tnScopeAttach = function (p, prefill, beforeNode) {
      __mcTnScopeAttachBase550(p, prefill, beforeNode);
      try {
        if (!p) return;
        var v = prefill || {};
        var sel = boardSelect([
          ['any', T('任一命中', 'Any tag')],
          ['all', T('全部命中', 'All tags')]
        ], v.tagMode === 'all' ? 'all' : 'any');
        sel.classList.add('mc-tn-scope-input');
        sel.setAttribute('data-scope-key', 'tagMode');
        var row = boardPopRow(T('标签匹配', 'Tag match'), sel);
        row.classList.add('mc-tn-scope-row');
        if (beforeNode && beforeNode.parentNode === p) p.insertBefore(row, beforeNode);
        else p.append(row);
      } catch (e) { report(e); }
    };
    tnScopeAttach.__mcScopeAttach550 = true;
  }

  // ---- A3b：管理浮层把 tagMode 一并写回 board.scope ----
  // 5.4.2 的保存逻辑只取 5 个字段并整体替换 hit.scope，这里在它之后（冒泡阶段 + 延时）用 tnScopeRead 的完整结果重写一次。
  if (!tnViewTabMenu.__mcViewTabMenuTag550) {
    var __mcTnViewTabMenuTagBase550 = tnViewTabMenu;
    tnViewTabMenu = function (kind, id, point) {
      __mcTnViewTabMenuTagBase550(kind, id, point);
      try {
        if (kind !== 'board') return;
        if (typeof document === 'undefined' || !document.body) return;
        var sid = String(id == null ? '' : id);
        if (!sid) return;
        var p = document.body.querySelector('.mc-bd-popup.mc-tn-tabmenu');
        if (!p) return;
        if (p.__mcTagModeBound550) return; // 幂等：同一浮层只绑定一次
        var blist = boardConfigs();
        var cur = null;
        for (var i = 0; i < blist.length; i++) {
          if (String(blist[i].id) === sid) { cur = blist[i]; break; }
        }
        if (!cur) return;
        var sel = p.querySelector('[data-scope-key="tagMode"]');
        if (!sel) return;
        // 预填：以已保存的 board.scope.tagMode 为准（5.4.2 的 prefill 没带 tagMode，默认落在 any）
        sel.value = (cur.scope && cur.scope.tagMode === 'all') ? 'all' : 'any';
        p.__mcTagModeBound550 = true;
        var timer = 0;
        // 读取整份范围（含 tagMode）写回 board.scope；不关闭、不重建浮层
        var saveTagMode = function () {
          try {
            var raw = tnScopeRead(p);
            var list = boardConfigs();
            var hit = null;
            for (var k = 0; k < list.length; k++) {
              if (String(list[k].id) === sid) { hit = list[k]; break; }
            }
            if (!hit) return;
            hit.scope = {
              includePaths: raw.includePaths,
              excludePaths: raw.excludePaths,
              includeTags: raw.includeTags,
              excludeTags: raw.excludeTags,
              level: raw.level,
              tagMode: raw.tagMode
            };
            boardSaveBoard(hit);
            drawCalendar();
          } catch (err) { report(err); }
        };
        var schedule = function (ms) {
          try {
            if (timer) clearTimeout(timer);
            timer = setTimeout(function () { timer = 0; saveTagMode(); }, ms);
          } catch (err) { report(err); }
        };
        // 冒泡阶段挂在浮层根上：晚于 5.4.2 绑在各输入上的处理（input 180ms 防抖 / change 立即保存）
        p.addEventListener('input', function () { schedule(260); });
        p.addEventListener('change', function () { schedule(20); });
      } catch (e) { report(e); }
    };
    tnViewTabMenu.__mcViewTabMenuTag550 = true;
  }

  // ---- C：新建看板浮层（完全覆盖，不复用 5.4.2 的窄浮层；幂等标记 __mcBoardNewWide550）----
  // 多行范围输入：.mc-bd-input.mc-tn-scope-area，rows=2，水平自适应
  function tnScopeArea550(value, placeholder, key) {
    var ta = el('textarea', 'mc-bd-input mc-tn-scope-area');
    ta.rows = 2;
    ta.value = String(value == null ? '' : value);
    if (placeholder) ta.placeholder = placeholder;
    if (key) ta.setAttribute('data-scope-key', key);
    return ta;
  }

  if (!tnBoardNewPopup.__mcBoardNewWide550) {
    tnBoardNewPopup = function (anchor, onCreated) {
      try {
        // 锚点支持 DOM 元素或 {x, y} 坐标
        var isEl = !!(anchor && anchor.nodeType === 1 && anchor.getBoundingClientRect);
        var pt = (!isEl && anchor && typeof anchor === 'object' && anchor.x != null && anchor.y != null)
          ? { x: anchor.x, y: anchor.y } : null;
        boardPopup(isEl ? anchor : null, function (p) {
          try {
            p.classList.add('mc-tn-newwide550');
            p.append(boardPopTitle(T('新建看板视图', 'New board view')));

            var nameIn = boardInput('', T('视图名称', 'View name'));
            var gbOpts = [['', T('不自动分列', 'No auto columns')]].concat(BOARD_GROUP_TYPES.map(function (k) {
              return [k, T(BOARD_GROUP_LABELS[k][0], BOARD_GROUP_LABELS[k][1])];
            }));
            var gb = boardSelect(gbOpts, 'status');

            var incPaths = tnScopeArea550('', T('项目/, 工作/ · 留空=全库', 'Project/, Work/ · empty = all'), 'includePaths');
            var excPaths = tnScopeArea550('', T('模板/, 归档/', 'Templates/, Archive/'), 'excludePaths');
            var incTags = tnScopeArea550('', T('work, urgent', 'work, urgent'), 'includeTags');
            var excTags = tnScopeArea550('', T('archived', 'archived'), 'excludeTags');
            var tagMode = boardSelect([
              ['any', T('任一命中', 'Any tag')],
              ['all', T('全部命中', 'All tags')]
            ], 'any');
            tagMode.setAttribute('data-scope-key', 'tagMode');
            var level = boardSelect([
              ['all', T('顶层与子任务', 'Top level and subtasks')],
              ['top', T('仅顶层', 'Top level only')],
              ['sub', T('仅子任务', 'Subtasks only')]
            ], 'all');
            level.setAttribute('data-scope-key', 'level');

            p.append(boardPopRow(T('名称', 'Name'), nameIn));
            p.append(boardPopRow(T('分栏维度', 'Group by'), gb));
            p.append(boardPopRow(T('包含目录', 'Include paths'), incPaths));
            p.append(boardPopRow(T('排除目录', 'Exclude paths'), excPaths));
            p.append(boardPopRow(T('包含 #tag', 'Include #tags'), incTags));
            p.append(boardPopRow(T('排除 #tag', 'Exclude #tags'), excTags));
            p.append(boardPopRow(T('标签匹配', 'Tag match'), tagMode));
            p.append(boardPopRow(T('任务层级', 'Task level'), level));
            p.append(el('div', 'mc-bd-pop-hint mc-tn-scope-hint', T(
              '目录按相对路径前缀匹配；多值用逗号或换行分隔；留空则跟随全局回落值',
              'Paths match relative prefixes; separate multiple values with commas or newlines; empty fields fall back to global settings'
            )));

            var ok = el('button', 'mc-bd-pop-save', T('创建', 'Create'));
            ok.type = 'button';
            var manage = el('button', 'mc-bd-pop-opt mc-tn-newwide-manage550', T('在设置中管理', 'Manage in settings'));
            manage.type = 'button';

            var done = false;
            var submit = function (e) {
              try {
                if (e && e.stopPropagation) e.stopPropagation();
                if (done) return;
                var raw = tnScopeRead(p);
                var nb = {
                  id: 'b' + Date.now(),
                  name: String(nameIn.value || '').trim() || T('新视图', 'New view'),
                  groupBy: gb.value,
                  scope: {
                    includePaths: raw.includePaths,
                    excludePaths: raw.excludePaths,
                    includeTags: raw.includeTags,
                    excludeTags: raw.excludeTags,
                    // 'all' 存为空串：交给 boardScopeOf 回落到全局层级设置
                    level: raw.level === 'all' ? '' : raw.level,
                    tagMode: raw.tagMode === 'all' ? 'all' : 'any'
                  },
                  sort: { key: 'date', order: 'asc' },
                  columnOverrides: {},
                  columns: gb.value === 'status' ? boardStatusTemplate() : [],
                  order: []
                };
                var list = boardConfigs();
                list.push(boardNormalizeBoard(nb));
                saveBoards(list);
                done = true;
                boardState.active = nb.id;
                tnSyncBoardPreset(nb.id);
                drawCalendar();
                if (p.__mcClose) p.__mcClose();
                try { if (typeof onCreated === 'function') onCreated(nb); } catch (err2) { report(err2); }
              } catch (err) { report(err); }
            };
            ok.addEventListener('click', submit);
            manage.addEventListener('click', function (e) {
              try {
                if (e && e.stopPropagation) e.stopPropagation();
                if (p.__mcClose) p.__mcClose();
                tnOpenBoardSettingsTab550();
              } catch (err) { report(err); }
            });

            p.append(ok);
            p.append(manage);

            // Enter 创建（SELECT / TEXTAREA 除外：多行输入里回车只换行）/ Escape 关闭
            var onKey = function (e) {
              try {
                if (!e) return;
                if (e.key === 'Escape') {
                  if (e.stopPropagation) e.stopPropagation();
                  if (p.__mcClose) p.__mcClose();
                  return;
                }
                if (e.key !== 'Enter') return;
                var tag = e.target && String(e.target.tagName || '').toUpperCase();
                if (tag === 'SELECT' || tag === 'TEXTAREA') return;
                if (e.preventDefault) e.preventDefault();
                if (e.stopPropagation) e.stopPropagation();
                submit(e);
              } catch (err) { report(err); }
            };
            nameIn.addEventListener('keydown', onKey);
            var areas = p.querySelectorAll('textarea.mc-tn-scope-area');
            for (var i = 0; i < areas.length; i++) areas[i].addEventListener('keydown', onKey);
            var sels = p.querySelectorAll('select.mc-bd-select');
            for (var j = 0; j < sels.length; j++) sels[j].addEventListener('keydown', onKey);
          } catch (err) {
            report(err);
          }
        }, pt);
      } catch (err) {
        report(err);
      }
    };
    tnBoardNewPopup.__mcBoardNewWide550 = true;
  }

  // ---- B：设置页「看板」标签：逐看板管理区块 ----

  // 「看板」标签在 SET_TABS 里的下标（渲染顺序与 SET_TABS 一致）
  function tnBoardTabIndex550() {
    try {
      for (var i = 0; i < SET_TABS.length; i++) {
        if (SET_TABS[i] && SET_TABS[i].id === 'board') return i;
      }
    } catch (_) { /* noop */ }
    return -1;
  }

  // 当前设置页是否停在「看板」标签：按 .mc-set-tab.is-on 的下标判断，不依赖 activate 作用域里的 setTab
  function tnBoardTabActive550(container) {
    try {
      if (!container || !container.querySelectorAll) return false;
      if (!container.classList || !container.classList.contains('mc-set-page')) return false;
      var idx = tnBoardTabIndex550();
      if (idx < 0) return false;
      var tabs = container.querySelectorAll('.mc-set-tab');
      for (var i = 0; i < tabs.length; i++) {
        if (tabs[i].classList && tabs[i].classList.contains('is-on')) return i === idx;
      }
      return false;
    } catch (e) { report(e); return false; }
  }

  // 单张看板卡片：头部（名称 / 当前徽标 / 激活·复制·删除）+ 配置行 + 多值范围 + 列规则摘要
  function tnBoardCard550(board, container, isActive) {
    var card = el('div', 'mc-set-bcard550' + (isActive ? ' is-active' : ''));
    card.setAttribute('data-board-id', String(board.id || ''));

    // 只重画管理区块本身（不动设置页其它部分）
    var rerender = function () {
      try { tnBoardSettingsMount550(container, true); } catch (e) { report(e); }
    };

    // ---- 头部 ----
    var head = el('div', 'mc-set-bcard550-head');
    var nameIn = el('input', 'mc-set-input mc-set-bcard550-name mc-set-bname550');
    nameIn.type = 'text';
    nameIn.value = String(board.name || '');
    nameIn.placeholder = T('看板名称', 'Board name');
    head.append(nameIn);
    if (isActive) head.append(el('span', 'mc-set-bcard550-badge', T('当前', 'Current')));

    if (!isActive) {
      var actBtn = el('button', 'mc-set-bcard550-btn mc-set-bcard550-act', T('激活', 'Activate'));
      actBtn.type = 'button';
      actBtn.addEventListener('click', function (e) {
        try {
          if (e && e.stopPropagation) e.stopPropagation();
          boardState.active = board.id;
          tnSyncBoardPreset(board.id);
          drawCalendar();
          rerender();
        } catch (err) { report(err); }
      });
      head.append(actBtn);
    }

    var copyBtn = el('button', 'mc-set-bcard550-btn mc-set-bcard550-copy', T('复制', 'Copy'));
    copyBtn.type = 'button';
    copyBtn.title = T('复制一份并保存', 'Duplicate and save');
    copyBtn.addEventListener('click', function (e) {
      try {
        if (e && e.stopPropagation) e.stopPropagation();
        var list = boardConfigs();
        var baseB = null;
        for (var i = 0; i < list.length; i++) {
          if (String(list[i].id) === String(board.id)) { baseB = list[i]; break; }
        }
        if (!baseB) return;
        var copy = null;
        try { copy = JSON.parse(JSON.stringify(baseB)); } catch (_) { copy = null; }
        if (!copy) return;
        copy.id = 'b' + Date.now() + Math.floor(Math.random() * 1000);
        copy.name = String(baseB.name || '') + T(' 副本', ' Copy');
        list.push(boardNormalizeBoard(copy));
        saveBoards(list);
        rerender();
      } catch (err) { report(err); }
    });
    head.append(copyBtn);

    // 删除：二次点击确认（3 秒内再点才执行）；至少保留一个看板
    var delBtn = el('button', 'mc-set-bcard550-btn is-del mc-set-bcard550-del', T('删除', 'Delete'));
    delBtn.type = 'button';
    delBtn.title = T('删除（至少保留一个看板）', 'Delete (at least one board must remain)');
    var delArmedAt = 0;
    var delTimer = 0;
    var disarmDel = function () {
      try {
        if (delTimer) { clearTimeout(delTimer); delTimer = 0; }
        delArmedAt = 0;
        delBtn.textContent = T('删除', 'Delete');
        delBtn.classList.remove('is-armed');
      } catch (e) { report(e); }
    };
    delBtn.addEventListener('click', function (e) {
      try {
        if (e && e.stopPropagation) e.stopPropagation();
        var now = Date.now();
        if (!delArmedAt || now - delArmedAt > 3000) {
          delArmedAt = now;
          delBtn.textContent = T('确认删除？', 'Confirm?');
          delBtn.classList.add('is-armed');
          if (delTimer) clearTimeout(delTimer);
          delTimer = setTimeout(disarmDel, 3000);
          return;
        }
        disarmDel();
        var list = boardConfigs();
        if (list.length <= 1) { toast(T('至少保留一个看板', 'Keep at least one board')); return; }
        var sid = String(board.id);
        var rest = list.filter(function (b) { return String(b.id) !== sid; });
        if (!rest.length) return;
        saveBoards(rest);
        // 视图预设解绑：boardId 指向被删看板的一律清空；原本停在 board 视图的退回 month，避免指向不存在的看板
        try {
          var presets = tnPresets();
          for (var i = 0; i < presets.length; i++) {
            if (String(presets[i].boardId || '') === sid) {
              presets[i].boardId = '';
              if (presets[i].view === 'board') presets[i].view = 'month';
            }
          }
          tnSavePresets(presets);
        } catch (errP) { report(errP); }
        // 删的是当前激活看板：切换到首个剩余看板
        if (String(boardState.active) === sid) boardState.active = rest[0].id;
        drawCalendar();
        rerender();
      } catch (err) { report(err); }
    });
    head.append(delBtn);
    card.append(head);

    // ---- 配置行：分栏维度 / 标签匹配 / 任务层级 / 默认排序 ----
    var scope = (board.scope && typeof board.scope === 'object') ? board.scope : {};
    var field = function (labelText, ctl) {
      var f = el('div', 'mc-set-bcard550-field');
      f.append(el('span', null, labelText), ctl);
      return f;
    };
    var grid = el('div', 'mc-set-bcard550-grid');

    var gbOpts = [['', T('不自动分列', 'No auto columns')]].concat(BOARD_GROUP_TYPES.map(function (k) {
      return [k, T(BOARD_GROUP_LABELS[k][0], BOARD_GROUP_LABELS[k][1])];
    }));
    var gbSel = boardSelect(gbOpts, BOARD_GROUP_TYPES.indexOf(board.groupBy) >= 0 ? board.groupBy : '');
    gbSel.classList.add('mc-set-input', 'mc-set-select');

    var tmSel = boardSelect([
      ['any', T('任一命中', 'Any tag')],
      ['all', T('全部命中', 'All tags')]
    ], scope.tagMode === 'all' ? 'all' : 'any');
    tmSel.classList.add('mc-set-input', 'mc-set-select');

    var lvSel = boardSelect([
      ['all', T('顶层与子任务', 'Top level and subtasks')],
      ['top', T('仅顶层', 'Top level only')],
      ['sub', T('仅子任务', 'Subtasks only')]
    ], (scope.level === 'top' || scope.level === 'sub') ? scope.level : 'all');
    lvSel.classList.add('mc-set-input', 'mc-set-select');

    var sortCur = (board.sort && BOARD_SORT_KEYS.indexOf(board.sort.key) >= 0) ? board.sort.key : 'date';
    var orderCur = (board.sort && board.sort.order === 'desc') ? 'desc' : 'asc';
    var sortOpts = [];
    BOARD_SORT_KEYS.forEach(function (k) {
      var lb = BOARD_SORT_LABELS[k] || [k, k];
      sortOpts.push([k + ':asc', T(lb[0] + ' ↑', lb[1] + ' ↑')]);
      sortOpts.push([k + ':desc', T(lb[0] + ' ↓', lb[1] + ' ↓')]);
    });
    var sortSel = boardSelect(sortOpts, sortCur + ':' + orderCur);
    sortSel.classList.add('mc-set-input', 'mc-set-select');

    grid.append(
      field(T('分栏维度', 'Group by'), gbSel),
      field(T('标签匹配', 'Tag match'), tmSel),
      field(T('任务层级', 'Task level'), lvSel),
      field(T('默认排序', 'Default sort'), sortSel)
    );
    card.append(grid);

    // ---- 多值输入：包含目录 / 排除目录 / 包含 #tag / 排除 #tag（逗号或换行分隔，各占一行）----
    var areaDefs = [
      ['includePaths', T('包含目录', 'Include paths'), T('项目/, 工作/ · 留空=全库', 'Project/, Work/ · empty = all')],
      ['excludePaths', T('排除目录', 'Exclude paths'), T('模板/, 归档/', 'Templates/, Archive/')],
      ['includeTags', T('包含 #tag', 'Include #tags'), T('work, urgent', 'work, urgent')],
      ['excludeTags', T('排除 #tag', 'Exclude #tags'), T('archived', 'archived')]
    ];
    var areaEls = {};
    areaDefs.forEach(function (d) {
      var ta = el('textarea', 'mc-set-input mc-set-bcard550-area');
      ta.rows = 2;
      ta.value = String(scope[d[0]] == null ? '' : scope[d[0]]);
      ta.placeholder = d[2];
      ta.setAttribute('data-board-key', d[0]);
      areaEls[d[0]] = ta;
      card.append(field(d[1], ta));
    });

    // ---- 列规则只读摘要（列数与列名前 4 个；列规则仍在看板界面维护）----
    var cols = (Array.isArray(board.columns) ? board.columns : []).filter(function (c) {
      if (!c) return false;
      var tp = c.match ? c.match.type : c.type;
      return !!tp && tp !== 'none';
    });
    var colLabels = [];
    for (var ci = 0; ci < cols.length && colLabels.length < 4; ci++) {
      var lbTxt = String(cols[ci].label || (cols[ci].match && cols[ci].match.value) || '').trim();
      if (lbTxt) colLabels.push(lbTxt);
    }
    var more = cols.length > colLabels.length;
    var sumText;
    if (!cols.length) {
      sumText = T('列规则：尚未配置列，可在看板界面新建列或按分栏维度自动分列 · 列规则仍在看板界面维护',
        'Column rules: no columns yet — add them in the board view or let grouping derive them · edit column rules in the board view');
    } else {
      var zhNames = colLabels.join('、') + (more ? ' …' : '');
      var enNames = colLabels.join(', ') + (more ? ' …' : '');
      sumText = T(
        '列规则：共 ' + cols.length + ' 列' + (colLabels.length ? '（' + zhNames + '）' : '') + ' · 列规则仍在看板界面维护',
        'Column rules: ' + cols.length + (cols.length === 1 ? ' column' : ' columns') + (colLabels.length ? ' (' + enNames + ')' : '') + ' · edit column rules in the board view'
      );
    }
    card.append(el('div', 'mc-set-bcard550-summary', sumText));

    // ---- 保存：输入 180ms 防抖 / change 立即保存；只写数据，不重画设置页（避免掉焦点）----
    var timer = 0;
    var save = function () {
      try {
        var list = boardConfigs();
        var hit = null;
        for (var i = 0; i < list.length; i++) {
          if (String(list[i].id) === String(board.id)) { hit = list[i]; break; }
        }
        if (!hit) return;
        var nm = String(nameIn.value || '').trim();
        if (nm) hit.name = nm;
        hit.groupBy = BOARD_GROUP_TYPES.indexOf(gbSel.value) >= 0 ? gbSel.value : '';
        var sp = String(sortSel.value || '').split(':');
        hit.sort = {
          key: BOARD_SORT_KEYS.indexOf(sp[0]) >= 0 ? sp[0] : 'date',
          order: sp[1] === 'desc' ? 'desc' : 'asc'
        };
        // 空串照样写入：由 boardScopeOf 回落到全局设置；level 的 'all' 存空串同样回落全局层级
        hit.scope = {
          includePaths: String(areaEls.includePaths.value || ''),
          excludePaths: String(areaEls.excludePaths.value || ''),
          includeTags: String(areaEls.includeTags.value || ''),
          excludeTags: String(areaEls.excludeTags.value || ''),
          level: (lvSel.value === 'top' || lvSel.value === 'sub') ? lvSel.value : '',
          tagMode: tmSel.value === 'all' ? 'all' : 'any'
        };
        boardSaveBoard(hit);
        if (String(hit.id) === String(boardState.active)) drawCalendar();
      } catch (err) { report(err); }
    };
    var schedule = function () {
      try {
        if (timer) clearTimeout(timer);
        timer = setTimeout(function () { timer = 0; save(); }, 180);
      } catch (err) { report(err); }
    };
    var flush = function () {
      try {
        if (timer) { clearTimeout(timer); timer = 0; }
        save();
      } catch (err) { report(err); }
    };
    nameIn.addEventListener('input', schedule);
    nameIn.addEventListener('change', flush);
    var ctrls = [gbSel, tmSel, lvSel, sortSel];
    for (var s = 0; s < ctrls.length; s++) ctrls[s].addEventListener('change', flush);
    var areaKeys = ['includePaths', 'excludePaths', 'includeTags', 'excludeTags'];
    for (var a = 0; a < areaKeys.length; a++) {
      areaEls[areaKeys[a]].addEventListener('input', schedule);
      areaEls[areaKeys[a]].addEventListener('change', flush);
    }

    return card;
  }

  // 管理区块本体：标题行 + 提示行 + 每个看板一张卡片（返回节点，由 mount 负责插到 .mc-set-body 最前）
  function tnBoardSettings550(container) {
    var box = el('div', 'mc-set-boards550');

    var head = el('div', 'mc-set-boards550-head');
    head.append(el('div', 'mc-set-boards550-title', T('看板管理', 'Board management')));
    var addBtn = el('button', 'mc-set-btn mc-set-boards550-add', T('＋ 新建看板', '+ New board'));
    addBtn.type = 'button';
    addBtn.addEventListener('click', function (e) {
      try {
        if (e && e.stopPropagation) e.stopPropagation();
        var px = (e && e.clientX) ? e.clientX : 0;
        var py = (e && e.clientY) ? e.clientY : 0;
        tnBoardNewPopup({ x: px, y: py }, function () {
          try {
            if (container && container.isConnected) tnBoardSettingsMount550(container, true);
          } catch (err) { report(err); }
        });
      } catch (err) { report(err); }
    });
    head.append(addBtn);
    box.append(head);

    box.append(el('div', 'mc-set-boards550-note', T(
      '每个看板独立配置目录与 #tag 命中范围，留空回落全局设置，改动即时保存。',
      'Each board has its own folder and #tag scope; leave a field empty to fall back to global settings. Changes save immediately.'
    )));

    var list = boardConfigs();
    try { boardActive(); } catch (_) { /* noop */ }
    var activeId = String(boardState.active || '');
    for (var i = 0; i < list.length; i++) {
      box.append(tnBoardCard550(list[i], container, String(list[i].id) === activeId));
    }
    return box;
  }

  // 注入：只在「看板」标签激活时挂载，插到 .mc-set-body 的第一个子节点之前，同一 body 内只保留一份
  function tnBoardSettingsMount550(container, force) {
    try {
      if (!container || !container.querySelector) return;
      if (!tnBoardTabActive550(container)) return;
      var body = container.querySelector('.mc-set-body');
      if (!body) return;
      var olds = body.querySelectorAll('.mc-set-boards550');
      if (olds.length === 1 && !force) return; // 已有唯一一份且非强制：不重建
      var w = (typeof window !== 'undefined') ? window : null;
      if (w && w.__mcBoardSettingsInjecting550) return; // 防自激
      if (w) w.__mcBoardSettingsInjecting550 = true;
      try {
        for (var i = olds.length - 1; i >= 0; i--) {
          if (olds[i].parentNode) olds[i].parentNode.removeChild(olds[i]);
        }
        var block = tnBoardSettings550(container);
        if (block) body.insertBefore(block, body.firstChild || null);
        // 兜底去重：任何情况下同一 body 内只留一份
        var again = body.querySelectorAll('.mc-set-boards550');
        for (var j = again.length - 1; j > 0; j--) {
          if (again[j].parentNode) again[j].parentNode.removeChild(again[j]);
        }
      } finally {
        if (w) w.__mcBoardSettingsInjecting550 = false;
      }
    } catch (e) { report(e); }
  }

  // 在设置页容器上挂 MutationObserver：切标签 / 重画后自动补注入（设置页容器对象在整个视图生命周期内复用）
  function tnBoardSettingsBind550(container) {
    try {
      if (!container || typeof MutationObserver === 'undefined') return;
      if (container.__mcBoardSettingsObs550) {
        try { container.__mcBoardSettingsObs550.disconnect(); } catch (_) { /* noop */ }
        container.__mcBoardSettingsObs550 = null;
      }
      var obs = new MutationObserver(function () {
        try { tnBoardSettingsMount550(container, false); } catch (e) { report(e); }
      });
      obs.observe(container, { childList: true, subtree: true });
      container.__mcBoardSettingsObs550 = obs;
    } catch (e) { report(e); }
  }

  // 打开自建设置页后：轮询等待设置页出现并绑定观察器；随后由观察器 / mount 完成注入
  function tnBoardSettingsWatchPage550() {
    try {
      var bound = null;
      var stopAt = Date.now() + 2000;
      var tick = function () {
        try {
          var page = document.querySelector('.mc-set-page');
          if (page && page !== bound) {
            bound = page;
            tnBoardSettingsBind550(page);
            tnBoardSettingsMount550(page, false);
          } else if (page) {
            tnBoardSettingsMount550(page, false);
          }
          if (Date.now() > stopAt) return;
          setTimeout(tick, 80);
        } catch (err) { report(err); }
      };
      tick();
    } catch (e) { report(e); }
  }

  // 「在设置中管理」：打开设置页并切到「看板」标签（点在标签按钮上，让设置页自己的 setTab / draw 生效）
  function tnOpenBoardSettingsTab550() {
    try {
      var idx = tnBoardTabIndex550();
      var bound = null;
      var stopAt = Date.now() + 2000;
      var tick = function () {
        try {
          var page = document.querySelector('.mc-set-page');
          if (page) {
            if (page !== bound) { bound = page; tnBoardSettingsBind550(page); }
            var tabs = page.querySelectorAll('.mc-set-tab');
            var btn = (tabs && idx >= 0 && tabs[idx]) ? tabs[idx] : null;
            if (btn && !btn.classList.contains('is-on')) btn.click();
            tnBoardSettingsMount550(page, false);
          }
          if (Date.now() <= stopAt) setTimeout(tick, 120);
        } catch (err) { report(err); }
      };
      openSettingsView();
      tick();
    } catch (e) { report(e); }
  }

  // 包装设置视图的 render（calendar-settings）：先跑原绘制，再绑定观察器并注入看板管理区块
  function tnBoardSettingsWrapRender550(def) {
    try {
      if (!def || def.id !== 'calendar-settings') return;
      if (typeof def.render !== 'function' || def.render.__mcSetBoards550) return;
      var __mcRenderSettingsBase550 = def.render;
      var wrapped = function (container) {
        var ret = null;
        try { ret = __mcRenderSettingsBase550.apply(this, arguments); } catch (e) { report(e); }
        try {
          if (container) {
            tnBoardSettingsBind550(container);
            tnBoardSettingsMount550(container, false);
          }
        } catch (e) { report(e); }
        return ret;
      };
      wrapped.__mcSetBoards550 = true;
      def.render = wrapped;
    } catch (e) { report(e); }
  }

  // 在宿主调用 ctx.views.register 之前包住它（activate 首调 refreshHostDaily 时 ctxRef 已就绪，且早于 register）
  function tnBoardSettingsPatchRegister550() {
    try {
      if (!ctxRef || !ctxRef.views || typeof ctxRef.views.register !== 'function') return;
      var views = ctxRef.views;
      if (views.__mcRegisterPatch550) return;
      var orig = views.register;
      views.register = function (def) {
        try { tnBoardSettingsWrapRender550(def); } catch (e) { report(e); }
        return orig.apply(this, arguments);
      };
      views.__mcRegisterPatch550 = true;
    } catch (e) { report(e); }
  }

  if (!refreshHostDaily.__mcRegisterHook550) {
    var __mcRefreshHostDailyBase550 = refreshHostDaily;
    refreshHostDaily = function (force) {
      try { tnBoardSettingsPatchRegister550(); } catch (e) { report(e); }
      return __mcRefreshHostDailyBase550.apply(this, arguments);
    };
    refreshHostDaily.__mcRegisterHook550 = true;
  }

  // 兜底 1：openSettingsView 包装——非 calendar-settings 注册路径也能在打开设置页后补注入
  if (!openSettingsView.__mcSetOpen550) {
    var __mcOpenSettingsBase550 = openSettingsView;
    openSettingsView = function () {
      var r = __mcOpenSettingsBase550.apply(this, arguments);
      try { tnBoardSettingsWatchPage550(); } catch (e) { report(e); }
      return r;
    };
    openSettingsView.__mcSetOpen550 = true;
  }

  // 兜底 2：宿主视图菜单直接打开的设置页——捕获 .mc-set-tab 点击，下一拍补注入（无 MutationObserver 时也靠它）
  if (typeof document !== 'undefined' && document.addEventListener &&
      !(typeof window !== 'undefined' && window.__mcSetTabClick550)) {
    if (typeof window !== 'undefined') window.__mcSetTabClick550 = true;
    document.addEventListener('click', function (e) {
      try {
        var t = e && e.target;
        var tab = (t && t.closest) ? t.closest('.mc-set-tab') : null;
        if (!tab) return;
        setTimeout(function () {
          try {
            var page = (tab.closest && tab.closest('.mc-set-page')) || document.querySelector('.mc-set-page');
            if (!page) return;
            tnBoardSettingsBind550(page);
            tnBoardSettingsMount550(page, false);
          } catch (err) { report(err); }
        }, 0);
      } catch (err) { report(err); }
    }, true);
  }

  // ---------------------------------------------------------------------------
  // 5.5.0 第 22 层：手柄唯一性收敛（仅追加，不修改既有行）
  //   1) window 捕获 pointerdown：仅左键。手柄内直接放行（第 18 层已独占）；
  //      卡片非手柄区域 stopPropagation（不 stopImmediatePropagation），使 document 捕获阶段的
  //      tnPointerDragInit 收不到该事件，同时清空早先 window 监听（tnDndPointerDownFix）种下的旧会话。
  //      click / mousedown / 勾选 / 标题打开等原行为不受影响。
  //   2) window 捕获 dragstart：手柄拖放激活期间一律阻断原生拖拽（含 .mc-bd-col-head）；
  //      其余情况直接放行，列头正常重排。
  // ---------------------------------------------------------------------------
  function tnGripExclusive550() {
    try {
      if (typeof window === 'undefined' || typeof document === 'undefined') return;
      if (window.__mcTnGripExclusive550) return; // 幂等
      window.__mcTnGripExclusive550 = true;

      // 1) pointerdown（window 捕获阶段）：收敛旧整卡通道
      window.addEventListener('pointerdown', function (e) {
        try {
          if (!e) return;
          if (e.button && e.button !== 0) return; // 仅左键
          var t = e.target;
          if (!t || !t.closest) return;
          if (t.closest('.mc-bd-grip')) return; // 手柄：交给第 18 层，直接放行
          var card = t.closest('.mc-bd-card');
          if (!card) return; // 非卡片区域不处理
          // 只阻断向 document 捕获阶段的传播；同一 window 节点上早先注册的监听（如 tnHeadDragLock542）不受影响
          if (e.stopPropagation) e.stopPropagation();
          // 清空早先 window 监听可能种下的旧会话，避免残留会话在后续 move / up 时生效
          try { tnPointerDrag = tnPointerDragEmpty(); } catch (errClr) { report(errClr); }
        } catch (err) { report(err); }
      }, true);

      // 2) dragstart（window 捕获阶段）：手柄拖放激活期间阻断一切原生拖拽
      window.addEventListener('dragstart', function (e) {
        try {
          if (!e) return;
          var g = window.__mcGrip;
          if (!g || !g.active) return; // 非手柄拖放：放行（列头正常重排）
          if (e.preventDefault) e.preventDefault();
          if (e.stopPropagation) e.stopPropagation();
          if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        } catch (err) { report(err); }
      }, true);
    } catch (e) { report(e); }
  }

  tnGripExclusive550();

  // ---------------------------------------------------------------------------
  // 5.6.0 第 23 层：源码行匹配容错 / 列表勾选加固 / 看板右键菜单清理与删除任务 / 允许删除最后一个看板并支持空态
  //   A：tnNormLine552（行归一化）+ lineMatches 覆盖（__mcLineMatch552）+ tnLocateLine552（以 vault 文本为准定位）
  //      + toggleTask 赋值包装（__mcToggle552）+ deleteTask 完整覆盖（__mcDelete552，基座保留 __mcDeleteBase552）
  //   B：tnEventCheckFix552（window.__mcEventCheck552）—— window 捕获阶段处理 .mc-event-check 的 mouseup / click
  //   C：boardCardMenu 赋值包装（__mcMenuClean552）+ tnMenuClean552 / tnColLabel552：移动到列去重、来源行统一、删除任务
  //   D：boardConfigs（__mcBoardEmpty552）/ boardActive（__mcBoardEmpty552）/ boardFilter（__mcBoardFilterEmpty552）/
  //      boardColumns（__mcBoardColsEmpty552）/ renderBoardView（__mcBoardEmptyView552）/ tnViewTabMenu（__mcTabMenu552）/
  //      tnBoardSettingsMount550（__mcSetMount552）+ 窗口捕获删除兜底（window.__mcTabMenuDel552 / window.__mcSetBcardDel552）
  //   约束：ES5 风格（var / function）；try/catch 包裹且异常只 report；幂等标记；不引入外部依赖与 SVG 图标。
  // ---------------------------------------------------------------------------

  // ===================== A. 源码行匹配容错 =====================

  // A1：把一行笔记归一化为 { text, core }：text 用于子串匹配，core 仅保留 [0-9a-z一-鿿]
  function tnNormLine552(raw) {
    var out = { text: '', core: '' };
    try {
      var s = String(raw == null ? '' : raw);
      // 行首缩进 + 列表符 / 复选框
      s = s.replace(/^\s*[-*+]\s+(\[[^\]]\]\s*)?/, '').replace(/^\s*\[[^\]]\]\s*/, '');
      // 原生日期 key：尖括号形式 / 裸日期形式（正则与第 15 层一致）
      s = s.replace(/\b(?:SCHEDULED|START|DEADLINE)\s*:\s*<[^>]*>/gi, ' ');
      s = s.replace(/\b(?:SCHEDULED|START|DEADLINE)\s*:\s*\d{4}-\d{2}-\d{2}(?:[T ]\d{1,2}:\d{2}(?::\d{2})?)?(?:\s*[（(]?周[一二三四五六日天][）)]?)?/gi, ' ');
      s = s.replace(/\bREMINDER\s*:\s*<[^>]*>/gi, ' ');
      s = s.replace(/\bREMINDER\s*:\s*\d{4}-\d{2}-\d{2}(?:[T ]\d{1,2}:\d{2}(?::\d{2})?)?/gi, ' ');
      s = s.replace(/\bREMINDER\s*:/gi, ' ');
      s = s.replace(/\b(?:SCHEDULED|DEADLINE|START)\s*:/gi, ' ');
      // 日期 emoji
      s = s.replace(/(⏳|🛫|📅|✅|❌)\s*\d{4}-\d{2}-\d{2}/g, ' ');
      // 内联字段：[key:: value] / (key:: value) / 裸 priority:: X
      s = s.replace(/\[\s*[A-Za-z][A-Za-z0-9_-]*\s*::[^\]]*\]/g, ' ');
      s = s.replace(/\(\s*[A-Za-z][A-Za-z0-9_-]*\s*::[^)]*\)/g, ' ');
      s = s.replace(/(^|[^A-Za-z0-9_])priority\s*::?\s*#?\s*(high|medium|low|[abc]|[123]|高|中|低)(?![A-Za-z0-9])/gi, '$1 ');
      // 重复标记 / 优先级 emoji / 任务 id / 依赖 / 计时
      s = s.replace(/🔁\s*\S+/g, ' ');
      s = s.replace(/[⏫🔼🔽⏺🔺🔻]/g, ' ');
      s = s.replace(/🆔\s*\S+/g, ' ');
      s = s.replace(/⛔\s*\S+/g, ' ');
      s = s.replace(/[⏱🕐]/g, ' ');
      // 时间 token：区间（含外层括号）→ (HH:MM[-HH:MM][am/pm]) → 行首 HH:MM → 行首紧凑 HHMM
      s = s.replace(/[(（\[]?\s*\d{1,2}:\d{2}\s*[-–—~]\s*\d{1,2}:\d{2}\s*[)）\]]?/g, ' ');
      s = s.replace(/\(\s*\d{1,2}:\d{2}(?:\s*[-–—~]\s*\d{1,2}:\d{2})?(?:\s*[AaPp][Mm])?\s*\)/g, ' ');
      s = s.replace(/^\s*\d{1,2}:\d{2}\s+/, '');
      s = s.replace(/^\s*(\d{2})(\d{2})\s+/, function (full, hh, mm) {
        var h = parseInt(hh, 10), m = parseInt(mm, 10);
        return (h >= 0 && h < 24 && m >= 0 && m < 60) ? '' : full;
      });
      // markdown / 双链 / 链接归一
      s = s.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2');
      s = s.replace(/\[\[([^\]]+)\]\]/g, '$1');
      s = s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
      s = s.replace(/[*_`~]/g, '');
      // 折叠空白 + 小写
      s = s.replace(/\s+/g, ' ').trim().toLowerCase();
      out.text = s;
      out.core = s.replace(/[^0-9a-z一-鿿]/g, '');
    } catch (e) { report(e); }
    return out;
  }

  // A2：lineMatches 完整覆盖（时间 / 日期 token 守卫 + 归一化文本包含 + core 包含兜底）
  if (!lineMatches.__mcLineMatch552) {
    var __mcLineMatchBase552 = lineMatches;
    lineMatches = function (line, ev) {
      try {
        var s = String(line || '');
        if (!s || !ev) return false;
        var compact = s.replace(/\s+/g, '');
        // 时间 token 守卫：对不上说明不是同一行
        if (ev.timeToken) {
          var tt = String(ev.timeToken).replace(/\s+/g, '');
          if (tt && compact.indexOf(tt) < 0) return false;
        }
        // 日期 token 守卫（emoji / inline 才比较；host 结构化字段没有源行 token）
        if (ev.dateToken && (ev.dateTokenKind === 'emoji' || ev.dateTokenKind === 'inline')) {
          var dt = String(ev.dateToken).replace(/\s+/g, '');
          if (dt && compact.indexOf(dt) < 0) return false;
        }
        var nt = tnNormLine552(ev.title || '').text;
        if (nt && tnNormLine552(s).text.indexOf(nt) >= 0) return true;
        // 次级：仅保留字母数字中文后的 core 包含（跨元数据插入位置 / 标签与符号差异也能命中）
        var tcore = tnNormLine552(ev.title || '').core;
        if (tcore.length >= 2 && tnNormLine552(s).core.indexOf(tcore) >= 0) return true;
        if (!ev.title) return !!__mcLineMatchBase552(line, ev);
        return false;
      } catch (e) {
        report(e);
        return false;
      }
    };
    lineMatches.__mcLineMatch552 = true;
  }

  // A3：以 vault 文本为准定位源行（优先原行号；否则取与 i0 最近的命中行；无 i0 取第一个）
  async function tnLocateLine552(ev) {
    try {
      if (!ev || !ev.path) return { ok: false, idx: -1, arr: null };
      var text = '';
      try {
        if (ctxRef && ctxRef.vault && typeof ctxRef.vault.read === 'function') {
          var t0 = await ctxRef.vault.read(ev.path);
          if (typeof t0 === 'string') text = t0;
        }
      } catch (eRead) { report(eRead); text = ''; }
      if (!text) {
        try { text = String(await readTextOf(ev.path) || ''); } catch (eRead2) { report(eRead2); }
      }
      if (!text) return { ok: false, idx: -1, arr: null };
      var arr = text.split('\n');
      var i0 = lineIndex0(ev);
      var idx = -1;
      if (i0 != null && i0 >= 0 && i0 < arr.length && lineMatches(arr[i0], ev)) {
        idx = i0;
      } else {
        var hits = [];
        for (var i = 0; i < arr.length; i++) {
          if (lineMatches(arr[i], ev)) hits.push(i);
        }
        if (hits.length === 1) idx = hits[0];
        else if (hits.length > 1) {
          if (i0 != null && i0 >= 0) {
            var best = hits[0], bestD = Math.abs(hits[0] - i0);
            for (var k = 1; k < hits.length; k++) {
              var d = Math.abs(hits[k] - i0);
              if (d < bestD) { best = hits[k]; bestD = d; }
            }
            idx = best;
          } else {
            idx = hits[0];
          }
        }
      }
      if (idx < 0) return { ok: false, idx: -1, arr: arr };
      ev.line = idx + 1;
      ev.lineBase = 1;
      ev.raw = arr[idx];
      return { ok: true, idx: idx, arr: arr, line: arr[idx] };
    } catch (err) {
      report(err);
      return { ok: false, idx: -1, arr: null };
    }
  }

  // A4：toggleTask 赋值包装：先定位源行，再交给原实现
  if (!toggleTask.__mcToggle552) {
    var __mcToggleBase552 = toggleTask;
    toggleTask = async function (id) {
      try {
        var ev = findEvent(id);
        if (ev && ev.writable && !ev.virtual && ev.path && ev.line != null) {
          await tnLocateLine552(ev);
        }
      } catch (e) { report(e); }
      return __mcToggleBase552.apply(this, arguments);
    };
    toggleTask.__mcToggle552 = true;
  }

  // A5：deleteTask 完整覆盖（只读 / 不可写 / 无 raw 回落原实现）
  if (!deleteTask.__mcDelete552) {
    var __mcDeleteBase552 = deleteTask;
    deleteTask = async function (ev) {
      try {
        if (!ev || ev.virtual || !ev.writable || !ev.raw) {
          return __mcDeleteBase552.apply(this, arguments);
        }
        if (ev.path == null || ev.line == null) return;
        var res = await tnLocateLine552(ev);
        if (!res || !res.ok) {
          toast(T('找不到对应的行，可能已被改动，请稍后再试', 'Could not locate that line — the note may have changed. Try again.'), 'error');
          return;
        }
        var arr = res.arr;
        var idx = res.idx;
        var indent = (arr[idx].match(/^\s*/) || [''])[0].length;
        var remove = 1;
        for (var i = idx + 1; i < arr.length; i++) {
          if (!arr[i].trim()) break;
          var lead = (arr[i].match(/^\s*/) || [''])[0].length;
          if (lead > indent) remove++;
          else break;
        }
        arr.splice(idx, remove);
        // 删完别留下连续空行（任务行上下常各有一条空行）
        if (arr[idx - 1] !== undefined && arr[idx] !== undefined && !arr[idx - 1].trim() && !arr[idx].trim()) arr.splice(idx, 1);
        if (ctxRef && ctxRef.vault && typeof ctxRef.vault.write === 'function') {
          await ctxRef.vault.write(ev.path, arr.join('\n'));
        } else {
          await writeLines(ev.path, arr);
        }
        try { clearOverride(ev); } catch (eClr) { report(eClr); }
        try { void persistColors(); } catch (eCol) { report(eCol); }
        invalidateDaily();
        await rebuild();
        toast(T('已删除「' + (ev.title || '未命名') + '」', 'Deleted "' + (ev.title || 'Untitled') + '"')
          + (remove > 1 ? T('（含 ' + (remove - 1) + ' 个子项）', ' (with ' + (remove - 1) + ' subtasks)') : ''));
      } catch (err) {
        try {
          toast(T('删除失败：', 'Delete failed: ') + String((err && err.message) || err), 'error');
        } catch (_) { /* noop */ }
        report(err);
      }
    };
    deleteTask.__mcDelete552 = true;
  }

  // ===================== B. 列表 / 月视图事件勾选框点击加固 =====================

  function tnEventCheckFix552() {
    try {
      if (typeof window === 'undefined' || typeof document === 'undefined' || !window.addEventListener) return;
      if (window.__mcEventCheck552) return; // 幂等
      window.__mcEventCheck552 = true;
      var last = 0;

      // 只认 .mc-event-check（不触碰 .mc-wb-check / .mc-bd-check）
      var findCheck = function (t) {
        var n = t;
        while (n && n !== window && n !== document) {
          if (n.classList && n.classList.contains && n.classList.contains('mc-event-check')) return n;
          n = n.parentElement || n.parentNode;
        }
        return null;
      };
      // 找所属事件节点并勾选
      var fire = function (check) {
        try {
          if (!check) return;
          var row = null;
          try { row = check.closest ? check.closest('[data-event-id]') : null; } catch (_c) { row = null; }
          if (!row) {
            var n = check.parentElement;
            while (n && n !== document && n !== window) {
              if (n.getAttribute && n.getAttribute('data-event-id')) { row = n; break; }
              n = n.parentElement;
            }
          }
          var id = row && row.getAttribute ? row.getAttribute('data-event-id') : '';
          if (!id) return;
          var ev = findEvent(id);
          if (!ev) return;
          if (ev.virtual || !ev.writable) {
            toast(T('该来源不支持直接勾选', 'This source cannot be checked directly'));
            return;
          }
          void toggleTask(id);
        } catch (err) { report(err); }
      };

      // mouseup：真实鼠标按下后在捕获阶段直接勾选，并阻止后续 click 再走一遍
      window.addEventListener('mouseup', function (e) {
        try {
          if (!e) return;
          if (e.button && e.button !== 0) return; // 仅左键
          var check = findCheck(e.target);
          if (!check) return;
          last = Date.now();
          if (e.stopImmediatePropagation) e.stopImmediatePropagation();
          if (e.preventDefault) e.preventDefault();
          fire(check);
        } catch (err) { report(err); }
      }, true);

      // click：mouseup 刚处理过则只拦截；脚本 .click() 无 mouseup 时在这里勾选
      window.addEventListener('click', function (e) {
        try {
          if (!e) return;
          var check = findCheck(e.target);
          if (!check) return;
          if (e.stopImmediatePropagation) e.stopImmediatePropagation();
          if (Date.now() - last < 500) return;
          if (e.preventDefault) e.preventDefault();
          fire(check);
        } catch (err) { report(err); }
      }, true);
    } catch (e) { report(e); }
  }
  tnEventCheckFix552();

  // ===================== C. 看板卡片右键菜单清理 =====================

  // 列名本地化：已知派生值用 T 映射，其余用 c.label
  function tnColLabel552(c) {
    try {
      var tp = c && c.match ? c.match.type : (c && c.type);
      var v = String(c && c.value != null ? c.value : '');
      var lb = String(c && c.label != null ? c.label : '').trim();
      if (tp === 'date') {
        if (v === 'today' || lb === 'today') return T('今天', 'Today');
        if (v === 'overdue' || lb === 'overdue') return T('已逾期', 'Overdue');
        if (v === 'upcoming' || lb === 'upcoming') return T('即将到来', 'Upcoming');
        if (v === 'undated' || lb === 'undated' || lb === '未排期') return T('未排期', 'Unscheduled');
      }
      if (tp === 'tag') return lb || (v ? '#' + v : T('标签', 'Tag'));
      if (tp === 'priority') {
        if (v === 'high' || lb === 'high' || lb === '高') return T('高', 'High');
        if (v === 'medium' || lb === 'medium' || lb === '中') return T('中', 'Medium');
        if (v === 'low' || lb === 'low' || lb === '低') return T('低', 'Low');
        return lb || T('优先级', 'Priority');
      }
      return lb || v || String((c && c.id) || '');
    } catch (e) { report(e); return ''; }
  }

  // 菜单 DOM 后处理：1) 移动到列去重 2) 来源行统一 3) 删除任务入口 4) 浮层回视口
  function tnMenuClean552(ev, p) {
    try {
      if (!p || !ev) return;

      // 1) 「移动到列」去重：存在状态分区时，只保留可写回且非状态的列（date / tag / priority），并排除当前列
      try {
        var secs = p.querySelectorAll('.mc-bd-pop-sec');
        var moveSec = null, grid = null, hasStatus = false;
        for (var i = 0; i < secs.length; i++) {
          var tx = String(secs[i].textContent || '').trim();
          if (!moveSec && (tx === '移动到列' || tx === 'Move to column')) {
            moveSec = secs[i];
            var nx = moveSec.nextElementSibling;
            if (nx && nx.classList && nx.classList.contains('mc-bd-pop-grid')) grid = nx;
          }
          if (tx.indexOf('状态') >= 0 || tx.indexOf('Status') >= 0) hasStatus = true;
        }
        if (moveSec && grid && hasStatus && !moveSec.__mcMoveClean552) {
          moveSec.__mcMoveClean552 = true;
          // 旧按钮全部清掉重建
          while (grid.firstChild) grid.removeChild(grid.firstChild);
          var b = boardActive();
          var all = b ? boardColumns(b, boardEvents()) : [];
          var curCol = null;
          try { curCol = boardColumnFor(ev, all); } catch (_cf) { curCol = null; }
          var curId = curCol ? String(curCol.id) : '';
          var statusTxt = ['状态', 'Status', '待办', 'Todo', '进行中', 'In progress', '已完成', 'Done', '已取消', 'Cancelled'];
          var allowed = [];
          for (var j = 0; j < all.length; j++) {
            var c = all[j];
            if (!c) continue;
            var tp = c.match ? c.match.type : c.type;
            if (tp !== 'date' && tp !== 'tag' && tp !== 'priority') continue;
            if (String(c.id) === '__none') continue;
            if (curId && String(c.id) === curId) continue;
            var lb = String(c.label == null ? '' : c.label).trim();
            if (statusTxt.indexOf(lb) >= 0) continue;
            allowed.push(c);
          }
          for (var k = 0; k < allowed.length; k++) {
            (function (col) {
              var btn = el('button', 'mc-bd-pop-opt', tnColLabel552(col));
              btn.type = 'button';
              btn.addEventListener('click', function (e2) {
                try {
                  if (e2 && e2.stopPropagation) e2.stopPropagation();
                  void boardDrop(ev.id, col);
                  if (p.__mcClose) p.__mcClose();
                } catch (err) { report(err); }
              });
              grid.append(btn);
            })(allowed[k]);
          }
          if (!allowed.length) {
            if (moveSec.parentNode) moveSec.parentNode.removeChild(moveSec);
            if (grid.parentNode) grid.parentNode.removeChild(grid);
          }
        }
      } catch (err1) { report(err1); }

      // 2) 「来源」统一为与今日工作台 ⋯ 菜单一致的行样式（点击逻辑不动）
      try {
        var srcBtn = p.querySelector('.mc-bd-pop-src');
        if (srcBtn) {
          srcBtn.textContent = T('来源', 'Source');
          if (srcBtn.classList) srcBtn.classList.add('mc-bd-pop-srcrow');
          srcBtn.title = String(ev.path || '') + (ev.line != null ? ':' + ev.line : '') + ' · ' + T('打开来源笔记', 'Open source note');
          // 移除紧邻其后的路径提示节点（class 含 mc-bd-pop-hint 且文本含 ev.path）
          var pathStr = String(ev.path || '');
          if (pathStr) {
            var next = srcBtn.nextElementSibling;
            while (next && next.classList && next.classList.contains('mc-bd-pop-hint') && String(next.textContent || '').indexOf(pathStr) >= 0) {
              var nn = next.nextElementSibling;
              if (next.parentNode) next.parentNode.removeChild(next);
              next = nn;
            }
          }
          // 若其前一个兄弟是「来源 / Source」分区标题，一并移除
          var prevSec = srcBtn.previousElementSibling;
          if (prevSec && prevSec.classList && prevSec.classList.contains('mc-bd-pop-sec')) {
            var pt = String(prevSec.textContent || '').trim();
            if (pt === '来源' || pt === 'Source') {
              if (prevSec.parentNode) prevSec.parentNode.removeChild(prevSec);
            }
          }
        }
      } catch (err2) { report(err2); }

      // 3) 删除任务（仅可写、非虚拟、有路径与行号；只读卡不添加）
      try {
        if (ev && ev.writable && !ev.virtual && ev.path && ev.line != null && !p.querySelector('.mc-bd-pop-del552')) {
          var sep = el('div', 'mc-bd-pop-sep552');
          var del = el('button', 'mc-bd-pop-item mc-bd-pop-del552', T('删除任务', 'Delete task'));
          del.type = 'button';
          del.title = T('从笔记里删除这一行（子项一并删除）', 'Delete this line from the note (subtasks included)');
          var armed = false, timer = 0;
          var disarm = function () {
            try {
              armed = false;
              if (timer) { clearTimeout(timer); timer = 0; }
              if (del.classList) del.classList.remove('is-armed');
              del.textContent = T('删除任务', 'Delete task');
            } catch (eD) { report(eD); }
          };
          del.addEventListener('click', function (e3) {
            try {
              if (e3 && e3.stopPropagation) e3.stopPropagation();
              if (!armed) {
                // 两次点击确认
                armed = true;
                if (del.classList) del.classList.add('is-armed');
                del.textContent = T('确认删除？', 'Confirm?');
                if (timer) clearTimeout(timer);
                timer = setTimeout(disarm, 3200);
                return;
              }
              disarm();
              if (p.__mcClose) p.__mcClose();
              void deleteTask(ev);
            } catch (err) { report(err); }
          });
          // 插入位置：拖放诊断之前，否则浮层末尾
          var probe = p.querySelector('.mc-tn-probe-open');
          if (probe && probe.parentNode === p) {
            p.insertBefore(sep, probe);
            p.insertBefore(del, probe);
          } else {
            p.append(sep);
            p.append(del);
          }
        }
      } catch (err3) { report(err3); }

      // 4) 浮层内容变化后挪回视口
      if (typeof tnMenuReposition550 === 'function') tnMenuReposition550(p);
    } catch (e) { report(e); }
  }

  if (!boardCardMenu.__mcMenuClean552) {
    var __mcMenuCleanBase552 = boardCardMenu;
    boardCardMenu = function (ev, card, e) {
      try { __mcMenuCleanBase552.apply(this, arguments); } catch (err) { report(err); }
      try {
        if (typeof document === 'undefined') return;
        if (!ev) return;
        var p = document.querySelector('.mc-bd-popup.is-anchored') || document.querySelector('.mc-bd-popup');
        if (!p) return;
        tnMenuClean552(ev, p);
      } catch (err2) { report(err2); }
    };
    boardCardMenu.__mcMenuClean552 = true;
  }

  // ===================== D. 允许删除最后一个看板 + 空态 =====================

  // D1：boardConfigs 覆盖：JSON 解析出数组（含空数组）就照实返回，不再回落默认看板
  if (!boardConfigs.__mcBoardEmpty552) {
    boardConfigs = function () {
      try {
        var raw = String(settings.boardJson || '').trim();
        if (!raw) return defaultBoards();
        try {
          var v = JSON.parse(raw);
          var arr = Array.isArray(v) ? v : (v && Array.isArray(v.boards) ? v.boards : null);
          if (!arr) return defaultBoards();
          return arr.filter(function (b) { return b && b.id; }).map(boardNormalizeBoard);
        } catch (_) { return defaultBoards(); }
      } catch (e) { report(e); return defaultBoards(); }
    };
    boardConfigs.__mcBoardEmpty552 = true;
  }

  // D2：boardActive 覆盖：看板列表为空时清空 active 并返回 null
  if (!boardActive.__mcBoardEmpty552) {
    boardActive = function () {
      try {
        var list = boardConfigs();
        if (!list || !list.length) { boardState.active = ''; return null; }
        for (var i = 0; i < list.length; i++) if (list[i].id === boardState.active) return list[i];
        boardState.active = list[0].id;
        return list[0];
      } catch (e) { report(e); return null; }
    };
    boardActive.__mcBoardEmpty552 = true;
  }

  // D3：boardFilter 包装：没有激活看板时一律不通过
  if (!boardFilter.__mcBoardFilterEmpty552) {
    var __mcBoardFilterBase552 = boardFilter;
    boardFilter = function (ev) {
      try {
        if (!boardActive()) return false;
      } catch (e) { report(e); return false; }
      return __mcBoardFilterBase552.apply(this, arguments);
    };
    boardFilter.__mcBoardFilterEmpty552 = true;
  }

  // D4：boardColumns 包装：board 为空返回空数组
  if (!boardColumns.__mcBoardColsEmpty552) {
    var __mcBoardColumnsBase552 = boardColumns;
    boardColumns = function (board, events) {
      try {
        if (!board) return [];
      } catch (e) { report(e); return []; }
      return __mcBoardColumnsBase552.apply(this, arguments);
    };
    boardColumns.__mcBoardColsEmpty552 = true;
  }

  // D5：renderBoardView 包装：没有看板时渲染空态 + 新建入口
  if (!renderBoardView.__mcBoardEmptyView552) {
    var __mcRenderBoardBase552 = renderBoardView;
    renderBoardView = function (host, range) {
      try {
        var b = boardActive();
        if (!b) {
          if (!host) return;
          var box = el('div', 'mc-bd mc-bd-empty552');
          box.append(el('div', 'mc-bd-empty-msg552', T('还没有看板视图', 'No board views yet')));
          var add = el('button', 'mc-bd-empty-add552 mc-tn-boardact', T('＋ 新建看板', '+ New board'));
          add.type = 'button';
          add.addEventListener('click', function (e) {
            try {
              if (e && e.stopPropagation) e.stopPropagation();
              tnBoardNewPopup(add, function () {
                try { drawCalendar(); } catch (errD) { report(errD); }
              });
            } catch (err) { report(err); }
          });
          box.append(add);
          host.append(box);
          return;
        }
      } catch (e) { report(e); }
      return __mcRenderBoardBase552.apply(this, arguments);
    };
    renderBoardView.__mcBoardEmptyView552 = true;
  }

  // 预设解绑：boardId 指向被删看板的预设清空 boardId；停在 board 视图的退回 month
  function tnBoardPresetUnlink552(sid) {
    try {
      var idStr = String(sid == null ? '' : sid);
      if (!idStr) return;
      var presets = tnPresets();
      var changed = false;
      for (var i = 0; i < presets.length; i++) {
        if (String(presets[i].boardId || '') === idStr) {
          presets[i].boardId = '';
          if (presets[i].view === 'board') presets[i].view = 'month';
          changed = true;
        }
      }
      if (changed) tnSavePresets(presets);
    } catch (e) { report(e); }
  }

  // D6：tnViewTabMenu 包装：记录当前浮层对应的类型 / id，供 D7 兜底删除识别
  if (!tnViewTabMenu.__mcTabMenu552) {
    var __mcTabMenuBase552 = tnViewTabMenu;
    tnViewTabMenu = function (kind, id, point) {
      try {
        if (typeof window !== 'undefined') window.__mcTabMenu552 = { kind: kind, id: String(id == null ? '' : id) };
      } catch (e) { report(e); }
      try {
        __mcTabMenuBase552.apply(this, arguments);
      } catch (e2) { report(e2); }
      try {
        // kind === 'board' 时浮层保持原有可操作性，这里无需额外改动
      } catch (e3) { report(e3); }
    };
    tnViewTabMenu.__mcTabMenu552 = true;
  }

  // D7：标签管理浮层删除兜底：仅剩一个看板时允许删除（原逻辑会 toast「至少保留一个」）
  function tnTabMenuDelFix552() {
    try {
      if (typeof window === 'undefined' || typeof document === 'undefined' || !window.addEventListener) return;
      if (window.__mcTabMenuDel552) return; // 幂等
      window.__mcTabMenuDel552 = true;
      window.addEventListener('click', function (e) {
        try {
          var t = e && e.target;
          var btn = (t && t.closest) ? t.closest('.mc-tn-tabmenu-del') : null;
          if (!btn) return;
          var info = window.__mcTabMenu552;
          if (!info || info.kind !== 'board') return;
          var list = boardConfigs();
          if (list.length > 1) return; // 多于一个：交给原逻辑
          var sid = String(info.id == null ? '' : info.id);
          var rest = [];
          for (var i = 0; i < list.length; i++) {
            if (String(list[i].id) !== sid) rest.push(list[i]);
          }
          saveBoards(rest);
          tnBoardPresetUnlink552(sid);
          boardState.active = rest[0] ? rest[0].id : '';
          // 关闭浮层
          try {
            var pop = (btn.closest && btn.closest('.mc-bd-popup')) || document.querySelector('.mc-bd-popup');
            if (pop) {
              if (typeof pop.__mcClose === 'function') pop.__mcClose();
              else if (pop.parentNode) pop.parentNode.removeChild(pop);
            }
          } catch (eC) { report(eC); }
          try { drawCalendar(); } catch (eD) { report(eD); }
          // 阻止原 doDelete 打出「至少保留一个看板视图」
          if (e.preventDefault) e.preventDefault();
          if (e.stopPropagation) e.stopPropagation();
          if (e.stopImmediatePropagation) e.stopImmediatePropagation();
        } catch (err) { report(err); }
      }, true);
    } catch (e) { report(e); }
  }
  tnTabMenuDelFix552();

  // D8：设置页看板卡片「删除」兜底：仅剩一个看板且按钮已进入确认态（is-armed）时自行删除
  function tnSetBcardDelFix552() {
    try {
      if (typeof window === 'undefined' || typeof document === 'undefined' || !window.addEventListener) return;
      if (window.__mcSetBcardDel552) return; // 幂等
      window.__mcSetBcardDel552 = true;
      window.addEventListener('click', function (e) {
        try {
          var t = e && e.target;
          var btn = (t && t.closest) ? t.closest('.mc-set-bcard550-del') : null;
          if (!btn) return;
          if (!btn.classList || !btn.classList.contains('is-armed')) return; // 首次点击放行，进入确认态
          var list = boardConfigs();
          if (list.length > 1) return; // 多于一个：交给原逻辑
          var card = (btn.closest && btn.closest('[data-board-id]')) || null;
          var sid = card ? String(card.getAttribute('data-board-id') || '') : '';
          var rest = [];
          if (sid) {
            for (var i = 0; i < list.length; i++) {
              if (String(list[i].id) !== sid) rest.push(list[i]);
            }
          }
          saveBoards(rest);
          tnBoardPresetUnlink552(sid);
          boardState.active = '';
          try { drawCalendar(); } catch (eD) { report(eD); }
          try {
            var page = document.querySelector('.mc-set-page');
            if (page && typeof tnBoardSettingsMount550 === 'function') tnBoardSettingsMount550(page, true);
          } catch (eM) { report(eM); }
          // 阻止原删除处理（至少保留一个 / 重复删除）
          if (e.preventDefault) e.preventDefault();
          if (e.stopPropagation) e.stopPropagation();
          if (e.stopImmediatePropagation) e.stopImmediatePropagation();
        } catch (err) { report(err); }
      }, true);
    } catch (e) { report(e); }
  }
  tnSetBcardDelFix552();

  // D9：tnBoardSettingsMount550 赋值包装：看板卡片为空时追加空态提示
  if (!tnBoardSettingsMount550.__mcSetMount552) {
    var __mcSetMountBase552 = tnBoardSettingsMount550;
    tnBoardSettingsMount550 = function (container, force) {
      var r = __mcSetMountBase552.apply(this, arguments);
      try {
        var page = container || (typeof document !== 'undefined' ? document.querySelector('.mc-set-page') : null);
        if (!page || !page.querySelectorAll) return r;
        var boxes = page.querySelectorAll('.mc-set-boards550');
        for (var i = 0; i < boxes.length; i++) {
          var box = boxes[i];
          if (box.querySelector('.mc-set-bcard550')) continue;
          if (box.querySelector('.mc-set-boards550-empty')) continue; // 幂等
          box.append(el('div', 'mc-set-boards550-empty', T('还没有看板视图，点击「＋ 新建看板」创建', 'No board views yet — click "+ New board" to create one.')));
        }
      } catch (e) { report(e); }
      return r;
    };
    tnBoardSettingsMount550.__mcSetMount552 = true;
  }

  // ---------------------------------------------------------------------------
  // 5.6.0 第 24 层：范围输入增强 —— 多选 chip + 搜索 + 目录树 / #tag 建议
  //   A. 仓库索引 tnIdxCollect552 / tnIdxEnsure552（1.5s 缓存 + 订阅；window.__mcVaultIdx552）
  //   B. 组件 tnSp552(ctrl, kind)：原控件隐藏后仍是唯一数据载体（value 为逗号分隔字符串）；
  //      UI 增删改写其 value 并派发 input/change；外部改值（syncing=false 时）回同步 chips 与勾选态
  //   C. 挂载：tnDecorateScopes552 + boardPopup / tnBoardSettingsMount550 / tnViewTabMenu 包装
  //   约束：ES5 风格；try/catch 异常只 report；幂等（函数属性标记）；不引外部依赖与 SVG；
  //         用户可见文案一律 T('中文','English')；新 UI 不携带 data-scope-key / data-board-key。
  // ---------------------------------------------------------------------------

  // ---- A1：收集仓库目录集合与标签集合（异步；单源失败忽略继续；永不 reject）----
  function tnIdxCollect552() {
    return new Promise(function (resolve) {
      var dirs = Object.create(null);
      var tags = Object.create(null);
      var settled = false;
      // 汇总并 resolve（只生效一次：Promise.all 与兜底定时器谁先到算谁）
      var finish = function () {
        if (settled) return;
        settled = true;
        var dl = [], tl = [];
        try {
          for (var k in dirs) { if (Object.prototype.hasOwnProperty.call(dirs, k)) dl.push(k); }
        } catch (_) { /* 忽略 */ }
        try {
          for (var t in tags) { if (Object.prototype.hasOwnProperty.call(tags, t)) tl.push(t); }
        } catch (_) { /* 忽略 */ }
        resolve({ dirs: dl.sort(), tags: tl.sort() });
      };
      // 文件路径 → 逐级目录（每级以 '/' 结尾，如 '日记/周记/2026/W51.md' → '日记/'、'日记/周记/'、'日记/周记/2026/'）
      var addFile = function (p) {
        try {
          var s = String(p == null ? '' : p).replace(/\\/g, '/').replace(/^(?:\.?\/)+/, '');
          var i = s.lastIndexOf('/');
          if (i <= 0) return;
          var parts = s.slice(0, i).split('/');
          var acc = '';
          for (var j = 0; j < parts.length; j++) {
            if (!parts[j]) continue;
            acc += parts[j] + '/';
            dirs[acc] = 1;
          }
        } catch (_) { /* 单个坏路径忽略 */ }
      };
      // 标签 → 去开头 #/＃、去空白；忽略空值与 color-* 主题色标记
      var addTag = function (t) {
        try {
          var s = String(t == null ? '' : t).replace(/^[#＃]+/, '').trim();
          if (!s) return;
          if (/^color-/i.test(s)) return;
          tags[s] = 1;
        } catch (_) { /* 忽略 */ }
      };
      // tags 字段形态：数组逐个 addTag / 字符串按逗号与空白拆分 / 对象取其键
      var addTagList = function (v) {
        try {
          if (v == null) return;
          if (Object.prototype.toString.call(v) === '[object Array]') {
            for (var i = 0; i < v.length; i++) addTag(v[i]);
          } else if (typeof v === 'string') {
            var parts = v.split(/[,，\s]+/);
            for (var j = 0; j < parts.length; j++) addTag(parts[j]);
          } else if (typeof v === 'object') {
            for (var k in v) { if (Object.prototype.hasOwnProperty.call(v, k)) addTag(k); }
          }
        } catch (_) { /* 忽略 */ }
      };
      // 文本里的行内 #tag（支持行首 / 空白 / 括号 / 逗号后的 #tag 与 ＃tag）
      var addTextTags = function (s) {
        try {
          var str = String(s == null ? '' : s);
          var re = /(^|[\s(（\[,，])[#＃]([A-Za-z0-9_\-一-鿿\/]+)/g;
          var m;
          while ((m = re.exec(str)) !== null) {
            addTag(m[2]);
            if (m.index === re.lastIndex) re.lastIndex++; // 防零宽匹配死循环
          }
        } catch (_) { /* 忽略 */ }
      };
      // 任务：每个源单独兜底，失败（同步抛错或 reject）都不影响其它源
      var jobs = [];
      var pushJob = function (fn) {
        try {
          jobs.push(Promise.resolve().then(fn).then(null, function () { /* 该源失败忽略 */ }));
        } catch (_) { /* 忽略 */ }
      };
      // a. 页面元数据：路径 + tags（数组 / 字符串 / 对象键）+ frontmatter.tags
      try {
        if (typeof ctxRef !== 'undefined' && ctxRef && ctxRef.meta && typeof ctxRef.meta.pages === 'function') {
          pushJob(function () {
            return Promise.resolve(ctxRef.meta.pages({})).then(function (pages) {
              try {
                var arr = (Object.prototype.toString.call(pages) === '[object Array]') ? pages : [];
                for (var i = 0; i < arr.length; i++) {
                  var p = arr[i] || {};
                  addFile(p.path);
                  addTagList(p.tags);
                  if (p.frontmatter) addTagList(p.frontmatter.tags);
                }
              } catch (_) { /* 忽略单个页面异常 */ }
            });
          });
        }
      } catch (_) { /* 忽略 */ }
      // b. 任务元数据：所属文件路径 + 正文/标题里的 #tag
      try {
        if (typeof ctxRef !== 'undefined' && ctxRef && ctxRef.meta && typeof ctxRef.meta.tasks === 'function') {
          pushJob(function () {
            return Promise.resolve(ctxRef.meta.tasks({})).then(function (tasks) {
              try {
                var arr = (Object.prototype.toString.call(tasks) === '[object Array]') ? tasks : [];
                for (var i = 0; i < arr.length; i++) {
                  var t = arr[i] || {};
                  addFile(t.path || (t.file && t.file.path));
                  addTextTags(t.text || t.title || '');
                }
              } catch (_) { /* 忽略单个任务异常 */ }
            });
          });
        }
      } catch (_) { /* 忽略 */ }
      // c. 仓库文件列表（字符串数组或 {path} 数组）
      try {
        if (typeof ctxRef !== 'undefined' && ctxRef && ctxRef.vault && typeof ctxRef.vault.list === 'function') {
          pushJob(function () {
            return Promise.resolve(ctxRef.vault.list()).then(function (res) {
              try {
                var arr = (Object.prototype.toString.call(res) === '[object Array]') ? res : [];
                for (var i = 0; i < arr.length; i++) {
                  var x = arr[i];
                  addFile(x && x.path ? x.path : x);
                }
              } catch (_) { /* 忽略 */ }
            });
          });
        }
      } catch (_) { /* 忽略 */ }
      // d. 附件列表（f.path || f.name）
      try {
        if (typeof ctxRef !== 'undefined' && ctxRef && ctxRef.vault && typeof ctxRef.vault.attachments === 'function') {
          pushJob(function () {
            return Promise.resolve(ctxRef.vault.attachments()).then(function (res) {
              try {
                var arr = (Object.prototype.toString.call(res) === '[object Array]') ? res : [];
                for (var i = 0; i < arr.length; i++) {
                  var f = arr[i] || {};
                  addFile(f.path || f.name);
                }
              } catch (_) { /* 忽略 */ }
            });
          });
        }
      } catch (_) { /* 忽略 */ }
      // 兜底：某个源长时间不返回时按已收集到的结果 resolve，避免订阅者永远等不到回调
      try { setTimeout(finish, 5000); } catch (_) { /* 忽略 */ }
      Promise.all(jobs).then(finish, finish);
    });
  }

  // ---- A2：索引缓存与订阅（1.5s 内复用；loading 期间合并订阅）----
  function tnIdxEnsure552(cb) {
    try {
      if (typeof window === 'undefined') {
        if (typeof cb === 'function') cb({ dirs: [], tags: [] });
        return;
      }
      var cache = window.__mcVaultIdx552;
      if (!cache || typeof cache !== 'object') {
        cache = { dirs: [], tags: [], at: 0, loading: false, subs: [] };
        window.__mcVaultIdx552 = cache;
      }
      if (!cache.subs) cache.subs = [];
      // 未在加载中且缓存新鲜：同步回调
      if (!cache.loading && cache.at && (Date.now() - cache.at) < 1500) {
        if (typeof cb === 'function') cb(cache);
        return;
      }
      // 订阅去重；已在加载中则等同一批回调
      if (typeof cb === 'function' && cache.subs.indexOf(cb) < 0) cache.subs.push(cb);
      if (cache.loading) return;
      cache.loading = true;
      var done = function (res) {
        try {
          cache.dirs = (res && Object.prototype.toString.call(res.dirs) === '[object Array]') ? res.dirs : [];
          cache.tags = (res && Object.prototype.toString.call(res.tags) === '[object Array]') ? res.tags : [];
          cache.at = Date.now();
          cache.loading = false;
          var subs = cache.subs.slice();
          cache.subs = [];
          for (var i = 0; i < subs.length; i++) {
            try { subs[i](cache); } catch (e1) { report(e1); }
          }
        } catch (e0) { report(e0); }
      };
      try {
        tnIdxCollect552().then(done, function () {
          done({ dirs: cache.dirs || [], tags: cache.tags || [] });
        });
      } catch (e2) {
        report(e2);
        done({ dirs: cache.dirs || [], tags: cache.tags || [] });
      }
    } catch (e) { report(e); }
  }
  if (typeof window !== 'undefined') {
    try {
      if (!window.__mcVaultIdx552) window.__mcVaultIdx552 = { dirs: [], tags: [], at: 0, loading: false, subs: [] };
      if (typeof window.__mcIdxReset552 !== 'function') {
        // 测试用：清掉缓存时间戳，下一次 tnIdxEnsure552 会重新收集
        window.__mcIdxReset552 = function () {
          try {
            if (window.__mcVaultIdx552) window.__mcVaultIdx552.at = 0;
          } catch (e) { report(e); }
        };
      }
    } catch (e) { report(e); }
  }

  // ---- B：范围选择器组件（kind: 'path' | 'tag'）----
  // 返回新建的包装节点 wrap（已把 ctrl 移到 wrap 首位、wrap 插在 ctrl 原位置）
  function tnSp552(ctrl, kind) {
    var k = (kind === 'tag') ? 'tag' : 'path';
    var wrap = el('div', 'mc-sp552 mc-sp-' + k);
    wrap.setAttribute('data-sp-kind', k);
    var parent = ctrl && ctrl.parentNode;
    if (parent) parent.insertBefore(wrap, ctrl);
    wrap.appendChild(ctrl);
    try {
      ctrl.classList.add('mc-sp-orig552');
      ctrl.setAttribute('tabindex', '-1');
    } catch (e0) { report(e0); }

    // 闭包状态
    var idxDirs = [];       // 索引返回的目录（缓存）
    var idxTags = [];       // 索引返回的标签（缓存）
    var treeOpen = false;   // 目录树是否展开
    var openMap = {};       // 树节点展开态（按 path 记录）
    var syncing = false;    // 组件写回原控件期间置真，防止自触发回环
    var sugOn = false;      // 建议区是否展开
    var blurTimer = 0;      // 失焦延时隐藏计时器

    // ---- DOM 结构：ctrl → chips → bar(in + treeBtn) → sug → tree ----
    var chipsEl = el('div', 'mc-sp-chips552');
    var barEl = el('div', 'mc-sp-bar552');
    var inEl = el('input', 'mc-sp-in552');
    inEl.type = 'text';
    inEl.placeholder = (k === 'path')
      ? T('搜索目录，回车添加', 'Search folders, Enter to add')
      : T('输入 #tag 搜索建议', 'Type to search #tags');
    barEl.appendChild(inEl);
    var treeBtnEl = null;
    if (k === 'path') {
      treeBtnEl = el('button', 'mc-sp-treebtn552', T('目录树 ▾', 'Folder tree ▾'));
      treeBtnEl.type = 'button';
      barEl.appendChild(treeBtnEl);
    }
    var sugEl = el('div', 'mc-sp-sug552 is-off');
    var treeEl = null;
    if (k === 'path') treeEl = el('div', 'mc-sp-tree552 is-off');
    wrap.appendChild(chipsEl);
    wrap.appendChild(barEl);
    wrap.appendChild(sugEl);
    if (treeEl) wrap.appendChild(treeEl);

    // ---- 工具：清空子节点 / token 解析 / 规范化 ----
    var clearNode = function (n) {
      try { if (n) n.textContent = ''; } catch (_) { /* 忽略 */ }
    };
    var getTokens = function () {
      var raw = String(ctrl.value == null ? '' : ctrl.value);
      var parts = raw.split(/[,，\n]+/);
      var out = [];
      for (var i = 0; i < parts.length; i++) {
        var t = parts[i].trim();
        if (t) out.push(t);
      }
      return out;
    };
    // path 规范化：去开头 #、去尾斜杠、补一个尾斜杠（空值返回 ''，用于与目录比较）
    var np = function (t) {
      var s = String(t == null ? '' : t).replace(/^#/, '').trim().replace(/\/+$/, '');
      return s ? s + '/' : '';
    };
    // tag 规范化：去开头 #/＃ 与空白
    var nt = function (t) {
      return String(t == null ? '' : t).replace(/^[#＃]+/, '').trim();
    };
    var normOf = function (v) { return (k === 'tag') ? nt(v) : np(v); };
    var hasTok = function (v) {
      var n = normOf(v);
      if (!n) return false;
      var list = getTokens();
      for (var i = 0; i < list.length; i++) {
        if (normOf(list[i]) === n) return true;
      }
      return false;
    };

    // ---- 写回原控件 + 增删 ----
    // write：改写原控件 value → 派发 input/change（syncing 防回环）→ 重画
    var write = function (list) {
      try {
        ctrl.value = list.join(', ');
        syncing = true;
        try {
          try { ctrl.dispatchEvent(new Event('input', { bubbles: true })); } catch (e1) { report(e1); }
          try { ctrl.dispatchEvent(new Event('change', { bubbles: true })); } catch (e2) { report(e2); }
        } finally {
          syncing = false;
        }
        render();
      } catch (e) {
        syncing = false;
        report(e);
      }
    };
    // 增：规范化后不存在才追加（path 追加规范值如 '项目/'；tag 追回去 # 后的原文）
    var addVal = function (v) {
      try {
        var n = normOf(v);
        if (!n) return;
        var list = getTokens();
        for (var i = 0; i < list.length; i++) {
          if (normOf(list[i]) === n) return; // 已存在：不重复添加
        }
        list.push(n);
        write(list);
      } catch (e) { report(e); }
    };
    // 删：按规范化值相等的第一个 token 移除
    var removeVal = function (v) {
      try {
        var n = normOf(v);
        if (!n) return;
        var list = getTokens();
        var hit = -1;
        for (var i = 0; i < list.length; i++) {
          if (normOf(list[i]) === n) { hit = i; break; }
        }
        if (hit < 0) return; // 不存在：不写不发事件
        list.splice(hit, 1);
        write(list);
      } catch (e) { report(e); }
    };

    // ---- 候选合并：索引结果 + 原控件当前 token（已保存但暂未扫描到的也能看到/勾选）----
    var mergedDirs = function () {
      var map = Object.create(null);
      var out = [];
      var i, n;
      for (i = 0; i < idxDirs.length; i++) {
        var d = String(idxDirs[i] == null ? '' : idxDirs[i]).trim();
        if (!d) continue;
        if (d.charAt(d.length - 1) !== '/') d += '/';
        if (!map[d]) { map[d] = 1; out.push(d); }
      }
      var toks = getTokens();
      for (i = 0; i < toks.length; i++) {
        n = np(toks[i]);
        if (n && !map[n]) { map[n] = 1; out.push(n); }
      }
      out.sort();
      return out;
    };
    var mergedTags = function () {
      var map = Object.create(null);
      var out = [];
      var i, n;
      for (i = 0; i < idxTags.length; i++) {
        var t = String(idxTags[i] == null ? '' : idxTags[i]).trim();
        if (!t) continue;
        if (/^[#＃]/.test(t)) t = nt(t);
        if (!t || map[t]) continue;
        map[t] = 1;
        out.push(t);
      }
      var toks = getTokens();
      for (i = 0; i < toks.length; i++) {
        n = nt(toks[i]);
        if (n && !map[n]) { map[n] = 1; out.push(n); }
      }
      return out;
    };

    // ---- chips 区 ----
    var renderChips = function () {
      try {
        clearNode(chipsEl);
        var list = getTokens();
        for (var i = 0; i < list.length; i++) {
          (function (tok) {
            var chip = el('span', 'mc-sp-chip552');
            chip.appendChild(el('span', 'mc-sp-chiptx552', (k === 'tag') ? ('#' + tok) : tok));
            var x = el('button', 'mc-sp-chipx552', '×');
            x.type = 'button';
            x.title = T('移除', 'Remove');
            x.addEventListener('click', function (e) {
              try {
                if (e && e.stopPropagation) e.stopPropagation();
                if (e && e.preventDefault) e.preventDefault();
                removeVal(tok);
              } catch (err) { report(err); }
            });
            chip.appendChild(x);
            chipsEl.appendChild(chip);
          })(list[i]);
        }
      } catch (e) { report(e); }
    };

    // ---- 建议区 ----
    // 行：data-val = 值；path 用复选框，tag 用 '#' 占位；mousedown preventDefault 保持输入框焦点；click 即 toggle
    var sugRow = function (val) {
      var row = el('div', 'mc-sp-row552');
      row.setAttribute('data-val', val);
      var selected = hasTok(val);
      var cb = null;
      if (k === 'path') {
        cb = el('input', 'mc-sp-cb552');
        cb.type = 'checkbox';
        cb.checked = selected;
        row.appendChild(cb);
      } else {
        row.appendChild(el('span', 'mc-sp-hash552', '#'));
      }
      row.appendChild(el('span', 'mc-sp-nm552', val));
      if (selected) row.classList.add('is-on');
      row.addEventListener('mousedown', function (e) {
        try { if (e && e.preventDefault) e.preventDefault(); } catch (err) { report(err); }
      });
      row.addEventListener('click', function (e) {
        try {
          if (e && e.stopPropagation) e.stopPropagation();
          var want;
          if (cb && e && e.target === cb) want = !!cb.checked;
          else want = !hasTok(val);
          // addVal / removeVal → write → render()：建议保持输入与展开态重新渲染
          if (want) addVal(val); else removeVal(val);
        } catch (err) { report(err); }
      });
      return row;
    };
    var renderSug = function () {
      try {
        clearNode(sugEl);
        if (!sugOn) { sugEl.classList.add('is-off'); return; }
        var qRaw = String(inEl.value == null ? '' : inEl.value).trim();
        var rows = [];
        var emptyMsg = '';
        var i;
        if (k === 'path') {
          if (!qRaw) { sugOn = false; sugEl.classList.add('is-off'); return; }
          var ql = qRaw.toLowerCase();
          var allDirs = mergedDirs();
          for (i = 0; i < allDirs.length; i++) {
            if (allDirs[i].toLowerCase().indexOf(ql) >= 0) rows.push(allDirs[i]);
          }
          if (!rows.length) emptyMsg = T('没有匹配的目录', 'No matching folders');
        } else {
          var qt = nt(qRaw).toLowerCase();
          var allTags = mergedTags();
          if (!qt) {
            for (i = 0; i < allTags.length && rows.length < 12; i++) rows.push(allTags[i]);
            if (!rows.length) { sugOn = false; sugEl.classList.add('is-off'); return; }
          } else {
            for (i = 0; i < allTags.length; i++) {
              if (allTags[i].toLowerCase().indexOf(qt) >= 0) rows.push(allTags[i]);
            }
            if (!rows.length) emptyMsg = T('没有匹配的 #tag', 'No matching #tags');
          }
        }
        sugEl.classList.remove('is-off');
        if (!rows.length) {
          sugEl.appendChild(el('div', 'mc-sp-empty552', emptyMsg));
          return;
        }
        for (var r = 0; r < rows.length; r++) sugEl.appendChild(sugRow(rows[r]));
      } catch (e) { report(e); }
    };

    // ---- 目录树（仅 path）----
    var nodeOpen = function (node) {
      var v = openMap[node.path];
      if (v === undefined) return node.depth <= 0; // 顶层默认展开，其余默认收起
      return !!v;
    };
    var buildTree = function (list) {
      var root = { children: [], childMap: Object.create(null), depth: -1 };
      for (var i = 0; i < list.length; i++) {
        var segs = String(list[i] || '').replace(/\/+$/, '').split('/');
        var cur = root;
        var acc = '';
        for (var j = 0; j < segs.length; j++) {
          var seg = segs[j];
          if (!seg) continue;
          acc += seg + '/';
          var child = cur.childMap[seg];
          if (!child) {
            child = { name: seg, path: acc, depth: cur.depth + 1, children: [], childMap: Object.create(null) };
            cur.childMap[seg] = child;
            cur.children.push(child);
          }
          cur = child;
        }
      }
      return root.children;
    };
    var appendTreeRow = function (node, host) {
      var row = el('div', 'mc-sp-row552');
      row.setAttribute('data-val', node.path);
      try { row.style.paddingLeft = (4 + node.depth * 12) + 'px'; } catch (_) { /* 忽略 */ }
      var hasKids = node.children.length > 0;
      var open = nodeOpen(node);
      var selected = hasTok(node.path);
      if (hasKids) {
        var caret = el('button', 'mc-sp-caret552' + (open ? ' is-open' : ''), open ? '▾' : '▸');
        caret.type = 'button';
        caret.addEventListener('click', function (e) {
          try {
            if (e && e.stopPropagation) e.stopPropagation();
            openMap[node.path] = !nodeOpen(node);
            renderTree();
          } catch (err) { report(err); }
        });
        row.appendChild(caret);
      } else {
        row.appendChild(el('span', 'mc-sp-caret552 is-leaf', '▸'));
      }
      var cb = el('input', 'mc-sp-cb552');
      cb.type = 'checkbox';
      cb.checked = selected;
      if (!selected) {
        var toks = getTokens();
        for (var i = 0; i < toks.length; i++) {
          var n = np(toks[i]);
          if (n && n !== node.path && n.indexOf(node.path) === 0) { cb.indeterminate = true; break; }
        }
      }
      cb.addEventListener('change', function (e) {
        try {
          if (e && e.stopPropagation) e.stopPropagation();
          if (cb.checked) addVal(node.path); else removeVal(node.path);
        } catch (err) { report(err); }
      });
      row.appendChild(cb);
      row.appendChild(el('span', 'mc-sp-nm552', node.name + '/'));
      if (selected) row.classList.add('is-on');
      row.addEventListener('click', function (e) {
        try {
          var t = e && e.target;
          if (t === cb) return;
          if (t && t.closest && t.closest('.mc-sp-caret552')) return;
          if (hasTok(node.path)) removeVal(node.path); else addVal(node.path);
        } catch (err) { report(err); }
      });
      host.appendChild(row);
      if (open && hasKids) {
        for (var c = 0; c < node.children.length; c++) appendTreeRow(node.children[c], host);
      }
    };
    var renderTree = function () {
      try {
        if (!treeEl) return;
        if (treeBtnEl) {
          treeBtnEl.textContent = treeOpen ? T('目录树 ▴', 'Folder tree ▴') : T('目录树 ▾', 'Folder tree ▾');
          if (treeOpen) treeBtnEl.classList.add('is-on'); else treeBtnEl.classList.remove('is-on');
        }
        // 收起时不渲染（dirs 超过 400 时也只在展开后才构建树，控制开销）
        if (!treeOpen) { treeEl.classList.add('is-off'); return; }
        treeEl.classList.remove('is-off');
        clearNode(treeEl);
        var dirs = mergedDirs();
        if (!dirs.length) {
          treeEl.appendChild(el('div', 'mc-sp-empty552', T('暂无可选目录（仓库内还没有子目录）', 'No folders available yet')));
          return;
        }
        var nodes = buildTree(dirs);
        for (var i = 0; i < nodes.length; i++) appendTreeRow(nodes[i], treeEl);
      } catch (e) { report(e); }
    };

    // ---- 整体重画（chips + 树 + 建议；异常各自 report，不向外抛）----
    var render = function () {
      try { renderChips(); } catch (e1) { report(e1); }
      try { renderTree(); } catch (e2) { report(e2); }
      try { renderSug(); } catch (e3) { report(e3); }
    };

    // ---- 搜索框逻辑 ----
    // 按当前输入刷新建议：path 空输入隐藏；tag 空输入显示前 12 个候选（若有）
    var refreshSug = function () {
      try {
        var q = String(inEl.value == null ? '' : inEl.value).trim();
        if (k === 'path') {
          if (!q) { sugOn = false; renderSug(); return; }
          sugOn = true;
          renderSug();
        } else {
          if (!q && !mergedTags().length) { sugOn = false; renderSug(); return; }
          sugOn = true;
          renderSug();
        }
      } catch (e) { report(e); }
    };
    // 提交当前输入并清空（Enter / 逗号共用）
    var commitInput = function () {
      try {
        var raw = String(inEl.value == null ? '' : inEl.value).trim();
        if (raw) {
          if (k === 'path') {
            var v = raw;
            if (v.charAt(v.length - 1) !== '/') v += '/';
            addVal(v);
          } else {
            addVal(raw); // 去 # 由 nt 规范化处理
          }
        }
        inEl.value = '';
        refreshSug();
      } catch (e) { report(e); }
    };
    inEl.addEventListener('keydown', function (e) {
      try {
        if (!e) return;
        if (e.isComposing || e.keyCode === 229) return; // 输入法组合中不拦截
        var key = e.key;
        if (key === 'Enter') {
          // 绝不触发外层浮层的创建提交或表单动作
          if (e.preventDefault) e.preventDefault();
          if (e.stopPropagation) e.stopPropagation();
          commitInput();
          return;
        }
        if (key === ',' || key === '，' || key === '、') {
          if (e.preventDefault) e.preventDefault();
          if (e.stopPropagation) e.stopPropagation();
          commitInput();
          return;
        }
        if (key === 'Backspace' && String(inEl.value == null ? '' : inEl.value) === '') {
          var list = getTokens();
          if (list.length) {
            if (e.preventDefault) e.preventDefault();
            list.pop();
            write(list);
            refreshSug();
          }
          return;
        }
        if (key === 'Escape') {
          var pop = null;
          try { pop = wrap.closest ? wrap.closest('.mc-bd-popup') : null; } catch (_) { pop = null; }
          if (pop && typeof pop.__mcClose === 'function') {
            if (e.stopPropagation) e.stopPropagation();
            if (e.preventDefault) e.preventDefault();
            pop.__mcClose();
          }
        }
      } catch (err) { report(err); }
    });
    inEl.addEventListener('input', function () {
      try { refreshSug(); } catch (e) { report(e); }
    });
    inEl.addEventListener('focus', function () {
      try {
        if (blurTimer) { clearTimeout(blurTimer); blurTimer = 0; }
        if (k === 'tag') refreshSug(); // tag 聚焦即展开（空输入显示前 12 个候选）
      } catch (e) { report(e); }
    });
    inEl.addEventListener('blur', function () {
      try {
        if (blurTimer) clearTimeout(blurTimer);
        blurTimer = setTimeout(function () {
          blurTimer = 0;
          try { sugOn = false; renderSug(); } catch (e) { report(e); }
        }, 150);
      } catch (e) { report(e); }
    });
    if (treeBtnEl) {
      treeBtnEl.addEventListener('click', function (e) {
        try {
          if (e && e.stopPropagation) e.stopPropagation();
          treeOpen = !treeOpen;
          renderTree();
        } catch (err) { report(err); }
      });
    }

    // ---- 外部改值同步：脚本改 ctrl.value 后派发 input/change 时重画 chips 与勾选态 ----
    var onExternal = function () {
      try {
        if (syncing) return; // 组件自身写回引起的派发：忽略
        render();
      } catch (e) { report(e); }
    };
    try {
      ctrl.addEventListener('input', onExternal);
      ctrl.addEventListener('change', onExternal);
    } catch (e) { report(e); }

    // ---- 数据接入：先以当前 token 立即渲染一次，索引回来后再补全树与候选 ----
    render();
    try {
      tnIdxEnsure552(function (cache) {
        try {
          idxDirs = (cache && Object.prototype.toString.call(cache.dirs) === '[object Array]') ? cache.dirs : [];
          idxTags = (cache && Object.prototype.toString.call(cache.tags) === '[object Array]') ? cache.tags : [];
          if (wrap.isConnected !== false) render();
        } catch (e) { report(e); }
      });
    } catch (e) { report(e); }
    return wrap;
  }

  // ---- C1：统一装饰入口（幂等：按 ctrl.__mcSp552 跳过）----
  function tnDecorateScopes552(root) {
    try {
      if (!root || !root.querySelectorAll) return;
      var list = root.querySelectorAll('textarea.mc-tn-scope-area[data-scope-key], textarea.mc-set-bcard550-area[data-board-key], input.mc-tn-scope-input[data-scope-key], input.mc-bd-input.mc-tn-scope-input');
      for (var i = 0; i < list.length; i++) {
        (function (ctrl) {
          try {
            if (!ctrl || ctrl.__mcSp552) return;
            var key = ctrl.getAttribute('data-scope-key') || ctrl.getAttribute('data-board-key') || '';
            if (!/^(includePaths|excludePaths|includeTags|excludeTags)$/.test(key)) return;
            var kind = /Paths$/.test(key) ? 'path' : 'tag';
            if (!ctrl.parentNode) return;
            tnSp552(ctrl, kind);
            ctrl.__mcSp552 = true;
          } catch (e) { report(e); }
        })(list[i]);
      }
    } catch (e) { report(e); }
  }

  // ---- C2：boardPopup 包装（覆盖「新建看板浮层」等 fill 内同步建好范围行的场景）----
  if (typeof boardPopup === 'function' && !boardPopup.__mcSpWrap552) {
    var __mcBoardPopupBaseSp552 = boardPopup;
    boardPopup = function (btn, fill, point) {
      var p = null;
      try {
        p = __mcBoardPopupBaseSp552.apply(this, arguments);
      } catch (e) { report(e); }
      try {
        if (p) {
          tnDecorateScopes552(p);
          if (typeof tnMenuReposition550 === 'function') tnMenuReposition550(p);
        }
      } catch (e2) { report(e2); }
      return p;
    };
    boardPopup.__mcSpWrap552 = true;
  }

  // ---- C3：tnBoardSettingsMount550 包装（设置页看板卡片每次重建都重新装饰；装饰本身幂等）----
  if (typeof tnBoardSettingsMount550 === 'function' && !tnBoardSettingsMount550.__mcSpSettings552) {
    var __mcSetMountBaseSp552 = tnBoardSettingsMount550;
    tnBoardSettingsMount550 = function (container, force) {
      var r = null;
      try {
        r = __mcSetMountBaseSp552.apply(this, arguments);
      } catch (e) { report(e); }
      try {
        var page = container || (typeof document !== 'undefined' ? document.querySelector('.mc-set-page') : null);
        if (page && page.querySelectorAll) {
          var boxes = page.querySelectorAll('.mc-set-boards550');
          if (boxes.length) tnDecorateScopes552(boxes[boxes.length - 1]);
        }
      } catch (e2) { report(e2); }
      return r;
    };
    tnBoardSettingsMount550.__mcSpSettings552 = true;
  }

  // ---- C4：tnViewTabMenu 最外层包装（看板标签管理浮层的范围行在 boardPopup 返回后才插入，这里补装饰）----
  if (typeof tnViewTabMenu === 'function' && !tnViewTabMenu.__mcSpTabWrap552) {
    var __mcViewTabMenuBaseSp552 = tnViewTabMenu;
    tnViewTabMenu = function (kind, id, point) {
      var r = null;
      try {
        r = __mcViewTabMenuBaseSp552.apply(this, arguments);
      } catch (e) { report(e); }
      try {
        if (typeof document !== 'undefined' && document.body && document.body.querySelector) {
          var pop = document.body.querySelector('.mc-bd-popup.mc-tn-tabmenu');
          if (pop) {
            tnDecorateScopes552(pop);
            if (typeof tnMenuReposition550 === 'function') tnMenuReposition550(pop);
          }
        }
      } catch (e2) { report(e2); }
      return r;
    };
    tnViewTabMenu.__mcSpTabWrap552 = true;
  }

  // ---- 5.7.0 第 25 层 A：卡片右键菜单移除「拖放诊断」入口（5.4.1 的 wrapper 仍会追加，这里在最外层删除）----
  if (typeof boardCardMenu === 'function' && !boardCardMenu.__mcNoProbe570) {
    var __mcCardMenuNoProbe570 = boardCardMenu;
    boardCardMenu = function (ev, card, e) {
      var ret = null;
      try { ret = __mcCardMenuNoProbe570.apply(this, arguments); } catch (err) { report(err); }
      try {
        if (typeof document !== 'undefined' && document.body && document.body.querySelectorAll) {
          var diagNodes = document.body.querySelectorAll('.mc-bd-popup .mc-tn-probe-open');
          for (var i = 0; i < diagNodes.length; i++) {
            if (diagNodes[i].parentNode) diagNodes[i].parentNode.removeChild(diagNodes[i]);
          }
        }
      } catch (err2) { report(err2); }
      return ret;
    };
    boardCardMenu.__mcNoProbe570 = true;
  }

  // ---- 5.7.0 第 25 层 B：农历统一按中国农历（中文月+日）显示，英文界面不再输出 L11/3 ----
  if (typeof lunarLabel === 'function' && !lunarLabel.__mcZhLunar570) {
    lunarLabel = function (date, compact) {
      try {
        var p = lunarParts(date);
        if (!p) return '';
        var info = lunarMonthInfo(p.month);
        if (!info || !info.n) return '';
        return (info.leap ? '闰' : '') + (MONTH_WORDS[info.n] || info.n) + '月' + dayWord(p.day);
      } catch (e) { return ''; }
    };
    lunarLabel.__mcZhLunar570 = true;
  }

  // ---- 5.7.0 第 25 层 C：视图防误关（Esc 守卫 / 自打开期间忽略 onPathChange）+ report 输出 console.warn ----
  if (typeof report === 'function' && !report.__mcWarn570) {
    var __mcReport570 = report;
    report = function (err) {
      try { if (typeof console !== 'undefined' && console.warn) console.warn('[morz-calendar-tasks]', err); } catch (_) { /* noop */ }
      return __mcReport570.apply(this, arguments);
    };
    report.__mcWarn570 = true;
  }

  if (typeof window !== 'undefined') {
    if (!window.__mcEscGuard570) window.__mcEscGuard570 = { oneShot: 0, coolUntil: 0 };
    if (!window.__mcViewCloseLog) window.__mcViewCloseLog = [];
    if (!window.__mcSelfOpen570) window.__mcSelfOpen570 = { path: '', at: 0, pending: 0 };
    // 本监听在模块加载（activate 之前）注册，早于 base 在 activate 中注册的 window 捕获 onEsc
    if (!window.__mcEscGuard570Wired && typeof document !== 'undefined') {
      window.__mcEscGuard570Wired = true;
      window.addEventListener('keydown', function (e) {
        try {
          if (!e) return;
          var raw = String(e.key || '');
          if (raw !== 'Escape' && raw !== 'Esc') return;
          var g = window.__mcEscGuard570 || (window.__mcEscGuard570 = { oneShot: 0, coolUntil: 0 });
          var now = Date.now();
          var t = e.target || null;
          var editable = false;
          if (t) {
            var tag = String(t.tagName || '').toUpperCase();
            editable = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable === true;
            if (!editable && t.closest) {
              try { editable = !!t.closest('[contenteditable="true"], [contenteditable=""]'); } catch (_) { /* noop */ }
            }
          }
          var composing = e.isComposing === true || e.keyCode === 229 || e.which === 229;
          var repeat = e.repeat === true;
          var mod = !!(e.ctrlKey || e.metaKey || e.altKey);
          // 刚关掉浮层/创建栏后的连按 Esc：本次也不允许升级到关闭视图
          if (now < g.coolUntil) {
            g.oneShot = now + 200;
            return;
          }
          if (editable || composing || repeat || mod) {
            g.oneShot = now + 200;
            g.coolUntil = now + 220;
            return;
          }
          var popupOpen = false;
          try { popupOpen = (typeof openPopovers !== 'undefined' && openPopovers && openPopovers.length > 0); } catch (_) { popupOpen = false; }
          if (!popupOpen && document.body && document.body.querySelector) {
            popupOpen = !!document.body.querySelector('.mc-bd-popup, .mc-color-menu, .mc-more-pop, .mc-tn-tabmenu');
          }
          var barOpen = !!(calState && calState.container && calState.container.querySelector && calState.container.querySelector('.mc-create-bar'));
          // 本次 Esc 用于关浮层 / 创建栏（含 5.x 自绘的 .mc-bd-popup，它们不在 base 的 openPopovers 里）：
          // 抑制同一事件里 base onEsc 继续走到 closeCalendarView，避免「关弹层顺手把整个视图也关了」；并冷却 360ms 防连按
          if (popupOpen || barOpen) {
            g.oneShot = now + 200;
            g.coolUntil = now + 360;
          }
        } catch (_) { /* noop */ }
      }, true);
    }
  }

  if (typeof closeCalendarView === 'function' && !closeCalendarView.__mcGuard570) {
    var __mcCloseCalendar570 = closeCalendarView;
    closeCalendarView = function () {
      try {
        var g = (typeof window !== 'undefined') ? window.__mcEscGuard570 : null;
        if (g && Date.now() < g.oneShot) return false;
        if (typeof window !== 'undefined') {
          var log = window.__mcViewCloseLog || (window.__mcViewCloseLog = []);
          var stack = '';
          try { stack = String(new Error().stack || '').slice(0, 600); } catch (_) { stack = ''; }
          log.push({ t: Date.now(), stack: stack });
          while (log.length > 20) log.shift();
        }
      } catch (_) { /* noop */ }
      return __mcCloseCalendar570.apply(this, arguments);
    };
    closeCalendarView.__mcGuard570 = true;
  }

  // 自打开（卡片「来源」/ 日历任务 / 日记等）期间：openFile 记录路径与时间；onPathChange 回调对同路径在 8 秒内（或打开未完成时）直接跳过，避免慢宿主延迟触发 yieldToNote 把视图关掉
  function tnCtxOpenGuard570() {
    if (!ctxRef || ctxRef.__mcOpenGuard570) return;
    var st = (typeof window !== 'undefined') ? (window.__mcSelfOpen570 || (window.__mcSelfOpen570 = { path: '', at: 0, pending: 0 })) : null;
    var c = ctxRef;
    if (typeof c.openFile === 'function' && !c.openFile.__mcOpenGuard570) {
      var origOpen = c.openFile;
      var wrappedOpen = function (path, opts) {
        try {
          if (st) { st.path = String(path || ''); st.at = Date.now(); st.pending = (st.pending || 0) + 1; }
          if (calState) calState.selfOpenedAt = Date.now();
        } catch (_) { /* noop */ }
        var done = function () {
          try {
            if (st) { st.pending = Math.max(0, (st.pending || 1) - 1); st.at = Date.now(); }
            if (calState) calState.selfOpenedAt = Date.now();
          } catch (_) { /* noop */ }
        };
        var p = origOpen.apply(this, arguments);
        try {
          if (p && typeof p.then === 'function') p.then(done, done);
          else done();
        } catch (_) { done(); }
        return p;
      };
      wrappedOpen.__mcOpenGuard570 = true;
      try { c.openFile = wrappedOpen; } catch (_) { /* noop */ }
    }
    var act = c.active;
    if (act && typeof act.onPathChange === 'function' && !act.onPathChange.__mcOpenGuard570) {
      var origPath = act.onPathChange;
      var wrappedPath = function (fn) {
        var wrappedFn = function (p) {
          try {
            var s = (typeof window !== 'undefined') ? window.__mcSelfOpen570 : null;
            if (p && s && s.path === String(p)) {
              if ((s.pending || 0) > 0 || (Date.now() - (s.at || 0)) < 8000) return;
            }
          } catch (_) { /* noop */ }
          return fn.apply(this, arguments);
        };
        return origPath.call(this, wrappedFn);
      };
      wrappedPath.__mcOpenGuard570 = true;
      try { act.onPathChange = wrappedPath; } catch (_) { /* noop */ }
    }
    try { c.__mcOpenGuard570 = true; } catch (_) { /* noop */ }
  }
  if (typeof refreshHostDaily === 'function' && !refreshHostDaily.__mcOpenGuard570) {
    var __mcRefreshDaily570 = refreshHostDaily;
    refreshHostDaily = function (force) {
      try { tnCtxOpenGuard570(); } catch (e) { report(e); }
      return __mcRefreshDaily570.apply(this, arguments);
    };
    refreshHostDaily.__mcOpenGuard570 = true;
  }

  // ---------------------------------------------------------------------------
  // 5.8.0 第 26 层：工作台层级树线 / 悬停父子链高亮 / 今日筛选显示已完成 / 创建任务加固
  //   A：wbEvents 覆盖（__mcWbTree580）—— 缩进栈真父子链 + 树序（根按日期/标题，后代紧跟父级，子不拆散）
  //      + completedToday（今日已完成，仅今日筛选展示）。
  //   B：wbRow 包装（__mcWbRowTree580）—— 写 data-wb-depth 与 --mc-wb-indent。
  //   C：renderWorkbench 最外层包装（__mcWbTree580）—— today 筛选追加「已完成」分组（只含今日已完成；
  //      计数仍只算未完成）；随后 tnWbTree580 生成树线（.mc-wb-guide580）与悬停父子链高亮（is-chain580）。
  //   D：drawCalendar 包装（__mcKeepBar580）—— 重绘时保留并复挂 .mc-create-bar（含焦点与光标）。
  //   E：双栏右栏迷你日历点击日期列空白处打开创建栏。
  //   F：appendToDaily 覆盖（__mcSafe580）—— 宿主无日记路径/写入失败时回落 Inbox 目标笔记或日记目录，
  //      仍失败则上抛；createTask 包装（__mcSafe580）—— 成功/失败 toast，不再静默失败。
  // ---------------------------------------------------------------------------

  // ---- A：wbEvents 覆盖（树结构 + 今日已完成） ----
  if (!wbEvents.__mcWbTree580) {
    wbEvents = function () {
      var today = dateKey(new Date());
      var hidden = String(settings.hiddenStatuses || '').split(/[,，\s]+/).filter(Boolean);
      var hiddenSources = calState.hiddenSources || {};
      var all = store.base.concat(store.backlog).filter(function (ev) {
        if (!ev || hiddenSources[ev.source]) return false;
        if (hidden.indexOf(ev.statusRaw) >= 0) return false;
        return true;
      });
      all.sort(function (a, b) {
        return String(a.path || '').localeCompare(String(b.path || '')) || ((a.line || a.start || 0) - (b.line || b.start || 0));
      });
      var stack = [];
      var lastPath = null;
      all.forEach(function (ev) {
        var ind = Number(ev.indent || 0);
        if (isNaN(ind) || ind < 0) ind = 0;
        var pth = String(ev.path || '');
        if (pth !== lastPath) { stack = []; lastPath = pth; }
        while (stack.length && stack[stack.length - 1].ind >= ind) stack.pop();
        var par = stack.length ? stack[stack.length - 1].ev : null;
        ev.__wbIndent = ind;
        ev.__wbParent = par;
        ev.__wbChildren = [];
        ev.__wbRoot = par ? (par.__wbRoot || par) : ev;
        ev.__wbDepth = par ? ((par.__wbDepth || 0) + 1) : 0;
        if (par) {
          par.__wbChildren.push(ev);
          ev.__wbDate = ev.date || par.__wbDate || '';
        } else {
          ev.__wbDate = ev.date || '';
        }
        stack.push({ ind: ind, ev: ev });
      });
      var groups = { today: [], overdue: [], unplanned: [], upcoming: [], completed: [], completedToday: [] };
      all.forEach(function (ev) {
        var d = ev.__wbDate;
        if (ev.status === 'done') {
          groups.completed.push(ev);
          if (d === today) groups.completedToday.push(ev);
        } else if (!d) groups.unplanned.push(ev);
        else if (d < today) groups.overdue.push(ev);
        else if (d === today) groups.today.push(ev);
        else groups.upcoming.push(ev);
      });
      var cmpRoot = function (a, b) {
        return String(a.__wbDate || '').localeCompare(String(b.__wbDate || '')) || String(a.title || '').localeCompare(String(b.title || ''));
      };
      var orderTree = function (list) {
        var inSet = {};
        var i;
        for (i = 0; i < list.length; i++) if (list[i]) inSet[String(list[i].id)] = true;
        var roots = [];
        for (i = 0; i < list.length; i++) {
          var ev = list[i];
          if (!ev) continue;
          var anc = ev.__wbParent;
          var hasAnc = false;
          while (anc) { if (inSet[String(anc.id)]) { hasAnc = true; break; } anc = anc.__wbParent; }
          if (!hasAnc) roots.push(ev);
        }
        roots.sort(cmpRoot);
        var out = [];
        var used = {};
        var emit = function (node) {
          if (!node || !inSet[String(node.id)] || used[String(node.id)]) return;
          used[String(node.id)] = true;
          out.push(node);
          var kids = node.__wbChildren || [];
          for (var k = 0; k < kids.length; k++) emit(kids[k]);
        };
        for (i = 0; i < roots.length; i++) emit(roots[i]);
        for (i = 0; i < list.length; i++) {
          if (list[i] && !used[String(list[i].id)]) out.push(list[i]);
        }
        return out;
      };
      ['today', 'overdue', 'unplanned', 'upcoming', 'completed', 'completedToday'].forEach(function (k) {
        groups[k] = orderTree(groups[k]);
      });
      var counts = {
        today: groups.today.length,
        overdue: groups.overdue.length,
        unplanned: groups.unplanned.length,
        all: 0
      };
      counts.all = groups.today.length + groups.overdue.length + groups.unplanned.length + groups.upcoming.length + groups.completed.length;
      groups.all = all;
      groups.counts = counts;
      groups.key = today;
      return groups;
    };
    wbEvents.__mcWbTree580 = true;
  }

  // ---- B：wbRow 包装（写层级数据） ----
  if (!wbRow.__mcWbRowTree580) {
    var __mcWbRowBase580 = wbRow;
    wbRow = function (ev, group) {
      var row = __mcWbRowBase580(ev, group);
      try {
        if (row && ev) {
          var ind = Math.min(4, Number(ev.__wbIndent || ev.indent || 0)) || 0;
          row.setAttribute('data-wb-depth', String(ind));
          row.style.setProperty('--mc-wb-indent', (ind * 16) + 'px');
          row.style.setProperty('--mc-wb-line', '12px');
          if (group) row.setAttribute('data-wb-group', String(group));
        }
      } catch (e) { report(e); }
      return row;
    };
    wbRow.__mcWbRowTree580 = true;
  }

  // ---- C：树线绘制（每级 16px、L 圆角拐角）+ 指向时只高亮「根 → 当前行」的路径线 ----
  function tnWbX580(depth) { return 12 + depth * 16; }
  var TN_WB_CY580 = 15;
  var TN_WB_R580 = 6;

  function tnWbGuide580(groupEl) {
    var rows = [];
    var raw = groupEl.querySelectorAll('.mc-wb-row[data-event-id]');
    for (var i = 0; i < raw.length; i++) {
      if (raw[i].parentNode === groupEl) rows.push(raw[i]);
    }
    if (!rows.length) return;
    var nodes = [];
    var stack = [];
    for (var r = 0; r < rows.length; r++) {
      var elRow = rows[r];
      var rawD = parseInt(elRow.getAttribute('data-wb-depth') || '0', 10);
      if (isNaN(rawD) || rawD < 0) rawD = 0;
      while (stack.length && stack[stack.length - 1].raw >= rawD) stack.pop();
      var pNode = stack.length ? stack[stack.length - 1].node : null;
      var node = { el: elRow, raw: rawD, depth: pNode ? pNode.depth + 1 : 0, parent: pNode, children: [], hasNext: false, idx: nodes.length };
      if (pNode) pNode.children.push(node);
      nodes.push(node);
      stack.push({ raw: rawD, node: node });
    }
    var roots = [];
    for (var n = 0; n < nodes.length; n++) {
      var nd = nodes[n];
      if (!nd.parent) {
        roots.push(nd);
      } else {
        var sibs = nd.parent.children;
        nd.hasNext = sibs[sibs.length - 1] !== nd;
      }
    }
    for (var ri = 0; ri < roots.length; ri++) roots[ri].hasNext = ri < roots.length - 1;

    for (var k = 0; k < nodes.length; k++) {
      var ndK = nodes[k];
      var rowEl = ndK.el;
      var oldG = rowEl.querySelector ? rowEl.querySelector('.mc-wb-guides580') : null;
      if (oldG && oldG.parentNode) oldG.parentNode.removeChild(oldG);
      rowEl.style.paddingLeft = (34 + ndK.depth * 16) + 'px';
      rowEl.style.setProperty('--mc-wb-indent', (ndK.depth * 16) + 'px');
      rowEl.setAttribute('data-wb-depth', String(ndK.depth));
      if (ndK.depth > 0) rowEl.classList.add('is-sub');
      else rowEl.classList.remove('is-sub');
    }

    for (var m = 0; m < nodes.length; m++) {
      var nd2 = nodes[m];
      var d = nd2.depth;
      var wrap = null;
      var ensureWrap = function () {
        if (wrap) return wrap;
        wrap = document.createElement('span');
        wrap.className = 'mc-wb-guides580';
        wrap.setAttribute('aria-hidden', 'true');
        wrap.style.cssText = 'position:absolute;left:0;top:0;right:0;bottom:0;pointer-events:none;z-index:0;';
        return wrap;
      };
      // 竖线段：data-wb-col580 = 所在列归属节点 idx，data-wb-row580 = 当前行节点 idx
      var addCol = function (left, top, h, colNode) {
        ensureWrap();
        var s = document.createElement('span');
        s.className = 'mc-wb-guide580 mc-wb-guide580-v';
        s.setAttribute('aria-hidden', 'true');
        s.setAttribute('data-wb-col580', String(colNode.idx));
        s.setAttribute('data-wb-row580', String(nd2.idx));
        s.style.left = left + 'px';
        s.style.top = top;
        s.style.height = h;
        wrap.appendChild(s);
      };
      // 圆角拐角 + 横线段：data-wb-edge580 = 该边指向的子节点 idx
      var addElbow = function (px2, cx2, childNode) {
        ensureWrap();
        var s = document.createElement('span');
        s.className = 'mc-wb-guide580 mc-wb-guide580-l';
        s.setAttribute('aria-hidden', 'true');
        s.setAttribute('data-wb-edge580', String(childNode.idx));
        s.style.left = px2 + 'px';
        s.style.top = (TN_WB_CY580 - TN_WB_R580) + 'px';
        s.style.height = (TN_WB_R580 + 0.75) + 'px';
        s.style.width = (cx2 - px2 + 0.75) + 'px';
        wrap.appendChild(s);
      };
      if (d > 0) {
        var px = tnWbX580(d - 1);
        var cx = tnWbX580(d);
        var par = nd2.parent;
        // 父列竖线（行顶 → 拐点圆角起点）+ 圆角横线（父列 → 本列）
        addCol(px, '0px', (TN_WB_CY580 - TN_WB_R580) + 'px', par);
        addElbow(px, cx, nd2);
        // 本行还有后续兄弟：拐点之后继续下行到行底
        if (nd2.hasNext) addCol(px, TN_WB_CY580 + 'px', 'calc(100% - ' + TN_WB_CY580 + 'px)', par);
        // 更高祖先列贯穿（归属对应祖先列，路径高亮按列判定）
        var childOnPath = par;
        var anc = par ? par.parent : null;
        while (anc) {
          if (childOnPath && childOnPath.hasNext) addCol(tnWbX580(anc.depth), '0px', '100%', anc);
          childOnPath = anc;
          anc = anc.parent;
        }
      }
      if (nd2.children.length) {
        addCol(tnWbX580(d), TN_WB_CY580 + 'px', 'calc(100% - ' + TN_WB_CY580 + 'px)', nd2);
      }
      if (wrap) {
        if (nd2.el.firstChild) nd2.el.insertBefore(wrap, nd2.el.firstChild);
        else nd2.el.appendChild(wrap);
      }
    }

    // 指向某行时只高亮「根 → 该行」的路径连线：祖先链上的进入线/下行线/贯穿列高亮，旁支与后代不高亮
    var applyChain = function (node, on) {
      try {
        if (!node || !node.el || !node.el.classList) return;
        var S = {};
        var cur = node;
        while (cur) { S[cur.idx] = true; cur = cur.parent; }
        // pc[祖先 idx] = 路径上该祖先的路径子节点 idx
        var pc = {};
        var c2 = node;
        while (c2 && c2.parent) { pc[c2.parent.idx] = c2.idx; c2 = c2.parent; }
        for (var t = 0; t < nodes.length; t++) {
          var nn = nodes[t];
          if (on && S[nn.idx]) nn.el.classList.add('is-path580');
          else nn.el.classList.remove('is-path580');
        }
        var segs = groupEl.querySelectorAll('.mc-wb-guide580');
        for (var s = 0; s < segs.length; s++) {
          var seg = segs[s];
          var lit = false;
          if (on) {
            var edge = seg.getAttribute('data-wb-edge580');
            if (edge != null) {
              lit = !!S[Number(edge)];
            } else {
              var col = seg.getAttribute('data-wb-col580');
              if (col != null) {
                var ci = Number(col);
                var rowI = Number(seg.getAttribute('data-wb-row580'));
                lit = !!S[ci] && ci !== node.idx && pc[ci] != null && rowI <= pc[ci];
              }
            }
          }
          if (lit) seg.classList.add('is-on580'); else seg.classList.remove('is-on580');
        }
        if (on) node.el.classList.add('is-chain-self580'); else node.el.classList.remove('is-chain-self580');
      } catch (e) { report(e); }
    };
    for (var q = 0; q < nodes.length; q++) {
      (function (node) {
        var rowEl2 = node.el;
        if (rowEl2.__mcChainNode580 === node) return;
        rowEl2.__mcChainNode580 = node;
        rowEl2.addEventListener('mouseenter', function () { applyChain(node, true); });
        rowEl2.addEventListener('mouseleave', function () { applyChain(node, false); });
        rowEl2.addEventListener('focusin', function () { applyChain(node, true); });
        rowEl2.addEventListener('focusout', function () { applyChain(node, false); });
      })(nodes[q]);
    }
  }

  function tnWbTree580(host) {
    try {
      if (!host || !host.querySelectorAll) return;
      var bodies = host.querySelectorAll('.mc-wb-body');
      for (var i = 0; i < bodies.length; i++) {
        var groups = bodies[i].querySelectorAll('.mc-wb-group');
        for (var g = 0; g < groups.length; g++) tnWbGuide580(groups[g]);
      }
    } catch (e) { report(e); }
  }

  // ---- C2：renderWorkbench 最外层包装（today 追加今日已完成分组 + 树线） ----
  if (!renderWorkbench.__mcWbTree580) {
    var __mcWbRenderBase580 = renderWorkbench;
    renderWorkbench = function (host) {
      try { __mcWbRenderBase580(host); } catch (e) { report(e); }
      try {
        if (!host || !host.querySelector) return;
        var f = panelState.wbFilter || 'all';
        var body = host.querySelector('.mc-wb-body');
        if (body) {
          if (f === 'today') {
            var g = wbEvents();
            var ct = (g && g.completedToday) || [];
            if (ct.length) {
              var cmpT = T('已完成', 'Completed');
              var exists = false;
              var gs = body.querySelectorAll('.mc-wb-group');
              for (var gi = 0; gi < gs.length; gi++) {
                var tn = gs[gi].querySelector ? gs[gi].querySelector('.mc-wb-group-title') : null;
                if (tn && String(tn.textContent || '').trim() === cmpT) { exists = true; break; }
              }
              if (!exists && typeof wbGroup === 'function') {
                var emptyEl = body.querySelector('.mc-wb-empty');
                if (emptyEl && emptyEl.parentNode) emptyEl.parentNode.removeChild(emptyEl);
                wbGroup(body, cmpT, ct, 'completed');
              }
            }
          }
          if (body.querySelector('.mc-wb-row') && body.querySelector('.mc-wb-empty')) {
            var em = body.querySelector('.mc-wb-empty');
            if (em && em.parentNode) em.parentNode.removeChild(em);
          }
        }
        tnWbTree580(host);
      } catch (e) { report(e); }
    };
    renderWorkbench.__mcWbTree580 = true;
  }

  // ---- D：重绘时保留创建栏（keep .mc-create-bar 并复挂焦点与光标） ----
  if (typeof drawCalendar === 'function' && !drawCalendar.__mcKeepBar580) {
    var __mcDrawBase580 = drawCalendar;
    drawCalendar = function () {
      var host = calState.container;
      var keep = null, keepFocus = false, selStart = 0, selEnd = 0;
      try {
        if (host && host.querySelector) {
          var bar = host.querySelector('.mc-create-bar');
          if (bar && bar.parentNode === host) {
            keep = bar;
            var active = (typeof document !== 'undefined') ? document.activeElement : null;
            keepFocus = !!(active && bar.contains && bar.contains(active) && String(active.tagName || '').toUpperCase() === 'INPUT');
            if (keepFocus) {
              try { selStart = active.selectionStart || 0; selEnd = active.selectionEnd || 0; } catch (_) { selStart = 0; selEnd = 0; }
            }
            bar.parentNode.removeChild(bar);
          }
        }
      } catch (e0) { keep = null; }
      var ret = __mcDrawBase580.apply(this, arguments);
      try {
        if (keep && host && host.appendChild) {
          // 还原为第一个子节点（与 showCreateBar 的插入位置一致）
          if (host.firstChild) host.insertBefore(keep, host.firstChild);
          else host.appendChild(keep);
          if (keepFocus) {
            var inp = keep.querySelector('input');
            if (inp) {
              try { inp.focus({ preventScroll: true }); } catch (_) { try { inp.focus(); } catch (_) { /* noop */ } }
              try { inp.setSelectionRange(selStart, selEnd); } catch (_) { /* noop */ }
            }
          }
        }
      } catch (e1) { report(e1); }
      return ret;
    };
    drawCalendar.__mcKeepBar580 = true;
  }

  // ---- E：双栏右栏迷你日历点击日期列空白处 -> 该日创建栏 ----
  function tnSplitDayCreate580() {
    try {
      if (typeof window === 'undefined' || !window.addEventListener || typeof document === 'undefined') return;
      if (window.__mcSplitDayCreate580) return;
      window.__mcSplitDayCreate580 = true;
      window.addEventListener('click', function (e) {
        try {
          var t = e && e.target;
          if (!t || !t.closest) return;
          if (t.closest('.mc-tn-splitblk, .mc-tn-splitmore, .mc-create-bar')) return;
          var col = t.closest('.mc-tn-splitday');
          if (!col) return;
          if (!calState || !calState.container) return;
          var key = String(col.getAttribute('data-date') || '');
          if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return;
          showCreateBar(calState.container, key, null);
        } catch (err) { report(err); }
      }, false);
    } catch (e) { report(e); }
  }
  tnSplitDayCreate580();

  // ---- F：appendToDaily 加固 + createTask 结果提示 ----
  if (typeof appendToDaily === 'function' && !appendToDaily.__mcSafe580) {
    appendToDaily = async function (dayKey, line) {
      var d = fromKey(dayKey);
      var path = '';
      try {
        if (ctxRef && ctxRef.daily && typeof ctxRef.daily.path === 'function') {
          path = await ctxRef.daily.path(d);
        }
      } catch (e0) { report(e0); }
      path = path ? String(path).replace(/\\/g, '/') : '';
      // 宿主无日记路径：优先写 Inbox 目标笔记（与侧栏快捷输入同落点），否则回落日记目录
      if (!path) {
        var inbox = String(settings.panelInbox || '').trim();
        if (inbox) {
          try {
            var ex0 = ctxRef.vault.exists ? await ctxRef.vault.exists(inbox) : true;
            if (!ex0 && ctxRef.vault.create) await ctxRef.vault.create(inbox, '');
            var cur0 = '';
            try { cur0 = String(await ctxRef.vault.read(inbox) || ''); } catch (eR0) { report(eR0); throw eR0; }
            var arr0 = cur0.split('\n');
            if (!arr0.length || (arr0.length === 1 && !arr0[0])) arr0 = [];
            var sec0 = String(settings.panelSection || '').trim().replace(/^#+\s*/, '');
            if (sec0) {
              var at0 = -1;
              for (var i0 = 0; i0 < arr0.length; i0++) {
                if (arr0[i0].trim().replace(/^#+\s*/, '') === sec0) { at0 = i0; break; }
              }
              if (at0 >= 0) {
                var j0 = at0 + 1;
                while (j0 < arr0.length && !arr0[j0].trim()) j0++;
                arr0.splice(j0, 0, line);
              } else {
                arr0.push('', '## ' + sec0, line);
              }
            } else {
              arr0.push(line);
            }
            await writeLines(inbox, arr0);
            return { path: inbox, line: Math.max(1, arr0.length) };
          } catch (eI) { report(eI); }
        }
        var dir = '';
        try { dir = typeof dailyDirToken === 'function' ? String(dailyDirToken() || '') : '日记'; } catch (_) { dir = '日记'; }
        dir = dir.replace(/^\/+|\/+$/g, '');
        path = (dir ? dir + '/' : '') + dayKey + '.md';
      }
      if (!ctxRef || !ctxRef.vault) throw new Error('vault unavailable');
      var exists = false;
      var wasCreated = false;
      try { exists = ctxRef.vault.exists ? await ctxRef.vault.exists(path) : true; } catch (e1) { report(e1); exists = false; }
      if (!exists) {
        try {
          await ctxRef.vault.create(path, '# ' + dayKey + '\n');
          wasCreated = true;
        } catch (eC) {
          var existsNow = false;
          try { existsNow = ctxRef.vault.exists ? await ctxRef.vault.exists(path) : false; } catch (_) { existsNow = false; }
          if (!existsNow) {
            try {
              if (ctxRef.vault && typeof ctxRef.vault.mkdir === 'function') {
                var segs = path.split('/').slice(0, -1);
                var cur = '';
                for (var si = 0; si < segs.length; si++) {
                  cur = cur ? cur + '/' + segs[si] : segs[si];
                  try { await ctxRef.vault.mkdir(cur); } catch (_) { /* noop */ }
                }
                await ctxRef.vault.create(path, '# ' + dayKey + '\n');
                wasCreated = true;
              } else {
                throw eC;
              }
            } catch (eM) { report(eM); throw eC; }
          }
        }
      }
      var text = '';
      try { text = await ctxRef.vault.read(path); } catch (e3) { report(e3); if (wasCreated) text = '# ' + dayKey + '\n'; else throw e3; }
      // 新建文件后若回读为空（宿主读缓存滞后），按新建内容兜底，避免后续拼接把文件标题冲掉
      if (wasCreated && !String(text || '').trim()) text = '# ' + dayKey + '\n';
      var body = String(text || '').replace(/\s*$/, '');
      var next = (body ? body + '\n' : '') + line + '\n';
      await writeLines(path, next);
      return { path: path, line: Math.max(1, next.split('\n').length - 1) };
    };
    appendToDaily.__mcSafe580 = true;
  }

  if (typeof createTask === 'function' && !createTask.__mcSafe580) {
    var __mcCreateTaskBase580 = createTask;
    createTask = async function (dayKey, minutes, title, endMinutes) {
      var ttl = String(title == null ? '' : title).trim();
      if (!ttl) return;
      try {
        await __mcCreateTaskBase580.apply(this, arguments);
        try {
          var host580 = (typeof calState !== 'undefined' && calState) ? calState.container : null;
          var bar580 = (host580 && host580.querySelector) ? host580.querySelector('.mc-create-bar') : null;
          if (bar580 && bar580.parentNode) bar580.parentNode.removeChild(bar580);
        } catch (_) { /* noop */ }
        toast(T('已创建「' + ttl + '」', 'Created "' + ttl + '"'));
      } catch (e) {
        report(e);
        toast(T('创建任务失败：' + ((e && e.message) || e), 'Failed to create task: ' + ((e && e.message) || e)), 'error');
      }
    };
    createTask.__mcSafe580 = true;
  }

  // 5.9.0 第 27 层：带时段的任务行不再只依赖宿主任务索引（仅追加；幂等）
  //   A) parseDailyText 赋值覆盖（__mcDailyTime590）：原先 sourceTasks 打开时，带显式日期的任务行
  //      一律跳过、只由宿主任务索引提供；若索引条目正文丢了时段（或索引尚未更新），该行就变成全天 /
  //      完全不可见（日 / 3 日 / 周视图只画带时刻的块）。改为只跳过「无时段」的任务行，带时段的任务行
  //      由日记正文直接产出，带完整 start/end/timeToken。
  //   B) recalcIndex 覆盖（__mcRecalcMerge590）：沿用原实现（base 先入列、origin 去重、pendingPatches、
  //      排序规则不变），仅把「同 origin 后到者直接丢弃」改为合并：后到事件带 start 而先到者没有时，
  //      把 start/end/allDay/timeToken/timeKind 补给先到者；先到者缺 end 而后者有时补 end。
  //      这样宿主任务索引与日记正文同源不重复，且任一方缺时段都能被另一方补齐。

  // 归档键：宿主任务索引 line 为 0 基、日记解析 lineBase=1 为 1 基，统一折算成 1 基的 path:line 才能同源去重
  function __mcKey590(ev) {
    if (!ev) return '';
    if (ev.path && ev.line !== null && ev.line !== undefined) {
      var ln = Number(ev.line);
      if (isFinite(ln)) return String(ev.path) + ':' + (ev.lineBase === 0 ? ln + 1 : ln);
    }
    return String(ev.origin || ev.id || '');
  }

  // ---- A) parseDailyText 覆盖（幂等标记 __mcDailyTime590） ----
  if (!parseDailyText.__mcDailyTime590) {
    parseDailyText = function (text, path, dayKey) {
      try {
        var lines = String(text || '').split('\n');
        var out = [];
        var last = null, lastIndent = -1;
        for (var i = 0; i < lines.length; i++) {
          var line = lines[i];
          if (!line.trim()) continue;
          var indent = (line.match(/^\s*/) || [''])[0].length;
          var ev = parseLine(line, dayKey, path, i + 1, true);
          if (!ev) continue;
          // 任务行一律由日记正文产出：同日同行的宿主条目由 recalcIndex 按 1 基 path:line 合并去重
          // （宿主条目优先，缺时段时由这里补 start/end）；宿主索引延迟或漏扫时，这里就是唯一来源
          if (indent > lastIndent && last) {
            last.children.push(line.trim());
            continue;
          }
          if (!ev.isTask && ev.start === null) continue;
          out.push(ev);
          last = ev;
          lastIndent = indent;
        }
        return out;
      } catch (e) {
        report(e);
        return [];
      }
    };
    parseDailyText.__mcDailyTime590 = true;
  }

  // ---- B) recalcIndex 覆盖（幂等标记 __mcRecalcMerge590） ----
  if (!recalcIndex.__mcRecalcMerge590) {
    recalcIndex = function (rangeStart, rangeEnd) {
      var all = [];
      var seenId = new Set();
      var byOrigin = {};
      function absorb(cur, inc) {
        if (!cur || !inc) return;
        var changed = false;
        if (!cur.start && inc.start) {
          cur.start = inc.start;
          cur.end = inc.end;
          cur.allDay = false;
          cur.timeToken = inc.timeToken;
          cur.timeKind = inc.timeKind;
          changed = true;
        } else if (cur.start && inc.start && inc.end && !cur.end) {
          cur.end = inc.end;
          changed = true;
        }
        // 宿主条目若丢了缩进 / 日期，也从日记正文补
        if (changed && !cur.indent && inc.indent) cur.indent = inc.indent;
        if (!cur.date && inc.date) cur.date = inc.date;
      }
      function push(list) {
        for (var i = 0; i < list.length; i++) {
          var ev = list[i];
          if (!ev) continue;
          var identity = __mcKey590(ev);
          if (identity && Object.prototype.hasOwnProperty.call(byOrigin, identity)) {
            absorb(all[byOrigin[identity]], ev);
            continue;
          }
          if (seenId.has(identity)) continue;
          seenId.add(identity);
          if (ev.id) seenId.add(ev.id);
          if (identity) byOrigin[identity] = all.length;
          all.push(ev);
        }
      }
      push(store.base);
      push(store.periodTasks);
      store.daily.forEach(function (list) { push(list); });
      store.festivals.forEach(function (list) { push(list); });

      applyPendingPatches(all);

      var byDay = new Map();
      for (var i = 0; i < all.length; i++) {
        var ev = all[i];
        if (!ev.date) continue;
        var instances = expandEvent(ev, rangeStart || fromKey('1970-01-01'), rangeEnd || addDays(new Date(), 3650));
        for (var j = 0; j < instances.length; j++) {
          var e = instances[j];
          if (!byDay.has(e.date)) byDay.set(e.date, []);
          byDay.get(e.date).push(e);
        }
      }
      byDay.forEach(function (list) {
        list.sort(function (a, b) {
          var ra = a.pType ? 1 : (a.allDay ? 2 : 0);
          var rb = b.pType ? 1 : (b.allDay ? 2 : 0);
          if (ra !== rb) return ra - rb;
          if (ra === 1) {
            var pa = PERIOD_RANK[a.pType] === undefined ? 9 : PERIOD_RANK[a.pType];
            var pb = PERIOD_RANK[b.pType] === undefined ? 9 : PERIOD_RANK[b.pType];
            if (pa !== pb) return pa - pb;
          }
          if (!a.allDay && !b.allDay && a.start && b.start) return a.start.getTime() - b.start.getTime();
          return String(a.title).localeCompare(String(b.title), 'zh-CN');
        });
      });
      store.all = all;
      store.byDay = byDay;
    };
    recalcIndex.__mcRecalcMerge590 = true;
  }

  // 5.9.0 第 27 层补丁：工作台 wbEvents 包装（幂等标记 __mcWbDaily590）
  //   工作台分组原先只读 store.base / store.backlog（宿主任务索引）。索引延迟或漏扫时，刚创建的任务
  //   在日历里已能看到、工作台却没有。这里把 store.daily 中 isTask 且未被已知事件覆盖的行补进分组。
  if (!wbEvents.__mcWbDaily590) {
    var __mcWbEventsBase590 = wbEvents;
    wbEvents = function () {
      var g = __mcWbEventsBase590.apply(this, arguments);
      try {
        if (!g) return g;
        var all = g.all || [];
        var known = {};
        var i;
        for (i = 0; i < all.length; i++) known[__mcKey590(all[i])] = true;
        var extra = [];
        store.daily.forEach(function (list) {
          for (var j = 0; j < list.length; j++) {
            var ev = list[j];
            if (!ev || !ev.isTask) continue;
            var k = __mcKey590(ev);
            if (!k || known[k]) continue;
            known[k] = true;
            extra.push(ev);
          }
        });
        if (!extra.length) return g;
        var today = dateKey(new Date());
        var addAll = 0;
        for (i = 0; i < extra.length; i++) {
          var x = extra[i];
          var d = x.date || '';
          if (x.status === 'done') {
            g.completed.push(x);
            if (d === today) g.completedToday.push(x);
          } else if (!d) {
            g.unplanned.push(x);
            g.counts.unplanned++;
          } else if (d < today) {
            g.overdue.push(x);
            g.counts.overdue++;
          } else if (d === today) {
            g.today.push(x);
            g.counts.today++;
          } else {
            g.upcoming.push(x);
          }
          addAll++;
        }
        g.counts.all += addAll;
        g.all = all.concat(extra);
      } catch (e) {
        report(e);
      }
      return g;
    };
    wbEvents.__mcWbDaily590 = true;
  }

  // 5.10.0 第 28 层：创建后立即可见（本地乐观事件）+ 无标签任务按稳定身份分色（仅追加；幂等）
  //   A) appendToDaily 包装（__mcPending510）：写入成功后用同一个 parseLine 造出事件放进 pending 队列，
  //      不依赖宿主任务索引刷新，也不依赖写入后立即回读文件（真实宿主存在 1–3s 的读/索引滞后，
  //      原来只能重启 Morz 等索引重建后才看到新建任务）。
  //   B) recalcIndex 包装（__mcPending510）：5.9.0 合并版重建 store.all / store.byDay 后，
  //      把尚未被真实事件覆盖的 pending 注入（按 1 基 path:line + 核心标题判重，真实事件到达即自动退出）。
  //   C) wbEvents 包装（__mcPending510）：未进入分组的 pending 任务按日期补进对应分组并同步计数。
  //   D) autoColorId 覆盖（__mcColor510）：无 #标签、未完成的任务按稳定身份（路径 + 核心标题）哈希到调色板，
  //      不同任务颜色分散、同一任务重启后不变色；已完成仍 slate，周期任务与其它来源维持原来源色。
  var __mcPendingNew510 = [];

  // ---- A) appendToDaily 捕获 ----
  if (typeof appendToDaily === 'function' && !appendToDaily.__mcPending510) {
    var __mcAppendBase510 = appendToDaily;
    appendToDaily = async function (dayKey, line) {
      var res = await __mcAppendBase510.apply(this, arguments);
      try {
        if (res && res.path && res.line && line) {
          var p = String(res.path).replace(/\\/g, '/');
          var ln = Number(res.line);
          try {
            if (ctxRef && ctxRef.vault && ctxRef.vault.read) {
              var curT = String(await ctxRef.vault.read(p) || '');
              var curA = curT.split('\n');
              var wantL = String(line).replace(/\s+$/, '');
              if (!curA[ln - 1] || curA[ln - 1].replace(/\s+$/, '') !== wantL) {
                for (var ri = curA.length - 1; ri >= 0; ri--) {
                  if (curA[ri].replace(/\s+$/, '') === wantL) { ln = ri + 1; break; }
                }
              }
            }
          } catch (_ln) { /* noop */ }
          var ev = parseLine(String(line), dayKey, p, ln, true);
          if (ev) {
            if (!ev.date) ev.date = dayKey;
            __mcPendingNew510 = __mcPendingNew510.filter(function (x) { return !(x.path === p && x.line === ln); });
            __mcPendingNew510.push({ path: p, line: ln, key: p + ':' + ln, ev: ev, at: Date.now() });
          }
        }
      } catch (eP) { report(eP); }
      return res;
    };
    appendToDaily.__mcPending510 = true;
  }

  // ---- B) recalcIndex 包装 ----
  if (typeof recalcIndex === 'function' && !recalcIndex.__mcPending510) {
    var __mcRecalcBase510 = recalcIndex;
    recalcIndex = function (rangeStart, rangeEnd) {
      __mcRecalcBase510.apply(this, arguments);
      try {
        if (!__mcPendingNew510.length) return;
        var now = Date.now();
        var keep = [];
        for (var i = 0; i < __mcPendingNew510.length; i++) {
          var p = __mcPendingNew510[i];
          if (now - p.at > 60000) continue;
          var hit = false;
          var pk = coreTitleOf(p.ev);
          for (var j = 0; j < store.all.length; j++) {
            var e = store.all[j];
            if (!e) continue;
            // 判重放宽到「同文件 + 同核心标题」：写入瞬间回读滞后时行号可能差一行，按 path:line 对不齐
            if (e.path === p.path && coreTitleOf(e) === pk) { hit = true; break; }
          }
          if (hit) continue;
          keep.push(p);
          store.all.push(p.ev);
          var inst = expandEvent(p.ev, rangeStart || fromKey('1970-01-01'), rangeEnd || addDays(new Date(), 3650));
          for (var k = 0; k < inst.length; k++) {
            var ins = inst[k];
            if (!ins.date) continue;
            if (!store.byDay.has(ins.date)) store.byDay.set(ins.date, []);
            store.byDay.get(ins.date).push(ins);
          }
        }
        __mcPendingNew510 = keep;
      } catch (eR) { report(eR); }
    };
    recalcIndex.__mcPending510 = true;
  }

  // ---- C) wbEvents 包装 ----
  if (typeof wbEvents === 'function' && !wbEvents.__mcPending510) {
    var __mcWbBase510 = wbEvents;
    wbEvents = function () {
      var g = __mcWbBase510.apply(this, arguments);
      try {
        if (!g || !__mcPendingNew510.length) return g;
        var today = dateKey(new Date());
        for (var i = 0; i < __mcPendingNew510.length; i++) {
          var ev = __mcPendingNew510[i].ev;
          if (!ev || !ev.isTask) continue;
          var inAll = false;
          var evK = coreTitleOf(ev);
          for (var j = 0; j < g.all.length; j++) {
            var ge = g.all[j];
            if (ge && ge.path === ev.path && coreTitleOf(ge) === evK) { inAll = true; break; }
          }
          if (inAll) continue;
          var d = ev.date || '';
          if (ev.status === 'done') {
            g.completed.push(ev);
            if (d === today) g.completedToday.push(ev);
          } else if (!d) { g.unplanned.push(ev); g.counts.unplanned++; }
          else if (d < today) { g.overdue.push(ev); g.counts.overdue++; }
          else if (d === today) { g.today.push(ev); g.counts.today++; }
          else { g.upcoming.push(ev); }
          g.all.push(ev);
          g.counts.all++;
        }
      } catch (eW) { report(eW); }
      return g;
    };
    wbEvents.__mcPending510 = true;
  }

  // ---- D) 无标签任务稳定分色 ----
  if (typeof autoColorId === 'function' && !autoColorId.__mcColor510) {
    autoColorId = function (ev) {
      if (settings.colorMode === 'single') return PALETTE_MAP[settings.accentColor] ? settings.accentColor : 'blue';
      var tag = tagOf(ev);
      if (tag) return tagColorId(tag);
      if (ev && ev.status === 'done') return 'slate';
      if (ev && !ev.pType && (ev.isTask || ev.source === 'task' || ev.source === 'daily')) {
        var pool = ['blue', 'violet', 'pink', 'rose', 'amber', 'emerald', 'teal'];
        return pool[hashStr('task:' + sigKeyOf(ev)) % pool.length];
      }
      return SOURCE_COLOR[ev && ev.source] || 'blue';
    };
    autoColorId.__mcColor510 = true;
  }

  // 5.11.0 第 29 层：点击任务卡片不再切换完成状态（只认复选框 / 菜单按钮 / 键盘），并拦截卡片上的双击切换
  //   A：window 捕获 click 记录本次点击是否为可切换控件，toggleTask 最外层包装据此拦掉整卡 click 触发的切换
  //   B：window 捕获 dblclick 阻止卡片/时间块/看板卡/工作台行上的双击切换（复选框上的双击不拦）
  (function () {
    try {
      if (typeof window === 'undefined' || typeof document === 'undefined') return;
      if (window.__mcCardToggleGuard511) return;
      window.__mcCardToggleGuard511 = true;
      var ALLOW_SEL = '.mc-wb-check,.mc-event-check,.mc-block-check,.mc-bd-check,.mc-tn-hollow-btn,button,[role="checkbox"],input,a,.mc-bd-grip';
      var CARD_SEL = '.mc-wb-row,.mc-event,.mc-block,.mc-bd-card,.mc-tn-splitrow,.mc-tn-splitblk,.mc-list-row,.mc-list-event';
      window.addEventListener('click', function (e) {
        try {
          var t = e && e.target;
          if (!t || !t.closest) return;
          if (t.closest(ALLOW_SEL)) window.__mcClickAllow511 = true;
          else if (t.closest(CARD_SEL)) window.__mcClickAllow511 = false;
          else window.__mcClickAllow511 = undefined;
          window.setTimeout(function () { window.__mcClickAllow511 = undefined; }, 0);
        } catch (_) { /* noop */ }
      }, true);
      window.addEventListener('dblclick', function (e) {
        try {
          var t = e && e.target;
          if (!t || !t.closest) return;
          if (t.closest('.mc-wb-check,.mc-event-check,.mc-block-check,.mc-bd-check')) return;
          if (!t.closest(CARD_SEL)) return;
          if (e.preventDefault) e.preventDefault();
          if (e.stopImmediatePropagation) e.stopImmediatePropagation();
        } catch (_) { /* noop */ }
      }, true);
    } catch (e) { report(e); }
  })();

  if (!toggleTask.__mcCardGuard511) {
    var __mcToggleBase511 = toggleTask;
    toggleTask = async function (id) {
      try {
        if (window.__mcClickAllow511 === false) return;
      } catch (_) { /* noop */ }
      return __mcToggleBase511.apply(this, arguments);
    };
    toggleTask.__mcCardGuard511 = true;
  }

  // 5.12.0 第 30 层：日历 / 看板 模式切换改为工具栏最左的分段开关（日历 | 看板），视图下拉只保留日历视图
  //   - 原 5.1.1 的 .mc-bd-switch 单按钮保留在 DOM 但由 CSS 隐藏，不再作为入口
  //   - 分段按钮常驻工具栏最左，当前模式高亮（is-on + aria-pressed），中英文跟随 T()
  //   - 视图下拉移除 value="board" 的 option；看板态下拉与导航按钮仍由既有 is-board / mc-tn-sel-hide 规则隐藏
  //   - 进入看板时记录最后日历视图（calState.__mcLastCal512 与 boardState.returnView），返回时恢复并清掉双栏（与旧行为一致）
  function tnModeSync512() {
    try {
      var bar = calState.toolbar;
      tnLockBox512(bar);
      if (!bar) return;
      var sel = bar.querySelector ? bar.querySelector('.mc-view-select') : null;
      if (sel && !sel.__mcNoBoard512) {
        sel.__mcNoBoard512 = true;
        var opts = sel.options || [];
        for (var i = opts.length - 1; i >= 0; i--) {
          if (opts[i].value === 'board') { if (opts[i].parentNode) opts[i].parentNode.removeChild(opts[i]); }
        }
        if (sel.value === 'board') sel.value = calState.__mcLastCal512 || 'month';
      }
      var on = calState.view === 'board';
      if (!on && VIEW_LABELS[calState.view]) calState.__mcLastCal512 = calState.view;
      if (on) viewState.split = false;
      var seg = bar.__mcModeSeg512;
      if (!seg || !seg.parentNode) {
        seg = el('div', 'mc-mode-seg');
        seg.setAttribute('role', 'group');
        var bCal = el('button', 'mc-mode-btn', T('日历', 'Calendar'));
        bCal.type = 'button';
        bCal.setAttribute('data-mc-mode', 'calendar');
        var bBd = el('button', 'mc-mode-btn', T('看板', 'Board'));
        bBd.type = 'button';
        bBd.setAttribute('data-mc-mode', 'board');
        bCal.addEventListener('click', function () { tnModeGo512('calendar'); });
        bBd.addEventListener('click', function () { tnModeGo512('board'); });
        seg.append(bCal, bBd);
        bar.insertBefore(seg, bar.firstChild);
        bar.__mcModeSeg512 = seg;
      }
      var kids = seg.children;
      for (var k = 0; k < kids.length; k++) {
        var m = kids[k].getAttribute('data-mc-mode');
        var active = m === 'board' ? on : !on;
        kids[k].classList.toggle('is-on', active);
        kids[k].setAttribute('aria-pressed', active ? 'true' : 'false');
        kids[k].textContent = m === 'board' ? T('看板', 'Board') : T('日历', 'Calendar');
        kids[k].title = m === 'board' ? T('切换到任务看板', 'Switch to the task board') : T('切换到日历视图', 'Switch to the calendar view');
      }
    } catch (e) { report(e); }
  }
  function tnLockBox512(bar) {
    try {
      if (!bar || !bar.querySelectorAll) return;
      var list = bar.querySelectorAll('.toolbar-button, .mc-view-select, .mc-mode-btn');
      for (var i = 0; i < list.length; i++) {
        var n = list[i];
        var cl = n.classList;
        if (cl && cl.contains('mc-view-select')) {
          n.style.setProperty('box-sizing', 'border-box', 'important');
          n.style.setProperty('padding', '2px 6px', 'important');
          n.style.setProperty('min-height', '26px', 'important');
          n.style.setProperty('flex', '0 0 auto', 'important');
          n.style.setProperty('height', 'auto', 'important');
          n.style.setProperty('line-height', '1.2', 'important');
          continue;
        }
        if (cl && cl.contains('mc-mode-btn')) {
          n.style.setProperty('box-sizing', 'border-box', 'important');
          n.style.setProperty('padding', '0 10px', 'important');
          n.style.setProperty('height', '20px', 'important');
          n.style.setProperty('min-height', '20px', 'important');
          n.style.setProperty('line-height', '1', 'important');
          continue;
        }
        n.style.setProperty('box-sizing', 'border-box', 'important');
        n.style.setProperty('flex', '0 0 auto', 'important');
        n.style.setProperty('width', 'auto', 'important');
        n.style.setProperty('height', 'auto', 'important');
        n.style.setProperty('min-height', '26px', 'important');
        n.style.setProperty('padding', (cl && cl.contains('mc-icon-btn')) ? '4px 9px' : '3px 10px', 'important');
        n.style.setProperty('line-height', '1.2', 'important');
        n.style.setProperty('white-space', 'nowrap', 'important');
        n.style.setProperty('overflow', 'visible', 'important');
      }
    } catch (e) { report(e); }
  }
  function tnModeGo512(mode) {
    try {
      if (mode === 'board') {
        if (calState.view === 'board') return;
        boardState.returnView = calState.view || calState.__mcLastCal512 || 'month';
        viewState.split = false;
        calState.view = 'board';
      } else {
        if (calState.view !== 'board') return;
        var back = calState.__mcLastCal512 || boardState.returnView || 'month';
        if (back === 'board' || !VIEW_LABELS[back]) back = 'month';
        calState.view = back;
      }
      if (typeof syncViewSelect === 'function') syncViewSelect();
      if (calendarApi && calendarApi.refresh) void calendarApi.refresh();
      tnModeSync512();
    } catch (e) { report(e); }
  }
  if (typeof drawCalendar === 'function' && !drawCalendar.__mcModeSeg512) {
    var __mcDrawBase512 = drawCalendar;
    drawCalendar = function () {
      var r = __mcDrawBase512.apply(this, arguments);
      tnModeSync512();
      return r;
    };
    drawCalendar.__mcModeSeg512 = true;
  }

  // ---------------------------------------------------------------------------
  // 5.13.0 第 31 层：模式感知控件矩阵 + 时间筛选（目标时间 / 创建时间）+ 看板时间设定
  //   - 模式分段保持 5.12.0 的「日历 | 看板」两段；列表 / 议程 / 甘特仍在视图下拉
  //   - 控件矩阵（日历 / 看板 / 列表 / 议程 / 甘特）：
  //       排序：仅列表；属性：看板（改名「卡片字段」）/ 列表 / 议程；筛选与搜索：全部
  //       内容条「+ 新建」隐藏，唯一主创建为工具栏「+ 新建」（看板态保留、默认今天；列内 ＋ 仍可指定列）
  //       来源胶囊：日历模式留在视图头部；看板 / 列表 / 议程 / 甘特挪进筛选弹层「来源」分组
  //   - 事件附带 ev.dates = { scheduled, start, due, done, created, cancelled }（只读扩展，不改 ev.date / start / end）
  //   - 筛选弹层新增「时间」分组：目标时间（⏳/🛫/📅 任一）、创建时间（➕）
  //   - 看板卡片右键菜单新增「时间」块：设定 / 清除目标时间（⏳）与创建时间（➕），写回任务行
  //   - 所有新增 UI 用文字与原生 date 输入，不使用 emoji 作为图标
  var TNC513_TIME_MODES = [
    ['any', '任意', 'Any'],
    ['today', '今天', 'Today'],
    ['week', '本周', 'This week'],
    ['month', '本月', 'This month'],
    ['overdue', '逾期', 'Overdue'],
    ['unset', '未设置', 'Not set'],
    ['range', '自定义区间', 'Custom range']
  ];
  var TNC513_CREATE_MODES = [
    ['any', '任意', 'Any'],
    ['today', '今天', 'Today'],
    ['week', '本周', 'This week'],
    ['month', '本月', 'This month'],
    ['unset', '未设置', 'Not set'],
    ['range', '自定义区间', 'Custom range']
  ];

  // ---- 1) 事件行内日期字段解析（⏳ scheduled / 🛫 start / 📅 due / ✅ done / ➕ created / ❌ cancelled）----
  function tnc513DatesFromRaw(raw) {
    var out = { scheduled: null, start: null, due: null, done: null, created: null, cancelled: null };
    var s = String(raw || '');
    if (!s) return out;
    var m;
    var re = /(⏳|🛫|📅|✅|➕|❌)\s*(\d{4}-\d{2}-\d{2})/g;
    while ((m = re.exec(s))) {
      var k = m[1] === '⏳' ? 'scheduled' : m[1] === '🛫' ? 'start' : m[1] === '📅' ? 'due'
        : m[1] === '✅' ? 'done' : m[1] === '➕' ? 'created' : 'cancelled';
      if (!out[k]) out[k] = m[2];
    }
    var re2 = /\[(scheduled|start|due|done|created|cancelled)::\s*(\d{4}-\d{2}-\d{2})[^\]]*\]/gi;
    while ((m = re2.exec(s))) {
      var k2 = String(m[1] || '').toLowerCase();
      if (out[k2] === null || out[k2] === undefined) out[k2] = m[2];
    }
    return out;
  }
  function tnc513Dates(ev) {
    var empty = { scheduled: null, start: null, due: null, done: null, created: null, cancelled: null };
    if (!ev) return empty;
    var raw = String(ev.raw || '');
    var cache = ev.__mcDates513;
    if (cache && cache.raw === raw && cache.dates) return cache.dates;
    var d = tnc513DatesFromRaw(raw);
    if (!d.due && !d.scheduled && !d.start && ev.source === 'frontmatter' && ev.date) d.due = ev.date;
    ev.dates = d;
    ev.__mcDates513 = { raw: raw, dates: d };
    return d;
  }
  if (typeof parseLine === 'function' && !parseLine.__mcDates513) {
    var __mcParseLineBase513 = parseLine;
    parseLine = function (raw, fallbackKey, path, lineNo, fromDaily) {
      var ev = __mcParseLineBase513.apply(this, arguments);
      try {
        if (!ev) return ev;
        var rawStr = String(raw != null ? raw : (ev.raw || ''));
        var d = tnc513DatesFromRaw(rawStr);
        ev.dates = d;
        ev.__mcDates513 = { raw: rawStr, dates: d };
        // 基础 parseLine 已剥掉 ⏳/🛫/📅/✅/❌，➕ 会残留在标题里：剥掉（剥空则保留原标题）
        if (ev.title && String(ev.title).indexOf('➕') >= 0) {
          var t = String(ev.title).replace(/➕\s*\d{4}-\d{2}-\d{2}/g, ' ').replace(/\s+/g, ' ').trim();
          if (t) ev.title = t;
        }
      } catch (e) { report(e); }
      return ev;
    };
    parseLine.__mcDates513 = true;
  }

  // ---- 2) 时间筛选匹配（目标时间 ⏳/🛫/📅 任一；创建时间 ➕）----
  function tnc513RangeHit(dates, mode, from, to) {
    if (!mode || mode === 'any') return true;
    if (mode === 'unset') return !dates.length;
    if (!dates.length) return false;
    var now = new Date();
    var today = dateKey(now);
    var i;
    if (mode === 'today') {
      for (i = 0; i < dates.length; i++) if (dates[i] === today) return true;
      return false;
    }
    if (mode === 'week') {
      var ws = startOfWeek(now, weekStartNum());
      var a = dateKey(ws), b = dateKey(addDays(ws, 6));
      for (i = 0; i < dates.length; i++) if (dates[i] >= a && dates[i] <= b) return true;
      return false;
    }
    if (mode === 'month') {
      var ym = today.slice(0, 7);
      for (i = 0; i < dates.length; i++) if (String(dates[i]).slice(0, 7) === ym) return true;
      return false;
    }
    if (mode === 'overdue') {
      for (i = 0; i < dates.length; i++) if (dates[i] < today) return true;
      return false;
    }
    if (mode === 'range') {
      if (!from && !to) return true;
      for (i = 0; i < dates.length; i++) {
        if (from && dates[i] < from) continue;
        if (to && dates[i] > to) continue;
        return true;
      }
      return false;
    }
    return true;
  }
  function tnc513TimeMatch(ev) {
    var f = viewState.filters || {};
    var tm = String(f.tmode || 'any');
    var cm = String(f.cmode || 'any');
    if (tm === 'any' && cm === 'any') return true;
    var d = tnc513Dates(ev);
    if (tm !== 'any') {
      if (tm === 'overdue' && (ev.status === 'done' || ev.status === 'cancelled')) return false;
      var td = [];
      if (d.scheduled) td.push(d.scheduled);
      if (d.start) td.push(d.start);
      if (d.due) td.push(d.due);
      if (!tnc513RangeHit(td, tm, String(f.tfrom || ''), String(f.tto || ''))) return false;
    }
    if (cm !== 'any') {
      var cd = d.created ? [d.created] : [];
      if (!tnc513RangeHit(cd, cm, String(f.cfrom || ''), String(f.cto || ''))) return false;
    }
    return true;
  }
  if (typeof boardFilter === 'function' && !boardFilter.__mcTime513) {
    var __mcBoardFilterBase513 = boardFilter;
    boardFilter = function (ev) {
      try {
        if (!__mcBoardFilterBase513.apply(this, arguments)) return false;
        return tnc513TimeMatch(ev);
      } catch (e) { report(e); return false; }
    };
    boardFilter.__mcTime513 = true;
  }

  // ---- 3) 模式控件矩阵 ----
  var TNC513_MATRIX = {
    calendar: { sort: false, props: false, filter: true, search: true, inFilter: false },
    board: { sort: false, props: true, filter: true, search: true, inFilter: true },
    list: { sort: true, props: true, filter: true, search: true, inFilter: true },
    agenda: { sort: false, props: true, filter: true, search: true, inFilter: true },
    gantt: { sort: false, props: false, filter: true, search: true, inFilter: true }
  };
  function tnc513ModeKey(v) {
    var s = String(v || '');
    return (s === 'board' || s === 'list' || s === 'agenda' || s === 'gantt') ? s : 'calendar';
  }
  function tnc513Sync(host) {
    try {
      host = host || calState.container || null;
      var key = tnc513ModeKey(calState.view);
      var rule = TNC513_MATRIX[key] || TNC513_MATRIX.calendar;
      if (host && host.classList) {
        host.classList.toggle('mc-vmode-noncal513', key !== 'calendar');
        if (host.setAttribute) host.setAttribute('data-mc-vmode513', key);
      }
      var bar = host && host.querySelector ? host.querySelector('.mc-viewbar') : null;
      if (bar && bar.querySelectorAll) {
        var acts = bar.querySelectorAll('.mc-tn-act');
        for (var i = 0; i < acts.length; i++) {
          var a = acts[i];
          var k = String(a.getAttribute('data-tn-act') || '');
          var show = true;
          if (k === 'sort') show = !!rule.sort;
          else if (k === 'props') show = !!rule.props;
          else if (k === 'new') show = false;
          a.classList.toggle('mc-mode-hide513', !show);
          if (k === 'props') {
            a.textContent = key === 'board'
              ? ('☰ ' + T('卡片字段', 'Card fields'))
              : ('☰ ' + T('属性', 'Properties'));
            a.title = key === 'board'
              ? T('卡片上显示的字段', 'Fields shown on cards')
              : T('显示哪些属性', 'Choose visible properties');
          }
        }
        var seps = bar.querySelectorAll('.mc-tn-sep');
        for (var s = 0; s < seps.length; s++) seps[s].classList.add('mc-mode-hide513');
      }
      var tb = calState.toolbar;
      if (tb && tb.querySelectorAll) {
        var newBtn = tb.__mcKeepNew513;
        if (!newBtn || !tb.contains(newBtn)) {
          newBtn = null;
          var tbs = tb.querySelectorAll('.toolbar-button');
          for (var b = 0; b < tbs.length; b++) {
            var tx = String(tbs[b].textContent || '').replace(/\s+/g, '');
            if (tx === '新建' || tx === 'New') { newBtn = tbs[b]; break; }
          }
          tb.__mcKeepNew513 = newBtn;
        }
        if (newBtn) newBtn.classList.add('mc-keep-new513');
      }
    } catch (e) { report(e); }
  }
  // 看板态点击工具栏「+ 新建」默认今天（其余模式仍按锚点日期）
  if (typeof showCreateBar === 'function' && !showCreateBar.__mcBoardToday513) {
    var __mcShowCreateBase513 = showCreateBar;
    showCreateBar = function (host, dayKey, minutes, endMinutes) {
      try {
        if (calState.view === 'board') dayKey = dateKey(new Date());
      } catch (e) { report(e); }
      return __mcShowCreateBase513.call(this, host, dayKey, minutes, endMinutes);
    };
    showCreateBar.__mcBoardToday513 = true;
  }

  // ---- 4) 写入日期字段：目标时间 → ⏳（清掉其它 ⏳/🛫/📅 与 [scheduled|start|due::]），创建时间 → ➕ ----
  async function tnc513SetDates(ev, targetDate, createdDate) {
    if (!ev || ev.virtual || ev.writable === false) {
      toast(T('只读来源的卡片不能改时间', 'Read-only cards cannot change dates'));
      return false;
    }
    try {
      var base = await baseRawOf(ev);
      var line = String(base || '');
      var next = line;
      if (targetDate !== undefined) {
        var hasT = /(⏳|🛫|📅)\s*\d{4}-\d{2}-\d{2}/.test(next) || /\[(scheduled|start|due)::/i.test(next);
        if (targetDate || hasT) {
          next = next.replace(/\s*(⏳|🛫|📅)\s*\d{4}-\d{2}-\d{2}/g, '').replace(/\s*\[(scheduled|start|due)::\s*[^\]]+\]/gi, '');
          next = next.replace(/\s+$/, '');
          if (targetDate) next = next + ' ⏳ ' + targetDate;
        }
      }
      if (createdDate !== undefined) {
        var hasC = /➕\s*\d{4}-\d{2}-\d{2}/.test(next) || /\[created::/i.test(next);
        if (createdDate || hasC) {
          next = next.replace(/\s*➕\s*\d{4}-\d{2}-\d{2}/g, '').replace(/\s*\[created::\s*[^\]]+\]/gi, '');
          next = next.replace(/\s+$/, '');
          if (createdDate) next = next + ' ➕ ' + createdDate;
        }
      }
      if (next === line) return false;
      ev.__mcDates513 = null;
      await boardWriteLine(ev, next);
      return true;
    } catch (err) { report(err); return false; }
  }

  function tnc513DateInput(val) {
    var i = el('input', 'mc-bd-input mc-bd-date513');
    try { i.type = 'date'; } catch (e) { i.type = 'text'; }
    i.value = String(val || '');
    return i;
  }

  // ---- 5) 看板卡片右键菜单：时间分组（目标时间 / 创建时间），插在「来源」分区之前 ----
  function tnc513TimeBlock(ev) {
    var d = tnc513Dates(ev);
    var box = el('div', 'mc-bd-timeblock513');
    box.append(boardPopSec(T('时间', 'Dates')));
    var oldT = d.scheduled || d.due || d.start || '';
    var oldC = d.created || '';
    var tIn = tnc513DateInput(oldT);
    var cIn = tnc513DateInput(oldC);
    box.append(boardPopRow(T('目标时间', 'Target date'), tIn));
    box.append(boardPopRow(T('创建时间', 'Created'), cIn));
    var save = el('button', 'mc-bd-pop-save', T('保存时间', 'Save dates'));
    save.type = 'button';
    save.addEventListener('click', function (e) {
      e.stopPropagation();
      var td = String(tIn.value || '').trim();
      var cd = String(cIn.value || '').trim();
      var tArg = td !== oldT ? td : undefined;
      var cArg = cd !== oldC ? cd : undefined;
      if (tArg !== undefined || cArg !== undefined) void tnc513SetDates(ev, tArg, cArg);
      var p = box.closest ? box.closest('.mc-bd-popup') : null;
      if (p && p.__mcClose) p.__mcClose();
    });
    box.append(save);
    [tIn, cIn].forEach(function (inp) {
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); save.click(); }
        else if (e.key === 'Escape') {
          e.stopPropagation();
          var p = box.closest ? box.closest('.mc-bd-popup') : null;
          if (p && p.__mcClose) p.__mcClose();
        }
      });
    });
    return box;
  }
  if (typeof boardCardMenu === 'function' && !boardCardMenu.__mcTime513) {
    var __mcCardMenuBase513 = boardCardMenu;
    boardCardMenu = function (ev, card, e) {
      var ret = __mcCardMenuBase513.apply(this, arguments);
      try {
        if (ev && !(ev.virtual || ev.writable === false) && typeof document !== 'undefined' && document.body && document.body.querySelector) {
          var pop = document.body.querySelector('.mc-bd-popup');
          if (pop && !pop.querySelector('.mc-bd-timeblock513')) {
            var blk = tnc513TimeBlock(ev);
            var secs = pop.querySelectorAll('.mc-bd-pop-sec');
            var srcSec = null;
            for (var i = 0; i < secs.length; i++) {
              var t = String(secs[i].textContent || '');
              if (t === '来源' || t === 'Source') { srcSec = secs[i]; break; }
            }
            if (srcSec && srcSec.parentNode === pop) pop.insertBefore(blk, srcSec);
            else {
              var anchor = pop.querySelector('.mc-bd-pop-src');
              if (anchor && anchor.parentNode === pop) pop.insertBefore(blk, anchor);
              else pop.append(blk);
            }
          }
        }
      } catch (err) { report(err); }
      return ret;
    };
    boardCardMenu.__mcTime513 = true;
  }

  // ---- 6) 筛选弹层重写：原 标签 / 排除状态 / 层级 / 搜索 + 时间（目标 / 创建）+ 来源（仅非日历模式）----
  tnFilterPopup = function (btn) {
    boardPopup(btn, function (p) {
      try {
        p.append(boardPopTitle(T('筛选', 'Filter')));
        if (!viewState.filters || typeof viewState.filters !== 'object') viewState.filters = {};
        var f = viewState.filters;
        var tagsIn = boardInput(f.tags || '', 'work, urgent');
        p.append(boardPopRow(T('标签（任一）', 'Tags (any)'), tagsIn));
        var stIn = boardInput(f.statuses || '', 'done, cancelled');
        p.append(boardPopRow(T('排除状态', 'Hide statuses'), stIn));
        var lvSel = boardSelect([
          ['all', T('全部', 'All')],
          ['top', T('仅顶层', 'Top level only')],
          ['sub', T('仅子任务', 'Subtasks only')]
        ], f.level || 'all');
        p.append(boardPopRow(T('层级', 'Level'), lvSel));
        var qIn = boardInput(viewState.search || '', T('关键词', 'Keyword'));
        p.append(boardPopRow(T('搜索', 'Search'), qIn));

        p.append(boardPopSec(T('时间', 'Time')));
        var tSel = boardSelect(TNC513_TIME_MODES.map(function (o) { return [o[0], T(o[1], o[2])]; }), f.tmode || 'any');
        p.append(boardPopRow(T('目标时间', 'Target date'), tSel));
        var tFrom = tnc513DateInput(f.tfrom || '');
        var tTo = tnc513DateInput(f.tto || '');
        var tRange = el('div', 'mc-bd-pop-range513');
        tRange.append(tFrom, el('span', 'mc-bd-pop-dash513', '~'), tTo);
        var tRangeRow = boardPopRow(T('目标区间', 'Target range'), tRange);
        p.append(tRangeRow);
        var cSel = boardSelect(TNC513_CREATE_MODES.map(function (o) { return [o[0], T(o[1], o[2])]; }), f.cmode || 'any');
        p.append(boardPopRow(T('创建时间', 'Created'), cSel));
        var cFrom = tnc513DateInput(f.cfrom || '');
        var cTo = tnc513DateInput(f.cto || '');
        var cRange = el('div', 'mc-bd-pop-range513');
        cRange.append(cFrom, el('span', 'mc-bd-pop-dash513', '~'), cTo);
        var cRangeRow = boardPopRow(T('创建区间', 'Created range'), cRange);
        p.append(cRangeRow);
        var syncRange = function () {
          tRangeRow.style.display = tSel.value === 'range' ? '' : 'none';
          cRangeRow.style.display = cSel.value === 'range' ? '' : 'none';
        };
        tSel.addEventListener('change', syncRange);
        cSel.addEventListener('change', syncRange);
        syncRange();

        var rule = TNC513_MATRIX[tnc513ModeKey(calState.view)] || TNC513_MATRIX.calendar;
        var srcBoxes = {};
        if (rule.inFilter) {
          p.append(boardPopSec(T('来源', 'Sources')));
          var icsOn = false;
          try { icsOn = !!(settings.icsAutoScan || (typeof icsPatterns === 'function' && icsPatterns().length)); } catch (_ics) { icsOn = false; }
          Object.keys(SOURCE_LABELS).forEach(function (src) {
            if (src === 'ics' && !icsOn) return;
            var line = el('label', 'mc-bd-checkline');
            var cb = el('input');
            cb.type = 'checkbox';
            cb.checked = !(calState.hiddenSources && calState.hiddenSources[src]);
            cb.setAttribute('data-src513', src);
            srcBoxes[src] = cb;
            line.append(cb, el('span', null, L(SOURCE_LABELS[src])));
            p.append(line);
          });
        }

        var ok = el('button', 'mc-bd-pop-save', T('保存', 'Save'));
        ok.type = 'button';
        ok.addEventListener('click', function (e) {
          e.stopPropagation();
          viewState.filters.tags = String(tagsIn.value || '').trim();
          viewState.filters.statuses = String(stIn.value || '').trim();
          viewState.filters.level = lvSel.value === 'top' || lvSel.value === 'sub' ? lvSel.value : 'all';
          if (!viewState.filters.sources || typeof viewState.filters.sources !== 'object') viewState.filters.sources = {};
          viewState.search = String(qIn.value || '').trim();
          viewState.filters.tmode = String(tSel.value || 'any');
          viewState.filters.tfrom = String(tFrom.value || '');
          viewState.filters.tto = String(tTo.value || '');
          viewState.filters.cmode = String(cSel.value || 'any');
          viewState.filters.cfrom = String(cFrom.value || '');
          viewState.filters.cto = String(cTo.value || '');
          if (rule.inFilter) {
            calState.hiddenSources = calState.hiddenSources || {};
            Object.keys(srcBoxes).forEach(function (src) { calState.hiddenSources[src] = !srcBoxes[src].checked; });
          }
          if (p.__mcClose) p.__mcClose();
          drawCalendar();
        });
        p.append(ok);
        var fields = [tagsIn, stIn, qIn, tFrom, tTo, cFrom, cTo, tSel, cSel, lvSel];
        fields.forEach(function (inp) {
          inp.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); ok.click(); }
            else if (e.key === 'Escape') { e.stopPropagation(); if (p.__mcClose) p.__mcClose(); }
          });
        });
      } catch (err) { report(err); }
    });
  };

  // ---- 7) 视图切换 / 重绘后同步模式矩阵 ----
  if (typeof tnDecorate === 'function' && !tnDecorate.__mcMatrix513) {
    var __mcDecorateBase513 = tnDecorate;
    tnDecorate = function (host) {
      var r = __mcDecorateBase513.apply(this, arguments);
      tnc513Sync(host);
      return r;
    };
    tnDecorate.__mcMatrix513 = true;
  }
  if (typeof drawCalendar === 'function' && !drawCalendar.__mcMatrix513) {
    var __mcDrawBase513 = drawCalendar;
    drawCalendar = function () {
      var r = __mcDrawBase513.apply(this, arguments);
      tnc513Sync();
      return r;
    };
    drawCalendar.__mcMatrix513 = true;
  }
  // ---- 5.13.0 第 31 层（续）：日历 / 列表 / 议程 / 甘特 视图同样应用时间筛选 ----
  if (typeof visibleEvents === 'function' && !visibleEvents.__mcTime513) {
    var __mcVisibleEventsBase513 = visibleEvents;
    visibleEvents = function (dayKey) {
      var list = __mcVisibleEventsBase513.apply(this, arguments);
      try {
        if (!list || !list.length) return list;
        var f = viewState.filters || {};
        if (String(f.tmode || 'any') === 'any' && String(f.cmode || 'any') === 'any') return list;
        return list.filter(function (ev) { return tnc513TimeMatch(ev); });
      } catch (e) { report(e); return list; }
    };
    visibleEvents.__mcTime513 = true;
  }
  if (typeof renderGantt === 'function' && !renderGantt.__mcTime513) {
    var __mcGanttBase513 = renderGantt;
    renderGantt = function (host, range) {
      var orig = store.all;
      try {
        var f = viewState.filters || {};
        if (String(f.tmode || 'any') !== 'any' || String(f.cmode || 'any') !== 'any') {
          store.all = (orig || []).filter(function (ev) { return tnc513TimeMatch(ev); });
        }
        return __mcGanttBase513.apply(this, arguments);
      } catch (e) { report(e); return undefined; }
      finally { store.all = orig; }
    };
    renderGantt.__mcTime513 = true;
  }

  // 5.13.1 第 32 层：看板补齐「日记正文解析出的任务」（与日历 / 列表 / 工作台同源；仅追加；幂等）
  //   现象：宿主任务索引（ctx.meta.tasks）未收录某条日记任务行时（索引延迟 / 宿主漏扫），日历 / 列表 /
  //        工作台都能由日记正文（store.daily）兜底显示，看板 boardEvents 只读 store.base / store.periodTasks /
  //        store.backlog，卡片缺失（例如 "- [ ] 12:45 - 17:15 3131 ⏳ 2026-12-28" 这类带时段任务行）。
  //   做法：boardEvents 包装（幂等标记 __mcDailyExtra5131）——以 1 基 path:line（__mcKey590）去重：
  //        先记下返回值里的键，再记下 store.base / store.backlog 的键（已被 boardFilter 过滤掉的同一行不补回），
  //        然后把 store.daily 中 isTask 且键未出现的事件补进结果；补入前同样过 boardFilter（来源隐藏 / 状态 /
  //        看板范围 / 层级 / 时间筛选与看板其它卡片一致）。
  if (typeof boardEvents === 'function' && typeof __mcKey590 === 'function' && !boardEvents.__mcDailyExtra5131) {
    var __mcBoardEventsBase5131 = boardEvents;
    boardEvents = function () {
      var list = __mcBoardEventsBase5131.apply(this, arguments);
      try {
        var known = {};
        var i, j;
        if (list && list.length) {
          for (i = 0; i < list.length; i++) { var lk = __mcKey590(list[i]); if (lk) known[lk] = true; }
        }
        var pool = (store.base || []).concat(store.backlog || []);
        for (i = 0; i < pool.length; i++) { var pk = __mcKey590(pool[i]); if (pk) known[pk] = true; }
        var extra = [];
        store.daily.forEach(function (dl) {
          if (!dl) return;
          for (j = 0; j < dl.length; j++) {
            var ev = dl[j];
            if (!ev || !ev.isTask) continue;
            var k = __mcKey590(ev);
            if (!k || known[k]) continue;
            known[k] = true;
            if (boardFilter(ev)) extra.push(ev);
          }
        });
        if (extra.length) list = (list || []).concat(extra);
      } catch (e) { report(e); }
      return list;
    };
    boardEvents.__mcDailyExtra5131 = true;
  }

  // 5.13.2 第 33 层：多级（缩进）任务行也由日记正文产出独立事件（仅追加；幂等）
  //   现象：缩进的带时段任务行（如 "  - [ ] 12:45 - 17:15 123 ⏳ 2026-12-28"）跟在父任务行之后时，
  //        5.9.0 覆盖的 parseDailyText 先把「缩进 > 上一事件缩进」的行并入父事件 children 再判断任务，
  //        该行不再产出独立事件；宿主任务索引漏扫（索引延迟 / 宿主不索引子任务）时，看板 / 日历 / 列表 /
  //        工作台全部看不到这条。
  //   做法：再覆盖一次 parseDailyText（幂等标记 __mcDailyNested5132）——先分流：任务行（ev.isTask）无论缩进
  //        都作为独立事件 push（保留 ev.indent 供树形缩进 / 层级过滤 / 看板分栏）；只有非任务且缩进更深的
  //        续行才并入父事件 children。任务行与宿主任务索引的同源去重仍由 recalcIndex 按 1 基 path:line 完成。
  if (typeof parseDailyText === 'function' && !parseDailyText.__mcDailyNested5132) {
    parseDailyText = function (text, path, dayKey) {
      try {
        var lines = String(text || '').split('\n');
        var out = [];
        var last = null, lastIndent = -1;
        for (var i = 0; i < lines.length; i++) {
          var line = lines[i];
          if (!line.trim()) continue;
          var indent = (line.match(/^\s*/) || [''])[0].length;
          var ev = parseLine(line, dayKey, path, i + 1, true);
          if (!ev) continue;
          if (ev.isTask) {
            out.push(ev);
            last = ev;
            lastIndent = indent;
            continue;
          }
          if (indent > lastIndent && last) {
            last.children.push(line.trim());
            continue;
          }
          if (ev.start === null) continue;
          out.push(ev);
          last = ev;
          lastIndent = indent;
        }
        return out;
      } catch (e) {
        report(e);
        return [];
      }
    };
    parseDailyText.__mcDailyNested5132 = true;
  }

  // 5.13.3 第 34 层：宿主任务索引漏扫的补集扫描（仅追加；幂等）
  //   现象：`- [ ] 12:45 - 17:15 123 ⏳ 2026-12-29` 这类「行首时间段」任务行在真实宿主里
  //        ctx.meta.tasks() 不返回，看板 / 日历 / 列表 / 工作台全部看不到；store.daily 又受
  //        sourceDaily 与 ctx.daily.path 口径影响，不能作为唯一来源。
  //   做法：
  //   A) loadMetaTasks 赋值包装（幂等标记 __mcVaultScan5133）：宿主索引结果照旧，再用
  //      ctx.vault.snapshot()（宿主 3 秒 TTL 的全库文本快照）扫一遍全库 markdown 的复选框任务行，
  //      对 1 基 path:line 未出现在 seen 的行用同一个 parseLine 产出事件（0 基行号，与宿主同源），
  //      有日期进返回值（store.base），无日期进 store.backlog；不依赖 sourceDaily / ctx.daily。
  //   B) ensureRange 覆盖（幂等标记 __mcDailyRead5133）：读日记不再以 ctx.vault.exists 为前置，
  //      ctx.daily.path 口径对不上时用全库快照按 `YYYY-MM-DD.md` 文件名兜底（优先路径里含 /YYYY/MM/ 的嵌套日记）。

  async function __mcReadText5133(path) {
    try {
      if (!path || !ctxRef || !ctxRef.vault || typeof ctxRef.vault.read !== 'function') return '';
      var t = await ctxRef.vault.read(path);
      return typeof t === 'string' ? t : '';
    } catch (e) { return ''; }
  }

  async function __mcDailyPathMap5133() {
    var map = {};
    try {
      var keys = [];
      var snap = null;
      if (ctxRef && ctxRef.vault && typeof ctxRef.vault.snapshot === 'function') {
        try { snap = await ctxRef.vault.snapshot(); } catch (e0) { snap = null; }
      }
      if (snap && typeof snap.forEach === 'function') {
        snap.forEach(function (v, p) { if (p) keys.push(String(p)); });
      } else if (ctxRef && ctxRef.vault && typeof ctxRef.vault.list === 'function') {
        var lst = (await ctxRef.vault.list()) || [];
        for (var i = 0; i < lst.length; i++) if (lst[i] && lst[i].path) keys.push(String(lst[i].path));
      }
      for (var j = 0; j < keys.length; j++) {
        var p = keys[j];
        var parts = String(p).split('/');
        var m = /^(\d{4})-(\d{2})-(\d{2})\.md$/i.exec(parts[parts.length - 1] || '');
        if (!m) continue;
        var k = m[1] + '-' + m[2] + '-' + m[3];
        var cur = map[k];
        if (!cur) { map[k] = p; continue; }
        // 同名多份（如 周记/2026-12-28.md 与 2026/12/2026-12-28.md）：优先路径带 /YYYY/MM/ 的那份
        var scoreNew = (p.indexOf('/' + m[1] + '/' + m[2] + '/') >= 0 ? 2 : (p.indexOf('/' + m[1] + '/') >= 0 ? 1 : 0));
        var scoreCur = (cur.indexOf('/' + m[1] + '/' + m[2] + '/') >= 0 ? 2 : (cur.indexOf('/' + m[1] + '/') >= 0 ? 1 : 0));
        if (scoreNew > scoreCur) map[k] = p;
      }
    } catch (e) { report(e); }
    return map;
  }

  // ---- A) loadMetaTasks 包装：宿主索引漏扫的行由全库快照补齐（幂等标记 __mcVaultScan5133）----
  if (typeof loadMetaTasks === 'function' && !loadMetaTasks.__mcVaultScan5133) {
    var __mcLoadMetaTasksBase5133 = loadMetaTasks;
    loadMetaTasks = async function (seen) {
      var out = [];
      try {
        var baseOut = await __mcLoadMetaTasksBase5133.apply(this, arguments);
        if (baseOut && baseOut.length) out = baseOut;
      } catch (e) { report(e); }
      try {
        if (!ctxRef || !ctxRef.vault) return out;
        var snap = null;
        if (typeof ctxRef.vault.snapshot === 'function') {
          try { snap = await ctxRef.vault.snapshot(); } catch (e1) { snap = null; }
        }
        if (!snap || typeof snap.forEach !== 'function') return out;
        var extra = [];
        snap.forEach(function (text, path) {
          try {
            if (!path || typeof text !== 'string' || text.indexOf('[') < 0) return;
            var lines = text.split('\n');
            for (var i = 0; i < lines.length; i++) {
              var ln = lines[i];
              if (!ln || ln.indexOf('[') < 0) continue;
              if (!/^\s*(?:[-*+]\s+)?\[[^\]]\]/.test(ln)) continue;
              var key = String(path) + ':' + i;
              if (seen && typeof seen.has === 'function') {
                if (seen.has(key)) continue;
                if (typeof seen.add === 'function') seen.add(key);
              }
              var ev = parseLine(ln, null, String(path), i, false);
              if (!ev || !ev.isTask) continue;
              extra.push(ev);
            }
          } catch (e2) { report(e2); }
        });
        for (var x = 0; x < extra.length; x++) {
          if (extra[x].date) out.push(extra[x]);
          else store.backlog.push(extra[x]);
        }
      } catch (e) { report(e); }
      return out;
    };
    loadMetaTasks.__mcVaultScan5133 = true;
  }

  // ---- B) ensureRange 覆盖：不依赖 vault.exists，日记路径口径不一致时按文件名兜底（幂等标记 __mcDailyRead5133）----
  if (typeof ensureRange === 'function' && !ensureRange.__mcDailyRead5133) {
    ensureRange = async function (startDate, endDate) {
      if (!startDate || !endDate || isNaN(startDate.getTime()) || isNaN(endDate.getTime())) return;
      var d = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate(), 12);
      var end = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate(), 12);
      var guard = 0;
      var dayMap = null;
      while (d <= end && guard++ < 120) {
        var k = dateKey(d);
        if (!store.dailyLoaded.has(k)) {
          var events = [];
          try {
            if (settings.sourceDaily && ctxRef.daily && ctxRef.daily.path) {
              var path = null;
              try { path = await ctxRef.daily.path(d); } catch (e0) { path = null; }
              var text = path ? await __mcReadText5133(path) : '';
              if (!text) {
                if (!dayMap) dayMap = await __mcDailyPathMap5133();
                var alt = dayMap[k];
                if (alt && alt !== path) {
                  path = alt;
                  text = await __mcReadText5133(alt);
                }
              }
              if (text) events = parseDailyText(text, path, k);
            }
          } catch (e) { report(e); }
          store.daily.set(k, events);
          store.dailyLoaded.add(k);
        }
        if (!store.festivals.has(k)) {
          if (!settings.showHolidays || !settings.sourceFestivals) store.festivals.set(k, []);
          else {
            var names = festivalNames(d, settings.holidayPack);
            if (names.length) {
              store.festivals.set(k, [{
                id: 'festival:' + k,
                source: 'festival', path: null, line: null, raw: '', title: names.join(' · '),
                date: k, start: null, end: null, allDay: true, status: 'todo', priority: '',
                children: [], virtual: false, writable: false, recurrence: '', leading: '',
                indent: 0, dateField: '', explicitDate: true
              }]);
            } else store.festivals.set(k, []);
          }
        }
        d = addDays(d, 1);
      }
    };
    ensureRange.__mcDailyRead5133 = true;
  }

  // 5.13.3 第 35 层：列表 / 议程 / 甘特 提升为顶部模式分段（与 日历 / 看板 并列）（仅追加；幂等）
  //   - 分段顺序：日历 | 看板 | 列表 | 议程 | 甘特（纯文字，不用 emoji 图标）
  //   - 视图下拉只保留日历子视图：月 / 周 / 日 / 3日；非日历模式下下拉隐藏（mc-tn-sel-hide）
  //   - 切换逻辑沿用 5.12.0：进看板 / 列表 / 议程 / 甘特记录最后日历视图，回到日历恢复；看板 / 甘特清双栏
  var TN_MODE5133 = [
    ['calendar', '日历', 'Calendar'],
    ['board', '看板', 'Board'],
    ['list', '列表', 'List'],
    ['agenda', '议程', 'Agenda'],
    ['gantt', '甘特', 'Gantt']
  ];
  var TN_CALVIEWS5133 = { month: 1, week: 1, day: 1, '3day': 1 };
  function tnModeOf5133(v) {
    return (v === 'board' || v === 'list' || v === 'agenda' || v === 'gantt') ? v : 'calendar';
  }
  function tnModeGo5133(mode) {
    try {
      var cur = tnModeOf5133(calState.view);
      if (mode === cur) return;
      if (mode === 'calendar') {
        var back = calState.__mcLastCal512 || boardState.returnView || 'month';
        if (!TN_CALVIEWS5133[back]) back = 'month';
        calState.view = back;
      } else {
        if (cur === 'calendar' && TN_CALVIEWS5133[calState.view]) calState.__mcLastCal512 = calState.view;
        if (mode === 'board') boardState.returnView = calState.__mcLastCal512 || calState.view || 'month';
        if (mode === 'board' || mode === 'gantt') viewState.split = false;
        calState.view = mode;
      }
      if (typeof syncViewSelect === 'function') syncViewSelect();
      if (calendarApi && calendarApi.refresh) void calendarApi.refresh();
      tnModeSync512();
    } catch (e) { report(e); }
  }
  function tnModeSync512() {
    try {
      var bar = calState.toolbar;
      tnLockBox512(bar);
      if (!bar) return;
      var cur = tnModeOf5133(calState.view);
      var calView = TN_CALVIEWS5133[calState.view] ? calState.view : (calState.__mcLastCal512 || 'month');
      if (TN_CALVIEWS5133[calState.view]) calState.__mcLastCal512 = calState.view;
      if (cur === 'board') viewState.split = false;
      var sel = bar.querySelector ? bar.querySelector('.mc-view-select') : null;
      if (sel && !sel.__mcCalOnly5133) {
        sel.__mcCalOnly5133 = true;
        var opts = sel.options || [];
        for (var i = opts.length - 1; i >= 0; i--) {
          var ov = opts[i].value;
          if (ov === 'board' || ov === 'list' || ov === 'agenda' || ov === 'gantt') {
            if (opts[i].parentNode) opts[i].parentNode.removeChild(opts[i]);
          }
        }
      }
      if (sel) {
        if (sel.value !== calView && TN_CALVIEWS5133[sel.value]) sel.value = calView;
        sel.classList.toggle('mc-tn-sel-hide', cur !== 'calendar');
      }
      var seg = bar.__mcModeSeg512;
      if (!seg || !seg.parentNode || seg.__mcModeN5133 !== TN_MODE5133.length) {
        if (seg && seg.parentNode) seg.parentNode.removeChild(seg);
        seg = el('div', 'mc-mode-seg');
        seg.setAttribute('role', 'group');
        seg.__mcModeN5133 = TN_MODE5133.length;
        for (var m = 0; m < TN_MODE5133.length; m++) {
          var b = el('button', 'mc-mode-btn', L([TN_MODE5133[m][1], TN_MODE5133[m][2]]));
          b.type = 'button';
          b.setAttribute('data-mc-mode', TN_MODE5133[m][0]);
          b.addEventListener('click', (function (mode) { return function () { tnModeGo5133(mode); }; })(TN_MODE5133[m][0]));
          seg.append(b);
        }
        bar.insertBefore(seg, bar.firstChild);
        bar.__mcModeSeg512 = seg;
      }
      var kids = seg.children;
      for (var k = 0; k < kids.length; k++) {
        var mk = kids[k].getAttribute('data-mc-mode');
        var active = mk === cur;
        kids[k].classList.toggle('is-on', active);
        kids[k].setAttribute('aria-pressed', active ? 'true' : 'false');
        for (var t = 0; t < TN_MODE5133.length; t++) {
          if (TN_MODE5133[t][0] !== mk) continue;
          kids[k].textContent = L([TN_MODE5133[t][1], TN_MODE5133[t][2]]);
          kids[k].title = T('切换到' + TN_MODE5133[t][1] + '模式', 'Switch to ' + TN_MODE5133[t][2]);
        }
      }
    } catch (e) { report(e); }
  }
  // 5.13.3 第 36 层：两处回归修补（仅追加；幂等）
  //   1) syncViewSelect 包装（__mcCalSync5134）：非日历视图（list/agenda/gantt/board）下
  //      视图下拉不再有对应 option，直接 sel.value = calState.view 会变成空串；改为下拉恒显示
  //      最后使用的日历视图（__mcLastCal512，兜底 month），并顺带同步模式分段与控件矩阵。
  //   2) tnDecorate 包装（__mcKeepSearch5134）：工具栏每次重绘都会新建搜索框 input 节点，
  //      输入过程中节点被替换会丢焦点/打断输入法/出现「输入后值被清空」的竞态；重绘后把
  //      旧搜索框节点放回新位置（值同步为最新、焦点与光标恢复），节点不再被替换。
  if (typeof syncViewSelect === 'function' && !syncViewSelect.__mcCalSync5134) {
    var __mcSyncViewSelectBase5134 = syncViewSelect;
    syncViewSelect = function () {
      var r = __mcSyncViewSelectBase5134.apply(this, arguments);
      try {
        var v = calState.view;
        var isCal = !!(TN_CALVIEWS5133 && TN_CALVIEWS5133[v]);
        if (isCal) calState.__mcLastCal512 = v;
        var bar = calState.toolbar;
        var sel = bar && bar.querySelector ? bar.querySelector('.mc-view-select') : null;
        if (sel) {
          var calView = isCal ? v : (calState.__mcLastCal512 || 'month');
          if (!TN_CALVIEWS5133[calView]) calView = 'month';
          if (sel.value !== calView) sel.value = calView;
        }
        if (typeof tnModeSync512 === 'function') tnModeSync512();
        if (typeof tnc513Sync === 'function') tnc513Sync();
      } catch (e) { report(e); }
      return r;
    };
    syncViewSelect.__mcCalSync5134 = true;
  }
  if (typeof tnDecorate === 'function' && !tnDecorate.__mcKeepSearch5134) {
    var __mcDecorateBase5134 = tnDecorate;
    tnDecorate = function (host) {
      var oldSearch = null;
      try {
        host = host || calState.container || null;
        if (host && host.querySelector) oldSearch = host.querySelector('.mc-tn-search');
      } catch (e0) { oldSearch = null; }
      var r = __mcDecorateBase5134.apply(this, arguments);
      try {
        if (oldSearch && host && host.querySelector) {
          var freshSearch = host.querySelector('.mc-tn-search');
          if (freshSearch && freshSearch !== oldSearch && freshSearch.parentNode) {
            oldSearch.value = freshSearch.value;
            var keepFocus = false, selA = null, selB = null;
            try {
              keepFocus = (document.activeElement === freshSearch);
              selA = freshSearch.selectionStart;
              selB = freshSearch.selectionEnd;
            } catch (e1) { keepFocus = false; }
            freshSearch.parentNode.replaceChild(oldSearch, freshSearch);
            if (keepFocus) {
              try {
                oldSearch.focus();
                if (typeof selA === 'number' && oldSearch.setSelectionRange) oldSearch.setSelectionRange(selA, typeof selB === 'number' ? selB : selA);
              } catch (e2) { /* noop */ }
            }
          }
        }
      } catch (e3) { report(e3); }
      return r;
    };
    tnDecorate.__mcKeepSearch5134 = true;
  }
  // 5.13.4 第 37 层：时间网格列宽自适应 + 横向滚动（仅追加；幂等）
  //   问题：同一天并发任务多时，laneGeometry 的窄列分支把第 3 栏起叠到右半区（每层右移 12px），
  //         后层盖住前层（周视图同列多个任务互相遮盖）。
  //   方案：按当天最大并发 lane 数算所需最小列宽（每栏 >= 62px + gap + 轨道内边距），只加宽需要的天；
  //         网格总宽超出容器时由 .mc-time-grid 横向滚动（时间刻度列 sticky 左侧），
  //         块按新轨道宽度重算 left/right；滚动位置在重绘后保留。
  var MC_LANE_MIN5135 = 62;
  var MC_TRACK_PAD5135 = 16;
  var MC_GUTTER_W5135 = 56;
  var __mcGridSL5135 = 0;

  function __mcLaneGap5135() {
    try { return clamp(parseFloat(settings.laneGap) || 0, 0, 14); } catch (e) { return 6; }
  }

  function __mcFitCols5135(host) {
    try {
      var grid = host && host.querySelector ? host.querySelector('.mc-time-grid') : null;
      if (!grid) return;
      var cols = grid.querySelectorAll('.mc-time-col[data-date]');
      var heads = grid.querySelectorAll('.mc-time-dayhead');
      var n = cols.length;
      if (!n || heads.length !== n) return;

      var hostWidth = 900;
      try { hostWidth = host.clientWidth || (host.parentElement && host.parentElement.clientWidth) || 900; } catch (e1) { hostWidth = 900; }
      var baseW = Math.max(120, (hostWidth - 54) / n);
      var startHour = clamp(settings.dayStartHour || 7, 0, 22);
      var endHour = clamp(settings.dayEndHour || 22, startHour + 1, 24);
      var gap = __mcLaneGap5135();

      var widths = [];
      var total = 0;
      var widened = false;
      for (var i = 0; i < n; i++) {
        var key = cols[i].getAttribute('data-date');
        var need = baseW;
        try {
          var evs = visibleEvents(key).filter(function (ev) { return !ev.allDay && ev.start; });
          var geos = layoutLanes(evs, startHour, endHour, 46);
          var maxLanes = 1;
          for (var g = 0; g < geos.length; g++) {
            var ln = geos[g].lanes || 1;
            if (ln > maxLanes) maxLanes = ln;
          }
          if (maxLanes > 1) {
            var minW = maxLanes * MC_LANE_MIN5135 + gap * (maxLanes - 1) + MC_TRACK_PAD5135;
            if (minW > need) { need = minW; widened = true; }
          }
        } catch (e2) { report(e2); }
        widths.push(need);
        total += need;
      }
      if (!widened) return;

      var roundW = [];
      var totalW = MC_GUTTER_W5135;
      for (var j0 = 0; j0 < n; j0++) {
        var w0 = Math.round(widths[j0]);
        roundW.push(w0);
        totalW += w0;
      }
      grid.classList.add('mc-hscroll5135');
      var head = grid.querySelector('.mc-time-head');
      var body = grid.querySelector('.mc-time-body');
      var allday = grid.querySelector('.mc-time-allday');
      if (head) head.style.minWidth = totalW + 'px';
      if (body) body.style.minWidth = totalW + 'px';
      if (allday) allday.style.minWidth = totalW + 'px';

      for (var j = 0; j < n; j++) {
        var w = roundW[j];
        if (heads[j] && heads[j].style) {
          heads[j].style.flex = '0 0 ' + w + 'px';
          heads[j].style.width = w + 'px';
          heads[j].style.minWidth = '0';
        }
        if (cols[j] && cols[j].style) {
          cols[j].style.flex = '0 0 ' + w + 'px';
          cols[j].style.width = w + 'px';
          cols[j].style.minWidth = '0';
        }
      }

      var cells = grid.querySelector('.mc-allday-cells');
      if (cells) {
        var parts = [];
        for (var k = 0; k < n; k++) {
          var cw = roundW[k];
          parts.push((k === n - 1 ? cw : cw - 1) + 'px');
        }
        cells.style.gridTemplateColumns = parts.join(' ');
      }

      // 按新轨道宽度重算块的水平分栏（窄列分支改为并排分栏）
      for (var m = 0; m < n; m++) {
        var col = cols[m];
        try {
          var dayKey = col.getAttribute('data-date');
          var evs2 = visibleEvents(dayKey).filter(function (ev) { return !ev.allDay && ev.start; });
          var geos2 = layoutLanes(evs2, startHour, endHour, 46);
          var trackW = Math.max(60, roundW[m] - MC_TRACK_PAD5135);
          var map = {};
          var nodes = col.querySelectorAll('.mc-block[data-event-id]');
          for (var q = 0; q < nodes.length; q++) map[String(nodes[q].getAttribute('data-event-id'))] = nodes[q];
          for (var p = 0; p < geos2.length; p++) {
            var node = map[String(geos2[p].ev && geos2[p].ev.id)];
            if (!node) continue;
            var gg = laneGeometry(geos2[p], trackW);
            node.style.left = gg.left;
            node.style.right = gg.right;
            if (gg.zIndex) node.style.zIndex = String(gg.zIndex);
          }
        } catch (e3) { report(e3); }
      }
    } catch (e) { report(e); }
  }

  if (typeof renderTimeGrid === 'function' && !renderTimeGrid.__mcColFit5135) {
    var __mcRenderTimeGridBase5135 = renderTimeGrid;
    renderTimeGrid = function (host, range) {
      var r = __mcRenderTimeGridBase5135.apply(this, arguments);
      try { __mcFitCols5135(host); } catch (e) { report(e); }
      return r;
    };
    renderTimeGrid.__mcColFit5135 = true;
  }
  if (typeof tnDecorate === 'function' && !tnDecorate.__mcColFit5135) {
    var __mcDecorateFitBase5135 = tnDecorate;
    tnDecorate = function (host) {
      var r = __mcDecorateFitBase5135.apply(this, arguments);
      try { __mcFitCols5135(host || calState.container || null); } catch (e) { report(e); }
      return r;
    };
    tnDecorate.__mcColFit5135 = true;
  }
  if (typeof captureScroll === 'function' && !captureScroll.__mcHScroll5135) {
    var __mcCaptureScrollBase5135 = captureScroll;
    captureScroll = function () {
      try {
        var host = calState.container;
        var g = host && host.querySelector ? host.querySelector('.mc-time-grid') : null;
        __mcGridSL5135 = g ? (g.scrollLeft || 0) : 0;
      } catch (e0) { /* noop */ }
      return __mcCaptureScrollBase5135.apply(this, arguments);
    };
    captureScroll.__mcHScroll5135 = true;
  }
  if (typeof restoreScroll === 'function' && !restoreScroll.__mcHScroll5135) {
    var __mcRestoreScrollBase5135 = restoreScroll;
    restoreScroll = function (list) {
      var r = __mcRestoreScrollBase5135.apply(this, arguments);
      try {
        var host = calState.container;
        var g = host && host.querySelector ? host.querySelector('.mc-time-grid') : null;
        if (g && __mcGridSL5135 > 0) {
          g.scrollLeft = __mcGridSL5135;
          if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(function () {
              try { if (g.isConnected && g.scrollLeft !== __mcGridSL5135) g.scrollLeft = __mcGridSL5135; } catch (e1) { /* noop */ }
            });
          }
        }
      } catch (e) { /* noop */ }
      return r;
    };
    restoreScroll.__mcHScroll5135 = true;
  }

  // 5.13.4 第 38 层：持久搜索框节点 + 跨整页重绘恢复焦点与选区（仅追加；幂等）
  //   问题：整页重绘先 host.replaceChildren() 再 tnDecorate，第 36 层包装拿到的 oldSearch 已被销毁，
  //         新建输入框丢失焦点、正在输入的内容与选区（541 回归探针因此出现竞态失败）。
  //   方案：记住首个 .mc-tn-search 节点为持久节点；重绘后若 fresh !== P 则用 P 替换 fresh 并同步
  //         值/占位符/提示，按 focusin/mousedown 跟踪的聚焦态恢复焦点与选区。
  var __mcSearchNode5136 = null; // 持久搜索框节点
  var __mcSearchFocus5136 = false; // 搜索框是否处于聚焦态（含被整页重绘瞬时移除的情况）
  var __mcSearchTrack5136 = false; // 事件监听只装一次

  if (typeof tnDecorate === 'function' && !tnDecorate.__mcPersistSearch5136) {
    var __mcDecorateBase5136 = tnDecorate;
    tnDecorate = function (host) {
      // 惰性安装一次全局焦点跟踪
      if (!__mcSearchTrack5136) {
        try {
          if (typeof document !== 'undefined' && document && document.addEventListener) {
            document.addEventListener('focusin', function (e) { __mcSearchFocus5136 = !!(__mcSearchNode5136 && e.target === __mcSearchNode5136); }, true);
            document.addEventListener('mousedown', function (e) { if (!(__mcSearchNode5136 && e.target === __mcSearchNode5136)) __mcSearchFocus5136 = false; }, true);
            // 失焦且节点仍连接在文档中 → 真实失焦清聚焦态；节点已被整页重绘移除（isConnected 为 false）→ 保留聚焦态供重绘后恢复焦点
            document.addEventListener('focusout', function (e) {
              if (__mcSearchNode5136 && e.target === __mcSearchNode5136) {
                try { if (e.target.isConnected) __mcSearchFocus5136 = false; } catch (eO) { __mcSearchFocus5136 = false; }
              }
            }, true);
            __mcSearchTrack5136 = true;
          }
        } catch (eT) { /* noop */ }
      }
      var P = __mcSearchNode5136;
      var hadFocus = false, selA = null, selB = null;
      try {
        host = host || calState.container || null;
        if (!P && host && host.querySelector) {
          P = host.querySelector('.mc-tn-search');
          if (P) __mcSearchNode5136 = P;
        }
        if (P) {
          try { selA = P.selectionStart; selB = P.selectionEnd; } catch (e0) { selA = null; selB = null; }
          hadFocus = (document.activeElement === P) || __mcSearchFocus5136;
        }
      } catch (e1) { /* noop */ }
      var r = __mcDecorateBase5136.apply(this, arguments);
      try {
        if (P && host && host.querySelector) {
          var fresh = host.querySelector('.mc-tn-search');
          var want = String((typeof viewState !== 'undefined' && viewState && viewState.search) ? viewState.search : '');
          if (fresh && fresh !== P) {
            try { if (fresh.placeholder) P.placeholder = fresh.placeholder; if (fresh.title) P.title = fresh.title; } catch (e2) { /* noop */ }
            if (fresh.parentNode) fresh.parentNode.replaceChild(P, fresh);
            P.value = want;
            if (hadFocus) {
              try {
                P.focus();
                if (typeof selA === 'number' && P.setSelectionRange) P.setSelectionRange(selA, (typeof selB === 'number') ? selB : selA);
              } catch (e3) { /* noop */ }
            }
          } else if (fresh === P) {
            if (P.value !== want) P.value = want;
            if (hadFocus && document.activeElement !== P) {
              try {
                P.focus();
                if (typeof selA === 'number' && P.setSelectionRange) P.setSelectionRange(selA, (typeof selB === 'number') ? selB : selA);
              } catch (e4) { /* noop */ }
            }
          }
          if (document.activeElement === P) __mcSearchFocus5136 = true;
        }
      } catch (e5) { report(e5); }
      return r;
    };
    tnDecorate.__mcPersistSearch5136 = true;
  }

  // 5.13.5 第 39 层：看板 / 议程 / 甘特模式隐藏工具行的结果数状态段与「视图」预设组（看板保留「看板」标签组，
  //   议程 / 甘特只剩双栏按钮并靠右）；列表 / 议程周历条的「今天」按钮改为真正的「回到今天」
  //   （锚点回今天 + 周历条回本周 + 清空日过滤）。
  function __mcChrome515(host) {
    try {
      host = host || calState.container || null;
      if (!host || !host.querySelector) return;
      var key = (typeof tnc513ModeKey === 'function') ? tnc513ModeKey(calState.view) : 'calendar';
      var hide = (key === 'board' || key === 'agenda' || key === 'gantt');
      var bar = host.querySelector('.mc-viewbar');
      if (bar) {
        var state = bar.querySelector('.mc-tn-state');
        if (state) state.classList.toggle('mc-mode-hide513', hide);
        var tabs = bar.querySelector('.mc-tn-tabs');
        if (tabs) {
          var pre = tabs.querySelectorAll('[data-scope="preset"]');
          for (var i = 0; i < pre.length; i++) pre[i].classList.toggle('mc-mode-hide513', hide);
          var seps = tabs.querySelectorAll('.mc-tn-groupsep');
          for (var s = 0; s < seps.length; s++) seps[s].classList.toggle('mc-mode-hide513', hide);
          tabs.classList.toggle('mc-tabs-right515', hide && key !== 'board');
        }
      }
      var wbToday = host.querySelector('.mc-tn-weekbtn-today');
      if (wbToday) wbToday.title = T('回到今天', 'Jump to today');
    } catch (e) { report(e); }
  }

  if (typeof tnc513Sync === 'function' && !tnc513Sync.__mcChrome515) {
    var __mcTnc513SyncBase515 = tnc513Sync;
    tnc513Sync = function (host) {
      var r = __mcTnc513SyncBase515.apply(this, arguments);
      __mcChrome515(host);
      return r;
    };
    tnc513Sync.__mcChrome515 = true;
  }

  // 周历条「今天」：window 捕获阶段覆盖按钮自身旧闭包（旧行为只把 weekOffset 归零）
  if (typeof window !== 'undefined' && window.addEventListener && !window.__mcWeekToday515) {
    window.__mcWeekToday515 = true;
    window.addEventListener('click', function (e) {
      try {
        if (!e || !e.target || !e.target.closest) return;
        if (!e.target.closest('.mc-tn-weekbtn-today')) return;
        if (e.preventDefault) e.preventDefault();
        if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        else if (e.stopPropagation) e.stopPropagation();
        var now = new Date();
        calState.anchor = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
        viewState.weekOffset = 0;
        viewState.dayFilter = '';
        if (calendarApi && calendarApi.refresh) void calendarApi.refresh();
        else drawCalendar();
      } catch (err) { report(err); }
    }, true);
  }
/* __CODE_ANCHOR__ */

  // ---------------------------------------------------------------------------
  // style injection: prefer host API, always keep a direct <style> fallback
  // ---------------------------------------------------------------------------
  var injectedStyleEl = null;
  var injectedStyleOwned = false;

  function installCss() {
    if (ctxRef && ctxRef.ui && ctxRef.ui.addStyle) {
      try {
        var handle = ctxRef.ui.addStyle(CSS);
        if (handle) addCleanup(handle);
      } catch (_) { /* fall through to direct style */ }
    }
    try {
      if (typeof document === 'undefined' || !document.head) return;
      injectedStyleEl = document.getElementById('morz-calendar-tasks-style');
      if (!injectedStyleEl) {
        injectedStyleEl = document.createElement('style');
        injectedStyleEl.id = 'morz-calendar-tasks-style';
        injectedStyleEl.textContent = CSS;
        document.head.appendChild(injectedStyleEl);
        injectedStyleOwned = true;
      }
    } catch (_) { /* noop */ }
  }

  function removeCss() {
    if (injectedStyleOwned && injectedStyleEl && injectedStyleEl.remove) {
      try { injectedStyleEl.remove(); } catch (_) { /* noop */ }
    }
    injectedStyleEl = null;
    injectedStyleOwned = false;
  }

  // ---------------------------------------------------------------------------
  // activate / deactivate
  // ---------------------------------------------------------------------------
  module.exports = {
    async activate(ctx) {
      ctxRef = ctx;
      settings = Object.assign({}, DEFAULTS, (await ctx.settings.get()) || {});
      settings.hiddenSources = settings.hiddenSources || {};
      // 旧版默认周期路径一次性迁移到基于宿主日记目录的新默认，再探测宿主日记目录
      await migrateLegacyPeriodPaths();
      await refreshHostDaily(true);
      // 头部数据源勾选以 calState 为准（会话级，不写盘），激活时继承已存的偏好
      calState.hiddenSources = Object.assign({}, settings.hiddenSources);
      parserSettings = settings;

      installCss();
      await loadColorState();

      // 先按宿主语言定下界面语言：视图、设置项、命令名都按它渲染
      refreshLang();

      // 字段清单：宿主内联表单与插件内设置页共用这一份定义，label / options / help 不写两遍。
      // 依赖关系由设置页按 FIELD_DEPS 现算，这里只负责把字段完整列出来。
      function settingsFields() {
        var adv = function (f) { f.advanced = true; return f; };
        var fields = [
          { key: 'language', label: T('界面语言', 'Interface language'), type: 'select', options: [['auto', T('跟随 Morz', 'Follow Morz')], ['zh', '中文'], ['en', 'English']] },
          { key: 'defaultView', label: T('默认视图', 'Default view'), type: 'select', options: Object.keys(VIEW_LABELS).map(function (k) { return [k, L(VIEW_LABELS[k])]; }) },
          { key: 'weekStart', label: T('每周第一天', 'First day of week'), type: 'select', options: [['0', T('周日', 'Sunday')], ['1', T('周一', 'Monday')], ['6', T('周六', 'Saturday')]], help: T('月视图左列周号与周记落位都按它计算', 'Week numbers and weekly-note landing follow this') },
          { key: 'density', label: T('月视图密度', 'Month view density'), type: 'select', options: [['normal', T('标准', 'Normal')], ['compact', T('紧凑', 'Compact')]] },
          { key: 'fontMode', label: T('界面字号', 'Interface font size'), type: 'select', options: [['host', T('跟随 Morz 设置', 'Follow Morz')], ['custom', T('自定义', 'Custom')]] },
          { key: 'colorMode', label: T('任务块配色', 'Task block colours'), type: 'select', options: [['tag', T('按 #标签 / 来源自动', 'Auto by #tag / source')], ['single', T('统一颜色', 'Single colour')]], help: T('统一颜色时用下一项；自动模式按标签与来源上色', 'Single colour uses the next field; auto colours by tag and source') },
          { key: 'accentColor', label: T('统一颜色', 'Single colour'), type: 'select', options: PALETTE.map(function (p) { return [p.id, L(p.label)]; }) },
          { key: 'showLunar', label: T('显示农历', 'Show lunar dates'), type: 'boolean' },
          { key: 'showHolidays', label: T('显示节日', 'Show festivals'), type: 'boolean' },
          { key: 'holidayPack', label: T('节日地区包', 'Festival region'), type: 'select', options: [['cn', T('中国大陆', 'Mainland China')], ['hk', T('中国香港地区', 'Hong Kong, China')], ['tw', T('中国台湾地区', 'Taiwan, China')], ['intl', T('国际', 'International')], ['off', T('关闭', 'Off')]] },
          { key: 'periodAxis', label: T('月视图左列', 'Month view left column'), type: 'select', options: [['both', T('周节 + 周号', 'Week node + number')], ['num', T('仅周号', 'Number only')], ['off', T('关闭', 'Off')]], help: T('周节=周号可点进周视图，下方图标可开/建周记', 'Week node = click the number for the week view, icon opens or creates the weekly note') },

          adv({ key: 'customFontSize', label: T('自定义字号（px）', 'Custom font size (px)'), type: 'number', min: 10, max: 24 }),
          adv({ key: 'dayStartHour', label: T('时间轴起始小时', 'Timeline start hour'), type: 'number', min: 0, max: 22 }),
          adv({ key: 'dayEndHour', label: T('时间轴结束小时', 'Timeline end hour'), type: 'number', min: 1, max: 24 }),
          adv({ key: 'snapMinutes', label: T('拖拽吸附（分钟）', 'Drag snap (minutes)'), type: 'number', min: 5, max: 60 }),
          adv({ key: 'defaultDuration', label: T('默认时长（分钟）', 'Default duration (minutes)'), type: 'number', min: 5, max: 240 }),
          adv({ key: 'laneGap', label: T('重叠任务间距（px）', 'Overlap gutter (px)'), type: 'number', min: 0, max: 14 }),
          adv({ key: 'blockOpacity', label: T('块颜色浓度（%）', 'Block colour strength (%)'), type: 'number', min: 8, max: 60 }),
          adv({ key: 'showCompleted', label: T('显示已完成任务', 'Show completed tasks'), type: 'boolean' }),
          adv({ key: 'hiddenStatuses', label: T('隐藏状态字符（逗号分隔）', 'Hidden status characters (comma separated)'), type: 'text', placeholder: '-? ' }),
          adv({ key: 'dateField', label: T('日历显示日期字段', 'Date field used by the calendar'), type: 'select', options: [['scheduled', '⏳ ' + L(DATE_FIELD_LABEL.scheduled)], ['start', '🛫 ' + L(DATE_FIELD_LABEL.start)], ['due', '📅 ' + L(DATE_FIELD_LABEL.due)]] }),
          adv({ key: 'strictDate', label: T('严格模式：缺失显示字段不回退', 'Strict mode: no fallback when the date field is missing'), type: 'boolean' }),
          adv({ key: 'writeFormat', label: T('写回时间格式', 'Time format written back'), type: 'select', options: [['dayplanner', 'Day Planner'], ['legacy', T('括号时段', 'Bracketed slot')], ['studio', T('简洁时段', 'Compact slot')]] }),
          adv({ key: 'previewRecurring', label: T('预览重复任务', 'Preview recurring tasks'), type: 'boolean' }),
          adv({ key: 'scrollAfterCreate', label: T('创建后定位到新任务', 'Scroll to a new task after creating it'), type: 'boolean' }),
          adv({ key: 'yieldOnNoteOpen', label: T('打开笔记时收起日历视图', 'Close the calendar view when a note opens'), type: 'boolean' }),
          adv({ key: 'periodAnchor', label: T('周期任务落位', 'Periodic task landing'), type: 'select', options: [['last', T('周期末日', 'Last day of period')], ['first', T('周期首日', 'First day of period')]], help: T('周期笔记里没写日期的任务，落在该周期的哪一天', 'Where undated tasks from a periodic note land') }),
          adv({ key: 'sourceTasks', label: T('数据来源：任务行', 'Source: task lines'), type: 'boolean', help: T('视图头部的勾选优先，这里决定默认值', 'The checkboxes in the view header take precedence; this sets the default') }),
          adv({ key: 'sourceDaily', label: T('数据来源：日记时间块', 'Source: daily-note time blocks'), type: 'boolean' }),
          adv({ key: 'sourceFrontmatter', label: T('数据来源：笔记属性任务', 'Source: tasks in note properties'), type: 'boolean' }),
          adv({ key: 'sourceIcs', label: T('数据来源：本地 ICS', 'Source: local ICS'), type: 'boolean', help: T('只读展示；读哪些文件由下面两行决定', 'Display only; which files to read is set by the two fields below') }),
          adv({
            key: 'icsSources',
            label: T('ICS 文件（每行一个）', 'ICS files (one per line)'),
            type: 'textarea',
            rows: 4,
            placeholder: '日历/工作日.ics\n日历/假期.ics\n日历/*.ics',
            help: T('库内相对路径，可写多个；# 开头为注释；支持 * 与 ? 通配；留空 = 一个都不加载', 'Vault-relative paths, one per line; # starts a comment; * and ? wildcards; empty = load none')
          }),
          adv({ key: 'icsAutoScan', label: T('ICS：扫描库内全部 .ics', 'ICS: scan every .ics in the vault'), type: 'boolean', help: T('打开后忽略上面的清单，一次性读全库（文件多时首次刷新会变慢）', 'Ignores the list above and reads every .ics in the vault (slower with many files)') }),
          adv({ key: 'sourceFestivals', label: T('数据来源：农历节日', 'Source: lunar festivals'), type: 'boolean' })
        ];
        PERIOD_TYPES.forEach(function (type) {
            var pn = pcap(type);
            var name = L(PERIOD_LABELS[type]);
            // 启用开关始终显示；路径 / 模板 / 标题 / 角标颜色由设置页按开关状态决定是否出现
            fields.push({ key: 'period' + pn + 'On', label: name + T('：启用', ': enabled'), type: 'boolean', help: T('打开后才会出现该周期的保存位置与模板设置', 'Turn on to reveal the location and template settings for this period') });
            fields.push(adv({
              key: 'period' + pn + 'Path',
              label: name + T('：保存位置', ': location'),
              type: 'text',
              placeholder: PERIOD_DEFAULTS[type].path,
              help: T('相对库根；{DAILY} 为 Morz 日记设置里的目录，另可用 {YYYY} {YY} {MM} {M} {DD} {D} {WW} {Q}，末段可省略 .md', 'Relative to the vault root; {DAILY} is the folder from the Morz daily-note settings; tokens {YYYY} {YY} {MM} {M} {DD} {D} {WW} {Q}; .md is optional')
            }));
            fields.push(adv({ key: 'period' + pn + 'Template', label: name + T('：模板文件', ': template file'), type: 'text', placeholder: T('留空只写标题', 'Empty = title only'), help: T('相对库根，支持同样的 token', 'Relative to the vault root, same tokens') }));
            fields.push(adv({ key: 'period' + pn + 'Title', label: name + T('：标题格式', ': title format'), type: 'text', placeholder: PERIOD_DEFAULTS[type].title }));
            fields.push(adv({ key: 'period' + pn + 'Color', label: name + T('：角标颜色', ': badge colour'), type: 'select', options: PALETTE.map(function (p) { return [p.id, L(p.label)]; }) }));
          });
                fields.push({ key: 'panelQuickEntry', label: T('启用快捷输入行', 'Enable quick entry'), type: 'boolean', help: T('右栏面板顶部的一行输入；不新增日期字段，按现有写回格式生成任务行', 'One-line input on top of the sidebar panel; uses the existing write-back format, no new date fields') });
        fields.push({ key: 'panelInbox', label: T('快捷输入落点：笔记路径', 'Quick entry target: note path'), type: 'text', placeholder: T('留空 = 宿主日记目录', 'Empty = host daily folder'), help: T('库内相对路径，如 收集箱.md；不存在时会先创建', 'Vault-relative path, e.g. Inbox.md; created if missing') });
        fields.push({ key: 'panelSection', label: T('快捷输入落点：章节', 'Quick entry target: section'), type: 'text', placeholder: T('留空 = 追加到文件末尾', 'Empty = append to end of file'), help: T('只在使用上面的笔记路径时生效', 'Only applies when a note path is set above') });
        fields.push({ key: 'panelShowCounters', label: T('显示计数 / 焦点按钮', 'Show counters and focus buttons'), type: 'boolean' });
        fields.push({ key: 'panelFocusTodayOnLoad', label: T('打开时只看今天', 'Focus on today when opened'), type: 'boolean' });
        fields.push({ key: 'panelForwardOverdue', label: T('逾期任务并入今天', 'Forward overdue tasks into today'), type: 'boolean', help: T('仅改变分组显示，不修改笔记里的原日期', 'Display-only grouping; the date in the note stays unchanged') });
        fields.push({ key: 'panelDefaultVisible', label: T('新安装时默认显示在右栏', 'Show in right sidebar on fresh install'), type: 'boolean', help: T('只影响新安装；已装版本可在右栏勾选或用命令打开', 'Fresh installs only; existing installs can enable it in the right sidebar or via command') });
        fields.push({
          key: 'boardJson',
          label: T('看板视图定义（JSON，高级）', 'Board view definitions (JSON, advanced)'),
          type: 'textarea', rows: 8,
          placeholder: '[{"id":"default","name":"Tasks","groupBy":"status","columns":[{"id":"todo","type":"status","value":"todo","label":"Todo","color":"blue","limit":0}]}]',
          help: T('留空使用默认状态看板。通常在看板内直接维护：视图条「＋」新建视图、「筛选」设本视图过滤规则、「＋列」按数据中出现的规则值补列；列头 ⋯ 改名称与颜色、⇅ 设列内排序、双击计数设 WIP；卡片右键设颜色。每个视图可有自己的过滤规则与分栏维度',
            'Empty = default status board. Usually edit in the board: + on the view bar creates a view, Filter sets that view scope, + Column adds a rule column from data; the column menu sets name/color, the sort button sets column sorting, double-click the count sets WIP; right-click a card sets its color. Each view has its own filter and grouping')
        });
        fields.push({ key: 'boardIncludePaths', label: T('包含路径（回落值）', 'Include paths (fallback)'), type: 'text', placeholder: T('留空 = 全库', 'Empty = whole vault'), help: T('视图未单独配置「筛选」时使用；按库内相对路径前缀匹配，先过滤再放列', 'Used when a view has no own filter; prefix match, filtering runs before column placement') });
        fields.push({ key: 'boardExcludePaths', label: T('排除路径（回落值）', 'Exclude paths (fallback)'), type: 'text', placeholder: T('模板/, 归档/', 'Templates/, Archive/') });
        fields.push({ key: 'boardIncludeTags', label: T('必须含任一 #tag（回落值）', 'Must include one of these #tags (fallback)'), type: 'text', placeholder: 'work, urgent' });
        fields.push({ key: 'boardExcludeTags', label: T('排除含以下 #tag（回落值）', 'Exclude these #tags (fallback)'), type: 'text', placeholder: 'archived' });
        fields.push({ key: 'boardScope', label: T('任务层级（回落值）', 'Task level (fallback)'), type: 'select', options: [['all', T('顶层与子任务', 'Top level and subtasks')], ['top', T('仅顶层', 'Top level only')], ['sub', T('仅子任务', 'Subtasks only')]], help: T('子任务按源行缩进判定；视图「筛选」里的层级优先于此处', 'Subtasks are detected from source-line indentation; a view filter level takes precedence') });
        fields.push({
          key: 'viewPresets',
          label: T('视图预设（JSON，高级）', 'View presets (JSON, advanced)'),
          type: 'textarea', rows: 6,
          placeholder: '[{"id":"default","name":"Tasks","view":"list"}]',
          help: T('留空使用内置默认视图；通常直接在工具行 tabs 的「＋」里新建预设。每个预设可带 view（month/week/day/3day/agenda/list/gantt/board）、sort、props、filters、boardId。',
            'Empty = built-in default views. Usually create presets via + on the toolbar tabs. Each preset may carry view (month/week/day/3day/agenda/list/gantt/board), sort, props, filters and boardId.')
        });
/* __FIELDS_ANCHOR__ */
        return fields.filter(function (f) { return !!f; });
      }

      // 宿主内联表单只留三项最基础的设置：宿主 schema 没有分组能力，
      // 与其在设置页平铺五十行，不如把入口收窄，完整设置在插件自己的标签页里。
      function buildSettingsSchema() {
        if (!ctx.settings || !ctx.settings.defineSchema) return;
        var fields = settingsFields().filter(function (f) {
          return HOST_SCHEMA_KEYS.indexOf(f.key) >= 0;
        });
        // 语言变了 label 要跟着换，所以签名里带上语言
        var sig = lang() + '|' + fields.map(function (f) { return f.key; }).join(',');
        if (sig === lastSchemaSig) return;
        lastSchemaSig = sig;
        ctx.settings.defineSchema(fields);
      }
      buildSettingsSchema();

      // ---------------------------------------------------------------------
      // 设置页（自建）：宿主 schema 没有分组能力，横向标签在这里实现。
      // 控件直接读写 ctx.settings，与宿主那三项共用同一份数据。
      // ---------------------------------------------------------------------
      var setTab = 'basic';

      function settingVisible(key) {
        if (key === 'customFontSize') return settings.fontMode === 'custom';
        if (key === 'accentColor') return settings.colorMode === 'single';
        if (key === 'holidayPack') return settings.showHolidays !== false;
        if (key === 'icsSources' || key === 'icsAutoScan') return settings.sourceIcs !== false;
        if (key === 'periodAnchor') return anyPeriodOn();
        var m = /^period(Week|Month|Quarter|Year)(Path|Template|Title|Color)$/.exec(key);
        if (m) return periodOn(PERIOD_BY_CAP[m[1]]);
                if (key === 'panelInbox' || key === 'panelSection') return settings.panelQuickEntry !== false;
/* __VISIBLE_ANCHOR__ */
        return true;
      }

      // 切换这些键会改变可见字段集合，需要重画整页；其余键只更新值，避免输入时掉焦点
      function settingAffectsLayout(key) {
        return key === 'language' || key === 'showHolidays' || key === 'fontMode' ||
          key === 'colorMode' || key === 'sourceIcs' ||
          /^period(Week|Month|Quarter|Year)On$/.test(key) ||
          key === 'panelQuickEntry' ||
          key === 'boardJson' ||
          /* __LAYOUT_ANCHOR__ */ false;
      }

      function settingPageFields() {
        var byKey = {};
        settingsFields().forEach(function (f) { byKey[f.key] = f; });
        return SET_GROUP_KEYS[setTab].map(function (k) { return byKey[k]; })
          .filter(function (f) { return !!f && settingVisible(f.key); });
      }

      function settingValueOf(f) {
        var v = settings[f.key];
        return v === undefined || v === null ? DEFAULTS[f.key] : v;
      }

      function settingControl(f, commit) {
        var box = el('div', 'mc-set-ctl');
        var v = settingValueOf(f);
        var input;
        if (f.type === 'boolean') {
          input = el('input', 'mc-set-check');
          input.type = 'checkbox';
          input.checked = !!v;
          input.addEventListener('change', function () { commit(f.key, input.checked); });
          box.append(input);
          return box;
        }
        if (f.type === 'select') {
          input = el('select', 'mc-set-input mc-set-select');
          (f.options || []).forEach(function (pair) {
            var o = el('option', null, pair[1]);
            o.value = pair[0];
            if (String(pair[0]) === String(v)) o.selected = true;
            input.append(o);
          });
          input.addEventListener('change', function () { commit(f.key, input.value); });
          box.append(input);
          return box;
        }
        if (f.type === 'number') {
          input = el('input', 'mc-set-input mc-set-num');
          input.type = 'number';
          if (f.min != null) input.min = String(f.min);
          if (f.max != null) input.max = String(f.max);
          input.value = v == null ? '' : String(v);
          input.addEventListener('change', function () {
            var n = parseInt(input.value, 10);
            if (isNaN(n)) { input.value = String(settingValueOf(f)); return; }
            if (f.min != null) n = Math.max(f.min, n);
            if (f.max != null) n = Math.min(f.max, n);
            input.value = String(n);
            commit(f.key, n);
          });
          box.append(input);
          return box;
        }
        if (f.type === 'textarea') {
          input = el('textarea', 'mc-set-input mc-set-area');
          input.rows = f.rows || 4;
          if (f.placeholder) input.placeholder = f.placeholder;
          input.value = v == null ? '' : String(v);
          input.addEventListener('change', function () { commit(f.key, input.value); });
          box.append(input);
          return box;
        }
        input = el('input', 'mc-set-input');
        input.type = 'text';
        if (f.placeholder) input.placeholder = f.placeholder;
        input.value = v == null ? '' : String(v);
        input.addEventListener('change', function () { commit(f.key, input.value); });
        box.append(input);
        return box;
      }

      function settingRow(f, commit) {
        var row = el('div', 'mc-set-row');
        // 多行输入的行高由控件决定，标签跟着顶对齐才不会浮在中间
        if (f.type === 'textarea') row.classList.add('mc-set-row-tall');
        var lab = el('div', 'mc-set-label');
        lab.append(el('span', 'mc-set-name', f.label));
        if (f.help) {
          var hint = el('span', 'mc-set-help', '?');
          hint.title = f.help;
          lab.append(hint);
        }
        row.append(lab, settingControl(f, commit));
        return row;
      }

      // 周期笔记标签顶部的宿主日记目录信息块
      function renderPeriodHostBox() {
        var box = el('div', 'mc-set-host');
        box.append(el('div', 'mc-set-host-title', T('宿主日记目录', 'Host daily folder')));
        var line = el('div', 'mc-set-host-line');
        line.append(T('读取自 Morz 日记设置：', 'Read from the Morz daily-note settings: '));
        var code = el('code', 'mc-set-host-dir');
        if (!hostDaily.supported) {
          code.textContent = T('未读取到，回退为 日记/', 'Not detected — falling back to 日记/');
        } else {
          var tok = dailyDirToken();
          code.textContent = tok ? tok + '/' : T('库根', 'Vault root');
        }
        line.append(code);
        box.append(line);
        var today = new Date();
        var d = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12);
        var items = [];
        PERIOD_TYPES.forEach(function (type) {
          if (!periodOn(type)) return;
          var p = periodPathOf(type, d);
          items.push(L(PERIOD_LABELS[type]) + T('：', ': ') + (p || T('路径不合法', 'Invalid path')));
        });
        if (items.length) {
          var list = el('ul', 'mc-set-host-list');
          items.forEach(function (t) { list.append(el('li', null, t)); });
          box.append(list);
        } else {
          box.append(el('div', 'mc-set-host-line', T('还没有启用周期笔记；开启后这里会预览当前周期的保存路径。', 'No periodic notes are enabled — enable one to preview its current location here.')));
        }
        var btn = el('button', 'mc-set-btn', T('按此生成目录结构与当前周期笔记', 'Create folders and current periodic notes from this folder'));
        btn.type = 'button';
        btn.addEventListener('click', async function () {
          if (btn.disabled) return;
          var oldText = btn.textContent;
          btn.disabled = true;
          btn.textContent = T('生成中…', 'Creating…');
          try {
            var res = await initPeriodDirs();
            notifyInitResult(res);
          } catch (err) {
            report(err);
            var msg = err && err.message ? err.message : String(err);
            toast(T('生成周期笔记失败：' + msg, 'Could not create periodic notes: ' + msg), 'error');
          }
          btn.textContent = oldText;
          btn.disabled = false;
        });
        box.append(btn);
        return box;
      }

      function renderSettingsPage(container) {
        container.classList.add('mc-root', 'mc-set-page');
        applyFont(container);
        refreshLang();

        function commit(key, value) {
          settings[key] = value;
          var patch = {};
          patch[key] = value;
          try {
            if (ctx.settings && ctx.settings.set) {
              var p = ctx.settings.set(patch);
              if (p && p.catch) p.catch(report);
            }
          } catch (e) { report(e); }
          if (key === 'language') {
            refreshLang();
            lastSchemaSig = '';
            buildSettingsSchema();
          }
          applyFont(container);
          if (settingAffectsLayout(key)) draw();
          // 值可能影响读盘范围（数据源、周期笔记、ICS 清单），统一重建一次
          void rebuild();
        }

        function draw() {
          container.replaceChildren();
          var head = el('div', 'mc-set-head');
          head.append(el('div', 'mc-set-title', T('日历与任务 · 设置', 'Calendar & Tasks · Settings')));
          var back = el('button', 'mc-set-back', T('返回日历', 'Back to calendar'));
          back.type = 'button';
          back.addEventListener('click', function () {
            if (ctx.views && ctx.views.open) ctx.views.open('calendar');
          });
          head.append(back);
          container.append(head);
          container.append(el('div', 'mc-set-note', T(
            '宿主设置页只保留界面语言、默认视图与每周第一天；其余设置都在这里，改动即时保存。没启用的分组里，相关项不会出现。',
            'The host settings page keeps only language, default view and week start; everything else lives here and saves immediately. Items only appear when their parent switch is on.'
          )));

          var tabs = el('div', 'mc-set-tabs');
          SET_TABS.forEach(function (t) {
            var b = el('button', 'mc-set-tab' + (t.id === setTab ? ' is-on' : ''), L(t.label));
            b.type = 'button';
            b.addEventListener('click', function () { setTab = t.id; draw(); });
            tabs.append(b);
          });
          container.append(tabs);

          var body = el('div', 'mc-set-body');
          if (setTab === 'period') {
            body.append(renderPeriodHostBox());
            var hostSig = hostDaily.dir + '|' + hostDaily.supported;
            // 先按当前缓存画一次，再异步强制探测；结果变了才重画一次，避免无限循环
            refreshHostDaily(true).then(function () {
              if (!container.isConnected) return;
              if ((hostDaily.dir + '|' + hostDaily.supported) !== hostSig) draw();
            }).catch(function () { /* noop */ });
          }
          var list = settingPageFields();
          if (!list.length) body.append(el('div', 'mc-set-empty', T('这一组当前没有可调项', 'Nothing to configure in this group')));
          list.forEach(function (f) { body.append(settingRow(f, commit)); });
          container.append(body);
        }

        draw();
        return function () { /* 无外部句柄需要释放 */ };
      }

      calState.view = settings.defaultView || 'month';

      if (ctx.views && ctx.views.register) {
        addCleanup(ctx.views.register({
          id: 'calendar',
          name: T('日历与任务', 'Calendar & Tasks'),
          icon: 'calendar-days',
          toolbar: buildToolbar,
          render(container, view) {
            calState.container = container;
            calState.viewHandle = view || null;
            container.classList.add('mc-root');
            applyFont(container);
            // 激活时宿主骨架可能还没画完，打开视图再按界面文案复核一次语言
            refreshLang();
            void calendarApi.refresh();
            // 面板改宽高后重算行高与格子条数；尺寸没实质变化就不重绘，避免观察者自激循环
            var ro = null, roTimer = 0, lastW = 0, lastH = 0;
            if (typeof ResizeObserver === 'function') {
              ro = new ResizeObserver(function (list) {
                var box = list && list[0] && list[0].contentRect;
                var w = box ? Math.round(box.width) : container.clientWidth;
                var h = box ? Math.round(box.height) : container.clientHeight;
                // 被文档标签页盖住时尺寸归零，静默跳过并把基线清零，
                // 否则切回来会按 0 高度算出行高下限，布局是压扁的
                if (!w || !h) { lastW = 0; lastH = 0; return; }
                if (Math.abs(w - lastW) < 3 && Math.abs(h - lastH) < 3) return;
                lastW = w; lastH = h;
                if (roTimer) clearTimeout(roTimer);
                roTimer = setTimeout(function () {
                  roTimer = 0;
                  if (container.isConnected) drawCalendar();
                }, 140);
              });
              ro.observe(container);
            }
            return function () {
              if (roTimer) { clearTimeout(roTimer); roTimer = 0; }
              if (calState.yieldTimer) { clearTimeout(calState.yieldTimer); calState.yieldTimer = 0; }
              if (ro) { try { ro.disconnect(); } catch (_) { /* noop */ } }
              closeAllPopovers();
              calState.viewHandle = null;
              calState.container = null;
            };
          },
          canGoBack: function () { return false; },
          onBack: function () { return false; }
        }));
      }

      if (ctx.views && ctx.views.register) {
        addCleanup(ctx.views.register({
          id: 'calendar-settings',
          name: T('日历设置', 'Calendar settings'),
          icon: 'settings',
          render: renderSettingsPage,
          canGoBack: function () { return false; },
          onBack: function () { return false; }
        }));
      }

      if (ctx.ui && ctx.ui.panel) {
        addCleanup(ctx.ui.panel({
          id: 'day-planner',
          name: T('今日工作台', 'Today Workbench'),
          defaultVisible: !!settings.panelDefaultVisible,
          icon: '<path d="M4 5.2l1.7 1.7 3.3-3.4"/><path d="M12 5.5h8"/><path d="M4 11.2l1.7 1.7 3.3-3.4"/><path d="M12 11.5h8"/><path d="M4 17.2l1.7 1.7 3.3-3.4"/><path d="M12 17.5h8"/>',
          render: async function () {
            var wrap = el('div', 'mc-root mc-panel');
            panelState.el = wrap;
            applyFont(wrap);
            applySurface(wrap);
            refreshLang();
            await ensureRange(panelState.date, panelState.date);
            recalcIndex(panelState.date, panelState.date);
            drawTimeline(wrap);
            return wrap;
          }
        }));
      }

      if (ctx.ui && ctx.ui.statusBar) {
        statusHandle = ctx.ui.statusBar({
          id: 'calendar-summary',
          title: T('日历与任务', 'Calendar & Tasks'),
          text: function () {
            var key = dateKey(new Date());
            var list = store.byDay.get(key) || [];
            var now = minutesOf(new Date());
            var soon = list.filter(function (e) {
              return e.start && minutesOf(e.start) >= now && minutesOf(e.start) <= now + 180;
            }).length;
            return T('日历 ' + list.length + ' 项 · 未来3小时 ' + soon,
              list.length + ' today · ' + soon + ' in 3h');
          },
          onClick: function () { if (ctx.views && ctx.views.open) ctx.views.open('calendar'); }
        });
      }

      if (ctx.ui && ctx.ui.command) {
        ctx.ui.command({ id: 'open-calendar', name: T('打开日历与任务', 'Open Calendar & Tasks'), run: function () { ctx.views.open('calendar'); } });
        ctx.ui.command({ id: 'calendar-settings', name: T('日历：打开设置', 'Calendar: open settings'), run: openSettingsView });
        ctx.ui.command({ id: 'open-day-planner', name: T('打开今日工作台', 'Open Today Workbench'), run: function () {
          if (ctx.ui.openPanel) ctx.ui.openPanel('day-planner');
          else ctx.ui.notice(T('请在右栏空白处右键勾选「今日工作台」', 'Right-click the right sidebar and enable "Today Workbench"'));
        } });
        ctx.ui.command({ id: 'calendar-quick-entry', name: T('日历：快捷添加任务', 'Calendar: quick add task'), run: function () {
          if (ctx.ui.openPanel) {
            ctx.ui.openPanel('day-planner');
            var focus = function () {
              var i = panelState.el && panelState.el.querySelector('.mc-wb-input');
              if (i) i.focus();
            };
            if (ctx.timers && ctx.timers.setTimeout) ctx.timers.setTimeout(focus, 120);
            else focus();
          } else ctx.ui.notice(T('当前宿主不支持打开面板', 'This host cannot open panels'), { kind: 'error' });
        } });
        ctx.ui.command({ id: 'calendar-open-board', name: T('日历：打开任务看板', 'Calendar: open task board'), run: function () {
          calState.view = 'board';
          syncViewSelect();
          if (ctx.views && ctx.views.open) ctx.views.open('calendar');
          if (calendarApi && calendarApi.refresh) void calendarApi.refresh();
        } });
        ctx.ui.command({ id: 'calendar-today', name: T('日历：回到今天', 'Calendar: go to today'), run: function () {
          var now = new Date();
          calState.anchor = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
          calState.scrollToToday = true;
          void calendarApi.refresh();
        } });
        ctx.ui.command({ id: 'calendar-open-daily', name: T('日历：打开当前日期日记', 'Calendar: open the daily note for this date'), run: async function () {
          if (!ctxRef.daily || !ctxRef.daily.path) {
            ctxRef.ui.notice(T('当前宿主不支持日记路径解析', 'This host cannot resolve daily-note paths'), { kind: 'error' });
            return;
          }
          var a = calState.anchor;
          var path = await ctxRef.daily.path(new Date(a.getFullYear(), a.getMonth(), a.getDate(), 12));
          if (!path) return;
          markSelfOpen();
          if (ctxRef.openFile) await ctxRef.openFile(path, { newTab: true });
          else ctxRef.ui.notice(T('当前宿主不支持打开文件', 'This host cannot open files'), { kind: 'error' });
        } });
        ctx.ui.command({ id: 'calendar-init-periods', name: T('日历：按宿主日记目录生成周期笔记目录', 'Calendar: create periodic-note folders from the host daily folder'), run: async function () {
          notifyInitResult(await initPeriodDirs());
        } });
        ctx.ui.command({ id: 'calendar-toggle-lunar', name: T('日历：切换农历显示', 'Calendar: toggle lunar dates'), run: async function () {
          settings.showLunar = !settings.showLunar;
          await ctx.settings.set({ showLunar: settings.showLunar });
          refreshAll();
        } });
      }

      if (ctx.timers && ctx.timers.debounce) {
        scheduleRebuild = ctx.timers.debounce(function () { void rebuild(); }, 150);
      }

      if (ctx.meta && ctx.meta.onChange) addCleanup(ctx.meta.onChange(function () { scheduleRebuild(); }));
      if (ctx.vault && ctx.vault.on) {
        ['create', 'modify', 'delete', 'rename'].forEach(function (evt) {
          addCleanup(ctx.vault.on(evt, function () { invalidateDaily(); scheduleRebuild(); }));
        });
      }
      if (ctx.settings && ctx.settings.onChange) {
        addCleanup(ctx.settings.onChange(async function () {
          settings = Object.assign({}, settings, (await ctx.settings.get()) || {});
          settings.hiddenSources = settings.hiddenSources || {};
          parserSettings = settings;
          // 改了 ICS 清单就允许重新告警一次，否则修好又填错时静默失败
          icsWarned = {};
          // 语言设置可能在这次变更里被改，重算后再重建，文案与默认标题一起跟上
          refreshLang();
          // 开关类改动会改变要渲染的字段集合（如关闭年记 → 其路径项消失），重新声明一次
          buildSettingsSchema();
          await rebuild();
        }));
      }
      if (ctx.theme && ctx.theme.onChange) addCleanup(ctx.theme.onChange(function () { refreshAll(); }));

      // —— 视图让位：日历占着主区域时点日记/笔记，必须把位置交还给编辑器 ——
      function yieldToNote() {
        if (settings.yieldOnNoteOpen === false) return;
        if (!viewIsVisible()) return;
        if (Date.now() - (calState.selfOpenedAt || 0) < 1500) return;
        // 关键：onPathChange 是在宿主更新编辑器 state 的过程中同步派发的。
        // 在这个链条里直接 close() 插件视图，会让宿主的装饰重建与视图销毁交错，
        // 抛 "Block decorations may not be specified by plugins"。留到下一帧再关。
        if (calState.yieldTimer) return;
        calState.yieldTimer = setTimeout(function () {
          calState.yieldTimer = 0;
          if (!viewIsVisible()) return;
          try { closeCalendarView(); } catch (_) { /* noop */ }
        }, 0);
      }
      if (ctx.active && ctx.active.onPathChange) {
        addCleanup(ctx.active.onPathChange(function (p) { if (p) yieldToNote(); }));
      }
      // 视图从文档切回来时补一次重绘；被盖住时清掉浮层，避免残留在编辑器上方
      if (ctx.views && ctx.views.onChange) {
        addCleanup(ctx.views.onChange(function () {
          setTimeout(function () {
            if (!calState.container) return;
            if (viewIsVisible()) { drawCalendar(); }
            else { closeAllPopovers(); }
          }, 40);
        }));
      }
      function onViewVisible() {
        if (!calState.container || !viewIsVisible()) return;
        refreshLang();
        drawCalendar();
        panelApi.refresh();
      }
      if (typeof window !== 'undefined' && window.addEventListener) {
        window.addEventListener('morz:plugin-view-visible', onViewVisible);
        addCleanup(function () { window.removeEventListener('morz:plugin-view-visible', onViewVisible); });
        // Esc：先关浮层，再关创建栏，最后才关视图，逐级退出
        var onEsc = function (e) {
          if (e.key !== 'Escape' && e.keyCode !== 27) return;
          if (!viewIsVisible()) return;
          if (openPopovers.length) { closeAllPopovers(); e.preventDefault(); return; }
          var bar = calState.container.querySelector('.mc-create-bar');
          if (bar) { bar.remove(); e.preventDefault(); return; }
          if (closeCalendarView()) e.preventDefault();
        };
        window.addEventListener('keydown', onEsc, true);
        addCleanup(function () { window.removeEventListener('keydown', onEsc, true); });
      }

      if (ctx.timers && ctx.timers.setInterval) {
        addCleanup(ctx.timers.setInterval(function () { panelApi.refresh(); }, 60000));
      }

      await rebuild();
    },

    deactivate() {
      for (var i = 0; i < cleanups.length; i++) {
        try {
          var c = cleanups[i];
          if (typeof c === 'function') c();
          else if (c && typeof c.dispose === 'function') c.dispose();
          else if (c && typeof c.remove === 'function') c.remove();
        } catch (_) { /* noop */ }
      }
      cleanups = [];
      removeCss();
      closeColorMenu();
      if (colorsDirty) void persistColors();
      // calendarApi / panelApi 是模块级单例，禁用时不能置空，否则重新启用后视图无法刷新。
      statusHandle = null;
      store.all = []; store.base = []; store.byDay = new Map();
    }
  };

  var scheduleRebuild = function () { void rebuild(); };
})();
