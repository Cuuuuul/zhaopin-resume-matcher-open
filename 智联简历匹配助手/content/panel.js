/* 页面内浮层面板：筛选、评分、排序、详情、导出 */
(function () {
  'use strict';

  if (window.top !== window) return;
  if (window.__ZP_PANEL__) return;
  window.__ZP_PANEL__ = true;

  var host = location.hostname;
  if (/^passport\./.test(host) || /login/i.test(host)) return;

  var ZPRules = window.ZPRules;
  var ZPXLSX = window.ZPXLSX;
  if (!ZPRules || !ZPXLSX) return;

  var PRESET_JOB = {
      id: 'job_example',
      title: '示例岗位：产品经理',
      salary: '面议',
      city: '示例城市',
      jd: [
        '这是一个虚构的示例 JD，仅用于演示格式，请替换为你自己的岗位描述。',
        '工作地点：示例城市',
        '岗位职责：',
        '1. 负责产品需求调研、竞品分析与产品规划，输出产品方案和原型。',
        '2. 与设计、开发、测试协作，推动产品迭代上线，并跟进上线效果。',
        '3. 分析用户反馈和业务数据，持续优化产品体验与核心指标。',
        '4. 编写产品文档，组织需求评审，协调跨部门资源推进项目落地。',
        '任职要求：',
        '1. 本科及以上学历，3年以上产品经理工作经验。',
        '2. 熟悉需求分析、原型设计和数据分析，能独立负责一个产品模块。',
        '3. 沟通协调能力强，能清晰表达产品方案并推动落地。'
      ].join('\n'),
      mustGroups: ['产品规划|需求分析', '原型设计', '数据分析', '项目推进|跨部门协作', '用户反馈|用户研究'],
      plusGroups: ['B端产品', 'SaaS', 'SQL', 'A/B测试'],
      certs: [],
      hard: { ageMax: 0, eduMin: '本科', cities: [], salaryMaxWan: 0, minYears: 3, certsRequired: [] }
    };

  var DEFAULT_CONFIG = {
    api: { baseUrl: '', key: '', model: '' },
    useLLM: true,
    concurrency: 2,
    jobs: (window.ZP_PRESETS && window.ZP_PRESETS.length) ? window.ZP_PRESETS : [PRESET_JOB],
    ui: { mini: false, open: false, right: 20, bottom: 76, autoDetail: true, onlyUnread: true, preFilterHard: true }
  };

  var state = {
    cfg: null,
    jobId: '',
    rows: new Map(),
    order: [],
    running: false,
    abort: false,
    lastPageJob: '',
    saveTimer: null,
    q: '',
    vf: '',
    drag: null
  };

  /* ---------- 工具 ---------- */

  function send(msg) {
    return new Promise(function (resolve) {
      try {
        chrome.runtime.sendMessage(msg, function (resp) {
          if (chrome.runtime.lastError) resolve({ ok: false, error: chrome.runtime.lastError.message });
          else resolve(resp || { ok: false, error: '空响应' });
        });
      } catch (e) {
        resolve({ ok: false, error: String(e && e.message || e) });
      }
    });
  }

  function pageCall(name, a, b, c, d, timeoutMs) {
    var fn = window['__ZP_' + name + '__'];
    if (typeof fn !== 'function') return Promise.resolve({ ok: false, error: '页面脚本未加载' });
    var p;
    try { p = fn(a, b, c, d); } catch (e) { return Promise.resolve({ ok: false, error: String(e && e.message || e) }); }
    return Promise.race([
      Promise.resolve(p),
      new Promise(function (r) { setTimeout(function () { r({ ok: false, error: '页面操作超时' }); }, timeoutMs || 20000); })
    ]);
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function fmtSal(s) {
    if (!s) return '—';
    return s[0] + '-' + s[1] + '万';
  }

  function currentJob() {
    return (state.cfg.jobs || []).find(function (j) { return j.id === state.jobId; }) || state.cfg.jobs[0];
  }

  function el(id) { return root.getElementById(id); }

  function toast(msg, ms) {
    var t = el('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(t.__timer);
    t.__timer = setTimeout(function () { t.hidden = true; }, ms || 2600);
  }

  function download(blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 1200);
  }

  function stamp() {
    var d = new Date();
    function p(n) { return ('0' + n).slice(-2); }
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '_' + p(d.getHours()) + p(d.getMinutes());
  }

  function pool(items, n, fn, shouldStop) {
    var i = 0;
    n = Math.max(1, Math.min(n, items.length || 1));
    var workers = [];
    for (var w = 0; w < n; w++) {
      workers.push((async function () {
        while (i < items.length) {
          if (shouldStop && shouldStop()) return;
          var idx = i++;
          await fn(items[idx], idx);
        }
      })());
    }
    return Promise.all(workers);
  }

  /* ---------- 配置 ---------- */

  async function loadConfig() {
    var out = await chrome.storage.local.get('zp_config');
    var cfg = out.zp_config || {};
    state.cfg = {
      api: Object.assign({}, DEFAULT_CONFIG.api, cfg.api || {}),
      useLLM: cfg.useLLM !== false,
      concurrency: cfg.concurrency || 2,
      jobs: (cfg.jobs && cfg.jobs.length) ? cfg.jobs : DEFAULT_CONFIG.jobs,
      ui: Object.assign({}, DEFAULT_CONFIG.ui, cfg.ui || {})
    };
    // 兼容旧版本采集出的「未命名岗位」
    var migrated = false;
    state.cfg.jobs.forEach(function (j) {
      if (!j.title || j.title === '未命名岗位') {
        var first = String(j.jd || '').split('\n').map(function (s) { return s.trim(); }).filter(Boolean)[0] || '';
        j.title = (first && first.length <= 20) ? first : '待命名岗位';
        migrated = true;
      }
    });
    // 补齐内置示例岗位（不覆盖用户已改过的同 ID 岗位）
    var ids = {};
    state.cfg.jobs.forEach(function (j) { ids[j.id] = 1; });
    (window.ZP_PRESETS || []).forEach(function (p) {
      if (!ids[p.id]) {
        state.cfg.jobs.push(JSON.parse(JSON.stringify(p)));
        migrated = true;
      }
    });
    var wanted = cfg.lastJobId;
    var valid = wanted && state.cfg.jobs.some(function (j) { return j.id === wanted; });
    state.jobId = valid ? wanted : state.cfg.jobs[0].id;
    if (migrated) saveConfig();
  }

  var suppressReload = 0;

  async function saveConfig() {
    suppressReload = Date.now();
    await chrome.storage.local.set({
      zp_config: {
        api: state.cfg.api,
        useLLM: state.cfg.useLLM,
        concurrency: state.cfg.concurrency,
        jobs: state.cfg.jobs,
        ui: state.cfg.ui,
        lastJobId: state.jobId
      }
    });
  }

  /* ---------- 渲染 ---------- */

  var shadow;
  var renderTimer = null;

  function renderJobs() {
    var sel = el('jobSel');
    sel.innerHTML = state.cfg.jobs.map(function (j) {
      return '<option value="' + esc(j.id) + '"' + (j.id === state.jobId ? ' selected' : '') + '>' + esc(j.title) + '</option>';
    }).join('');
  }

  function rowsSorted() {
    return state.order.map(function (id) { return state.rows.get(id); }).filter(Boolean).sort(function (a, b) {
      var sa = a.final ? a.final.score : -1;
      var sb = b.final ? b.final.score : -1;
      if (sb !== sa) return sb - sa;
      return (b.cand.age || 0) - (a.cand.age || 0);
    });
  }

  function badge(score) {
    var cls = score >= 80 ? 'hi' : score >= 68 ? 'mid' : score >= 55 ? 'lo' : 'no';
    return '<span class="score ' + cls + '">' + score + '</span>';
  }

  function verdictTag(v) {
    var cls = v === '强推' ? 'hi' : v === '可聊' ? 'mid' : v === '备选' ? 'lo' : v === '硬条件不符' ? 'hard' : 'no';
    return '<span class="vt ' + cls + '">' + esc(v || '—') + '</span>';
  }

  function render() {
    if (renderTimer) return;
    renderTimer = setTimeout(function () {
      renderTimer = null;
      renderNow();
    }, 120);
  }

  function renderNow() {
    var tbody = el('tbody');
    var all = rowsSorted();
    var rows = all.filter(function (r) {
      if (state.vf && (!r.final || r.final.verdict !== state.vf)) return false;
      if (state.q) {
        var t = (r.cand.name + ' ' + (r.cand.gender || '') + ' ' + (r.cand.school || '') + ' ' + (r.cand.schools || []).join(' ') + ' ' + (r.cand.current || '') + ' ' + (r.cand.tags || []).join(' ') + ' ' + (r.cand.text || '')).toLowerCase();
        if (t.indexOf(state.q.toLowerCase()) < 0) return false;
      }
      return true;
    });

    var html = rows.map(function (r) {
      var c = r.cand;
      var rule = r.rule;
      var llm = r.llm;
      var sc = r.final ? r.final.score : null;
      var v = r.final ? r.final.verdict : (llm && llm.verdict) || '—';
      var matches = [];
      if (llm && llm.matches && llm.matches.length) llm.matches.forEach(function (m) { if (matches.length < 3) matches.push(m.point + (m.evidence ? '：' + m.evidence : '')); });
      if (rule && rule.matches.length) matches.push(rule.matches[0]);
      var gaps = [];
      if (llm && llm.gaps && llm.gaps.length) llm.gaps.forEach(function (g) { if (gaps.length < 3) gaps.push(g.point); });
      if (rule && rule.flags.length) gaps = rule.flags.concat(gaps);

      var cls = '';
      if (v === '硬条件不符' || (rule && rule.flags.length >= 2)) cls = 'red';
      else if (rule && rule.flags.length === 1) cls = 'amber';

      var qtag = c.source === 'detail'
        ? '<span class="tagq" title="已读取完整简历">全文</span>'
        : '<span class="tagq" title="只有列表摘要，点开简历后按「读取当前简历」可补充">摘要</span>';
      var vtag = c.viewed ? '<span class="tagq seen" title="智联已标记看过">看过</span>' : '';
      var schoolDisplay = (c.schools && c.schools.length) ? c.schools.join(' / ') : (c.school || '—');
      var tiers = (rule && rule.schoolTiers && rule.schoolTiers.length) ? (' [' + rule.schoolTiers.join('/') + ']') : '';

      return '<tr data-id="' + esc(c.id) + '" class="' + cls + '">' +
        '<td class="c-chk"><input type="checkbox" class="rowchk" data-id="' + esc(c.id) + '"' + (r.checked ? ' checked' : '') + '></td>' +
        '<td class="c-name" title="' + esc(c.name) + '">' + esc(c.name) + qtag + vtag + '</td>' +
        '<td>' + esc(c.gender || '—') + '</td>' +
        '<td>' + (c.age || '—') + '</td>' +
        '<td>' + esc(c.edu && c.edu.label || '—') + '</td>' +
        '<td class="c-sch" title="' + esc(schoolDisplay + tiers) + '">' + esc((c.school || '—') + (tiers ? ' ' + tiers.trim() : '')) + '</td>' +
        '<td>' + (c.years ? c.years + '年' : '—') + '</td>' +
        '<td class="c-cur" title="' + esc(c.current) + '">' + esc(c.current || '—') + '</td>' +
        '<td>' + fmtSal(c.salary) + '</td>' +
        '<td>' + (sc == null ? '<span class="score pending">…</span>' : badge(sc)) + '</td>' +
        '<td>' + verdictTag(v) + '</td>' +
        '<td class="c-txt" title="' + esc(matches.join(' / ')) + '">' + esc(matches.slice(0, 2).join('；') || '—') + '</td>' +
        '<td class="c-txt gap" title="' + esc(gaps.join(' / ')) + '">' + esc(gaps.slice(0, 2).join('；') || '—') + '</td>' +
        '</tr>';
    }).join('');

    tbody.innerHTML = html || '<tr><td colspan="13" class="empty">' +
      (all.length ? '当前筛选条件下没有结果。' : '还没有数据。打开「人才管理 → 投递简历」列表，点「开始筛选」。') + '</td></tr>';

    var done = 0, strong = 0, ok = 0, hardFail = 0, checked = 0;
    state.rows.forEach(function (r) {
      if (r.final) done++;
      if (r.final && r.final.verdict === '强推') strong++;
      if (r.final && r.final.verdict === '可聊') ok++;
      if (r.final && r.final.verdict === '硬条件不符') hardFail++;
      if (r.checked) checked++;
    });
    el('foot').innerHTML = '显示 <b>' + rows.length + '</b>/' + state.rows.size + ' 人 · 已评分 <b>' + done + '</b> · 强推 <b class="g">' + strong + '</b> · 可聊 <b class="b">' + ok + '</b>' +
      (hardFail ? ' · 硬条件不符 <b class="r">' + hardFail + '</b>' : '') +
      (state.running ? ' · <span class="running">进行中…</span>' : '');
    var si = el('selInfo');
    if (si) si.textContent = '已选 ' + checked + ' 人';
    var fab = el('fab');
    if (fab) fab.textContent = '简历匹配' + (state.rows.size ? ' (' + state.rows.size + ')' : '');
  }

  function setStatus(s) { el('status').textContent = s; }

  /* ---------- 数据合并 ---------- */

  function findPerson(cand) {
    if (!cand) return null;
    if (cand.resumeNumber) {
      var byRn = null;
      state.rows.forEach(function (r) {
        if (!byRn && r.cand && r.cand.resumeNumber === cand.resumeNumber) byRn = r;
      });
      if (byRn) return byRn;
    }
    // 脱敏姓名（如刘女士/张先生）不用 name+age 模糊合并，避免不同人互相覆盖
    if (/(?:先生|女士|小姐)$/.test(cand.name || '')) return null;
    var hit = null;
    state.rows.forEach(function (r) {
      if (hit || !r.cand || r.cand.name !== cand.name) return;
      if (cand.age && r.cand.age && r.cand.age !== cand.age) return;
      hit = r;
    });
    return hit;
  }

  function upsertCandidate(cand, mergeDetail) {
    var existed = state.rows.get(cand.id);
    if (!existed && cand.name) existed = findPerson(cand);
    if (existed) {
      if (mergeDetail || (cand.text || '').length > (existed.cand.text || '').length) {
        var keepId = existed.cand.id;
        existed.cand = Object.assign({}, existed.cand, cand, { id: keepId });
        existed.rule = null;
        existed.llm = null;
        existed.final = null;
      } else if (typeof cand.domIndex === 'number' && cand.domIndex >= 0) {
        existed.cand.domIndex = cand.domIndex;
        if (cand.domCid) existed.cand.domCid = cand.domCid;
      }
      return existed;
    }
    var row = { cand: cand, rule: null, llm: null, final: null, checked: true, llmError: '' };
    state.rows.set(cand.id, row);
    state.order.push(cand.id);
    return row;
  }

  function mergeCards(cards) {
    var added = 0;
    cards.forEach(function (c) {
      if (!c || !c.name) return;
      var before = state.rows.size;
      upsertCandidate(c, false);
      if (state.rows.size > before) added++;
    });
    return added;
  }

  /* ---------- 评分 ---------- */

  function mergeFlags(a, b) {
    var seen = {}, out = [];
    (a || []).concat(b || []).forEach(function (f) {
      var k = String(f).replace(/\s+/g, '');
      if (!seen[k]) { seen[k] = 1; out.push(f); }
    });
    return out;
  }

  function applyRules(row) {
    var job = currentJob();
    var rule = ZPRules.scoreRules(row.cand, job);
    row.rule = rule;
    var preFilter = state.cfg && state.cfg.ui && state.cfg.ui.preFilterHard !== false;
    if (row.llm) {
      var flags = mergeFlags(rule.flags, row.llm.hardFlags);
      var s = ZPRules.applyCaps(row.llm.score, flags);
      row.final = { score: s, verdict: ZPRules.verdictOf(s) };
    } else if (preFilter && !rule.hardPassed) {
      var capped = ZPRules.applyCaps(Math.min(rule.ruleScore, 45), rule.flags);
      row.final = { score: capped, verdict: '硬条件不符' };
      row.checked = false;
    } else {
      row.final = { score: rule.ruleScore, verdict: ZPRules.verdictOf(rule.ruleScore) };
    }
  }

  function syncPageBadges() {
    var items = [];
    state.rows.forEach(function (r) {
      if (!r || !r.cand || !r.final) return;
      items.push({
        id: r.cand.id,
        cid: r.cand.domCid || '',
        name: r.cand.name,
        domIndex: r.cand.domIndex,
        score: r.final.score,
        verdict: r.final.verdict,
        flag: (r.final.verdict === '硬条件不符' && r.rule && r.rule.flags && r.rule.flags[0]) ? r.rule.flags[0].slice(0, 14) : ''
      });
    });
    if (items.length) pageCall('MARK_CARDS', items);
  }

  function fnv(str) {
    var h = 0x811c9dc5;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = (h * 0x01000193) >>> 0;
    }
    return ('0000000' + h.toString(16)).slice(-8);
  }

  async function ensureRubric(job, force) {
    var jdHash = fnv(String(job.jd || ''));
    if (!force && job.rubric && job.rubric.jdHash === jdHash) return job.rubric;
    var api = state.cfg.api;
    if (!state.cfg.useLLM || !api.key) return null;

    var store = (await chrome.storage.local.get('zp_rubrics')).zp_rubrics || {};
    if (!force && store[job.id] && store[job.id].jdHash === jdHash) {
      job.rubric = store[job.id];
      return job.rubric;
    }
    if (job.__rubricPromise) return job.__rubricPromise;

    job.__rubricPromise = (async function () {
      var resp = await send({
        type: 'LLM',
        payload: {
          baseUrl: api.baseUrl,
          key: api.key,
          model: api.model,
          messages: [{ role: 'user', content: ZPRules.buildRubricPrompt(job) }],
          json: true,
          temperature: 0.1,
          maxTokens: 1300
        }
      });
      if (!resp.ok) {
        job.__rubricError = resp.error || '岗位画像解析失败';
        return null;
      }
      var parsed = ZPRules.parseJsonLoose(resp.content);
      var rubric = ZPRules.normalizeRubric(parsed);
      if (!rubric) {
        job.__rubricError = '岗位画像格式无法解析';
        return null;
      }
      rubric.jdHash = jdHash;
      rubric.at = Date.now();
      var s2 = (await chrome.storage.local.get('zp_rubrics')).zp_rubrics || {};
      s2[job.id] = rubric;
      await chrome.storage.local.set({ zp_rubrics: s2 });
      job.rubric = rubric;
      delete job.__rubricError;
      return rubric;
    })();
    var out = await job.__rubricPromise;
    delete job.__rubricPromise;
    return out;
  }

  function normList(arr) {
    return (Array.isArray(arr) ? arr : []).map(function (x) {
      if (typeof x === 'string') return { point: x, evidence: '' };
      return {
        point: String((x && (x.point || x.title || x.reason)) || '').trim(),
        evidence: String((x && (x.evidence || x.detail || x.desc)) || '').trim()
      };
    }).filter(function (x) { return x.point; }).slice(0, 6);
  }

  async function scoreOne(row) {
    var job = currentJob();
    var rule = row.rule || ZPRules.scoreRules(row.cand, job);
    row.rule = rule;

    var api = state.cfg.api;
    if (!state.cfg.useLLM || !api.key) {
      row.final = { score: rule.ruleScore, verdict: ZPRules.verdictOf(rule.ruleScore) };
      return;
    }

    var rubric = await ensureRubric(job);
    var prompt = rubric
      ? ZPRules.buildCandidatePrompt(job, rubric, row.cand, rule)
      : ZPRules.buildPrompt(job, row.cand, rule);

    var resp = await send({
      type: 'LLM',
      payload: {
        baseUrl: api.baseUrl,
        key: api.key,
        model: api.model,
        messages: [{ role: 'user', content: prompt }],
        json: true,
        temperature: 0.2,
        maxTokens: 1800
      }
    });
    if (!resp.ok) {
      row.llmError = resp.error || '调用失败';
      row.final = { score: rule.ruleScore, verdict: ZPRules.verdictOf(rule.ruleScore) };
      return;
    }
    var parsed = ZPRules.parseJsonLoose(resp.content);
    var rawScore = parsed ? (parsed.score != null ? parsed.score : (parsed.overall != null ? parsed.overall : parsed.total)) : NaN;
    var scoreNum = Number(rawScore);
    if (!parsed || !isFinite(scoreNum)) {
      row.llmError = '返回格式无法解析';
      row.final = { score: rule.ruleScore, verdict: ZPRules.verdictOf(rule.ruleScore) };
      return;
    }

    var dims = ZPRules.parseDimensions(parsed.dimensions, rubric);
    var hardFlags = Array.isArray(parsed.hardFlags) ? parsed.hardFlags.map(String).filter(Boolean).slice(0, 4) : [];
    var iq = Array.isArray(parsed.interviewQuestions) ? parsed.interviewQuestions.map(String).filter(Boolean).slice(0, 5) : [];

    row.llm = {
      score: Math.max(0, Math.min(100, Math.round(scoreNum))),
      verdict: parsed.verdict || ZPRules.verdictOf(scoreNum),
      summary: String(parsed.summary || '').trim(),
      matches: normList(parsed.matches),
      gaps: normList(parsed.gaps),
      suggestion: String(parsed.suggestion || '').trim(),
      interviewQuestions: iq,
      dimensions: dims,
      hardFlags: hardFlags,
      rubricRole: rubric ? rubric.role : '',
      raw: resp.content
    };

    var flags = mergeFlags(rule.flags, hardFlags);
    var finalScore = ZPRules.applyCaps(row.llm.score, flags);
    row.final = { score: finalScore, verdict: ZPRules.verdictOf(finalScore) };
  }

  function sameJob(a, b) {
    if (!a || !b) return false;
    return a === b || a.indexOf(b) >= 0 || b.indexOf(a) >= 0;
  }

  async function scanPage() {
    var resp = await send({ type: 'SCAN', mode: 'auto' });
    if (!resp.ok) return { ok: false, error: resp.error };
    var out = { ok: true, cards: [], detail: null, pageJob: null, titles: [] };
    (resp.frames || []).forEach(function (f) {
      var r = f.result || {};
      if (r.kind === 'list' && r.cards && r.cards.length) out.cards = out.cards.concat(r.cards);
      if (r.kind === 'detail' && r.detail) out.detail = r.detail;
      if (r.pageJob && r.pageJob.title) out.pageJob = r.pageJob;
      if (r.job) {
        if (r.job.titleCandidates) out.titles = out.titles.concat(r.job.titleCandidates);
        if (r.job.title) out.titles.push(r.job.title);
      }
    });
    return out;
  }

  async function enrichDetails(rows) {
    var preFilter = state.cfg.ui.preFilterHard !== false;
    var todo = rows.filter(function (r) {
      if (!r.cand || r.cand.source === 'detail') return false;
      if (preFilter && r.rule && !r.rule.hardPassed) return false;
      return true;
    }).slice(0, 60);
    if (!todo.length) return { ok: 0, total: 0 };
    var ok = 0, failStreak = 0;
    for (var i = 0; i < todo.length; i++) {
      if (state.abort) break;
      var row = todo[i];
      setStatus('读取简历详情 ' + (i + 1) + '/' + todo.length + '：' + row.cand.name);
      var res = await pageCall('OPEN_DETAIL', row.cand.name, row.cand.domIndex, false, row.cand.domCid);
      if (res && res.ok && res.text) {
        row.cand.text = res.text;
        row.cand.source = 'detail';
        row.cand.gender = row.cand.gender || res.gender || '';
        row.cand.age = row.cand.age || res.age || null;
        row.cand.years = row.cand.years || res.years || null;
        row.cand.salary = row.cand.salary || res.salary || null;
        if (!row.cand.school && res.school) row.cand.school = res.school;
        if ((!row.cand.schools || !row.cand.schools.length) && res.schools && res.schools.length) row.cand.schools = res.schools;
        if ((!row.cand.edu || row.cand.edu.rank < 0) && res.edu && res.edu.rank >= 0) row.cand.edu = res.edu;
        if (!row.cand.city && res.city) row.cand.city = res.city;
        ok++;
        failStreak = 0;
      } else {
        row.detailError = (res && res.error) || '读取失败';
        failStreak++;
        if (failStreak >= 3) {
          setStatus('连续 3 人没打开详情，停止自动读取（可能是页面结构变了，请点「诊断」）。');
          break;
        }
      }
      await pageCall('CLOSE_DETAIL');
      if (state.abort) break;
      await new Promise(function (r) { setTimeout(r, 500 + Math.random() * 700); });
      render();
    }
    return { ok: ok, total: todo.length };
  }

  async function run() {
    if (state.running) return;
    state.running = true;
    state.abort = false;
    el('btnRun').disabled = true;
    el('btnStop').hidden = false;
    setStatus('正在扫描当前页面…');

    var sc = await scanPage();
    if (!sc.ok) {
      state.running = false;
      el('btnRun').disabled = false;
      el('btnStop').hidden = true;
      setStatus('扫描失败：' + sc.error);
      return;
    }

    // 自动对齐岗位
    var job = currentJob();
    var pageTitle = (sc.pageJob && sc.pageJob.title) || '';
    var onCandidatePage = /\/candidate/.test(location.pathname);
    if (onCandidatePage && job.title && !sameJob(pageTitle, job.title)) {
      setStatus('页面岗位是「' + (pageTitle || '全部职位') + '」，正在切到「' + job.title + '」…');
      var sel = await pageCall('SELECT_JOB', job.title, job.jobNumber);
      if (sel && sel.ok) {
        if (sel.number) { job.jobNumber = sel.number; saveConfig(); }
        await new Promise(function (r) { setTimeout(r, 800); });
        sc = await scanPage();
      } else {
        setStatus('自动切岗位失败：' + ((sel && sel.error) || '未知') + '，改为只筛「沟通职位=目标岗位」的人。');
      }
    } else if (sc.pageJob && sc.pageJob.number) {
      job.jobNumber = sc.pageJob.number;
      saveConfig();
    }

    var matched = null;
    sc.titles.some(function (t) {
      matched = state.cfg.jobs.find(function (j) { return sameJob(j.title, t); });
      return !!matched;
    });
    if (!matched && sc.pageJob && sc.pageJob.title) {
      matched = state.cfg.jobs.find(function (j) { return sameJob(j.title, sc.pageJob.title); });
    }
    if (matched && matched.id !== state.jobId) {
      await setJob(matched.id);
      job = currentJob();
      renderJobs();
    }

    var cards = sc.cards;
    var skipped = 0;
    var skippedViewed = 0;
    if (state.cfg.ui.onlyUnread !== false) {
      cards = cards.filter(function (c) {
        if (c && c.viewed) { skippedViewed++; return false; }
        return true;
      });
    }
    if (job.title) {
      cards = cards.filter(function (c) {
        if (!c.appliedJob) return true;
        if (sameJob(c.appliedJob, job.title)) return true;
        skipped++;
        return false;
      });
    }

    if (cards.length) {
      var added = mergeCards(cards);
      var skipNotes = [];
      if (skippedViewed) skipNotes.push('已跳过 ' + skippedViewed + ' 个看过');
      if (skipped) skipNotes.push('已排除 ' + skipped + ' 个其他岗位');
      setStatus('识别到 ' + cards.length + ' 人' + (skipNotes.length ? '（' + skipNotes.join('，') + '）' : '') + '，新增 ' + added + ' 人。');
    } else if (skippedViewed > 0) {
      state.running = false;
      el('btnRun').disabled = false;
      el('btnStop').hidden = true;
      setStatus('本页 ' + skippedViewed + ' 人全部已「看过」，没有未看过的新候选人。翻到下一页再点「开始筛选」。');
      return;
    } else if (sc.detail) {
      upsertCandidate(sc.detail, true);
      setStatus('当前页是简历详情，已加入 1 人');
    } else {
      state.running = false;
      el('btnRun').disabled = false;
      el('btnStop').hidden = true;
      setStatus('没有识别到候选人。请确认在「人才管理 → 投递简历」列表页；仍不行就点「诊断」把文件发我。');
      return;
    }

    var rows = state.order.map(function (id) { return state.rows.get(id); }).filter(Boolean);
    rows.forEach(applyRules);
    render();
    syncPageBadges();

    if (state.cfg.ui.autoDetail !== false) {
      var r = await enrichDetails(rows);
      if (r.total) setStatus('详情读取完成：' + r.ok + '/' + r.total + ' 人拿到完整简历，开始评分…');
    }

    rows.forEach(applyRules);
    render();
    syncPageBadges();

    if (state.cfg.useLLM && state.cfg.api.key) {
      setStatus('解析岗位画像（维度与权重）…');
      var rubric = await ensureRubric(currentJob());
      if (!rubric) {
        setStatus('岗位画像解析失败：' + (currentJob().__rubricError || '未知') + '，本轮按基础模式评分。');
      }
      var preFilter = state.cfg.ui.preFilterHard !== false;
      var todo = rows.filter(function (row) {
        if (row.llm || row.llmError) return false;
        if (preFilter && row.rule && !row.rule.hardPassed) return false;
        return true;
      });
      var doneCount = 0;
      if (todo.length) {
        setStatus((rubric ? '按 ' + rubric.dimensions.length + ' 个维度精评' : '大模型精评') + ' 0/' + todo.length + '…');
        await pool(todo, state.cfg.concurrency, async function (row) {
          if (state.abort) return;
          await scoreOne(row);
          doneCount++;
          setStatus((rubric ? '维度精评 ' : '大模型精评 ') + doneCount + '/' + todo.length + '…');
          render();
          syncPageBadges();
        }, function () { return state.abort; });
      }
    }

    state.running = false;
    el('btnRun').disabled = false;
    el('btnStop').hidden = true;
    setStatus(state.abort ? '已停止，已保留当前结果。' : '完成：共 ' + state.rows.size + ' 人。点「导出 Excel」保存。');
    render();
    syncPageBadges();
    persist();
  }

  /* ---------- 详情弹窗 ---------- */

  function dimBars(dims) {
    return '<div class="dims">' + dims.map(function (d) {
      var color = d.score >= 80 ? '#16a34a' : d.score >= 60 ? '#2563eb' : d.score >= 45 ? '#f59e0b' : '#ef4444';
      return '<div class="dimcard">' +
        '<div class="dimtop">' +
        '  <span class="dn">' + esc(d.name) + (d.weight ? ' <em class="dw">' + d.weight + '%</em>' : '') + '</span>' +
        '  <span class="db"><i style="width:' + Math.max(2, d.score) + '%;background:' + color + '"></i></span>' +
        '  <span class="dv">' + d.score + '</span>' +
        '</div>' +
        (d.evidence ? '<div class="de">' + esc(d.evidence) + '</div>' : '') +
        '</div>';
    }).join('') + '</div>';
  }

  function openDetail(id) {
    var row = state.rows.get(id);
    if (!row) return;
    var c = row.cand, rule = row.rule, llm = row.llm;
    var blocks = [];

    var schoolLine = (c.schools && c.schools.length) ? c.schools.join(' / ') : (c.school || '院校未知');
    var tierStr = (rule && rule.schoolTiers && rule.schoolTiers.length) ? (' [' + rule.schoolTiers.join('/') + ']') : '';
    blocks.push('<div class="m-head"><div><b>' + esc(c.name) + '</b> <span class="m-sub">' +
      (c.gender ? esc(c.gender) + ' · ' : '') +
      (c.age ? c.age + '岁' : '年龄未知') + ' · ' + esc(c.edu && c.edu.label || '学历未知') + ' · ' +
      esc(schoolLine + tierStr) + ' · ' +
      (c.years ? c.years + '年经验' : '年限未知') + ' · 期望 ' + fmtSal(c.salary) + '</span></div>' +
      '<div class="m-actions">' + (row.final ? badge(row.final.score) + ' ' + verdictTag(row.final.verdict) : '') + '</div></div>');

    if (llm && llm.summary) {
      blocks.push('<section><h4>综合评价</h4><div class="sumbox">' + esc(llm.summary) + '</div></section>');
    }

    if (llm && llm.dimensions && llm.dimensions.length) {
      blocks.push('<section><h4>维度评分 <span class="dim">大模型综合 ' + llm.score + ' 分</span></h4>' + dimBars(llm.dimensions) + '</section>');
    }

    if (llm) {
      blocks.push('<section><h4>匹配点与风险</h4>' +
        (llm.matches.length ? '<ul class="good">' + llm.matches.map(function (m) { return '<li><b>' + esc(m.point) + '</b>' + (m.evidence ? '：' + esc(m.evidence) : '') + '</li>'; }).join('') + '</ul>' : '') +
        (llm.gaps.length ? '<ul class="bad">' + llm.gaps.map(function (m) { return '<li><b>' + esc(m.point) + '</b>' + (m.evidence ? '：' + esc(m.evidence) : '') + '</li>'; }).join('') + '</ul>' : '') +
        (llm.hardFlags && llm.hardFlags.length ? '<div class="flags">' + llm.hardFlags.map(function (f) { return '<span class="flag">' + esc(f) + '</span>'; }).join('') + '</div>' : '') +
        (llm.suggestion ? '<div class="sugg"><b>招聘与推进建议：</b>' + esc(llm.suggestion) + '</div>' : '') +
        (llm.interviewQuestions && llm.interviewQuestions.length ? '<div class="iqbox"><b>建议面试追问：</b><ol>' + llm.interviewQuestions.map(function (q) { return '<li>' + esc(q) + '</li>'; }).join('') + '</ol></div>' : '') +
        '</section>');
    } else if (row.llmError) {
      blocks.push('<section><h4>大模型评估</h4><div class="err">未完成：' + esc(row.llmError) + '</div></section>');
    }

    if (row.detailError) {
      blocks.push('<section><h4>详情读取</h4><div class="err">' + esc(row.detailError) + '（当前只用列表摘要）</div></section>');
    }

    if (rule) {
      blocks.push('<section><h4>基础规则（参考） <span class="dim">' + rule.ruleScore + ' 分 · 关键词覆盖 ' + rule.mustCoverage + '%</span></h4>' +
        (rule.matches.length ? '<ul class="good">' + rule.matches.map(function (m) { return '<li>' + esc(m) + '</li>'; }).join('') + '</ul>' : '') +
        (rule.gaps.length ? '<ul class="bad">' + rule.gaps.map(function (m) { return '<li>' + esc(m) + '</li>'; }).join('') + '</ul>' : '') +
        (rule.flags.length ? '<div class="flags">' + rule.flags.map(function (f) { return '<span class="flag">' + esc(f) + '</span>'; }).join('') + '</div>' : '') +
        '</section>');
    }

    blocks.push('<section><h4>简历原文 <span class="dim">' + c.text.length + ' 字' + (c.source === 'detail' ? ' · 完整简历' : ' · 列表摘要') + '</span></h4><pre class="raw">' + esc(c.text) + '</pre></section>');

    el('modalBody').innerHTML = blocks.join('');
    el('modal').hidden = false;
  }

  /* ---------- 批量官方操作（导出 PDF / 批量不合适） ---------- */

  function setBusy(on) {
    state.running = on;
    if (on) state.abort = false;
    el('btnRun').disabled = on;
    el('btnExportPdf').disabled = on;
    el('btnUnfit').disabled = on;
    el('btnStop').hidden = !on;
  }

  async function batchExportOfficialPdf() {
    if (state.running) return;
    var rows = rowsSorted().filter(function (r) { return r.checked === true; });
    if (!rows.length) { toast('请先在表格里勾选要导出官方 PDF 的候选人'); return; }

    setBusy(true);
    var ok = 0, fail = 0;
    for (var i = 0; i < rows.length; i++) {
      if (state.abort) break;
      var r = rows[i];
      setStatus('下载官方 PDF 简历 ' + (i + 1) + '/' + rows.length + '：' + r.cand.name + '…');
      var res = await pageCall('DOWNLOAD_PDF', {
        name: r.cand.name,
        domIndex: r.cand.domIndex,
        cid: r.cand.domCid || ''
      }, null, null, null, 45000);
      if (res && res.ok) {
        ok++;
      } else {
        fail++;
        toast(r.cand.name + ' 导出失败：' + ((res && res.error) || '未知错误'), 2800);
      }
      if (state.abort) break;
      if (i < rows.length - 1) {
        await new Promise(function (resolve) { setTimeout(resolve, 1200 + Math.random() * 800); });
      }
    }
    setBusy(false);
    setStatus((state.abort ? '已停止：' : '官方 PDF 导出完成：') + '成功 ' + ok + ' 份' + (fail ? '，失败 ' + fail + ' 份' : '') + '。');
    render();
  }

  async function batchMarkUnfit() {
    if (state.running) return;
    var rows = rowsSorted().filter(function (r) { return r.checked === true; });
    if (!rows.length) { toast('请先在表格里勾选要标记「不合适」的候选人'); return; }
    var names = rows.slice(0, 6).map(function (r) { return r.cand.name; }).join('、') + (rows.length > 6 ? ' 等' : '');
    if (!window.confirm('确认将已勾选的 ' + rows.length + ' 人（' + names + '）在智联批量标记为「不合适」？\n标记后简历会自动进入不合适简历库。')) return;

    setBusy(true);
    var ok = 0, fail = 0;
    for (var i = 0; i < rows.length; i++) {
      if (state.abort) break;
      var r = rows[i];
      setStatus('标记不合适 ' + (i + 1) + '/' + rows.length + '：' + r.cand.name + '…');
      var res = await pageCall('MARK_UNFIT', {
        name: r.cand.name,
        domIndex: r.cand.domIndex,
        cid: r.cand.domCid || ''
      });
      if (res && res.ok) {
        ok++;
        state.rows.delete(r.cand.id);
        state.order = state.order.filter(function (id) { return id !== r.cand.id; });
        render();
      } else {
        fail++;
        toast(r.cand.name + ' 标记失败：' + ((res && res.error) || '未知错误'), 2800);
      }
      if (state.abort) break;
      if (i < rows.length - 1) {
        await new Promise(function (resolve) { setTimeout(resolve, 800 + Math.random() * 600); });
      }
    }
    setBusy(false);
    setStatus((state.abort ? '已停止：' : '批量不合适完成：') + '成功 ' + ok + ' 人' + (fail ? '，失败 ' + fail + ' 人' : '') + '。');
    render();
    persist();
  }

  /* ---------- 导出 ---------- */

  function exportXlsx() {
    var rows = rowsSorted().filter(function (r) { return r.checked !== false; });
    if (!rows.length) { toast('没有可导出的数据'); return; }
    var job = currentJob();
    var header = ['排名', '姓名', '性别', '年龄', '学历', '毕业院校', '院校标签', '工作年限', '当前/期望职位', '期望薪资', '匹配度', '判定', '综合评价', '维度得分', '匹配点', '不匹配点', '大模型建议', '面试追问', '状态', '简历摘要'];
    var data = [header];
    rows.forEach(function (r, i) {
      var c = r.cand, rule = r.rule, llm = r.llm;
      var matches = [];
      if (llm && llm.matches) llm.matches.forEach(function (m) { matches.push(m.point + (m.evidence ? '：' + m.evidence : '')); });
      if (rule) matches = matches.concat(rule.matches);
      var gaps = [];
      if (llm && llm.gaps) llm.gaps.forEach(function (m) { gaps.push(m.point + (m.evidence ? '：' + m.evidence : '')); });
      if (rule) gaps = gaps.concat(rule.flags, rule.gaps);
      var dims = llm && llm.dimensions ? llm.dimensions.map(function (d) { return d.name + ' ' + d.score + (d.evidence ? '(' + d.evidence + ')' : ''); }).join(' / ') : '';
      var schools = (c.schools && c.schools.length) ? c.schools.join(' / ') : (c.school || '');
      var tiers = (rule && rule.schoolTiers && rule.schoolTiers.length) ? rule.schoolTiers.join('/') : '';
      var iqs = (llm && llm.interviewQuestions && llm.interviewQuestions.length) ? llm.interviewQuestions.join('；') : '';
      data.push([
        i + 1,
        c.name,
        c.gender || '',
        c.age || '',
        c.edu && c.edu.label || '',
        schools,
        tiers,
        c.years || '',
        c.current || '',
        fmtSal(c.salary),
        r.final ? r.final.score : '',
        r.final ? r.final.verdict : '',
        llm ? (llm.summary || '') : '',
        dims,
        matches.join('；'),
        gaps.join('；'),
        llm ? llm.suggestion : '',
        iqs,
        (c.viewed ? '看过/' : '未看/') + (c.source === 'detail' ? '全文' : '摘要'),
        c.text.replace(/\n/g, ' ').slice(0, 800)
      ]);
    });
    var blob = ZPXLSX.build(data, [6, 10, 6, 6, 8, 22, 12, 9, 24, 11, 8, 10, 42, 42, 46, 42, 40, 40, 12, 60], '匹配结果');
    download(blob, '简历匹配_' + (job ? job.title : '岗位') + '_' + stamp() + '.xlsx');
    toast('已导出 ' + rows.length + ' 人');
  }

  /* ---------- 诊断 / 采集 ---------- */

  async function doDiag() {
    var resp = await send({ type: 'DIAG' });
    if (!resp.ok) { toast('诊断失败：' + resp.error); return; }
    var payload = { at: new Date().toISOString(), url: location.href, frames: resp.frames };
    download(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }), '智联诊断_' + stamp() + '.json');
    toast('已导出诊断文件');
  }

  function closeModal() { el('modal').hidden = true; }

  async function captureJob() {
    var resp = await send({ type: 'SCAN', mode: 'job' });
    if (!resp.ok) { toast('采集失败：' + resp.error); return; }
    var job = null;
    (resp.frames || []).some(function (f) { if (f.result && f.result.job && f.result.job.jd) { job = f.result.job; return true; } });
    if (!job) { toast('没读到岗位 JD，请打开职位详情页再试'); return; }

    var guess = job.title || '';
    if (!guess || /职位详情|职位管理|岗位详情|未命名/.test(guess)) {
      guess = (job.titleCandidates || []).find(function (t) { return !/职位详情|职位管理|岗位详情|未命名|首页/.test(t); }) || '';
    }
    if (!guess) {
      var first = String(job.jd).split('\n')[0].trim();
      if (first && first.length <= 20) guess = first;
    }
    var existing = state.cfg.jobs.find(function (j) {
      return j.title && guess && (j.title === guess || j.title.indexOf(guess) >= 0 || guess.indexOf(j.title) >= 0);
    });
    openJobForm({
      id: existing ? existing.id : '',
      title: guess || (existing && existing.title) || '',
      salary: job.salary || (existing && existing.salary) || '',
      city: job.city || (existing && existing.city) || '',
      jd: job.jd,
      hard: existing ? existing.hard : null
    });
  }

  function openJobForm(data) {
    var hard = data.hard || { ageMin: 0, ageMax: 55, gender: '', eduMin: '本科', schoolTier: '', schools: [], schoolExclude: [], cities: [], salaryMaxWan: 0, minYears: 8 };
    var eduOpts = ['不限', '大专', '本科', '硕士', '博士'].map(function (x) {
      return '<option value="' + x + '"' + ((hard.eduMin || '本科') === x ? ' selected' : '') + '>' + x + '</option>';
    }).join('');
    var genderOpts = [['', '不限'], ['男', '男'], ['女', '女']].map(function (x) {
      return '<option value="' + x[0] + '"' + ((hard.gender || '') === x[0] ? ' selected' : '') + '>' + x[1] + '</option>';
    }).join('');
    var tierOpts = [['', '不限'], ['985', '985'], ['211', '211及以上'], ['双一流', '双一流及以上'], ['海外', '海外院校']].map(function (x) {
      return '<option value="' + x[0] + '"' + ((hard.schoolTier || '') === x[0] ? ' selected' : '') + '>' + x[1] + '</option>';
    }).join('');
    el('modalBody').innerHTML = [
      '<div class="form">',
      '<div class="frow">',
      '  <label>岗位名称<input id="capTitle" value="' + esc(data.title || '') + '" placeholder="例如：产品经理"></label>',
      '  <label class="narrow">薪资<input id="capSalary" value="' + esc(data.salary || '') + '" placeholder="例如：面议"></label>',
      '  <label class="narrow">城市<input id="capCity" value="' + esc(data.city || '') + '" placeholder="示例城市"></label>',
      '</div>',
      '<label>岗位 JD（可编辑，越完整画像越准）<textarea id="capJd" rows="9">' + esc(data.jd || '') + '</textarea></label>',
      '<div class="frow">',
      '  <label class="narrow">年龄下限<input id="capAgeMin" type="number" min="0" max="70" value="' + (hard.ageMin || 0) + '"></label>',
      '  <label class="narrow">年龄上限<input id="capAge" type="number" min="0" max="70" value="' + (hard.ageMax || 0) + '"></label>',
      '  <label class="narrow">性别<select id="capGender">' + genderOpts + '</select></label>',
      '  <label class="narrow">学历下限<select id="capEduMin">' + eduOpts + '</select></label>',
      '  <label class="narrow">院校层次<select id="capSchoolTier">' + tierOpts + '</select></label>',
      '</div>',
      '<div class="frow">',
      '  <label class="narrow">最低年限<input id="capYears" type="number" min="0" max="40" value="' + (hard.minYears || 0) + '"></label>',
      '  <label class="narrow">薪资上限/万<input id="capSalMax" type="number" min="0" step="0.5" value="' + (hard.salaryMaxWan || 0) + '"></label>',
      '  <label>期望城市<input id="capCities" value="' + esc((hard.cities || []).join(',')) + '" placeholder="示例城市"></label>',
      '  <label>目标院校关键词<input id="capSchools" value="' + esc((hard.schools || []).join(',')) + '" placeholder="南开,天大,财经"></label>',
      '</div>',
      '<div class="fbtns"><button id="capCancel">取消</button><button class="primary" id="capSave">保存岗位</button></div>',
      '</div>'
    ].join('');
    el('modal').hidden = false;

    el('capCancel').onclick = closeModal;
    el('capSave').onclick = async function () {
      var title = el('capTitle').value.trim();
      var jd = el('capJd').value.trim();
      if (!title) { toast('岗位名称不能为空'); el('capTitle').focus(); return; }
      if (!jd) { toast('JD 不能为空'); return; }
      var analysis = ZPRules.analyzeJd(jd, title);
      var cities = el('capCities').value.split(/[,，、\s]+/).filter(Boolean);
      var schools = el('capSchools').value.split(/[,，、\s]+/).filter(Boolean);
      var next = {
        title: title,
        salary: el('capSalary').value.trim(),
        city: el('capCity').value.trim(),
        jd: jd,
        mustGroups: analysis.must,
        plusGroups: analysis.plus,
        certs: analysis.certs,
        hard: {
          ageMin: +el('capAgeMin').value || 0,
          ageMax: +el('capAge').value || 0,
          gender: el('capGender').value || '',
          eduMin: el('capEduMin').value || '本科',
          schoolTier: el('capSchoolTier').value || '',
          schools: schools,
          schoolExclude: (hard.schoolExclude || []),
          cities: cities.length ? cities : (el('capCity').value.trim() ? [el('capCity').value.trim().split('-')[0]] : []),
          salaryMaxWan: +el('capSalMax').value || 0,
          minYears: +el('capYears').value || 0,
          certsRequired: (hard.certsRequired || [])
        }
      };
      var existing = data.id ? state.cfg.jobs.find(function (j) { return j.id === data.id; }) : null;
      if (existing) {
        Object.assign(existing, next);
        delete existing.rubric;
        await clearRubric(existing.id);
        state.jobId = existing.id;
        toast('已更新岗位：' + title);
      } else {
        next.id = 'job_' + Date.now();
        state.cfg.jobs.push(next);
        state.jobId = next.id;
        toast('已新增岗位：' + title);
      }
      await saveConfig();
      renderJobs();
      closeModal();
    };
  }

  async function clearRubric(jobId) {
    var store = (await chrome.storage.local.get('zp_rubrics')).zp_rubrics || {};
    if (store[jobId]) {
      delete store[jobId];
      await chrome.storage.local.set({ zp_rubrics: store });
    }
  }

  function renderRubricModal(rubric, job) {
    var dims = rubric.dimensions.map(function (d) {
      return '<div class="rubric-dim"><b>' + esc(d.name) + '</b><span class="w">' + d.weight + '%</span>' +
        (d.lookFor && d.lookFor.length ? '<div class="lf">考察：' + esc(d.lookFor.join('、')) + '</div>' : '') +
        (d.redFlags && d.redFlags.length ? '<div class="lf">减分：' + esc(d.redFlags.join('、')) + '</div>' : '') +
        '</div>';
    }).join('');
    el('modalBody').innerHTML = '<div class="m-head"><div><b>' + esc(job.title) + '</b> <span class="m-sub">岗位画像</span></div>' +
      '<div>' + esc(rubric.role || '') + '</div></div>' +
      '<section><h4>评分维度 <span class="dim">' + rubric.dimensions.length + ' 个 · 权重合计 100</span></h4>' + dims + '</section>' +
      (rubric.mustHave && rubric.mustHave.length ? '<section><h4>硬性门槛</h4><ul class="bad">' + rubric.mustHave.map(function (m) { return '<li>' + esc(m) + '</li>'; }).join('') + '</ul></section>' : '') +
      '<div class="fbtns"><button id="rubricRedo">重新解析</button><button id="rubricClose" class="primary">关闭</button></div>';
    el('rubricClose').onclick = closeModal;
    el('rubricRedo').onclick = async function () {
      el('modalBody').innerHTML = '<div class="out">重新解析中…</div>';
      var r2 = await ensureRubric(job, true);
      if (r2) renderRubricModal(r2, job);
      else el('modalBody').innerHTML = '<div class="err">解析失败：' + esc(job.__rubricError || '') + '</div>';
    };
  }

  async function showRubric(force) {
    var job = currentJob();
    if (!job) return;
    if (!state.cfg.useLLM || !state.cfg.api.key) {
      toast('先配置模型 Key 才能解析岗位画像');
      return;
    }
    el('modalBody').innerHTML = '<div class="out">正在解析岗位画像…</div>';
    el('modal').hidden = false;
    var rubric = await ensureRubric(job, force);
    if (!rubric) {
      el('modalBody').innerHTML = '<h4>岗位画像解析失败</h4><div class="err">' + esc(job.__rubricError || '未知错误') + '</div>';
      return;
    }
    renderRubricModal(rubric, job);
  }

  async function captureDetail() {
    await pageCall('EXPAND_DETAIL');
    var resp = await send({ type: 'SCAN', mode: 'detail' });
    if (!resp.ok) { toast('读取失败：' + resp.error); return; }
    var cand = null;
    (resp.frames || []).some(function (f) { if (f.result && f.result.kind === 'detail' && f.result.candidate) { cand = f.result.candidate; return true; } });
    if (!cand) { toast('没识别到简历正文，请先点开某人的「查看简历」'); return; }

    var existing = null;
    state.rows.forEach(function (r) {
      if (!existing && r.cand.name === cand.name && (!r.cand.age || !cand.age || r.cand.age === cand.age)) existing = r;
    });
    if (existing) {
      var keepId = existing.cand.id;
      existing.cand = Object.assign({}, existing.cand, {
        text: cand.text,
        summary: cand.summary,
        salary: cand.salary || existing.cand.salary,
        edu: cand.edu && cand.edu.rank >= 0 ? cand.edu : existing.cand.edu,
        years: cand.years || existing.cand.years,
        source: 'detail'
      });
      existing.cand.id = keepId;
      existing.rule = null;
      existing.llm = null;
      applyRules(existing);
      render();
      toast('已更新 ' + cand.name + ' 的完整简历（' + cand.text.length + ' 字）');
      return;
    }
    var row = upsertCandidate(cand, true);
    applyRules(row);
    render();
    toast('已加入：' + cand.name + '（' + cand.text.length + ' 字）');
  }

  /* ---------- 持久化 ---------- */

  function persist() {
    clearTimeout(state.saveTimer);
    var jobId = state.jobId;
    state.saveTimer = setTimeout(function () {
      var rows = state.order.map(function (id) { return state.rows.get(id); }).filter(Boolean).slice(0, 200).map(function (r) {
        return { cand: r.cand, rule: r.rule, llm: r.llm, final: r.final, checked: r.checked };
      });
      var obj = {};
      obj['zp_results_' + jobId] = { jobId: jobId, at: Date.now(), rows: rows };
      chrome.storage.local.set(obj);
    }, 600);
  }

  async function restore() {
    var key = 'zp_results_' + state.jobId;
    var out = await chrome.storage.local.get([key, 'zp_results']);
    var saved = out[key];
    if (!saved && out.zp_results && out.zp_results.jobId === state.jobId) saved = out.zp_results;
    if (!saved || !saved.rows) return;
    saved.rows.forEach(function (r) {
      if (!r || !r.cand || !r.cand.id) return;
      state.rows.set(r.cand.id, { cand: r.cand, rule: r.rule, llm: r.llm, final: r.final, checked: r.checked !== false, llmError: '' });
      state.order.push(r.cand.id);
    });
    if (state.rows.size) setStatus('已恢复「' + (currentJob() ? currentJob().title : '') + '」上次结果 ' + state.rows.size + ' 人');
    render();
  }

  async function setJob(id) {
    if (!id || id === state.jobId) return;
    persist();
    state.jobId = id;
    saveConfig();
    state.rows.clear();
    state.order = [];
    renderJobs();
    render();
    await restore();
    render();
  }

  /* ---------- 界面 ---------- */

  shadow = document.createElement('div');
  shadow.id = 'zp-matcher-root';
  shadow.style.cssText = 'all: initial; position: fixed; inset: auto 0 0 auto; z-index: 2147483646;';
  var root = shadow.attachShadow({ mode: 'open' });

  root.innerHTML = [
    '<style>',
    ':host{all:initial}',
    '*{box-sizing:border-box;font-family:-apple-system,"Segoe UI","Microsoft YaHei",sans-serif}',
    '.fab{position:fixed;right:24px;bottom:24px;border:0;border-radius:22px;padding:10px 16px;background:#2563eb;color:#fff;font-size:13px;cursor:pointer;box-shadow:0 6px 20px rgba(37,99,235,.35)}',
    '.fab:hover{background:#1d4ed8}',
    '.panel{position:fixed;right:20px;bottom:76px;width:1180px;max-width:calc(100vw - 40px);max-height:82vh;background:#fff;border-radius:12px;box-shadow:0 12px 48px rgba(0,0,0,.22);display:flex;flex-direction:column;overflow:hidden;border:1px solid #e5e7eb}',
    '.panel[hidden]{display:none}',
    '.panel.mini{max-height:none}',
    '.panel.mini .bar,.panel.mini .bar2,.panel.mini .status,.panel.mini .wrap,.panel.mini .ft{display:none}',
    '.hd{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid #eef0f3;background:#f8fafc;cursor:move;user-select:none}',
    '.brand{font-size:14px;font-weight:600;color:#111827;white-space:nowrap}',
    '.hd select{flex:1;min-width:0;height:30px;border:1px solid #d1d5db;border-radius:6px;padding:0 8px;font-size:13px;color:#111827;background:#fff}',
    '.ico{border:0;background:transparent;font-size:15px;color:#6b7280;cursor:pointer;padding:4px 6px;border-radius:6px}',
    '.ico:hover{background:#eef2f7;color:#111827}',
    '.bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid #eef0f3}',
    '.bar button{height:30px;padding:0 12px;border-radius:6px;border:1px solid #d1d5db;background:#fff;color:#374151;font-size:13px;cursor:pointer}',
    '.bar button:hover{background:#f3f4f6}',
    '.bar button:disabled{opacity:.5;cursor:not-allowed}',
    '.bar .primary{background:#2563eb;border-color:#2563eb;color:#fff}',
    '.bar .primary:hover{background:#1d4ed8}',
    '.bar .danger{color:#b91c1c;border-color:#fecaca;background:#fff5f5}',
    '.bar .danger:hover{background:#fee2e2;border-color:#fca5a5}',
    '.chk{display:inline-flex;align-items:center;gap:4px;font-size:12px;color:#4b5563;margin-left:auto;cursor:pointer;white-space:nowrap;flex:none}',
    '.chk input[type="checkbox"]{width:14px;height:14px;min-width:14px;flex:none;margin:0;cursor:pointer}',
    '.bar2{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid #f3f4f6;background:#fff}',
    '.bar2 #q{flex:1 1 160px;min-width:140px;height:28px;border:1px solid #e5e7eb;border-radius:6px;padding:0 9px;font-size:12px;color:#111827;background:#fff}',
    '.bar2 select{height:28px;border:1px solid #e5e7eb;border-radius:6px;padding:0 6px;font-size:12px;color:#374151;background:#fff;flex:none;white-space:nowrap}',
    '.bar2 .ghost{height:28px;padding:0 10px;border:1px solid #e5e7eb;border-radius:6px;background:#fff;color:#6b7280;font-size:12px;cursor:pointer;flex:none;white-space:nowrap}',
    '.bar2 .ghost:hover{color:#b91c1c;border-color:#fecaca;background:#fef2f2}',
    '.selinfo{margin-left:auto;font-size:12px;color:#9ca3af;white-space:nowrap;flex:none}',
    '.bar2 .chk{margin-left:0}',
    '.dimcard{border:1px solid #eef0f3;border-radius:8px;padding:7px 10px;margin:6px 0;background:#fcfcfd}',
    '.dimtop{display:flex;align-items:center;gap:10px;font-size:12px}',
    '.dimtop .dn{min-width:110px;color:#1f2937;font-weight:600;flex:none;white-space:nowrap}',
    '.dimtop .dw{font-style:normal;color:#6b7280;font-weight:400;margin-left:4px}',
    '.dimtop .db{flex:1;height:7px;background:#f3f4f6;border-radius:4px;overflow:hidden}',
    '.dimtop .db i{display:block;height:100%;border-radius:4px;background:#2563eb}',
    '.dimtop .dv{width:30px;text-align:right;font-weight:600;color:#111827;flex:none}',
    '.dimcard .de{margin-top:4px;color:#4b5563;font-size:12px;line-height:1.55;white-space:normal;word-break:break-word}',
    '.m-actions{display:flex;align-items:center;gap:6px;flex:none}',
    '.pdfbtn{height:26px;padding:0 10px;border-radius:6px;border:1px solid #2563eb;background:#eff6ff;color:#1d4ed8;font-size:12px;cursor:pointer;white-space:nowrap}',
    '.pdfbtn:hover{background:#2563eb;color:#fff}',
    '.sumbox{background:#f8fafc;border:1px solid #e5e7eb;border-radius:8px;padding:9px 11px;line-height:1.65;color:#1f2937}',
    '.iqbox{margin-top:8px;background:#fffbeb;border:1px solid #fde68a;color:#92400e;padding:8px 10px;border-radius:8px;line-height:1.6}',
    '.iqbox ol{margin:4px 0 0;padding-left:18px}',
    '.tagq{font-size:10px;padding:0 4px;border-radius:4px;margin-left:4px;background:#f3f4f6;color:#6b7280;vertical-align:1px}',
    '.tagq.seen{background:#fef3c7;color:#92400e}',
    '.form label{display:block;font-size:12px;color:#4b5563;margin:8px 0 4px}',
    '.form input,.form textarea,.form select{width:100%;border:1px solid #d1d5db;border-radius:6px;padding:6px 8px;font-size:13px;color:#111827;background:#fff;font-family:inherit}',
    '.form .frow{display:flex;gap:10px}',
    '.form .frow>label{flex:1}',
    '.form .frow>label.narrow{flex:0 0 110px}',
    '.form .fbtns{display:flex;gap:8px;justify-content:flex-end;margin-top:14px}',
    '.form .fbtns button{height:30px;padding:0 14px;border:1px solid #d1d5db;border-radius:6px;background:#fff;font-size:13px;cursor:pointer}',
    '.form .fbtns button.primary{background:#2563eb;border-color:#2563eb;color:#fff}',
    '.rubric-dim{border:1px solid #eef0f3;border-radius:8px;padding:8px 10px;margin:6px 0;background:#fcfcfd}',
    '.rubric-dim b{font-size:13px}',
    '.rubric-dim .w{color:#2563eb;font-weight:600;margin-left:6px}',
    '.rubric-dim .lf{color:#6b7280;font-size:12px;margin-top:3px;line-height:1.6}',
    '.status{padding:6px 12px;font-size:12px;color:#6b7280;background:#fff;border-bottom:1px solid #f3f4f6;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.wrap{overflow:auto;flex:1;min-height:120px}',
    'table{border-collapse:separate;border-spacing:0;width:100%;font-size:12px;color:#111827}',
    'thead th{position:sticky;top:0;background:#f9fafb;color:#6b7280;font-weight:500;text-align:left;padding:7px 8px;border-bottom:1px solid #e5e7eb;white-space:nowrap;z-index:1}',
    'tbody td{padding:7px 8px;border-bottom:1px solid #f3f4f6;vertical-align:middle;white-space:nowrap}',
    'tbody tr{cursor:pointer}',
    'tbody tr:hover{background:#f8fafc}',
    'tbody tr.amber td:first-child{border-left:3px solid #f59e0b}',
    'tbody tr.red td:first-child{border-left:3px solid #ef4444}',
    '.c-chk{width:28px}',
    '.c-name{font-weight:600;max-width:155px;overflow:hidden;text-overflow:ellipsis}',
    '.c-sch{max-width:140px;overflow:hidden;text-overflow:ellipsis;color:#374151}',
    '.c-cur{max-width:165px;overflow:hidden;text-overflow:ellipsis;color:#4b5563}',
    '.c-txt{max-width:190px;overflow:hidden;text-overflow:ellipsis;color:#4b5563}',
    '.c-txt.gap{color:#b45309}',
    '.score{display:inline-block;min-width:34px;text-align:center;padding:2px 6px;border-radius:10px;font-weight:600}',
    '.score.hi{background:#dcfce7;color:#15803d}',
    '.score.mid{background:#dbeafe;color:#1d4ed8}',
    '.score.lo{background:#fef3c7;color:#b45309}',
    '.score.no{background:#f3f4f6;color:#6b7280}',
    '.score.pending{background:#f3f4f6;color:#9ca3af}',
    '.vt{font-size:11px;padding:1px 6px;border-radius:8px;border:1px solid transparent}',
    '.vt.hi{color:#15803d;background:#f0fdf4;border-color:#bbf7d0}',
    '.vt.mid{color:#1d4ed8;background:#eff6ff;border-color:#bfdbfe}',
    '.vt.lo{color:#b45309;background:#fffbeb;border-color:#fde68a}',
    '.vt.hard{color:#b91c1c;background:#fef2f2;border-color:#fecaca}',
    '.vt.no{color:#6b7280;background:#f9fafb;border-color:#e5e7eb}',
    '.empty{text-align:center;color:#9ca3af;padding:40px 12px!important;white-space:normal!important}',
    '.ft{padding:8px 12px;border-top:1px solid #eef0f3;font-size:12px;color:#6b7280;background:#fafafa}',
    '.ft b{color:#111827}',
    '.ft b.g{color:#15803d}.ft b.b{color:#1d4ed8}.ft b.r{color:#b91c1c}',
    '.running{color:#2563eb}',
    '.modal{position:fixed;inset:0;background:rgba(17,24,39,.45);display:flex;align-items:center;justify-content:center;padding:24px}',
    '.modal[hidden]{display:none}',
    '.m-card{width:760px;max-width:100%;max-height:80vh;background:#fff;border-radius:12px;display:flex;flex-direction:column;overflow:hidden}',
    '.m-hd{display:flex;align-items:center;justify-content:space-between;padding:12px 16px;border-bottom:1px solid #eef0f3}',
    '.m-hd b{font-size:14px}',
    '.m-body{padding:14px 16px;overflow:auto;font-size:13px;color:#111827}',
    '.m-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding-bottom:10px;border-bottom:1px dashed #e5e7eb;margin-bottom:10px}',
    '.m-sub{color:#6b7280;font-size:12px;margin-left:8px}',
    '.m-body h4{margin:14px 0 6px;font-size:13px;color:#374151}',
    '.dim{color:#9ca3af;font-weight:400;font-size:12px;margin-left:6px}',
    '.m-body ul{margin:4px 0;padding-left:18px}',
    '.m-body li{margin:3px 0;line-height:1.6}',
    '.good li::marker{color:#16a34a}.bad li::marker{color:#dc2626}',
    '.flags{margin-top:6px;display:flex;flex-wrap:wrap;gap:6px}',
    '.flag{background:#fef2f2;color:#b91c1c;border:1px solid #fecaca;border-radius:6px;padding:2px 8px;font-size:12px}',
    '.sugg{margin-top:8px;background:#f0f9ff;border:1px solid #bae6fd;color:#075985;padding:8px 10px;border-radius:8px}',
    '.err{color:#b91c1c}',
    'pre.raw{white-space:pre-wrap;word-break:break-word;background:#f9fafb;border:1px solid #eef0f3;border-radius:8px;padding:10px;font-size:12px;line-height:1.65;max-height:320px;overflow:auto;font-family:inherit;margin:0}',
    '.toast{position:fixed;right:24px;bottom:92px;background:#111827;color:#fff;padding:8px 14px;border-radius:8px;font-size:12px;box-shadow:0 6px 24px rgba(0,0,0,.25);max-width:420px}',
    '.toast[hidden]{display:none}',
    '</style>',
    '<button class="fab" id="fab">简历匹配</button>',
    '<div class="panel" id="panel" hidden>',
    '  <div class="hd">',
    '    <div class="brand">智联简历匹配</div>',
    '    <select id="jobSel" title="选择岗位"></select>',
    '    <button class="ico" id="btnSet" title="设置">⚙</button>',
    '    <button class="ico" id="btnMini" title="收起 / 展开">—</button>',
    '    <button class="ico" id="btnClose" title="关闭">✕</button>',
    '  </div>',
    '  <div class="bar">',
    '    <button class="primary" id="btnRun">开始筛选</button>',
    '    <button id="btnStop" hidden>停止</button>',
    '    <button id="btnExport">导出 Excel</button>',
    '    <button id="btnExportPdf" title="按智联官方「存至本地 → pdf → 保存」批量下载已勾选候选人的简历">导出 PDF</button>',
    '    <button id="btnUnfit" class="danger" title="对已勾选候选人批量点击智联「不合适」按钮">批量不合适</button>',
    '    <button id="btnDetail">读取当前简历</button>',
    '    <button id="btnJob">采集岗位</button>',
    '    <button id="btnSwitch">切岗位</button>',
    '    <button id="btnRubric">岗位画像</button>',
    '    <button id="btnDiag">诊断</button>',
    '  </div>',
    '  <div class="bar2">',
    '    <input id="q" placeholder="搜索姓名 / 院校 / 公司 / 关键词">',
    '    <select id="verdictFilter"><option value="">全部判定</option><option>强推</option><option>可聊</option><option>备选</option><option>不匹配</option><option>硬条件不符</option></select>',
    '    <button id="btnClear" class="ghost" title="清空当前列表，不清岗位配置">清空列表</button>',
    '    <label class="chk" title="跳过智联左上角已标记「看过」的简历"><input type="checkbox" id="chkUnread"> 仅抓未看过</label>',
    '    <label class="chk" title="不满足年龄/性别/学历/院校等硬条件的人直接淘汰，不点开详情、不消耗模型额度"><input type="checkbox" id="chkPreHard"> 硬条件前置过滤</label>',
    '    <label class="chk"><input type="checkbox" id="chkLLM"> 大模型</label>',
    '    <label class="chk"><input type="checkbox" id="chkDetail"> 自动读详情</label>',
    '    <span class="selinfo" id="selInfo"></span>',
    '  </div>',
    '  <div class="status" id="status">就绪</div>',
    '  <div class="wrap">',
    '    <table>',
    '      <thead><tr>',
    '        <th class="c-chk"><input type="checkbox" id="chkAll" checked></th>',
    '        <th>姓名</th><th>性别</th><th>年龄</th><th>学历</th><th>毕业院校</th><th>年限</th><th>当前/期望</th><th>期望薪资</th>',
    '        <th>匹配度</th><th>判定</th><th>匹配点</th><th>不匹配点</th>',
    '      </tr></thead>',
    '      <tbody id="tbody"></tbody>',
    '    </table>',
    '  </div>',
    '  <div class="ft" id="foot"></div>',
    '</div>',
    '<div class="modal" id="modal" hidden>',
    '  <div class="m-card">',
    '    <div class="m-hd"><b>候选人详情</b><button class="ico" id="btnModalClose">✕</button></div>',
    '    <div class="m-body" id="modalBody"></div>',
    '  </div>',
    '</div>',
    '<div class="toast" id="toast" hidden></div>'
  ].join('\n');

  (document.body || document.documentElement).appendChild(shadow);

  /* ---------- 事件 ---------- */

  function applyUi() {
    var ui = state.cfg.ui;
    var p = el('panel');
    p.classList.toggle('mini', !!ui.mini);
    p.style.right = (ui.right || 20) + 'px';
    p.style.bottom = (ui.bottom || 76) + 'px';
    p.hidden = !ui.open;
    el('btnMini').textContent = ui.mini ? '＋' : '—';
    el('btnMini').title = ui.mini ? '展开' : '收起';
  }

  el('fab').addEventListener('click', function () {
    var p = el('panel');
    p.hidden = !p.hidden;
    state.cfg.ui.open = !p.hidden;
    if (!p.hidden) {
      p.classList.remove('mini');
      state.cfg.ui.mini = false;
      if (!state.rows.size) restore();
    }
    saveConfig();
  });

  el('btnClose').addEventListener('click', function () {
    el('panel').hidden = true;
    state.cfg.ui.open = false;
    saveConfig();
  });

  el('btnMini').addEventListener('click', function () {
    state.cfg.ui.mini = !state.cfg.ui.mini;
    applyUi();
    saveConfig();
  });

  el('btnSet').addEventListener('click', function () { send({ type: 'OPEN_OPTIONS' }); });

  // 拖动标题栏移动面板
  (function enableDrag() {
    var panel = el('panel');
    var hd = panel.querySelector('.hd');
    hd.addEventListener('mousedown', function (e) {
      if (e.button !== 0) return;
      if (e.target.closest('button,select,input')) return;
      e.preventDefault();
      state.drag = {
        x: e.clientX, y: e.clientY,
        right: parseFloat(panel.style.right) || 20,
        bottom: parseFloat(panel.style.bottom) || 76
      };
      var onMove = function (ev) {
        var d = state.drag;
        if (!d) return;
        var right = Math.min(Math.max(8, d.right - (ev.clientX - d.x)), window.innerWidth - 160);
        var bottom = Math.min(Math.max(8, d.bottom - (ev.clientY - d.y)), window.innerHeight - 60);
        panel.style.right = right + 'px';
        panel.style.bottom = bottom + 'px';
        d.curRight = right;
        d.curBottom = bottom;
      };
      var onUp = function () {
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
        if (state.drag && state.drag.curRight != null) {
          state.cfg.ui.right = Math.round(state.drag.curRight);
          state.cfg.ui.bottom = Math.round(state.drag.curBottom);
          saveConfig();
        }
        state.drag = null;
      };
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    });
  })();

  el('jobSel').addEventListener('change', function (e) {
    setJob(e.target.value);
  });

  el('chkLLM').addEventListener('change', function (e) {
    state.cfg.useLLM = e.target.checked;
    saveConfig();
  });

  el('chkDetail').addEventListener('change', function (e) {
    state.cfg.ui.autoDetail = e.target.checked;
    saveConfig();
  });

  el('chkUnread').addEventListener('change', function (e) {
    state.cfg.ui.onlyUnread = e.target.checked;
    saveConfig();
  });

  el('chkPreHard').addEventListener('change', function (e) {
    state.cfg.ui.preFilterHard = e.target.checked;
    saveConfig();
    state.rows.forEach(function (r) { if (r.rule) applyRules(r); });
    render();
    syncPageBadges();
  });

  el('btnSwitch').addEventListener('click', async function () {
    var job = currentJob();
    setStatus('正在切换岗位到「' + job.title + '」…');
    var r = await pageCall('SELECT_JOB', job.title, job.jobNumber);
    if (r && r.ok) {
      if (r.number) { job.jobNumber = r.number; saveConfig(); }
      setStatus('已切到「' + (r.title || job.title) + '」，重新筛选即可。');
    } else {
      setStatus('切换失败：' + ((r && r.error) || '未知') + '。可在页面左上角手动选一次。');
    }
  });

  el('q').addEventListener('input', function (e) {
    state.q = e.target.value.trim();
    render();
  });

  el('verdictFilter').addEventListener('change', function (e) {
    state.vf = e.target.value;
    render();
  });

  el('btnClear').addEventListener('click', function () {
    if (!state.rows.size) return;
    if (!window.confirm('清空当前列表？已评分结果会丢失，岗位配置不受影响。')) return;
    state.rows.clear();
    state.order = [];
    state.q = '';
    state.vf = '';
    el('q').value = '';
    el('verdictFilter').value = '';
    persist();
    render();
    setStatus('列表已清空。');
  });

  el('btnRun').addEventListener('click', run);

  el('btnStop').addEventListener('click', function () {
    state.abort = true;
    setStatus('正在停止…');
  });

  el('btnExport').addEventListener('click', exportXlsx);
  el('btnExportPdf').addEventListener('click', batchExportOfficialPdf);
  el('btnUnfit').addEventListener('click', batchMarkUnfit);
  el('btnDiag').addEventListener('click', doDiag);
  el('btnJob').addEventListener('click', captureJob);
  el('btnDetail').addEventListener('click', captureDetail);
  el('btnRubric').addEventListener('click', function () { showRubric(false); });

  el('btnModalClose').addEventListener('click', closeModal);
  el('modal').addEventListener('click', function (e) { if (e.target === el('modal')) closeModal(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeModal(); });

  el('chkAll').addEventListener('change', function (e) {
    var on = e.target.checked;
    state.rows.forEach(function (r) { r.checked = on; });
    render();
  });

  el('tbody').addEventListener('click', function (e) {
    var tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    if (e.target.classList.contains('rowchk')) {
      var row = state.rows.get(tr.getAttribute('data-id'));
      if (row) { row.checked = e.target.checked; }
      var checked = 0;
      state.rows.forEach(function (r) { if (r.checked) checked++; });
      var si = el('selInfo');
      if (si) si.textContent = '已选 ' + checked + ' 人';
      var chkAll = el('chkAll');
      if (chkAll) chkAll.checked = state.rows.size > 0 && checked === state.rows.size;
      return;
    }
    openDetail(tr.getAttribute('data-id'));
  });

  // 监听原页面卡片右上角评分徽章点击，直接弹出该候选人的 AI 匹配详情
  window.addEventListener('zp-open-detail', function (e) {
    var id = e && e.detail && e.detail.id;
    if (!id) return;
    if (state.rows.has(id)) openDetail(id);
  });

  /* ---------- 启动 ---------- */

  chrome.storage.onChanged.addListener(function (changes, area) {
    if (area !== 'local' || !changes.zp_config) return;
    if (Date.now() - suppressReload < 1200) return;
    loadConfig().then(function () {
      if (!state.cfg.jobs.some(function (j) { return j.id === state.jobId; })) {
        state.jobId = state.cfg.jobs[0].id;
      }
      renderJobs();
      el('chkLLM').checked = state.cfg.useLLM;
      el('chkDetail').checked = state.cfg.ui.autoDetail !== false;
      el('chkUnread').checked = state.cfg.ui.onlyUnread !== false;
      el('chkPreHard').checked = state.cfg.ui.preFilterHard !== false;
      state.rows.forEach(function (r) { if (r.rule) applyRules(r); });
      render();
      syncPageBadges();
    });
  });

  (async function init() {
    await loadConfig();
    renderJobs();
    el('chkLLM').checked = state.cfg.useLLM;
    el('chkDetail').checked = state.cfg.ui.autoDetail !== false;
    el('chkUnread').checked = state.cfg.ui.onlyUnread !== false;
    el('chkPreHard').checked = state.cfg.ui.preFilterHard !== false;
    applyUi();
    if (state.cfg.ui.open) await restore();
    if (!state.cfg.api.key) {
      setStatus('未配置模型 Key：只会做基础关键词粗筛。点右上角 ⚙ 配置你自己的模型接口。');
    }
    render();
  })();
})();
