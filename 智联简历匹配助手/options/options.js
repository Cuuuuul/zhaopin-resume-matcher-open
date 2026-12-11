'use strict';

(function () {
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

  var DEFAULTS = {
    api: { baseUrl: '', key: '', model: '' },
    useLLM: true,
    concurrency: 2,
    jobs: (window.ZP_PRESETS && window.ZP_PRESETS.length) ? window.ZP_PRESETS : [PRESET_JOB]
  };

  var MODEL_PRESETS = {
    glm: { baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4.7-flash' },
    siliconflow: { baseUrl: 'https://api.siliconflow.cn/v1', model: 'THUDM/GLM-Z1-9B-0414' },
    deepseek: { baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat' },
    ark: { baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', model: 'ep-你的接入点ID' }
  };

  var cfg = null;
  var $ = function (id) { return document.getElementById(id); };

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function send(msg) {
    return new Promise(function (resolve) {
      chrome.runtime.sendMessage(msg, function (resp) {
        if (chrome.runtime.lastError) resolve({ ok: false, error: chrome.runtime.lastError.message });
        else resolve(resp || { ok: false, error: '空响应' });
      });
    });
  }

  function jobCard(job) {
    var h = job.hard || {};
    return [
      '<details class="job-card" data-id="' + esc(job.id) + '"' + (job.id === cfg.jobs[0].id ? ' open' : '') + '>',
      '  <summary>' + esc(job.title || '未命名岗位') + ' <span class="job-meta">' + esc(job.salary || '') + ' ' + esc(job.city || '') + '</span></summary>',
      '  <div class="job-body">',
      '    <label>岗位名称<input data-f="title" value="' + esc(job.title) + '"></label>',
      '    <label>薪资（展示用）<input data-f="salary" value="' + esc(job.salary) + '"></label>',
      '    <label>工作城市<input data-f="city" value="' + esc(job.city) + '"></label>',
      '    <label>期望城市（多选逗号分隔）<input data-f="cities" value="' + esc((h.cities || []).join(',')) + '"></label>',
      '    <label class="wide">岗位 JD（完整粘贴，越全越准）<textarea data-f="jd" rows="9">' + esc(job.jd) + '</textarea></label>',
      '    <label class="wide">必选关键词（一行一个，可用 | 分同义词）<textarea data-f="must" rows="4">' + esc((job.mustGroups || []).join('\n')) + '</textarea></label>',
      '    <label class="wide">加分关键词<textarea data-f="plus" rows="3">' + esc((job.plusGroups || []).join('\n')) + '</textarea></label>',
      '    <label class="wide">加分证书<textarea data-f="certs" rows="2">' + esc((job.certs || []).join('\n')) + '</textarea></label>',
      '    <label>年龄下限（0 不限）<input data-f="ageMin" type="number" min="0" max="70" value="' + (h.ageMin || 0) + '"></label>',
      '    <label>年龄上限（0 不限）<input data-f="ageMax" type="number" min="0" max="70" value="' + (h.ageMax || 0) + '"></label>',
      '    <label>性别要求<select data-f="gender">' +
      [['', '不限'], ['男', '男'], ['女', '女']].map(function (x) { return '<option value="' + x[0] + '"' + ((h.gender || '') === x[0] ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') +
      '</select></label>',
      '    <label>学历下限<select data-f="eduMin">' +
      ['不限', '大专', '本科', '硕士', '博士'].map(function (x) { return '<option' + ((h.eduMin || '本科') === x ? ' selected' : '') + '>' + x + '</option>'; }).join('') +
      '</select></label>',
      '    <label>院校层次<select data-f="schoolTier">' +
      [['', '不限'], ['985', '985'], ['211', '211及以上'], ['双一流', '双一流及以上'], ['海外', '海外院校']].map(function (x) { return '<option value="' + x[0] + '"' + ((h.schoolTier || '') === x[0] ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') +
      '</select></label>',
      '    <label>最低工作年限<input data-f="minYears" type="number" min="0" max="40" value="' + (h.minYears || 0) + '"></label>',
      '    <label>薪资上限（万/月，0 不限）<input data-f="salaryMaxWan" type="number" min="0" step="0.5" value="' + (h.salaryMaxWan || 0) + '"></label>',
      '    <label class="wide">目标院校/专业关键词（命中任一即通过，逗号分隔，留空不限）<input data-f="schools" placeholder="例如：南开,天大,财经,985" value="' + esc((h.schools || []).join(',')) + '"></label>',
      '    <label class="wide">排除院校/学历关键词（命中即淘汰，逗号分隔）<input data-f="schoolExclude" placeholder="例如：成人,自考,函授,网络教育,电大" value="' + esc((h.schoolExclude || []).join(',')) + '"></label>',
      '    <label class="wide">硬性证书（缺一票压分，逗号分隔）<input data-f="certsRequired" value="' + esc((h.certsRequired || []).join(',')) + '"></label>',
      '    <div class="job-actions">',
      '      <button class="secondary" data-act="auto">按 JD 提取关键词</button>',
      '      <button class="danger" data-act="del">删除岗位</button>',
      '    </div>',
      '  </div>',
      '</details>'
    ].join('\n');
  }

  function renderJobs() {
    $('jobs').innerHTML = cfg.jobs.map(jobCard).join('\n');
  }

  function readCard(card) {
    var v = function (f) {
      var n = card.querySelector('[data-f="' + f + '"]');
      return n ? n.value : '';
    };
    var lines = function (s) {
      return String(s || '').split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
    };
    var num = function (s) { return +s || 0; };
    return {
      id: card.dataset.id,
      title: v('title').trim(),
      salary: v('salary').trim(),
      city: v('city').trim(),
      jd: v('jd'),
      mustGroups: lines(v('must')),
      plusGroups: lines(v('plus')),
      certs: lines(v('certs')),
      hard: {
        ageMin: num(v('ageMin')),
        ageMax: num(v('ageMax')),
        gender: v('gender'),
        eduMin: v('eduMin'),
        schoolTier: v('schoolTier'),
        schools: String(v('schools')).split(/[,，、\s]+/).map(function (s) { return s.trim(); }).filter(Boolean),
        schoolExclude: String(v('schoolExclude')).split(/[,，、\s]+/).map(function (s) { return s.trim(); }).filter(Boolean),
        cities: String(v('cities')).split(/[,，、\s]+/).map(function (s) { return s.trim(); }).filter(Boolean),
        salaryMaxWan: num(v('salaryMaxWan')),
        minYears: num(v('minYears')),
        certsRequired: String(v('certsRequired')).split(/[,，、]+/).map(function (s) { return s.trim(); }).filter(Boolean)
      }
    };
  }

  function collect() {
    var oldById = {};
    ((cfg && cfg.jobs) || []).forEach(function (j) { oldById[j.id] = j; });
    var jobs = Array.prototype.slice.call(document.querySelectorAll('.job-card')).map(readCard).filter(function (j) { return j.title; });
    // 保留表单里没有的字段（如面板自动学到的 jobNumber），避免保存设置后被清掉
    jobs.forEach(function (j) {
      var old = oldById[j.id];
      if (old && old.jobNumber) j.jobNumber = old.jobNumber;
    });
    var ids = {};
    jobs.forEach(function (j) { ids[j.id] = 1; });
    return {
      api: {
        baseUrl: $('apiBase').value.trim(),
        key: $('apiKey').value.trim(),
        model: $('apiModel').value.trim()
      },
      useLLM: $('useLLM').checked,
      concurrency: Math.max(1, Math.min(8, +$('concurrency').value || 2)),
      jobs: jobs,
      ui: (cfg && cfg.ui) || undefined,
      lastJobId: (cfg && cfg.lastJobId && ids[cfg.lastJobId]) ? cfg.lastJobId : (jobs[0] && jobs[0].id)
    };
  }

  var BUILTIN_HOSTS = [
    'https://open.bigmodel.cn',
    'https://api.siliconflow.cn',
    'https://api-inference.modelscope.cn',
    'https://api.deepseek.com',
    'https://ark.cn-beijing.volces.com',
    'https://dashscope.aliyuncs.com',
    'https://api.moonshot.cn',
    'https://api.openai.com'
  ];

  function ensureOrigin(baseUrl) {
    try {
      var origin = new URL(baseUrl).origin;
      if (BUILTIN_HOSTS.indexOf(origin) >= 0) return Promise.resolve(true);
      return chrome.permissions.request({ origins: [origin + '/*'] }).catch(function () { return false; });
    } catch (e) {
      return Promise.resolve(false);
    }
  }

  async function save() {
    var next = collect();
    if (!next.jobs.length) {
      $('saveOut').className = 'out err';
      $('saveOut').textContent = '至少保留一个岗位';
      return;
    }
    if (next.api.baseUrl) {
      var granted = await ensureOrigin(next.api.baseUrl);
      if (!granted) {
        $('saveOut').className = 'out err';
        $('saveOut').textContent = '未授权访问该接口地址，已保存但调用会失败';
      }
    }
    await chrome.storage.local.set({ zp_config: next });
    cfg = next;
    $('saveOut').className = 'out ok';
    $('saveOut').textContent = '已保存 ' + new Date().toLocaleTimeString();
    setTimeout(function () { $('saveOut').textContent = ''; }, 4000);
  }

  async function test() {
    var c = collect();
    var out = $('testOut');
    out.className = 'out';
    out.textContent = '测试中…';
    var resp = await send({
      type: 'LLM',
      payload: {
        baseUrl: c.api.baseUrl,
        key: c.api.key,
        model: c.api.model,
        messages: [{ role: 'user', content: '只回复两个字：正常' }],
        json: false,
        maxTokens: 8,
        cache: false
      }
    });
    if (resp.ok) {
      out.className = 'out ok';
      out.textContent = '连接正常：' + String(resp.content).trim().slice(0, 30);
    } else {
      out.className = 'out err';
      out.textContent = '失败：' + resp.error;
    }
  }

  function autoKeywords(card) {
    var jd = card.querySelector('[data-f="jd"]').value;
    var analysis = window.ZPRules.analyzeJd(jd, card.querySelector('[data-f="title"]').value);
    card.querySelector('[data-f="must"]').value = analysis.must.join('\n');
    card.querySelector('[data-f="plus"]').value = analysis.plus.join('\n');
    card.querySelector('[data-f="certs"]').value = analysis.certs.join('\n');
  }

  function exportCfg() {
    var blob = new Blob([JSON.stringify(collect(), null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '智联匹配配置.json';
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  function importCfg(file) {
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var data = JSON.parse(String(reader.result));
        var c = {
          api: Object.assign({}, DEFAULTS.api, data.api || {}),
          useLLM: data.useLLM !== false,
          concurrency: data.concurrency || 2,
          jobs: (data.jobs && data.jobs.length) ? data.jobs.map(function (j) {
            return Object.assign({}, j, { id: 'job_' + Math.random().toString(36).slice(2, 8) });
          }) : DEFAULTS.jobs,
          ui: data.ui || (cfg && cfg.ui),
          lastJobId: null
        };
        cfg = c;
        fill(c);
        renderJobs();
        $('saveOut').className = 'out ok';
        $('saveOut').textContent = '已导入，记得点「保存全部」';
      } catch (e) {
        $('saveOut').className = 'out err';
        $('saveOut').textContent = '导入失败：' + e.message;
      }
    };
    reader.readAsText(file);
  }

  function syncPreset() {
    var base = $('apiBase').value.trim().replace(/\/+$/, '');
    var hit = Object.keys(MODEL_PRESETS).find(function (k) { return MODEL_PRESETS[k].baseUrl === base; });
    $('apiPreset').value = hit || '';
  }

  function fill(c) {
    $('apiBase').value = c.api.baseUrl || '';
    $('apiKey').value = c.api.key || '';
    $('apiModel').value = c.api.model || '';
    $('useLLM').checked = c.useLLM !== false;
    $('concurrency').value = c.concurrency || 2;
    syncPreset();
  }

  async function load() {
    var out = await chrome.storage.local.get('zp_config');
    var saved = out.zp_config || {};
    var jobs = (saved.jobs && saved.jobs.length) ? saved.jobs : DEFAULTS.jobs.slice();
    var ids = {};
    jobs.forEach(function (j) { ids[j.id] = 1; });
    (window.ZP_PRESETS || []).forEach(function (p) {
      if (!ids[p.id]) jobs.push(JSON.parse(JSON.stringify(p)));
    });
    cfg = {
      api: Object.assign({}, DEFAULTS.api, saved.api || {}),
      useLLM: saved.useLLM !== false,
      concurrency: saved.concurrency || 2,
      jobs: jobs,
      ui: saved.ui,
      lastJobId: saved.lastJobId
    };
    fill(cfg);
    renderJobs();
  }

  document.addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-act]');
    if (!btn) return;
    var card = btn.closest('.job-card');
    if (btn.dataset.act === 'auto') autoKeywords(card);
    if (btn.dataset.act === 'del') {
      if (cfg.jobs.length <= 1) return;
      var delId = card.dataset.id;
      cfg.jobs = cfg.jobs.filter(function (j) { return j.id !== delId; });
      card.remove();
    }
  });

  $('apiPreset').addEventListener('change', function (e) {
    var p = MODEL_PRESETS[e.target.value];
    if (!p) return;
    $('apiBase').value = p.baseUrl;
    $('apiModel').value = p.model;
  });
  $('apiBase').addEventListener('input', syncPreset);

  $('btnSave').addEventListener('click', save);
  $('btnTest').addEventListener('click', test);
  $('btnAddJob').addEventListener('click', function () {
    cfg.jobs.push({
      id: 'job_' + Date.now(),
      title: '新岗位',
      salary: '',
      city: '',
      jd: '',
      mustGroups: [],
      plusGroups: [],
      certs: [],
      hard: { ageMax: 0, eduMin: '本科', cities: [], salaryMaxWan: 0, minYears: 0, certsRequired: [] }
    });
    renderJobs();
  });
  $('btnAutoAll').addEventListener('click', function () {
    document.querySelectorAll('.job-card').forEach(autoKeywords);
  });
  $('btnExportCfg').addEventListener('click', exportCfg);
  $('btnImportCfg').addEventListener('click', function () { $('fileImport').click(); });
  $('fileImport').addEventListener('change', function (e) {
    if (e.target.files && e.target.files[0]) importCfg(e.target.files[0]);
  });

  $('ver').textContent = 'v' + chrome.runtime.getManifest().version;
  load();
})();
