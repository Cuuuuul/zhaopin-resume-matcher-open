/* 规则评分与 JD 关键词分析：纯本地，无网络依赖 */
(function (g) {
  'use strict';

  var EDU_LIST = [
    ['博士', 6], ['硕士', 5], ['MBA', 5], ['EMBA', 5],
    ['本科', 4], ['学士', 4], ['大专', 3], ['专科', 3], ['中专', 2], ['高中', 1], ['初中', 0]
  ];
  var CERT_LIST = ['注册会计师', 'CPA', '高级会计师', '中级会计师', '注册税务师', 'CTA', 'ACCA', 'CMA', '税务师', '审计师', '经济师', '法律职业资格'];

  var SCHOOLS_985 = [
    '清华大学', '北京大学', '中国人民大学', '北京航空航天大学', '北京理工大学', '中国农业大学', '北京师范大学', '中央民族大学',
    '南开大学', '天津大学', '大连理工大学', '东北大学', '吉林大学', '哈尔滨工业大学',
    '复旦大学', '同济大学', '上海交通大学', '华东师范大学', '南京大学', '东南大学', '浙江大学', '中国科学技术大学', '厦门大学',
    '山东大学', '中国海洋大学', '武汉大学', '华中科技大学', '湖南大学', '中南大学', '国防科技大学',
    '中山大学', '华南理工大学', '四川大学', '重庆大学', '电子科技大学', '西安交通大学', '西北工业大学', '西北农林科技大学', '兰州大学'
  ];

  function detectSchoolTiers(cand) {
    var tiers = [];
    var tags = (cand && cand.tags) || [];
    var schools = (cand && cand.schools && cand.schools.length) ? cand.schools : (cand && cand.school ? [cand.school] : []);
    var tagStr = tags.join(' ');
    var schoolStr = schools.join(' ');
    var is985 = /\b985\b/.test(tagStr) || SCHOOLS_985.some(function (s) { return schoolStr.indexOf(s) >= 0; });
    var is211 = is985 || /\b211\b/.test(tagStr);
    var isDoubleFirst = is985 || is211 || /双一流/.test(tagStr);
    var isOverseas = /海外|留学|海归/.test(tagStr) ||
      /(?:University|College|Institute|School of|英国|美国|澳洲|澳大利亚|加拿大|韩国|日本|新加坡|德国|法国|香港大学|香港中文|香港科技|香港理工|香港城市|澳门大学)/i.test(schoolStr);
    if (is985) tiers.push('985');
    if (is211) tiers.push('211');
    if (isDoubleFirst) tiers.push('双一流');
    if (isOverseas) tiers.push('海外');
    return tiers;
  }

  var DICT = {
    finance: ['财务战略', '财务体系', '财务管理体系', '财务核算', '财务分析', '财务预算', '全面预算', '资金管理', '资金计划', '税务筹划', '税务管理', '税务合规', '合并报表', '财务报表', '成本核算', '成本管控', '成本控制', '内控', '内部控制', '内部审计', '外部审计', '审计', '尽调', '尽职调查', '投融资', '融资', '并购', 'IPO', '上市', '股权', '业财融合', '业财一体化', 'ERP', 'SAP', '用友', '金蝶', '财务共享', '共享中心', '团队管理', '团队搭建', '经营分析', '管理报表', '预算编制', '决算', '汇算清缴', '银行授信', '信用管理', '应收账款', '存货', '制造业', '生产成本', '供应链', '集团管控', '子公司', '参股公司', '会计准则', '税法', '财务制度', '流程建设', '财务信息化', '核算体系', '账实核对', '存货盘点'],
    hr: ['人力资源', '招聘', '培训', '绩效', '薪酬', '员工关系', '组织发展', 'OD', 'TD', 'LD', '人才盘点', '任职资格', '干部管理', '企业文化', '劳动法', 'HRBP', '三支柱', '人力资源规划', '编制', '社保', '公积金', '考勤', '裁员', '并购整合', '雇主品牌', '人才梯队'],
    accounting: ['总账', '明细账', '往来账', '对账', '结账', '报税', '纳税申报', '发票', '凭证', '成本核算', '存货盘点', '固定资产', '应付', '应收', '出纳', '资金收付', '银行对账', '汇算清缴', '统计报表', '审计对接', '税务稽查', '小规模', '一般纳税人', '财务软件', '开票'],
    general: ['沟通', '协调', '抗压', '出差', '英语', '稳定性', '团队', '管理', '汇报', '跨部门', '流程']
  };

  var ALIAS = {
    '合并报表': ['合并报表', '合并财务报表'],
    '税务筹划': ['税务筹划', '税务规划'],
    '内控': ['内控', '内部控制'],
    '尽调': ['尽调', '尽职调查'],
    '业财融合': ['业财融合', '业财一体化'],
    'ERP': ['ERP', 'SAP'],
    '投融资': ['投融资', '融资'],
    '财务共享': ['财务共享', '共享中心'],
    '团队搭建': ['团队搭建', '团队组建', '团队建设'],
    '核算体系': ['核算体系', '核算口径']
  };

  function norm(s) {
    return String(s || '').replace(/\s+/g, '').replace(/[，,。；;：:、（）()【】\[\]]/g, '');
  }

  function eduRankOf(label) {
    for (var i = 0; i < EDU_LIST.length; i++) if (EDU_LIST[i][0] === label) return EDU_LIST[i][1];
    return 4;
  }

  function detectEdu(text) {
    var t = String(text || '');
    var best = { rank: -1, label: '' };
    for (var i = 0; i < EDU_LIST.length; i++) {
      if (t.indexOf(EDU_LIST[i][0]) >= 0 && EDU_LIST[i][1] > best.rank) best = { rank: EDU_LIST[i][1], label: EDU_LIST[i][0] };
    }
    return best;
  }

  function parseSalary(text) {
    var t = String(text || '').replace(/\s+/g, '');
    if (!/\d/.test(t)) return null;
    var m = t.match(/(\d+(?:\.\d+)?)\s*[-~—–至到]\s*(\d+(?:\.\d+)?)\s*(万|千|k|K)/);
    if (m) {
      var u = m[3] === '万' ? 1 : 0.1;
      return [Math.round(+m[1] * u * 100) / 100, Math.round(+m[2] * u * 100) / 100];
    }
    m = t.match(/(\d+(?:\.\d+)?)\s*(万|千|k|K)\s*[-~—–至到]\s*(\d+(?:\.\d+)?)\s*(万|千|k|K)?/);
    if (m) {
      var u1 = m[2] === '万' ? 1 : 0.1;
      var u2 = (m[4] || m[2]) === '万' ? 1 : 0.1;
      return [Math.round(+m[1] * u1 * 100) / 100, Math.round(+m[3] * u2 * 100) / 100];
    }
    m = t.match(/(\d+(?:\.\d+)?)\s*(万|千|k|K)/);
    if (m) {
      var v = Math.round(+m[1] * (m[2] === '万' ? 1 : 0.1) * 100) / 100;
      return [v, v];
    }
    return null;
  }

  function parseYears(text) {
    var t = String(text || '');
    var m = t.match(/(\d{1,2})\s*年(?:以上)?(?:工作)?经验/);
    if (m) return +m[1];
    m = t.match(/工作年限[：:\s]*(\d{1,2})\s*年/);
    if (m) return +m[1];
    m = t.match(/(\d{1,2})\s*年(?:以上)?(?:相关)?经验/);
    if (m) return +m[1];
    // 简历头部常见的独立年限，如「38年 本科」
    m = t.match(/(?:^|[\s|｜])[^\d]{0,4}(\d{1,2})\s*年(?=[\s|｜]|$)/);
    if (m && +m[1] <= 45) return +m[1];
    return null;
  }

  function splitGroups(arr) {
    return (arr || []).map(function (s) {
      return String(s).split('|').map(function (x) { return x.trim(); }).filter(Boolean);
    }).filter(function (a) { return a.length; });
  }

  function hitGroups(text, groups) {
    var t = String(text || '').toLowerCase();
    var hit = [], miss = [];
    groups.forEach(function (syns) {
      var found = null;
      for (var i = 0; i < syns.length; i++) {
        if (t.indexOf(syns[i].toLowerCase()) >= 0) { found = syns[i]; break; }
      }
      if (found) hit.push(found); else miss.push(syns[0]);
    });
    return { hit: hit, miss: miss };
  }

  /* 从 JD 文本推断岗位关键词：职责段 -> 必选项；要求段 -> 加分项 */
  function analyzeJd(jd, title) {
    var text = String(jd || '');
    var domainScores = {};
    Object.keys(DICT).forEach(function (d) {
      domainScores[d] = DICT[d].filter(function (w) { return text.indexOf(w) >= 0; }).length;
    });
    var domain = 'general';
    var best = 0;
    Object.keys(domainScores).forEach(function (d) {
      if (domainScores[d] > best) { best = domainScores[d]; domain = d; }
    });

    var dutyIdx = text.search(/岗位职责|工作职责|职位描述|工作内容|职责描述/);
    var reqIdx = text.search(/任职要求|任职资格|岗位要求|职位要求|任职条件|加分项/);
    var duty = '', req = '';
    if (dutyIdx >= 0 && reqIdx > dutyIdx) { duty = text.slice(dutyIdx, reqIdx); req = text.slice(reqIdx); }
    else if (dutyIdx >= 0) { duty = text.slice(dutyIdx); req = text.slice(reqIdx); }
    else { duty = text; req = ''; }

    var words = [];
    var seen = {};
    DICT[domain].concat(DICT.general).forEach(function (w) {
      if (text.indexOf(w) < 0 || seen[w]) return;
      seen[w] = 1;
      words.push({ w: w, inDuty: duty.indexOf(w) >= 0, inReq: req.indexOf(w) >= 0 });
    });
    // 证书类单独作为加分项
    var certs = CERT_LIST.filter(function (c) { return text.toUpperCase().indexOf(c.toUpperCase()) >= 0; });

    var must = words.filter(function (x) { return x.inDuty; }).slice(0, 12).map(function (x) { return x.w; });
    var plus = words.filter(function (x) { return !x.inDuty && x.inReq; }).slice(0, 12).map(function (x) { return x.w; });
    if (!must.length) must = words.slice(0, 10).map(function (x) { return x.w; });
    if (!plus.length) plus = words.slice(must.length, must.length + 8).map(function (x) { return x.w; });

    return {
      domain: domain,
      must: must.map(function (w) { return ALIAS[w] ? ALIAS[w].join('|') : w; }),
      plus: plus.map(function (w) { return ALIAS[w] ? ALIAS[w].join('|') : w; }),
      certs: certs,
      title: title || ''
    };
  }

  /* 规则评分 */
  function scoreRules(cand, job) {
    var schools = (cand.schools && cand.schools.length) ? cand.schools : (cand.school ? [cand.school] : []);
    var schoolText = schools.join(' ');
    var schoolTiers = detectSchoolTiers(cand);
    var text = [cand.name, cand.current, schoolText, cand.major || '', (cand.tags || []).join(' '), cand.text].join('\n');
    var mustGroups = splitGroups(job.mustGroups);
    var plusGroups = splitGroups(job.plusGroups);
    var certGroups = (job.certs || []).map(function (c) { return c.split('|'); });

    var must = hitGroups(text, mustGroups);
    var plus = hitGroups(text, plusGroups);
    var certHit = hitGroups(text, certGroups).hit;

    var flags = [];
    var hard = job.hard || {};
    if (hard.ageMin > 0 && cand.age && cand.age < hard.ageMin) flags.push('年龄 ' + cand.age + ' 岁，低于下限 ' + hard.ageMin);
    if (hard.ageMax > 0 && cand.age && cand.age > hard.ageMax) flags.push('年龄 ' + cand.age + ' 岁，超过上限 ' + hard.ageMax);
    if (hard.gender && (hard.gender === '男' || hard.gender === '女') && cand.gender && cand.gender !== hard.gender) {
      flags.push('性别 ' + cand.gender + '，要求 ' + hard.gender);
    }
    if (hard.eduMin && hard.eduMin !== '不限' && cand.edu && cand.edu.rank >= 0 && cand.edu.rank < eduRankOf(hard.eduMin)) {
      flags.push('学历 ' + cand.edu.label + '，低于要求 ' + hard.eduMin);
    }
    if (hard.schoolTier && hard.schoolTier !== '不限') {
      if (schoolTiers.indexOf(hard.schoolTier) < 0) {
        flags.push('院校 ' + (cand.school || '未知') + '，不满足 ' + hard.schoolTier);
      }
    }
    if (hard.schools && hard.schools.length) {
      var targetHit = hard.schools.some(function (kw) {
        var k = String(kw || '').trim().toLowerCase();
        return k && (schoolText.toLowerCase().indexOf(k) >= 0 || text.toLowerCase().indexOf(k) >= 0);
      });
      if (!targetHit) flags.push('毕业院校 ' + (cand.school || '未知') + '，未命中目标院校（' + hard.schools.slice(0, 3).join('/') + '）');
    }
    if (hard.schoolExclude && hard.schoolExclude.length) {
      var exHit = hard.schoolExclude.find(function (kw) {
        var k = String(kw || '').trim().toLowerCase();
        return k && (schoolText.toLowerCase().indexOf(k) >= 0 || text.toLowerCase().indexOf(k) >= 0);
      });
      if (exHit) flags.push('院校/学历命中排除项：' + exHit);
    }
    if (hard.cities && hard.cities.length && cand.city && !hard.cities.some(function (c) { return cand.city.indexOf(c) >= 0; })) {
      flags.push('期望城市 ' + cand.city + '，不在 ' + hard.cities.join('/'));
    }
    if (hard.salaryMaxWan > 0 && cand.salary && cand.salary[0] > hard.salaryMaxWan) {
      flags.push('期望薪资 ' + cand.salary[0] + '-' + cand.salary[1] + ' 万，高于预算 ' + hard.salaryMaxWan + ' 万');
    }
    if (hard.certsRequired && hard.certsRequired.length) {
      var missing = hard.certsRequired.filter(function (c) { return text.toUpperCase().indexOf(c.toUpperCase()) < 0; });
      if (missing.length) flags.push('缺少硬性证书：' + missing.join('、'));
    }

    var mustCov = mustGroups.length ? must.hit.length / mustGroups.length : 0.5;
    var plusCov = plusGroups.length ? plus.hit.length / plusGroups.length : 0;
    var yearsScore = 0.5;
    if (hard.minYears > 0 && cand.years) yearsScore = Math.max(0, Math.min(1, cand.years / hard.minYears));
    else if (cand.years) yearsScore = Math.min(1, cand.years / 8);
    var hardPenalty = Math.min(0.6, flags.length * 0.22);

    var score = Math.round(55 * mustCov + 20 * plusCov + 15 * yearsScore + 10 * (1 - hardPenalty));
    if (score < 0) score = 0;
    if (score > 100) score = 100;

    var matches = [];
    if (schoolTiers.length) matches.push('院校标签：' + schoolTiers.join('/'));
    if (must.hit.length) matches.push('命中岗位关键词：' + must.hit.slice(0, 6).join('、'));
    if (plus.hit.length) matches.push('加分项：' + plus.hit.slice(0, 5).join('、'));
    if (certHit.length) matches.push('持证：' + certHit.slice(0, 4).join('、'));
    if (cand.years && hard.minYears > 0 && cand.years >= hard.minYears) matches.push('工作年限 ' + cand.years + ' 年，满足 ' + hard.minYears + ' 年要求');

    var gaps = [];
    if (must.miss.length) gaps.push('未见：' + must.miss.slice(0, 5).join('、'));
    if (hard.certsRequired && hard.certsRequired.length) {
      var missCert = hard.certsRequired.filter(function (c) { return text.toUpperCase().indexOf(c.toUpperCase()) < 0; });
      if (missCert.length) gaps.push('缺少证书：' + missCert.join('、'));
    }
    if (cand.years && hard.minYears > 0 && cand.years < hard.minYears) gaps.push('年限 ' + cand.years + ' 年，低于 ' + hard.minYears + ' 年');

    return {
      ruleScore: score,
      mustCoverage: Math.round(mustCov * 100),
      plusCoverage: Math.round(plusCov * 100),
      matches: matches,
      gaps: gaps,
      flags: flags,
      hardPassed: flags.length === 0,
      schoolTiers: schoolTiers
    };
  }

  function verdictOf(score) {
    if (score >= 80) return '强推';
    if (score >= 68) return '可聊';
    if (score >= 55) return '备选';
    return '不匹配';
  }

  /* 合并规则分与大模型分：规则占 35%，模型占 65%；硬伤按条数温和压分 */
  function mergeScore(rule, llm, flags) {
    var base = (typeof llm === 'number' && isFinite(llm)) ? Math.round(rule * 0.35 + llm * 0.65) : rule;
    var n = flags ? flags.length : 0;
    if (n >= 3) base = Math.min(base, 55);
    else if (n === 2) base = Math.min(base, 65);
    else if (n === 1) base = Math.min(base, 78);
    base = Math.max(0, Math.min(100, base));
    return { score: base, verdict: verdictOf(base) };
  }

  function buildPrompt(job, cand, rule) {
    var jd = String(job.jd || '').slice(0, 3000);
    var resume = String(cand.text || '').slice(0, 8000);
    var schoolDesc = (cand.schools && cand.schools.length) ? cand.schools.join(' / ') : (cand.school || '院校未知');
    return [
      '你是资深招聘顾问与用人部门面试官，请结合【完整岗位 JD】和【候选人完整简历】做深度匹配评估。只依据给定材料，不得编造。',
      '【评估原则】不要只看关键词命中！请从整体业务场景契合度、企业规模与行业相关性、职级与管理半径对等性、实操落地深度、职业连贯性与稳定性综合判断。',
      '',
      '【岗位】' + (job.title || '') + '｜薪资 ' + (job.salary || '未知') + '｜城市 ' + (job.city || '未知'),
      '【完整岗位 JD】',
      jd || '（未提供）',
      '',
      '【候选人】' + (cand.name || '') + '｜' + (cand.gender || '性别未知') + '｜' + (cand.age ? cand.age + '岁' : '年龄未知') + '｜' +
        (cand.edu && cand.edu.label ? cand.edu.label : '学历未知') + '｜' + schoolDesc + (cand.major ? '（' + cand.major + '）' : '') + '｜' +
        (cand.years ? cand.years + '年经验' : '年限未知'),
      '【完整简历】',
      resume || '（未提供）',
      '',
      '【规则初评（仅供参考）】' + rule.ruleScore + ' 分；硬性提示：' + (rule.flags.length ? rule.flags.join('；') : '无'),
      '',
      '请输出严格 JSON（不要 markdown 代码块），字段：',
      '{"score":0-100整数,"verdict":"强推|可聊|备选|不匹配",',
      ' "summary":"100-180字整体综合评价：结合岗位核心痛点与候选人履历脉络，点评真实胜任力、适配场景与主要短板",',
      ' "matches":[{"point":"匹配点标题","evidence":"结合简历具体经历与岗位职责的依据（30-70字）"}],',
      ' "gaps":[{"point":"不匹配/风险点","evidence":"对实际履职的影响或简历缺失说明（30-70字）"}],',
      ' "suggestion":"80-150字详细招聘建议：是否建议推进、适合聊什么方向、薪资/背景核实重点与录用注意事项",',
      ' "interviewQuestions":["针对该候选人简历定制的面试追问1","追问2","追问3"]}',
      '要求：matches 3-5 条，gaps 2-4 条，interviewQuestions 3-4 条；score 要能清晰拉开层次差异。'
    ].join('\n');
  }

  function parseJsonLoose(text) {
    if (!text) return null;
    var s = String(text).trim();
    s = s.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    var a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a < 0 || b <= a) return null;
    var body = s.slice(a, b + 1);
    try { return JSON.parse(body); } catch (e) { /* fallthrough */ }
    try { return JSON.parse(body.replace(/,\s*([}\]])/g, '$1')); } catch (e2) { return null; }
  }

  /* ---------- 岗位画像（JD -> 评估维度） ---------- */

  function buildRubricPrompt(job) {
    var jd = String(job.jd || '').slice(0, 3000);
    return [
      '你是资深招聘顾问。请把下面的岗位 JD 拆解成可量化的评估维度，供后续给候选人逐项打分。',
      '',
      '【岗位】' + (job.title || '') + '｜薪资 ' + (job.salary || '未知') + '｜城市 ' + (job.city || '未知'),
      '【JD】',
      jd || '（未提供）',
      '',
      '输出严格 JSON（不要 markdown 代码块）：',
      '{"role":"岗位名",',
      ' "hard":{"ageMax":0,"eduMin":"本科","yearsMin":3,"certs":[],"cities":[],"salaryMaxWan":0},',
      ' "mustHave":["3-6 条硬性门槛，每条≤20字"],',
      ' "dimensions":[{"name":"维度名≤6字","weight":30,"lookFor":["该维度要考察的具体点"],"redFlags":["常见减分点"]}]}',
      '',
      '要求：',
      '1) dimensions 4-6 个，weight 为整数且合计 100；维度贴着这个岗位的真实难点，不要“沟通能力”这类空话；',
      '2) hard 从 JD 里提取，JD 没写的填 null 或空数组，不要编；',
      '3) mustHave 只写真正的门槛（学历/年限/证书/行业/地域），不要把职责写成门槛。'
    ].join('\n');
  }

  function normalizeRubric(obj) {
    if (!obj || !Array.isArray(obj.dimensions) || !obj.dimensions.length) return null;
    var dims = obj.dimensions.map(function (d) {
      return {
        name: String((d && d.name) || '').trim().slice(0, 10),
        weight: Math.max(1, Math.round(Number(d && d.weight) || 0)),
        lookFor: Array.isArray(d && d.lookFor) ? d.lookFor.map(String).slice(0, 6) : [],
        redFlags: Array.isArray(d && d.redFlags) ? d.redFlags.map(String).slice(0, 6) : []
      };
    }).filter(function (d) { return d.name; });
    if (dims.length < 3) return null;
    dims = dims.slice(0, 6);
    var sum = dims.reduce(function (s, d) { return s + d.weight; }, 0);
    if (sum <= 0) return null;
    if (sum !== 100) {
      dims.forEach(function (d) { d.weight = Math.round(d.weight * 100 / sum); });
      var fix = 100 - dims.reduce(function (s, d) { return s + d.weight; }, 0);
      dims[0].weight += fix;
    }
    var hard = obj.hard || {};
    return {
      role: String(obj.role || ''),
      hard: {
        ageMax: Number(hard.ageMax) > 0 ? Number(hard.ageMax) : 0,
        eduMin: hard.eduMin && hard.eduMin !== '不限' ? String(hard.eduMin) : '',
        yearsMin: Number(hard.yearsMin) > 0 ? Number(hard.yearsMin) : 0,
        certs: Array.isArray(hard.certs) ? hard.certs.map(String).slice(0, 6) : [],
        cities: Array.isArray(hard.cities) ? hard.cities.map(String).slice(0, 4) : [],
        salaryMaxWan: Number(hard.salaryMaxWan) > 0 ? Number(hard.salaryMaxWan) : 0
      },
      mustHave: Array.isArray(obj.mustHave) ? obj.mustHave.map(String).slice(0, 6) : [],
      dimensions: dims
    };
  }

  /* ---------- 候选人按画像打分 ---------- */

  function buildCandidatePrompt(job, rubric, cand, rule) {
    var jd = String(job.jd || '').slice(0, 3000);
    var resume = String(cand.text || '').slice(0, 8000);
    var mergedHard = Object.assign({}, rubric.hard || {}, job.hard || {});
    var slim = {
      role: rubric.role || job.title,
      hard: mergedHard,
      mustHave: rubric.mustHave,
      dimensions: rubric.dimensions.map(function (d) {
        return { name: d.name, weight: d.weight, lookFor: d.lookFor, redFlags: d.redFlags };
      })
    };
    var schoolDesc = (cand.schools && cand.schools.length) ? cand.schools.join(' / ') : (cand.school || '院校未知');
    return [
      '你是资深招聘顾问与用人部门面试官，请结合【完整岗位 JD】、【岗位评估画像】和【候选人完整简历】做深度综合评估。只依据简历事实，不编造；没有证据就明确写“简历未体现”。',
      '【核心原则】严禁只按关键词命中打分！必须从整体业务场景匹配度、行业与企业规模契合度、职级/汇报线/管理半径对等性、实操落地深度（是亲自操盘还是仅参与/顾问）、以及近年职业连贯性与稳定性做综合判断。',
      '',
      '【完整岗位 JD】',
      jd || '（未提供）',
      '',
      '【岗位评估画像】',
      JSON.stringify(slim),
      '',
      '【候选人基本信息】' + (cand.name || '') + '｜' + (cand.gender || '性别未知') + '｜' + (cand.age ? cand.age + '岁' : '年龄未知') + '｜' +
        (cand.edu && cand.edu.label ? cand.edu.label : '学历未知') + '｜' + schoolDesc + (cand.major ? '（' + cand.major + '）' : '') + '｜' +
        (cand.years ? cand.years + '年经验' : '年限未知') +
        '｜期望 ' + (cand.salary ? cand.salary[0] + '-' + cand.salary[1] + '万' : '未知'),
      '【候选人完整简历】',
      resume || '（未提供）',
      '',
      '【本地规则初筛（仅供参考）】' + rule.ruleScore + ' 分；硬性提示：' + (rule.flags.length ? rule.flags.join('；') : '无'),
      '',
      '输出严格 JSON（不要 markdown 代码块）：',
      '{"dimensions":[{"name":"与画像同名","score":0-100,"evidence":"结合具体公司/项目/成果的详实依据（35-80字）"}],',
      ' "hardFlags":["年龄/性别/学历/院校/年限/证书/地域/薪资不满足"],',
      ' "score":0-100,"verdict":"强推|可聊|备选|不匹配",',
      ' "summary":"100-180字整体综合评价：结合岗位核心需求与候选人履历全局，说明其真实胜任力、最契合的业务点与核心短板",',
      ' "matches":[{"point":"匹配点标题","evidence":"结合岗位职责与简历具体成果的深度说明（30-70字）"}],',
      ' "gaps":[{"point":"风险/差距点","evidence":"对实际履职的潜在影响或简历未体现之处（30-70字）"}],',
      ' "suggestion":"80-150字详细招聘建议：是否建议约面、优先推进或备选的理由、谈薪/稳定性/背景核实重点",',
      ' "interviewQuestions":["针对该候选人简历定制的面试追问1","追问2","追问3"]}',
      '',
      '打分口径：90+ 整体业务场景与管理半径高度契合且有扎实操盘成果；80-89 主体胜任、1-2处可控缺口；65-79 部分匹配、需面试重点验证；50-64 明显错位或仅泛泛相关；<50 不适合。',
      '综合分不是维度简单平均：硬伤与履职错位要压分，高度契合的核心操盘成果要加分；必须体现候选人层次差异。'
    ].join('\n');
  }

  function applyCaps(score, flags) {
    var n = flags ? flags.length : 0;
    if (n >= 3) score = Math.min(score, 55);
    else if (n === 2) score = Math.min(score, 65);
    else if (n === 1) score = Math.min(score, 75);
    return Math.max(0, Math.min(100, Math.round(score)));
  }

  function parseDimensions(list, rubric) {
    var out = [];
    var src = Array.isArray(list) ? list : [];
    if (list && !Array.isArray(list) && typeof list === 'object') {
      src = Object.keys(list).map(function (k) { return { name: k, score: list[k] }; });
    }
    if (rubric && rubric.dimensions) {
      rubric.dimensions.forEach(function (d) {
        var hit = src.find(function (x) { return x && String(x.name || '').indexOf(d.name) >= 0; });
        if (hit) out.push({ name: d.name, weight: d.weight, score: Math.max(0, Math.min(100, Math.round(Number(hit.score) || 0))), evidence: String(hit.evidence || '') });
        else out.push({ name: d.name, weight: d.weight, score: 50, evidence: '简历未体现' });
      });
    } else {
      src.slice(0, 6).forEach(function (x) {
        out.push({ name: String(x.name || ''), weight: 0, score: Math.round(Number(x.score) || 0), evidence: String(x.evidence || '') });
      });
    }
    return out;
  }

  g.ZPRules = {
    EDU_LIST: EDU_LIST,
    CERT_LIST: CERT_LIST,
    DICT: DICT,
    norm: norm,
    detectEdu: detectEdu,
    detectSchoolTiers: detectSchoolTiers,
    parseSalary: parseSalary,
    parseYears: parseYears,
    analyzeJd: analyzeJd,
    scoreRules: scoreRules,
    verdictOf: verdictOf,
    mergeScore: mergeScore,
    buildPrompt: buildPrompt,
    buildRubricPrompt: buildRubricPrompt,
    normalizeRubric: normalizeRubric,
    buildCandidatePrompt: buildCandidatePrompt,
    applyCaps: applyCaps,
    parseDimensions: parseDimensions,
    parseJsonLoose: parseJsonLoose
  };
})(window);
