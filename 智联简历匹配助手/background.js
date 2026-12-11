/* 后台：跨 frame 扫描、大模型代理、缓存 */
'use strict';

var CACHE_PREFIX = 'zp_llm_';
var CACHE_MAX = 400;

function hash(str) {
  var h = 0x811c9dc5;
  for (var i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = (h * 0x01000193) >>> 0;
  }
  return ('0000000' + h.toString(16)).slice(-8);
}

async function scanTab(tabId, mode) {
  var results = await chrome.scripting.executeScript({
    target: { tabId: tabId, allFrames: true },
    func: function (m) {
      try {
        return window.__ZP_SCAN__ ? window.__ZP_SCAN__(m) : { kind: 'missing' };
      } catch (e) {
        return { kind: 'error', error: String(e && e.message || e) };
      }
    },
    args: [mode]
  });

  // 在 MAIN world 补充读取列表卡片已渲染的公开结构化字段（性别 / 完整教育经历 / 已读状态 / 简历编号）
  var mainMetaByFrame = {};
  if (mode === 'auto' || !mode) {
    try {
      var metaResults = await chrome.scripting.executeScript({
        target: { tabId: tabId, allFrames: true },
        world: 'MAIN',
        func: function () {
          try {
            var nodes = document.querySelectorAll('[class~="resume-item"]');
            if (!nodes.length) return null;
            var out = [];
            for (var i = 0; i < nodes.length; i++) {
              var el = nodes[i];
              var v = el.__vue__ || (el.parentElement && el.parentElement.__vue__);
              var c = v && (v.candidate || v.item || v.resume || v.data);
              if (!c) { out.push(null); continue; }
              var edus = Array.isArray(c.educationExperiences) ? c.educationExperiences.map(function (e) {
                return {
                  school: String(e.schoolName || e.school || '').trim(),
                  major: String(e.majorName || e.major || '').trim(),
                  level: String(e.educationLevel || e.education || '').trim(),
                  time: [e.beginDate, e.endDate].filter(Boolean).join(' - ')
                };
              }).filter(function (e) { return e.school; }) : [];
              out.push({
                resumeNumber: c.resumeNumber ? String(c.resumeNumber) : '',
                gender: c.gender ? String(c.gender).trim() : '',
                isRead: !!(c.isRead || c.hasRead || c.viewed),
                age: c.age ? Number(c.age) : null,
                workYears: c.workYears ? Number(c.workYears) : null,
                desiredCity: c.desiredCity ? String(c.desiredCity).trim() : '',
                desiredSalary: c.desiredSalary ? String(c.desiredSalary).trim() : '',
                edus: edus
              });
            }
            return out;
          } catch (e) {
            return null;
          }
        }
      });
      metaResults.forEach(function (r) {
        if (r && r.result && Array.isArray(r.result)) mainMetaByFrame[r.frameId] = r.result;
      });
    } catch (e) { /* ignore MAIN world fallback */ }
  }

  return results
    .map(function (r) {
      var res = r.result;
      var metaList = mainMetaByFrame[r.frameId];
      if (res && res.kind === 'list' && Array.isArray(res.cards) && metaList) {
        res.cards.forEach(function (c) {
          var m = typeof c.domIndex === 'number' ? metaList[c.domIndex] : null;
          if (!m) return;
          if (m.resumeNumber) {
            c.resumeNumber = m.resumeNumber;
            c.id = 'r_' + m.resumeNumber;
          }
          if (m.gender && !c.gender) c.gender = m.gender;
          if (m.isRead) c.viewed = true;
          if (!c.age && m.age) c.age = m.age;
          if (!c.years && m.workYears) c.years = m.workYears;
          if (!c.city && m.desiredCity) c.city = m.desiredCity;
          if (m.edus && m.edus.length) {
            c.schools = m.edus.map(function (e) { return e.school; });
            c.school = c.schools[0] || c.school || '';
            c.majors = m.edus.map(function (e) { return e.major; }).filter(Boolean);
            c.major = c.majors[0] || c.major || '';
            c.eduList = m.edus;
          }
        });
      }
      return { frameId: r.frameId, result: res };
    })
    .filter(function (x) { return x.result && x.result.kind !== 'missing'; });
}

async function diagTab(tabId) {
  var results = await chrome.scripting.executeScript({
    target: { tabId: tabId, allFrames: true },
    func: function () {
      try { return window.__ZP_DIAG__ ? window.__ZP_DIAG__() : null; } catch (e) { return { error: String(e) }; }
    }
  });
  return results.map(function (r) { return { frameId: r.frameId, diag: r.result }; }).filter(function (x) { return x.diag; });
}

async function cacheGet(key) {
  var o = await chrome.storage.local.get(key);
  return o[key];
}

async function cacheSet(key, val) {
  var all = await chrome.storage.local.get(null);
  var keys = Object.keys(all).filter(function (k) { return k.indexOf(CACHE_PREFIX) === 0; });
  if (keys.length > CACHE_MAX) {
    keys.sort(function (a, b) { return (all[a].t || 0) - (all[b].t || 0); });
    var drop = keys.slice(0, keys.length - CACHE_MAX + 10);
    await chrome.storage.local.remove(drop);
  }
  var obj = {};
  obj[key] = val;
  await chrome.storage.local.set(obj);
}

async function callLLM(payload) {
  var base = String(payload.baseUrl || '').replace(/\/+$/, '');
  if (!base) throw new Error('未配置模型地址');
  if (!payload.key) throw new Error('未配置 API Key');
  if (!payload.model) throw new Error('未配置模型名');

  var messages = payload.messages || [];
  var cacheKey = CACHE_PREFIX + hash(payload.model + '|' + base + '|' + JSON.stringify(messages));
  if (payload.cache !== false) {
    var hit = await cacheGet(cacheKey);
    if (hit && typeof hit.content === 'string') return { ok: true, content: hit.content, cached: true };
  }

  var body = {
    model: payload.model,
    messages: messages,
    temperature: typeof payload.temperature === 'number' ? payload.temperature : 0.2,
    max_tokens: payload.maxTokens || 900
  };
  if (payload.json) body.response_format = { type: 'json_object' };

  async function doFetch(b) {
    return fetch(base + '/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + payload.key
      },
      body: JSON.stringify(b)
    });
  }

  var res = await doFetch(body);
  if (res.status === 400 && body.response_format) {
    delete body.response_format;
    res = await doFetch(body);
  }
  // 免费站常限流：429/5xx 退避重试两次
  var attempt = 0;
  while ((res.status === 429 || res.status >= 500) && attempt < 2) {
    attempt++;
    await new Promise(function (r) { setTimeout(r, 1200 * attempt + Math.random() * 800); });
    res = await doFetch(body);
  }
  var text = await res.text();
  if (!res.ok) throw new Error('HTTP ' + res.status + '：' + text.slice(0, 300));

  var data;
  try { data = JSON.parse(text); } catch (e) { throw new Error('模型返回非 JSON：' + text.slice(0, 200)); }
  var content = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
  if (typeof content !== 'string') throw new Error('模型返回缺少 content：' + text.slice(0, 200));

  if (payload.cache !== false) await cacheSet(cacheKey, { content: content, t: Date.now() });
  return { ok: true, content: content, cached: false };
}

// 点击工具栏图标直接打开设置页（manifest 未配置 popup）
chrome.action.onClicked.addListener(function () {
  chrome.runtime.openOptionsPage();
});

chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  (async function () {
    try {
      if (!msg || !msg.type) return sendResponse({ ok: false, error: 'bad message' });

      if (msg.type === 'PING') {
        return sendResponse({ ok: true, version: chrome.runtime.getManifest().version });
      }

      if (msg.type === 'SCAN') {
        var tabId = sender.tab && sender.tab.id;
        if (!tabId) {
          var tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
          tabId = tabs[0] && tabs[0].id;
        }
        if (!tabId) return sendResponse({ ok: false, error: '找不到当前标签页' });
        var frames = await scanTab(tabId, msg.mode || 'auto');
        return sendResponse({ ok: true, frames: frames });
      }

      if (msg.type === 'DIAG') {
        var tabId2 = sender.tab && sender.tab.id;
        if (!tabId2) return sendResponse({ ok: false, error: '找不到当前标签页' });
        var frames2 = await diagTab(tabId2);
        return sendResponse({ ok: true, frames: frames2 });
      }

      if (msg.type === 'LLM') {
        var out = await callLLM(msg.payload || {});
        return sendResponse(out);
      }

      if (msg.type === 'OPEN_OPTIONS') {
        chrome.runtime.openOptionsPage();
        return sendResponse({ ok: true });
      }

      return sendResponse({ ok: false, error: 'unknown type ' + msg.type });
    } catch (e) {
      return sendResponse({ ok: false, error: String(e && e.message || e) });
    }
  })();
  return true;
});
