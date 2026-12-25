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
      var delConfirmText = T('再点一次确认', 'Click again to confirm');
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
    else renderTimeGrid(host, range);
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
        await ensureRange(range[0], range[1]);
        await ensurePeriods(range[0], range[1]);
        recalcIndex(range[0], range[1]);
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
          icon: '<path d="M4 6h16M4 12h10M4 18h13"/>',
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
