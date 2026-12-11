/* 页面结构自适应提取：候选人卡片 / 简历详情 / 岗位信息 / 诊断 */
(function (g) {
  'use strict';

  var UI_WORDS = /^(查看简历|查看详情|沟通|立即沟通|打招呼|收藏|已收藏|下载|下载简历|更多|展开|收起|展开全部|收起全部|举报|分享|转发|邀约|面试|不合适|合适|新简历|已查看|待沟通|在线|离线)$/;

  function visible(el) {
    if (!el || !el.getBoundingClientRect) return false;
    var r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    var s = getComputedStyle(el);
    return s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0';
  }

  function depth(el) {
    var d = 0;
    while (el && el.parentElement) { d++; el = el.parentElement; }
    return d;
  }

  function cssPath(el) {
    if (!el || el.nodeType !== 1) return '';
    var parts = [];
    var cur = el;
    for (var i = 0; i < 4 && cur && cur.nodeType === 1 && cur !== document.body; i++) {
      var tag = cur.tagName.toLowerCase();
      var cls = (cur.className && typeof cur.className === 'string') ? cur.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
      parts.unshift(tag + (cls ? '.' + cls : ''));
      cur = cur.parentElement;
    }
    return parts.join(' > ');
  }

  function cleanText(t) {
    return String(t || '')
      .replace(/\r/g, '\n')
      .split('\n')
      .map(function (s) { return s.replace(/\u00a0/g, ' ').trim(); })
      .filter(function (s) { return s && !UI_WORDS.test(s); })
      .join('\n')
      .trim();
  }

  function hash(str) {
    var h = 0x811c9dc5;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = (h * 0x01000193) >>> 0;
    }
    return ('0000000' + h.toString(16)).slice(-8);
  }

  /* ---------- 候选人卡片 ---------- */

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function clickable(el) {
    var cur = el;
    for (var i = 0; i < 5 && cur && cur !== document.body; i++) {
      var tag = cur.tagName;
      if (tag === 'A' || tag === 'BUTTON') return cur;
      try {
        if (getComputedStyle(cur).cursor === 'pointer') return cur;
      } catch (e) { /* ignore */ }
      cur = cur.parentElement;
    }
    return el;
  }

  /* 智联列表真实结构：div.resume-item */
  function collectResumeItemCards() {
    var list = [];
    var nodes = document.querySelectorAll('[class~="resume-item"]');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (!visible(el)) continue;
      var t = el.innerText || '';
      if (t.length < 40 || t.length > 5000) continue;
      if (!/\d{1,2}\s*岁/.test(t)) continue;
      // 排除包含另一个 resume-item 的外层
      var inner = el.querySelectorAll('[class~="resume-item"]');
      if (inner.length) continue;
      el.setAttribute('data-zp-dom-idx', String(i));
      list.push({ el: el, domIndex: i });
    }
    return list;
  }

  function collectCards() {
    var root = document.body;
    if (!root) return [];
    var explicit = collectResumeItemCards();
    if (explicit.length >= 1) return explicit;

    var out = [];
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        var t = n.nodeValue;
        if (!t || t.length > 40) return NodeFilter.FILTER_REJECT;
        return /(\d{1,2})\s*岁/.test(t) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      }
    });
    var node, guard = 0;
    while ((node = walker.nextNode()) && guard++ < 500) {
      var el = node.parentElement;
      var card = null;
      for (var i = 0; i < 10 && el && el !== root; i++, el = el.parentElement) {
        var txt = el.innerText || '';
        if (txt.length < 50 || txt.length > 1800) continue;
        if (!/本科|硕士|大专|博士|中专|高中|EMBA|MBA/.test(txt)) continue;
        if ((txt.match(/岁/g) || []).length !== 1) continue;
        if (!/年|经验|期望|工作/.test(txt)) continue;
        card = el;
        break;
      }
      if (card && visible(card)) out.push(card);
    }

    out.sort(function (a, b) { return depth(b) - depth(a); });
    var kept = [];
    out.forEach(function (el) {
      for (var i = 0; i < kept.length; i++) {
        if (el.contains(kept[i])) return;
      }
      kept.push(el);
    });
    return kept.map(function (el, idx) {
      el.setAttribute('data-zp-dom-idx', 'fb_' + idx);
      return { el: el, domIndex: -1 };
    });
  }

  function detectViewed(card) {
    if (!card) return false;
    if (card.classList && card.classList.contains('is-read')) return true;
    if (card.querySelector('.is-read-tag, [class*="is-read"]')) return true;
    var corner = card.querySelector('[class*="read-tag"], [class*="viewed"], [class*="corner"]');
    if (corner && /^(看过|已查看)$/.test((corner.innerText || '').trim())) return true;
    var firstLine = String(card.innerText || '').trim().split('\n')[0];
    if (firstLine && /^(看过|已查看)$/.test(firstLine.trim())) return true;
    return false;
  }

  function guessGender(name, text) {
    if (/(?:先生)$/.test(name)) return '男';
    if (/(?:女士|小姐)$/.test(name)) return '女';
    var m = String(text || '').match(/(?:^|[\s|｜/·])(男|女)(?=[\s|｜/·]|$)/);
    return m ? m[1] : '';
  }

  function guessName(card, lines) {
    var inner = card.querySelector('.talent-basic-info__name--inner');
    if (inner) {
      var nt = cleanText(inner.innerText);
      if (nt && nt.length <= 12) return nt;
    }
    var cands = card.querySelectorAll('[class*="name" i], [class*="Name"]');
    for (var i = 0; i < cands.length; i++) {
      var t = cleanText(cands[i].innerText);
      if (t && t.length <= 8 && !/\d/.test(t) && !/岁|本科|硕士|大专|期望|元|看过/.test(t)) return t;
    }
    for (var j = 0; j < Math.min(lines.length, 6); j++) {
      var s = lines[j];
      if (/^(看过|已查看)$/.test(s)) continue;
      if (/^[\u4e00-\u9fa5]{2,4}$/.test(s) && !/^(男|女|本科|硕士|大专|博士|中专|高中)$/.test(s)) return s;
      var m = s.match(/^([\u4e00-\u9fa5]{1,4}(?:先生|女士))/);
      if (m) return m[1];
    }
    return lines.length ? lines[0].slice(0, 12) : '未命名';
  }

  function parseExperienceRows(card) {
    var rows = card.querySelectorAll('.talent-experience tr');
    var works = [], edus = [];
    var section = 'work';
    for (var i = 0; i < rows.length; i++) {
      var tr = rows[i];
      var img = tr.querySelector('img');
      var src = img ? (img.getAttribute('src') || '') : '';
      if (/school/i.test(src)) section = 'edu';
      else if (/work/i.test(src)) section = 'work';
      var timeEl = tr.querySelector('.talent-experience__time');
      var orgEl = tr.querySelector('.talent-experience__name');
      var titleEl = tr.querySelector('.talent-experience__title');
      var item = {
        time: timeEl ? cleanText(timeEl.innerText) : '',
        org: orgEl ? cleanText(orgEl.innerText) : '',
        title: titleEl ? cleanText(titleEl.innerText) : ''
      };
      if (!item.org && !item.title) continue;
      if (section === 'edu') edus.push(item);
      else works.push(item);
    }
    return { works: works, edus: edus };
  }

  function parseCard(cardWrap) {
    var card = cardWrap && cardWrap.el ? cardWrap.el : cardWrap;
    var domIndex = cardWrap && typeof cardWrap.domIndex === 'number' ? cardWrap.domIndex : -1;
    var text = cleanText(card.innerText);
    var lines = text.split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
    var R = g.ZPRules;

    var viewed = detectViewed(card);
    var name = guessName(card, lines);
    var gender = guessGender(name, text);

    var ageEl = card.querySelector('.age-label');
    var ageM = (ageEl ? ageEl.innerText : text).match(/(\d{1,2})\s*岁/);
    var age = ageM ? +ageM[1] : null;

    var eduEl = card.querySelector('.education-label');
    var edu = R.detectEdu(eduEl ? eduEl.innerText : text);

    var yearsEl = card.querySelector('.work-years-label');
    var years = yearsEl ? R.parseYears(yearsEl.innerText) : R.parseYears(text);

    var statusEl = card.querySelector('.career-status-label');
    var status = statusEl ? cleanText(statusEl.innerText) : '';

    var salEl = card.querySelector('.desired-salary');
    var salary = R.parseSalary(salEl ? salEl.innerText : text);

    var cityEl = card.querySelector('.desired-city');
    var city = cityEl ? cleanText(cityEl.innerText) : '';
    if (!city) {
      var cityM = text.match(/(?:期望(?:城市|工作地|地点)|现居|意向城市)[：:]\s*([^\s|｜,，;；·]{2,15})/);
      if (cityM) city = cityM[1];
    }
    if (!city) {
      var recentM = text.match(/最近投递[：:]\s*([^\s·|｜\n]{2,12})\s*[·|｜]/);
      if (recentM) city = recentM[1];
    }
    if (!city) {
      var cityM2 = text.match(/([\u4e00-\u9fa5]{2,8}(?:市|区|县))/);
      if (cityM2) city = cityM2[1];
    }

    var appliedJob = '';
    var appliedM = text.match(/(?:沟通职位|投递职位|应聘职位)[：:]\s*([^\n]{2,30})/);
    if (appliedM) appliedJob = appliedM[1].trim();
    if (!appliedJob) {
      var recentJobM = text.match(/最近投递[：:]\s*[^\n·|｜]{1,15}[·|｜]\s*([^\n]{2,30})/);
      if (recentJobM) appliedJob = recentJobM[1].trim();
    }

    var exp = parseExperienceRows(card);
    var schools = exp.edus.map(function (e) { return e.org; }).filter(Boolean);
    var majors = exp.edus.map(function (e) { return e.title; }).filter(Boolean);
    var school = schools[0] || '';
    var major = majors[0] || '';

    var current = '';
    if (exp.works.length) {
      var w0 = exp.works[0];
      current = [w0.org, w0.title].filter(Boolean).join(' · ');
    }
    if (!current) {
      var curM = text.match(/(?:19|20)\d{2}[.\-/]\d{1,2}\s*[-~—至]+\s*(?:至今|现在)[^\n]{0,60}/);
      if (curM) current = curM[0].replace(/\s+/g, ' ').trim();
    }
    if (!current) {
      var desiredJobEl = card.querySelector('.desired-job-type');
      if (desiredJobEl) current = cleanText(desiredJobEl.innerText);
    }
    if (!current) {
      for (var i = 0; i < lines.length; i++) {
        if (/^期望/.test(lines[i])) continue;
        if (/(总监|经理|主管|专员|负责人|CFO|CEO|COO|合伙人|会计|出纳)/.test(lines[i]) && lines[i].length <= 30) {
          var prev = i > 0 ? lines[i - 1] : '';
          if (prev && prev.length <= 30 && /(公司|集团|银行|事务所|工厂|有限|股份|科技|实业|中心|工作室)/.test(prev)) {
            current = prev + ' · ' + lines[i];
          } else {
            current = lines[i];
          }
          break;
        }
      }
    }
    if (current.length > 60) current = current.slice(0, 60);

    var tags = [];
    card.querySelectorAll('.talent-basic-info__tags .km-tag, [class*="tag" i], [class*="label" i], [class*="chip" i], [class*="badge" i]').forEach(function (el) {
      if (el.classList && (el.classList.contains('age-label') || el.classList.contains('work-years-label') || el.classList.contains('education-label') || el.classList.contains('career-status-label'))) return;
      var t = cleanText(el.innerText);
      if (t && t.length <= 16 && !/^(看过|已查看)$/.test(t) && tags.indexOf(t) < 0 && tags.length < 12) tags.push(t);
    });

    var summaryLines = lines.filter(function (l) {
      return !/^\d{1,2}岁/.test(l) && l !== (edu.label || '') && !/^(看过|已查看)$/.test(l) && l.length > 1;
    });
    var summary = summaryLines.join(' / ').slice(0, 900);

    var cid = 'c_' + hash(text.slice(0, 600));
    card.setAttribute('data-zp-cid', cid);

    return {
      id: cid,
      domCid: cid,
      domIndex: domIndex,
      resumeNumber: '',
      viewed: viewed,
      name: name,
      gender: gender,
      age: age,
      edu: edu,
      school: school,
      schools: schools,
      major: major,
      majors: majors,
      years: years,
      status: status,
      salary: salary,
      city: city,
      current: current,
      appliedJob: appliedJob,
      tags: tags,
      text: text.slice(0, 2200),
      summary: summary,
      source: 'list',
      path: cssPath(card)
    };
  }

  /* ---------- 简历详情 ---------- */

  function findDetailContainer() {
    var best = null;
    // 1. 优先命中智联简历详情弹窗正文容器，避免误抓右侧 400 字的 experience-overview 概览目录
    var preferred = document.querySelectorAll('.new-shortcut-resume__inner, [class*="shortcut-resume__inner"], [class*="resume-detail-content"], .km-modal--open .km-modal__body');
    var prefBestLen = 0;
    for (var p = 0; p < preferred.length; p++) {
      var pe = preferred[p];
      if (!visible(pe)) continue;
      if (pe.closest && pe.closest('[class*="experience-overview"]')) continue;
      var pt = pe.innerText || '';
      if (pt.length < 150 || pt.length > 35000) continue;
      if (pt.indexOf('工作经历') < 0 && pt.indexOf('教育经历') < 0 && pt.indexOf('教育背景') < 0) continue;
      if (pt.length > prefBestLen) { best = pe; prefBestLen = pt.length; }
    }

    // 2. 兜底：在可见容器中找不含 experience-overview、且同时包含工作/教育经历的最合适容器（优先有工作描述或最完整）
    if (!best) {
      var bestScore = -1;
      var nodes = document.querySelectorAll('div,section,article,main,form');
      var limit = Math.min(nodes.length, 5000);
      for (var i = 0; i < limit; i++) {
        var el = nodes[i];
        if (!visible(el)) continue;
        var cls = typeof el.className === 'string' ? el.className : '';
        if (/experience-overview/i.test(cls) || (el.closest && el.closest('[class*="experience-overview"]'))) continue;
        var t = el.innerText || '';
        if (t.length < 120 || t.length > 25000) continue;
        if (t.indexOf('工作经历') < 0) continue;
        if (t.indexOf('教育经历') < 0 && t.indexOf('教育背景') < 0) continue;
        // 排除包含整个候选人列表的外层容器
        if (el.querySelectorAll('[class~="resume-item"]').length >= 2) continue;
        var hasDesc = !!el.querySelector('[class*="work-experiences__desc"], [class*="work-desc"], .is-pre-text');
        var sc = (hasDesc ? 100000 : 0) + t.length;
        if (sc > bestScore) { best = el; bestScore = sc; }
      }
    }
    return best;
  }

  async function expandDetailContent(container) {
    var root = container || findDetailContainer();
    if (!root) return 0;
    var totalClicks = 0;
    // 最多 3 轮：先点“展开全部”放出折叠的工作/项目经历，再逐段点“展开”放出省略号正文
    for (var round = 0; round < 3; round++) {
      var clicked = 0;
      // 1) 展开全部 / 更多经历按钮
      var bigBtns = root.querySelectorAll('.new-work-experiences__expand, [class*="experiences__expand"], [class*="expand-all"]');
      for (var i = 0; i < bigBtns.length; i++) {
        var b = bigBtns[i];
        if (!visible(b)) continue;
        var bt = (b.innerText || '').trim();
        if (/收起/.test(bt)) continue;
        if (/展开|更多|全部/.test(bt)) {
          clickable(b).click();
          clicked++;
          totalClicks++;
        }
      }
      if (clicked > 0) await sleep(220);

      // 2) 各段落内的「展开」按钮（.clamp__expand-button 等）
      var segBtns = root.querySelectorAll('.clamp__expand-button, .new-resume-purposes__item-right');
      for (var j = 0; j < segBtns.length; j++) {
        var sb = segBtns[j];
        if (!visible(sb)) continue;
        var st = (sb.innerText || '').trim();
        if (/收起/.test(st)) continue;
        if (/^(展开|展开全部|查看更多|展开更多)$/.test(st)) {
          var target = sb.querySelector('.clamp__expand') || sb;
          clickable(target).click();
          clicked++;
          totalClicks++;
        }
      }

      // 3) 兜底：其他未覆盖到的纯文本「展开/展开全部」按钮
      if (clicked === 0) {
        var all = root.querySelectorAll('button,a,span,div');
        for (var k = 0; k < Math.min(all.length, 2500); k++) {
          var el = all[k];
          if (!visible(el) || el.children.length > 2) continue;
          if (el.closest && el.closest('.clamp__expand-button, .new-resume-purposes__item-right, .new-work-experiences__expand')) continue;
          var et = (el.innerText || '').trim();
          if (/^(展开|展开全部|查看更多|展开更多)$/.test(et)) {
            clickable(el).click();
            clicked++;
            totalClicks++;
          }
        }
      }

      if (clicked === 0) break;
      await sleep(240);
    }
    return totalClicks;
  }

  function scanDetail() {
    var best = findDetailContainer();
    if (!best) return null;

    var text = cleanText(best.innerText).slice(0, 16000);
    var lines = text.split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
    var R = g.ZPRules;
    var name = '';
    for (var j = 0; j < Math.min(lines.length, 8); j++) {
      var m = lines[j].match(/^([\u4e00-\u9fa5]{1,4}(?:先生|女士)?)(?:\s|$)/);
      if (m && !/期望|工作|教育|个人|优势|经历|简历/.test(m[1])) { name = m[1]; break; }
    }
    var gender = guessGender(name, text.slice(0, 400));
    var ageM = text.match(/(\d{1,2})\s*岁/);
    var salary = R.parseSalary(text);
    var cityM = text.match(/(?:期望(?:城市|工作地)|现居|现居住地)[：:\s]*([^\s|｜,，;；]{2,15})/);
    var years = R.parseYears(text);

    var school = '';
    var eduIdx = text.search(/教育经历|教育背景/);
    if (eduIdx >= 0) {
      var eduSlice = text.slice(eduIdx, eduIdx + 400);
      var schM = eduSlice.match(/([\u4e00-\u9fa5A-Za-z·]{2,24}(?:大学|学院|学校|University|College|Institute))/i);
      if (schM) school = schM[1].trim();
    }

    return {
      id: 'd_' + hash(text.slice(0, 800)),
      name: name || '未命名',
      gender: gender,
      age: ageM ? +ageM[1] : null,
      edu: R.detectEdu(text),
      school: school,
      schools: school ? [school] : [],
      years: years,
      salary: salary,
      city: cityM ? cityM[1] : '',
      current: '',
      tags: [],
      text: text,
      summary: text.slice(0, 900),
      source: 'detail',
      path: cssPath(best)
    };
  }

  /* ---------- 岗位信息 ---------- */

  function scanJob() {
    var text = document.body ? (document.body.innerText || '') : '';
    var titleCandidates = [];
    var h = document.querySelector('h1, [class*="job-title" i], [class*="jobTitle" i], [class*="position-name" i]');
    if (h) {
      var ht = cleanText(h.innerText).split('\n')[0];
      if (ht) titleCandidates.push(ht);
    }
    var bigs = document.querySelectorAll('h1,h2,h3,div,span');
    for (var bi = 0; bi < Math.min(bigs.length, 3000); bi++) {
      var be = bigs[bi];
      if (!visible(be)) continue;
      var fs = parseFloat(getComputedStyle(be).fontSize) || 0;
      if (fs < 20) continue;
      var bt = cleanText(be.innerText).split('\n')[0];
      if (bt && bt.length >= 2 && bt.length <= 20 && !UI_WORDS.test(bt) && !/职位详情|职位管理|岗位详情|搜索结果|全部职位|首页/.test(bt)) {
        titleCandidates.push(bt);
      }
    }
    var selected = document.querySelectorAll('.active, .selected, [aria-selected="true"], [class*="active"]');
    for (var s = 0; s < Math.min(selected.length, 20); s++) {
      var st = cleanText(selected[s].innerText).split('\n')[0];
      if (st && st.length >= 2 && st.length <= 20 && !UI_WORDS.test(st)) titleCandidates.push(st);
    }
    var dt = (document.title || '').replace(/[-|_].*$/, '').trim();
    if (dt && dt.indexOf('智联') < 0) titleCandidates.push(dt);
    var seen = {};
    titleCandidates = titleCandidates.filter(function (t) {
      if (seen[t]) return false;
      seen[t] = 1;
      return true;
    });

    var salaryM = text.match(/(\d+(?:\.\d+)?)\s*(万|千|k|K)?\s*[-~—–]\s*(\d+(?:\.\d+)?)\s*(万|千|k|K)[^\s，。\n·|]{0,6}(?:\/月)?/);
    var salary = salaryM ? salaryM[0].trim() : '';
    var cityM = text.match(/(?:工作城市|工作地点|城市)[：:\s]*([^\s|｜,，;；]{2,15})/);

    var jdEl = null, jdLen = 0;
    var nodes = document.querySelectorAll('div,section,article');
    for (var i = 0; i < Math.min(nodes.length, 4000); i++) {
      var el = nodes[i];
      if (!visible(el)) continue;
      var t2 = el.innerText || '';
      if (t2.length < 80 || t2.length > 12000) continue;
      if (t2.indexOf('岗位职责') < 0 && t2.indexOf('工作职责') < 0) continue;
      if (t2.indexOf('任职要求') < 0 && t2.indexOf('任职资格') < 0) continue;
      if (t2.length > jdLen) { jdEl = el; jdLen = t2.length; }
    }

    var jd = jdEl ? cleanText(jdEl.innerText).slice(0, 6000) : '';
    var start = jd.search(/岗位职责|工作职责|职位描述|工作内容/);
    if (start > 0) jd = jd.slice(start);

    return {
      title: (titleCandidates[0] || '').slice(0, 40),
      titleCandidates: titleCandidates.slice(0, 8),
      salary: salary,
      city: cityM ? cityM[1] : '',
      jd: jd
    };
  }

  /* ---------- 诊断 ---------- */

  function diagnose() {
    var selectors = ['[class*="resume"]', '[class*="talent"]', '[class*="candidate"]', '[class*="card"]', '[class*="list-item"]', '[class*="item"]'];
    var counts = {};
    selectors.forEach(function (s) {
      try { counts[s] = document.querySelectorAll(s).length; } catch (e) { counts[s] = -1; }
    });
    var cards = collectCards();
    return {
      url: location.href,
      title: document.title,
      frame: window.top === window ? 'top' : 'iframe',
      viewport: { w: innerWidth, h: innerHeight },
      selectorCounts: counts,
      cardCount: cards.length,
      samples: cards.slice(0, 3).map(function (c) {
        var el = c && c.el ? c.el : c;
        return { path: cssPath(el), viewed: detectViewed(el), text: cleanText(el.innerText).slice(0, 400) };
      }),
      hasDetail: !!scanDetail(),
      bodyLength: document.body ? (document.body.innerText || '').length : 0
    };
  }

  /* ---------- 页面岗位 / 切换岗位 / 打开简历详情 ---------- */

  function pageJob() {
    var out = { title: '', number: '', resumeNumber: '', url: location.href };
    try {
      var u = new URL(location.href);
      out.title = u.searchParams.get('jobTitle') || '';
      out.number = u.searchParams.get('jobNumber') || '';
      out.resumeNumber = u.searchParams.get('resumeNumber') || '';
    } catch (e) { /* ignore */ }
    return out;
  }

  function findCardByTarget(name, domIndex, cid) {
    if (cid) {
      var byCid = document.querySelector('[data-zp-cid="' + cid + '"]');
      if (byCid && visible(byCid)) return byCid;
    }
    if (typeof domIndex === 'number' && domIndex >= 0) {
      var exact = document.querySelector('[data-zp-dom-idx="' + domIndex + '"]');
      if (exact && visible(exact)) {
        // 二次核对姓名，防止前面卡片被删（如点不合适消失）后索引错位
        if (!name || (exact.innerText || '').indexOf(name) >= 0) return exact;
      }
    }
    var cards = collectResumeItemCards();
    if (!cards.length) cards = collectCards();
    var best = null;
    cards.forEach(function (w) {
      var c = w && w.el ? w.el : w;
      var t = c.innerText || '';
      if (t.indexOf(name) < 0) return;
      if (!best || t.length < (best.innerText || '').length) best = c;
    });
    return best;
  }

  function domShowsJob(want) {
    var cards = collectResumeItemCards();
    if (!cards.length) cards = collectCards();
    for (var i = 0; i < Math.min(cards.length, 3); i++) {
      var c = cards[i] && cards[i].el ? cards[i].el : cards[i];
      var m = (c.innerText || '').match(/(?:沟通职位|最近投递)[：:]\s*([^\n]+)/);
      if (m && m[1].indexOf(want) >= 0) return true;
    }
    var nodes = document.querySelectorAll('div,span,button,a');
    for (var j = 0; j < Math.min(nodes.length, 3000); j++) {
      var t = cleanText(nodes[j].innerText);
      if (t === want && visible(nodes[j])) {
        var r = nodes[j].getBoundingClientRect();
        if (r.top < 400) return true;
      }
    }
    return false;
  }

  async function selectJob(title, number) {
    var want = String(title || '').trim();
    if (!want) return { ok: false, error: '未指定岗位' };
    var cur = pageJob();
    if (cur.title && (cur.title === want || cur.title.indexOf(want) >= 0 || want.indexOf(cur.title) >= 0)) {
      return { ok: true, via: 'already', title: cur.title, number: cur.number, url: location.href };
    }

    // 路线 1：已知 jobNumber，尝试 SPA 路由切换（必须确认页面真的切了）
    if (number) {
      try {
        var u = new URL(location.href);
        var old = u.toString();
        u.searchParams.set('jobNumber', number);
        u.searchParams.set('jobTitle', want);
        u.searchParams.delete('resumeNumber');
        history.pushState({}, '', u.toString());
        window.dispatchEvent(new PopStateEvent('popstate'));
        for (var w1 = 0; w1 < 8; w1++) {
          await sleep(400);
          if (domShowsJob(want)) break;
        }
        if (domShowsJob(want)) {
          var afterUrl = pageJob();
          return { ok: true, via: 'url', title: afterUrl.title, number: afterUrl.number, url: location.href };
        }
        history.replaceState({}, '', old);
        await sleep(300);
      } catch (e) { /* ignore */ }
    }

    // 路线 2：点击页面左上角岗位筛选
    var curTitle = pageJob().title;
    var nodes = document.querySelectorAll('div,span,button,a,section');
    var matches = [];
    for (var i = 0; i < Math.min(nodes.length, 4000); i++) {
      var el = nodes[i];
      if (!visible(el)) continue;
      var t = cleanText(el.innerText);
      if (t !== '全部职位' && t !== curTitle) continue;
      var r = el.getBoundingClientRect();
      if (r.top > 400 || r.width < 20) continue;
      matches.push({ el: el, area: r.width * r.height });
    }
    // 只保留最内层（不包含另一个候选）
    var deepest = matches.filter(function (m) {
      return !matches.some(function (o) { return o !== m && m.el.contains(o.el); });
    });
    deepest.sort(function (a, b) { return a.area - b.area; });
    var trigger = deepest.length ? deepest[0].el : null;
    if (!trigger) return { ok: false, error: '没找到页面上的岗位筛选框' };

    clickable(trigger).click();
    await sleep(500);
    var opts = [];
    var all = document.querySelectorAll('div,span,li,a,button,section');
    for (var j = 0; j < Math.min(all.length, 6000); j++) {
      var o = all[j];
      if (!visible(o) || trigger.contains(o)) continue;
      var ot = cleanText(o.innerText);
      if (!ot || ot.indexOf(want) < 0 || ot.length > want.length + 8) continue;
      var or = o.getBoundingClientRect();
      if (or.width < 20 || or.height < 10) continue;
      opts.push({ el: o, area: or.width * or.height });
    }
    if (!opts.length) {
      // 有些组件要 mousedown 才展开
      var ME = window.MouseEvent || MouseEvent;
      trigger.dispatchEvent(new ME('mousedown', { bubbles: true }));
      trigger.dispatchEvent(new ME('mouseup', { bubbles: true }));
      await sleep(500);
      for (var k = 0; k < Math.min(all.length, 6000); k++) {
        var o2 = all[k];
        if (!visible(o2) || trigger.contains(o2)) continue;
        var ot2 = cleanText(o2.innerText);
        if (!ot2 || ot2.indexOf(want) < 0 || ot2.length > want.length + 8) continue;
        var or2 = o2.getBoundingClientRect();
        if (or2.width < 20) continue;
        opts.push({ el: o2, area: or2.width * or2.height });
      }
    }
    if (!opts.length) return { ok: false, error: '岗位下拉里没找到「' + want + '」' };

    opts = opts.filter(function (m) {
      return !opts.some(function (o) { return o !== m && m.el.contains(o.el); });
    });
    opts.sort(function (a, b) { return a.area - b.area; });
    clickable(opts[0].el).click();
    for (var w2 = 0; w2 < 12; w2++) {
      await sleep(400);
      if (domShowsJob(want)) break;
    }
    var after = pageJob();
    var ok = domShowsJob(want) || (after.title && (after.title.indexOf(want) >= 0 || want.indexOf(after.title) >= 0));
    return { ok: ok, via: 'click', title: after.title, number: after.number, url: location.href };
  }

  async function openDetailByName(name, domIndex, skipExpand, cid) {
    var card = findCardByTarget(name, domIndex, cid);
    if (!card) return { ok: false, error: '页面上没找到「' + name + '」的卡片' };

    var before = pageJob();
    var beforeText = '';
    var prev = scanDetail();
    if (prev) beforeText = prev.text;

    var target = null;
    var nodes = card.querySelectorAll('a,button,span,div');
    for (var i = 0; i < nodes.length; i++) {
      if (cleanText(nodes[i].innerText) === '查看简历' && visible(nodes[i])) { target = nodes[i]; break; }
    }
    if (!target) {
      var nameEl = card.querySelector('[class*="name"]');
      if (nameEl) target = nameEl;
    }
    if (!target) target = card;

    clickable(target).click();

    var deadline = Date.now() + 8000;
    var start = Date.now();
    var clickedCard = false;
    var detail = null;
    while (Date.now() < deadline) {
      await sleep(300);
      var now = pageJob();
      var d = scanDetail();
      var changedUrl = now.resumeNumber && now.resumeNumber !== before.resumeNumber;
      if (d && d.text.length > 150) {
        if (d.text.indexOf(name) >= 0 || changedUrl) { detail = d; break; }
      }
      if (changedUrl) {
        await sleep(600);
        var d2 = scanDetail();
        if (d2 && d2.text.length > 150) { detail = d2; break; }
      }
      if (!clickedCard && Date.now() - start > 2500) {
        clickedCard = true;
        clickable(card).click();
      }
    }
    if (!detail) return { ok: false, error: '点击后没有出现简历详情' };

    // 自动展开所有折叠的「展开全部」与段落「展开」，再重新读取完整正文
    if (!skipExpand) {
      var expanded = await expandDetailContent();
      if (expanded > 0) {
        var refreshed = scanDetail();
        if (refreshed && refreshed.text && refreshed.text.length >= detail.text.length) {
          detail = refreshed;
        }
      }
    }

    return {
      ok: true,
      text: detail.text,
      name: detail.name || name,
      gender: detail.gender || '',
      age: detail.age,
      salary: detail.salary,
      city: detail.city,
      edu: detail.edu,
      school: detail.school || '',
      schools: detail.schools || [],
      years: detail.years,
      resumeNumber: pageJob().resumeNumber,
      url: location.href
    };
  }

  async function closeTopModal() {
    var modals = Array.prototype.slice.call(document.querySelectorAll('.km-modal--open, [class*="dialog"], [class*="drawer"], [class*="modal"], [role="dialog"]'))
      .filter(function (m) { return visible(m); });
    var target = modals.length ? modals[modals.length - 1] : null;
    if (target) {
      var cands = target.querySelectorAll('[class*="close"],[aria-label*="关闭"],[title*="关闭"],[class*="Close"],.km-modal__close');
      for (var j = 0; j < cands.length; j++) {
        if (visible(cands[j])) {
          clickable(cands[j]).click();
          await sleep(400);
          return true;
        }
      }
    }
    return false;
  }

  async function downloadOfficialPdf(opts) {
    opts = opts || {};
    var name = opts.name || '';
    var openRes = await openDetailByName(name, opts.domIndex, true, opts.cid);
    if (!openRes || !openRes.ok) return { ok: false, error: (openRes && openRes.error) || '打不开简历详情' };
    await sleep(450);

    // 1. 在详情弹窗右侧找到「存至本地」
    var modals = Array.prototype.slice.call(document.querySelectorAll('.km-modal--open, .new-shortcut-resume__modal, [class*="resume__modal"]'))
      .filter(function (m) { return visible(m); });
    var detailRoot = modals.length ? modals[modals.length - 1] : document.body;
    var saveLocalBtn = null;
    var nodes = detailRoot.querySelectorAll('button,a,div,span');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (!visible(el) || el.children.length > 3) continue;
      if (cleanText(el.innerText) === '存至本地') { saveLocalBtn = el; break; }
    }
    if (!saveLocalBtn) {
      await closeDetail();
      return { ok: false, error: '详情页未找到「存至本地」按钮' };
    }
    clickable(saveLocalBtn).click();

    // 2. 等待「保存到本地」弹窗出现
    var saveModal = null;
    var deadline = Date.now() + 6000;
    while (Date.now() < deadline) {
      await sleep(250);
      var openModals = document.querySelectorAll('.km-modal--open, [class*="modal"], [role="dialog"]');
      for (var m = 0; m < openModals.length; m++) {
        var om = openModals[m];
        if (!visible(om)) continue;
        var mt = om.innerText || '';
        if (mt.indexOf('保存到本地') >= 0 && /pdf/i.test(mt) && mt.indexOf('保存') >= 0) {
          saveModal = om;
          break;
        }
      }
      if (saveModal) break;
    }
    if (!saveModal) {
      await closeDetail();
      return { ok: false, error: '未弹出「保存到本地」窗口' };
    }

    // 3. 选中 pdf 格式卡片
    var pdfCard = null;
    var mNodes = saveModal.querySelectorAll('div,button,span,label');
    for (var p = 0; p < mNodes.length; p++) {
      var pe = mNodes[p];
      if (!visible(pe)) continue;
      if (/^pdf$/i.test((pe.innerText || '').trim())) {
        pdfCard = pe;
        break;
      }
    }
    if (pdfCard) {
      clickable(pdfCard).click();
      await sleep(220);
    }

    // 4. 点击「保存」按钮触发下载
    var saveBtn = null;
    var btns = saveModal.querySelectorAll('button,a,div');
    for (var b = 0; b < btns.length; b++) {
      var be = btns[b];
      if (!visible(be) || be.children.length > 2) continue;
      if ((be.innerText || '').trim() === '保存') {
        saveBtn = be;
        if (be.tagName === 'BUTTON') break;
      }
    }
    if (!saveBtn) {
      await closeTopModal();
      await closeDetail();
      return { ok: false, error: '「保存到本地」弹窗中未找到「保存」按钮' };
    }
    clickable(saveBtn).click();
    await sleep(900);

    // 5. 关闭可能残留的保存弹窗 + 简历详情弹窗
    if (visible(saveModal)) await closeTopModal();
    await closeDetail();
    return { ok: true };
  }

  async function markUnfitByCard(opts) {
    opts = opts || {};
    var card = findCardByTarget(opts.name || '', opts.domIndex, opts.cid);
    if (!card) return { ok: false, error: '当前页未找到「' + (opts.name || '') + '」的卡片' };

    var unfitBtn = null;
    var btns = card.querySelectorAll('button.resume-action__button, button.small-screen-btn, button, a');
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      if (!visible(b)) continue;
      if ((b.innerText || '').trim() === '不合适') {
        unfitBtn = b;
        break;
      }
    }
    if (!unfitBtn) return { ok: false, error: '卡片上未找到「不合适」按钮' };

    card.scrollIntoView({ block: 'center', behavior: 'instant' });
    await sleep(150);
    clickable(unfitBtn).click();
    await sleep(450);
    return { ok: true };
  }

  function markCardsOnPage(items) {
    if (!Array.isArray(items)) return { ok: true };
    items.forEach(function (it) {
      var card = findCardByTarget(it.name, it.domIndex, it.cid);
      if (!card) return;
      if (getComputedStyle(card).position === 'static') card.style.position = 'relative';
      var b = card.querySelector('.zp-inline-badge');
      if (!b) {
        b = document.createElement('button');
        b.type = 'button';
        b.className = 'zp-inline-badge';
        b.title = '点击查看 AI 匹配详情';
        b.style.cssText = 'position:absolute;top:10px;right:14px;z-index:25;padding:3px 10px;border-radius:12px;font-size:12px;font-weight:600;line-height:1.4;cursor:pointer;pointer-events:auto;box-shadow:0 2px 6px rgba(0,0,0,.1);transition:transform .12s,box-shadow .12s;';
        b.addEventListener('mouseenter', function () {
          b.style.transform = 'translateY(-1px)';
          b.style.boxShadow = '0 4px 10px rgba(0,0,0,.16)';
        });
        b.addEventListener('mouseleave', function () {
          b.style.transform = '';
          b.style.boxShadow = '0 2px 6px rgba(0,0,0,.1)';
        });
        b.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          var targetId = b.getAttribute('data-zp-row-id');
          if (targetId) {
            window.dispatchEvent(new CustomEvent('zp-open-detail', { detail: { id: targetId } }));
          }
        });
        card.appendChild(b);
      }
      if (it.id) b.setAttribute('data-zp-row-id', it.id);
      var bg = '#f3f4f6', fg = '#4b5563', bd = '#d1d5db';
      if (it.verdict === '强推') { bg = '#dcfce7'; fg = '#15803d'; bd = '#86efac'; }
      else if (it.verdict === '可聊') { bg = '#dbeafe'; fg = '#1d4ed8'; bd = '#93c5fd'; }
      else if (it.verdict === '备选') { bg = '#fef3c7'; fg = '#b45309'; bd = '#fcd34d'; }
      else if (it.verdict === '硬条件不符') { bg = '#fee2e2'; fg = '#b91c1c'; bd = '#fca5a5'; }
      b.style.background = bg;
      b.style.color = fg;
      b.style.border = '1px solid ' + bd;
      b.textContent = (it.score != null ? it.score + '分 · ' : '') + (it.verdict || '') + (it.flag ? '（' + it.flag + '）' : '');
    });
    return { ok: true };
  }

  async function closeDetail() {
    var dialogs = document.querySelectorAll('[class*="dialog"],[class*="drawer"],[class*="modal"],[role="dialog"],[class*="panel"]');
    var btn = null;
    for (var i = 0; i < dialogs.length && !btn; i++) {
      var dlg = dialogs[i];
      if (!visible(dlg)) continue;
      var cands = dlg.querySelectorAll('[class*="close"],[aria-label*="关闭"],[title*="关闭"],[class*="Close"]');
      for (var j = 0; j < cands.length; j++) {
        if (visible(cands[j])) { btn = cands[j]; break; }
      }
    }
    if (btn) {
      clickable(btn).click();
      await sleep(500);
    } else {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, which: 27, bubbles: true }));
      await sleep(400);
    }
    return { ok: true };
  }

  /* ---------- 对外入口 ---------- */

  g.__ZP_SCAN__ = function (mode) {
    try {
      mode = mode || 'auto';
      if (mode === 'detail') {
        var d = scanDetail();
        return { kind: 'detail', candidate: d, url: location.href };
      }
      if (mode === 'job') {
        return { kind: 'job', job: scanJob(), url: location.href };
      }
      var cards = collectCards();
      var result = {
        kind: cards.length ? 'list' : (scanDetail() ? 'detail' : 'unknown'),
        url: location.href,
        pageJob: pageJob(),
        cards: cards.map(parseCard),
        detail: cards.length ? null : scanDetail(),
        job: scanJob()
      };
      return result;
    } catch (e) {
      return { kind: 'error', error: String(e && e.stack || e), url: location.href };
    }
  };

  g.__ZP_OPEN_DETAIL__ = openDetailByName;
  g.__ZP_EXPAND_DETAIL__ = expandDetailContent;
  g.__ZP_CLOSE_DETAIL__ = closeDetail;
  g.__ZP_DOWNLOAD_PDF__ = downloadOfficialPdf;
  g.__ZP_MARK_UNFIT__ = markUnfitByCard;
  g.__ZP_SELECT_JOB__ = selectJob;
  g.__ZP_PAGE_JOB__ = pageJob;
  g.__ZP_MARK_CARDS__ = markCardsOnPage;

  g.__ZP_DIAG__ = diagnose;
})(window);
